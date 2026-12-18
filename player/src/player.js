import { atlasStream, isAtlasVod, vodMimeType, VOD_TIMEOUT } from './atlas.js';
import { youtubeAbrConfig, youtubeFormatMime } from './youtube.js';
import shaka from 'shaka-player';
import { applyCaptions } from './subtitles.js';
import config, { getSettings } from './config.js';
import { withAuthQuery, redactUrl } from './utils.js';
import {
  segment404Decision,
  lastResortDecision,
  tokenRecoveryDecision,
  forbiddenRetryDelay,
  tuneCountersReset,
  isStalePlayerEvent,
  shouldIgnoreVideoError,
  hardReloadDecision,
  shouldResumePlayback,
  isNetworkActive,
  stallPatienceExceeded,
} from './logic.js';
import * as avplay from './avplay.js';

// App event log (console only; the dev log endpoint was removed with the proxy).
// Stream tokens (?token=…) are scrubbed: users paste inspector logs publicly.
function logEvent(level, message) {
  try {
    if (typeof console !== 'undefined' && console.debug) {
      const safe = typeof message === 'string' ? message.replace(/(https?:\/\/[^\s'"]+?)[?#][^\s'"]*/g, '$1') : message;
      console.debug('[app][' + level + ']', safe);
    }
  } catch {}
}

let player = null;
let videoElement = null;
let bufferingCallback = null;
let playbackCallback = null;
let trackCallback = null;
let channelAdvanceCallback = null;
let isBuffering = false;
let currentChannel = null;
let loadToken = 0;
let reconnectTimer = null;
let reconnectPending = false;
let reconnectAttempts = 0;
let consecutiveErrors = 0;
// Per-tune hard-reload count (stall-watchdog + consecutive-error reloads).
// Budgeted by hardReloadDecision(): endless destroy/create loops pile hung
// players and MSE buffers until the TV kills the app.
let hardReloads = 0;
// Silent-retry ordinal for the status line (1 = first try, no suffix shown).
let tuneAttempt = 1;
let tuneAttemptCallback = null;
let stallWatchdogTimer = null;
let lastStallTime = 0;
let lastStallCheck = 0;
// Consecutive frozen-with-live-network deferrals (bounded by
// stallPatienceExceeded so a starved stream still escalates).
let stallDeferrals = 0;
let lastResortAttempts = 0;
let advancePending = false;
// Pause intent: the stall watchdog must tell a user pause (leave alone)
// apart from a stale teardown pausing the video behind our back (resume).
let userPaused = false;

// Live-segment-404 reload budget, keyed by URL with a 5-minute window: an
// incident burst gets 3 edge re-syncs, then the link is condemned; a new URL
// or a much later incident starts fresh. Deliberately NOT reset in
// loadChannel(): the reloads below must share one budget or they loop forever.
let segment404Url = null;
let segment404Attempts = 0;
let segment404LastAt = 0;

// Timestamp of the last ABR switch — error logs reference it so adaptation-
// linked failures (e.g. a DRM variant switch that kills playback) can be
// told apart from load-time failures.
let lastAdaptationAt = 0;

let loadingTimeout = null;
let stalledTimer = null;
let lastShakaActivity = 0;
let lastShakaReq = '';
let lastShakaResp = '';

// BUG-020: native fallback state. Some streams (interlaced MBAFF H264, …)
// transmux fine but the browser decoder paints zero frames — buffering
// completes, screen stays black, no Shaka error. Those play natively.
let useAvplay = false;
let blackWatchTimer = null;
const avplayPreferredUrls = new Set();
const avplayFailedUrls = new Set();

// Staged loading UX: while the initial manifest load is pending, the center
// spinner owns the screen and buffering events are held back. Once load()
// resolves, the first frame is up — only then does the buffering pill take
// over until playback starts. One indicator at a time, in order.
let initialLoadPending = false;

// BUG-013: URLs that crashed with a native TypeError inside Shaka (e.g. HLS
// streams with EXT-X-PROGRAM-DATE-TIME tags — upstream bug #5014, never
// fixed upstream). These channels are retried once with HLS program-date-time
// sync disabled, since v1.7.0 re-enabled PDT handling (BUG-010). Per-URL so
// every other channel always uses the full configuration.
const pdtFallbackUrls = new Set();

// BUG-014: URLs Shaka could not identify (error 4000 = UNABLE_TO_GUESS_
// MANIFEST_TYPE). The format is probed from the first bytes of the stream and
// cached per URL so the retry load passes the right hint to Shaka.
const sniffedMimeUrls = new Map();
const sniffTriedUrls = new Set();
// In-flight format probe, aborted when the user tunes away mid-probe.
let probeController = null;

// Detect MIME type from URL pattern for direct stream URLs.
// IPTV playlists often contain raw .ts or .mp4 URLs without manifest wrappers.
// Shaka Player needs a MIME type hint to play these correctly on Samsung Tizen.
function detectMimeType(url) {
  try {
    const u = new URL(url);
    const path = u.pathname.toLowerCase();
    if (path.endsWith('.m3u8')) return null; // HLS — Shaka detects automatically
    if (path.endsWith('.mpd')) return null; // DASH — Shaka detects automatically
    if (path.endsWith('.ts')) return 'video/mp2t';
    if (path.endsWith('.mp4')) return 'video/mp4';
    if (path.endsWith('.mkv')) return 'video/x-matroska';
    if (path.endsWith('.flv')) return 'video/x-flv';
    // Direct numeric or query-only paths (e.g. /1234 or /stream?id=123)
    // are almost always MPEG-TS streams in IPTV playlists.
    const segs = path.split('/').filter(Boolean);
    if (segs.length > 0 && /^\d+$/.test(segs[segs.length - 1])) {
      return 'video/mp2t';
    }
  } catch {}
  return null; // let Shaka auto-detect
}

// Desktop test relay (branch-only, never shipped): prefix a channel URL so
// it loads through the local proxy (CORS + Origin/Referer/UA fix).
function proxyBase() {
  try {
    return (getSettings().proxyUrl || 'https://localhost:5001').replace(/\/+$/, '');
  } catch {
    return 'https://localhost:5001';
  }
}

function toProxied(url) {
  if (!url || !/^https?:\/\//i.test(url)) return url;
  const base = proxyBase();
  if (url.startsWith(base + '/')) return url;
  return base + '/' + url;
}

function isProxyEnabledFor(url) {
  try {
    return !!(getSettings().proxyChannels || {})[url];
  } catch {
    return false;
  }
}

export async function initPlayer(videoEl) {
  videoElement = videoEl;
  // #16: generation guard — a previous instance whose destroy() hung can
  // still fire events after a channel switch; those must not touch the new tune.
  const gen = loadToken;

  shaka.polyfill.installAll();

  if (!shaka.Player.isBrowserSupported()) {
    console.error('Shaka Player not supported in this browser');
    return false;
  }

  // Capture the instance we own: a newer tune may replace the module-global
  // player before this attach race settles — in that case we are stale and
  // must never destroy or null the newer player.
  const myPlayer = new shaka.Player();
  player = myPlayer;

  const networkingEngine = player.getNetworkingEngine();
  if (networkingEngine) {
    // Track Shaka request activity for the load watchdog below.
    networkingEngine.registerRequestFilter((type, request) => {
      try {
        lastShakaReq =
          't' + type + ' ' + (request.uris && request.uris[0] ? redactUrl(request.uris[0]).slice(-55) : '?');
        lastShakaActivity = Date.now();
      } catch {}
    });
    networkingEngine.registerResponseFilter((type, response) => {
      try {
        lastShakaResp = 't' + type + ' ' + (response.uri ? redactUrl(response.uri).slice(-40) : '?');
        lastShakaActivity = Date.now();
      } catch {}
    });
    networkingEngine.registerRequestFilter((type, request) => {
      if (currentChannel) {
        if (currentChannel.userAgent) {
          request.headers['User-Agent'] = currentChannel.userAgent;
        }
        if (currentChannel.customHeaders) {
          // T-033: forward ALL per-channel headers (KODIPROP stream_headers,
          // EXTHTTP, pipe suffix) to the Shaka engine, not just UA/Referer.
          for (const [k, v] of Object.entries(currentChannel.customHeaders)) {
            const lower = k.toLowerCase();
            if (lower === 'user-agent') request.headers['User-Agent'] = v;
            else if (lower === 'referer') request.headers['Referer'] = v;
            else if (lower === 'origin') request.headers['Origin'] = v;
            else request.headers[k] = v;
          }
        }
        // Cookie-auth tokens can't be sent by browsers (forbidden header),
        // so they ride on the query string instead (see channel.authQuery).
        // Applied per request: DASH segment URLs resolve relative to the
        // manifest and drop its query, and HLS variants rotate tokens.
        if (currentChannel.authQuery && request.uris && request.uris[0]) {
          request.uris[0] = withAuthQuery(request.uris[0], currentChannel.authQuery);
        }
        // Desktop test relay: route this channel's manifest + segments via proxy.
        if (currentChannel.useProxy && request.uris && request.uris[0]) {
          request.uris[0] = toProxied(request.uris[0]);
        }
      }
    });
  }

  const settings = getSettings();
  const playerConfig = { ...config.player };
  if (settings.autoQuality === false) {
    playerConfig.abr = { ...config.player.abr, enabled: false };
  }
  if (currentChannel && pdtFallbackUrls.has(currentChannel.url)) {
    // BUG-013 fallback: skip HLS program-date-time sync for channels that
    // crashed inside Shaka, avoiding the un-fixed upstream null dereference.
    playerConfig.manifest = playerConfig.manifest ? { ...playerConfig.manifest } : {};
    playerConfig.manifest.hls = playerConfig.manifest.hls ? { ...playerConfig.manifest.hls } : {};
    playerConfig.manifest.hls.ignoreManifestProgramDateTime = true;
  }
  player.configure(playerConfig);

  player.addEventListener('error', (event) => {
    if (isStalePlayerEvent(gen, loadToken)) return;
    handlePlayerError(event.detail);
  });

  player.addEventListener('buffering', (event) => {
    if (isStalePlayerEvent(gen, loadToken)) return;
    isBuffering = event.buffering;
    if (initialLoadPending) return;
    showLoading(event.buffering);
    if (bufferingCallback) bufferingCallback(event.buffering);
  });

  player.addEventListener('variantchanged', (event) => {
    if (isStalePlayerEvent(gen, loadToken)) return;
    const newTrack = event.detail && event.detail.newTrack;
    if (trackCallback && newTrack) {
      trackCallback({ height: newTrack.height, bandwidth: newTrack.bandwidth });
    }
  });

  // ABR switches fire 'adaptation', not 'variantchanged' — keep the active
  // track callback current so the sidebar/menu always reflects live quality.
  player.addEventListener('adaptation', () => {
    if (isStalePlayerEvent(gen, loadToken)) return;
    lastAdaptationAt = Date.now();
    const active = getActiveTrack();
    if (trackCallback && active) {
      trackCallback({ height: active.height, bandwidth: active.bandwidth });
    }
  });

  videoEl.removeEventListener('progress', notifyBufferingProgress);
  videoEl.removeEventListener('timeupdate', notifyBufferingProgress);
  videoEl.removeEventListener('play', onPlayEvent);
  videoEl.removeEventListener('pause', onPauseEvent);
  videoEl.removeEventListener('error', onVideoError);
  videoEl.removeEventListener('stalled', onVideoStalled);
  videoEl.removeEventListener('waiting', onVideoWaiting);
  videoEl.addEventListener('progress', notifyBufferingProgress);
  videoEl.addEventListener('timeupdate', notifyBufferingProgress);
  videoEl.addEventListener('play', onPlayEvent);
  videoEl.addEventListener('pause', onPauseEvent);
  videoEl.addEventListener('error', onVideoError);
  videoEl.addEventListener('stalled', onVideoStalled);
  videoEl.addEventListener('waiting', onVideoWaiting);

  // attach() has no internal timeout: on Tizen it can wedge forever when a
  // previous teardown is still releasing the element (typical fast-switch
  // aftermath) — the tune then sits on veil+name with no watchdog able to
  // fire, since the loading watchdog is only created after this line.
  try {
    await Promise.race([
      myPlayer.attach(videoEl),
      new Promise((_, rej) => setTimeout(() => rej(new Error('attach-timeout')), 8000)),
    ]);
  } catch (e) {
    // A newer tune (or a newer tune's attach) now owns the element — the
    // global player is not ours. Vanish quietly: the newer tune surfaces and
    // handles its own failures.
    if (player !== myPlayer) return false;
    console.error('Player attach failed:', e);
    try {
      await Promise.race([
        myPlayer.destroy(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('attach-destroy-timeout')), 2000)),
      ]);
    } catch {}
    player = null;
    return false;
  }
  return true;
}

function notifyBufferingProgress() {
  if (isBuffering && !initialLoadPending && bufferingCallback) {
    bufferingCallback(true, getBufferingPercent());
  }
}

function onPlayEvent() {
  showPlayState(false);
}

function onPauseEvent() {
  showPlayState(true);
}

let videoErrorCount = 0;
let lastVideoErrorTime = 0;
let tokenExpiredCallback = null;

function onVideoError() {
  if (!videoElement) return;
  const err = videoElement.error;
  if (!err) return;
  // #16: ignore our own teardown clearing (src='' + load() fires code 4).
  try {
    if (shouldIgnoreVideoError({ code: err.code, message: err.message, srcEmpty: !videoElement.src })) return;
  } catch {}
  const now = Date.now();
  // Debounce: ignore duplicate errors within 3s
  if (now - lastVideoErrorTime < 3000) return;
  lastVideoErrorTime = now;
  videoErrorCount++;
  const mediaErrorMessages = {
    1: 'Video playback was aborted',
    2: 'A network error occurred while loading the video',
    3: 'The video could not be decoded — unsupported codec or corrupt stream',
    4: 'Video source not supported on this device — try a different quality',
  };
  const msg = mediaErrorMessages[err.code] || 'Video error (code ' + err.code + ')';
  logEvent('ERROR', 'Video element error: ' + msg + ' (code=' + err.code + ', mediaErr=' + (err.message || '') + ')');
  if (videoErrorCount >= 2 && currentChannel) {
    // 2+ native errors in a row — this stream format is likely unsupported
    logEvent(
      'ERROR',
      'Channel appears unsupported on this device: ' + (currentChannel.name || currentChannel.url.slice(0, 60)),
    );
    showError('This channel could not play. Pick a different channel.');
    videoErrorCount = 0;
  }
}

function onVideoStalled() {
  if (!videoElement || videoElement.paused) return;
  clearTimeout(stalledTimer);
  stalledTimer = setTimeout(() => {
    if (!videoElement || videoElement.paused) return;
    const currentTime = videoElement.currentTime;
    if (videoElement.readyState < 3 && currentTime === (videoElement._lastStallTime || 0)) {
      logEvent('WARN', 'Video stalled for 10s — may not be playable on this device');
      showError('This channel is taking too long to load. Please wait or try a different channel.');
    }
    videoElement._lastStallTime = currentTime;
  }, 10000);
}

function onVideoWaiting() {
  // Clear stalled timer since waiting is normal during buffering
  clearTimeout(stalledTimer);
}

export function onBuffering(callback) {
  bufferingCallback = callback;
}

// Native AVPlay has its own media element, so the HTML video's `playing`
// event never fires. Let the UI clear its buffering/title overlays when a
// native first frame actually starts.
export function onPlayback(callback) {
  playbackCallback = callback;
}

function notifyPlayback() {
  if (!playbackCallback) return;
  try {
    playbackCallback();
  } catch {}
}

export function onTrackChange(callback) {
  trackCallback = callback;
}

export function onChannelAdvance(callback) {
  channelAdvanceCallback = callback;
}

export function onTokenExpired(callback) {
  tokenExpiredCallback = callback;
}

// Silent-retry counter for the single-narrative status line: the UI shows a
// light " • try N" suffix once retries begin, instead of retry sentences.
export function onTuneAttempt(callback) {
  tuneAttemptCallback = callback;
}

function notifyTuneAttempt() {
  try {
    if (tuneAttemptCallback) tuneAttemptCallback(tuneAttempt);
  } catch {}
}

export function getActiveTrack() {
  if (!player) return null;
  const tracks = player.getVariantTracks();
  return tracks.find((t) => t.active) || null;
}

export function getActiveHeight() {
  const t = getActiveTrack();
  return t ? t.height : null;
}

export function isEmeSupported() {
  const hasApi = typeof navigator !== 'undefined' && typeof navigator.requestMediaKeySystemAccess === 'function';
  const hasMediaKeys = typeof window !== 'undefined' && 'MediaKeys' in window;
  const ok = hasApi && hasMediaKeys;

  return ok;
}

// Native JS crash thrown from inside Shaka (no shaka.util.Error code), e.g.
// "Cannot read properties of null (reading 'next')".
function isNativeLoadCrash(error) {
  if (!error) return false;
  if (typeof error.code === 'number') return false; // shaka.util.Error
  if (error instanceof TypeError) return true;
  const msg = error.message || '';
  return /Cannot read propert/.test(msg) && /reading /.test(msg);
}

// BUG-014: Shaka reports error 4000 when it cannot guess a stream's format
// from the URL (no extension) or the server's Content-Type. Probe the first
// bytes of the stream ourselves and return the format Shaka should use.
// Returns null when the format cannot be determined.
async function probeChannelFormat(channel, vod = false) {
  if (!channel) return null;
  // Early Tizen has fetch without AbortController. Bound reads there too.
  const native = typeof AbortController === 'function' ? new AbortController() : null;
  let cancel;
  const cancelled = new Promise((resolve) => {
    cancel = resolve;
  });
  const controller = native || { abort: () => cancel(null) };
  const bounded = (request) => (native ? request : Promise.race([request, cancelled]));
  probeController = controller;
  const timer = setTimeout(() => controller.abort(), vod ? VOD_TIMEOUT : 8000);
  try {
    const authedUrl = withAuthQuery(channel.url, channel.authQuery);
    const targetUrl = channel.useProxy ? toProxied(authedUrl) : authedUrl;
    if (!targetUrl) return null;

    const headers = {};
    if (channel.userAgent) headers['User-Agent'] = channel.userAgent;
    if (channel.customHeaders) {
      for (const [k, v] of Object.entries(channel.customHeaders)) {
        const lower = k.toLowerCase();
        if (lower === 'user-agent') headers['User-Agent'] = v;
        else if (lower === 'referer') headers['Referer'] = v;
        else if (lower === 'origin') headers['Origin'] = v;
        else headers[k] = v;
      }
    }

    // Atlas resolves and caches HEAD requests. Avoid Shaka's short default
    // HEAD timeout and its unbounded GET fallback for progressive movies.
    if (vod) {
      const head = await bounded(fetch(targetUrl, { method: 'HEAD', headers, signal: controller.signal }));
      const mime = head && head.ok && vodMimeType(head.headers.get('content-type'));
      if (mime) return mime;
    }
    const resp = await bounded(fetch(targetUrl, { headers, signal: controller.signal }));
    if (!resp || !resp.ok || !resp.body || typeof resp.body.getReader !== 'function') return null;

    const reader = resp.body.getReader();
    let bytes = new Uint8Array(0);
    const MAX = 65536;
    while (bytes.length < MAX) {
      const chunk = await bounded(reader.read());
      if (!chunk) {
        reader.cancel().catch(() => {});
        return null;
      }
      const { value, done } = chunk;
      if (done) break;
      if (value) {
        const next = new Uint8Array(bytes.length + value.length);
        next.set(bytes);
        next.set(value, bytes.length);
        bytes = next;
      }
    }
    try {
      await reader.cancel();
    } catch {}
    if (bytes.length < 8) return null;

    // MP4: ftyp box at offset 4.
    const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (box === 'ftyp') return 'video/mp4';

    // Text-based manifests: HLS (#EXTM3U / #EXT-X-...) and DASH (<MPD).
    const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 8192)));
    const trimmed = head.trimStart();
    if (trimmed.startsWith('#EXTM3U') || head.includes('#EXT-X-')) {
      return 'application/vnd.apple.mpegurl'; // force Shaka's HLS parser
    }
    if (trimmed.startsWith('<MPD') || (trimmed.startsWith('<?xml') && head.includes('<MPD'))) {
      return 'application/dash+xml'; // force Shaka's DASH parser
    }

    // MPEG-TS: sync byte 0x47 repeating every 188 bytes.
    for (let start = 0; start < 4 && start + 564 < bytes.length; start++) {
      if (
        bytes[start] === 0x47 &&
        bytes[start + 188] === 0x47 &&
        bytes[start + 376] === 0x47 &&
        bytes[start + 564] === 0x47
      ) {
        return 'video/mp2t';
      }
    }
    return null;
  } catch (e) {
    logEvent('WARN', 'Format probe failed: ' + (e && e.message ? e.message : e));
    return null;
  } finally {
    clearTimeout(timer);
    controller.abort();
    if (probeController === controller) probeController = null;
  }
}

export async function loadChannel(channel) {
  if (!channel) return false;

  if (channel.drm && !isEmeSupported()) {
    // EME is secure-context-gated: localhost works, http://<lan-ip> does not.
    const insecure = typeof window !== 'undefined' && window.isSecureContext === false;
    logEvent(
      'ERROR',
      'DRM not available — EME is not supported in this browser/context' +
        (insecure ? ' (insecure context — open the player via http://localhost:5173, not a LAN IP)' : ''),
    );
    showError(
      insecure
        ? 'Protected channels need a secure page. Open via localhost instead of LAN IP.'
        : 'This channel is protected and cannot play here. Try a different channel.',
    );
    return false;
  }

  if (currentChannel === channel && channel.youtube) {
    // Same-stream retries and reloads continue at the current picture. A fresh
    // tune still uses the resume value supplied by the YouTube details page.
    const state = moviePosition();
    if (state && Number.isFinite(state.time) && state.time > 0) {
      channel.resume = state.time;
      channel.resumeApplied = false;
    }
  }

  const myToken = ++loadToken;
  const prevUrl = currentChannel ? currentChannel.url : null;
  currentChannel = channel;
  channel.useProxy = isProxyEnabledFor(channel.url);
  useAvplay = false;
  avplay.stop();
  // Hard cut: silence the old picture instantly — the async destroy below
  // can take seconds, and its frames must not linger behind the new tune.
  try {
    if (videoElement && !videoElement.paused) videoElement.pause();
  } catch {}
  // A previous tune's format probe must not outlive the switch.
  try {
    if (probeController) probeController.abort();
  } catch {}
  probeController = null;
  stopBlackWatchdog();

  clearTimeout(reconnectTimer);
  clearInterval(loadingTimeout);
  loadingTimeout = null;
  reconnectPending = false;
  stopStallWatchdog();
  hideError();
  showLoading(true);
  advancePending = false;
  userPaused = false;
  // 401/403 retry budget survives same-URL reloads (mid-playback token
  // refresh calls loadChannel directly) — reset only on channel switch or
  // explicit reload, so the "advance after 3 failed retries" branch below
  // is reachable. Unconditional reset here made that branch dead code.
  // #16: the same applies to every per-tune counter — a dead channel's
  // errors/retries must not poison the next tune.
  if (tuneCountersReset(prevUrl, channel.url)) {
    lastResortAttempts = 0;
    reconnectAttempts = 0;
    consecutiveErrors = 0;
    videoErrorCount = 0;
    lastVideoErrorTime = 0;
    hardReloads = 0;
    tuneAttempt = 1;
  } else {
    // Same-URL re-entry is always a silent retry of the current tune —
    // count it for the status line suffix.
    tuneAttempt++;
  }
  notifyTuneAttempt();

  let url = withAuthQuery(channel.url, channel.authQuery);
  if (reconnectAttempts > 0) {
    const sep = url.indexOf('?') >= 0 ? '&' : '?';
    url += sep + '_t=' + Date.now();
  }

  // Channels already known to need native playback skip Shaka entirely.
  // #16: still destroy the previous Shaka instance first — otherwise its
  // network requests and error events stay alive behind the native playback.
  if (avplayPreferredUrls.has(channel.url) && avplay.isAvailable()) {
    await destroyPlayer(videoElement);
    if (myToken !== loadToken) return false;
    currentChannel = channel;
    return loadViaAvplay(channel, myToken);
  }

  // YouTube streams are served by the server as a proxy URL with no
  // manifest extension. When the server reported the resolved format, trust
  // it (like the web UI does) and skip the probe outright — the probe only
  // exists for VOD URLs whose format must be guessed from the URL. Otherwise
  // (Atlas movies and direct streams) probe the format first and pass the
  // detected MIME type to Shaka; otherwise auto-detection on the
  // extension-less URL fails and the stream never starts.
  const vod = isAtlasVod(channel.url) || !!channel.youtube;
  let vodMime = null;
  const serverHint = channel.youtube ? youtubeFormatMime(channel.youtubeFormat) : null;
  if (vod) {
    await destroyPlayer(videoElement);
    if (myToken !== loadToken) return false;
    currentChannel = channel;
    vodMime = serverHint || (await probeChannelFormat(channel, true));
    if (myToken !== loadToken) return false;
  }

  // Direct-media URLs (raw .ts/.mp4/…, never HLS/DASH manifests) go native
  // first on Tizen: Shaka has no top-level parser for them, so a Shaka-first
  // attempt just hangs until the watchdog kills it. DRM stays on Shaka (CDM).
  // On native failure (recorded, never retried) the Shaka path below runs as
  // a second chance. Desktop has no native stack — unchanged behavior.
  const vodHint = vodMime || serverHint;
  const directMedia = channel.radio || (vod ? vodHint && vodHint.startsWith('video/') : detectMimeType(url));
  if (!channel.drm && avplay.isAvailable() && !avplayFailedUrls.has(channel.url) && directMedia) {
    if (!vod) await destroyPlayer(videoElement);
    if (myToken !== loadToken) return false;
    currentChannel = channel;
    const okNative = await loadViaAvplay(channel, myToken);
    if (myToken !== loadToken) return false;
    if (okNative) {
      avplayPreferredUrls.add(channel.url);
      return true;
    }
    avplay.stop();
  }

  try {
    // Always destroy and recreate the player on every channel switch.
    // On Tizen, Shaka's unload/load can hang forever when stuck on a failed
    // network request. Destroy+recreate guarantees a clean slate.
    const el = videoElement;
    const tDestroy = Date.now();
    if (!vod) await destroyPlayer(el);
    if (myToken !== loadToken) return false;
    const tInit = Date.now();

    if (el) {
      const ok = await initPlayer(el);
      if (!ok) {
        // Attach never resolved (on Tizen it wedges on a starved media
        // element — the 8s guard trips). Before giving up, try the native
        // stack: same escape hatch the zero-frame watchdog uses for
        // decoder-stuck streams. No-op on desktop (no webapis), which keeps
        // the honest error path.
        if (myToken === loadToken && avplay.isAvailable() && !avplayFailedUrls.has(channel.url)) {
          const okNative = await loadViaAvplay(channel, myToken);
          if (myToken !== loadToken) return false;
          if (okNative) {
            avplayPreferredUrls.add(channel.url);
            return true;
          }
        }
        // Never fail silently: an unfinished attach used to wedge the tune
        // on veil+name with no recovery able to fire.
        if (myToken === loadToken) {
          showError('This channel could not start. Try another channel, or reselect to try again.');
        }
        return false;
      }
    }
    if (videoElement) videoElement.classList.remove('hidden');
    currentChannel = channel;
    if (myToken !== loadToken) return false;

    player.configure({ textDisplayer: applyCaptions(vod ? getSettings() : {}) });
    if (vod) {
      hideError();
      showLoading(true);
      player.configure({
        manifest: {
          retryParameters: { timeout: VOD_TIMEOUT, connectionTimeout: VOD_TIMEOUT },
          hls: { ignoreTextStreamFailures: true },
        },
        streaming: { ignoreTextStreamFailures: true },
      });
    }
    if (channel.youtube && vodMime === 'application/vnd.apple.mpegurl') {
      player.configure({ abr: youtubeAbrConfig(getSettings().autoQuality !== false) });
    }
    if (channel.drm) {
      // T-034: prefer the multi-key map; fall back to the legacy single pair.
      const clearKeys = channel.drm.clearKeys || (channel.drm.keyId ? { [channel.drm.keyId]: channel.drm.key } : {});
      player.configure({ drm: { clearKeys } });
    } else {
      player.configure({ drm: { clearKeys: {} } });
    }

    // Timeout: if player.load hangs for 15s, show feedback and destroy
    // the player so the pending load() promise rejects.
    // Staged UX: spinner owns the screen until load() resolves.
    // Activity-aware timeout: the old single 15s shot killed slow-but-working
    // loads (Shaka's own retry cycle alone spans ~30s). Kill only a truly
    // stalled load: no Shaka request/response activity for 15s, hard cap 60s.
    // Staged UX: spinner owns the screen until load() resolves.
    initialLoadPending = true;
    lastShakaActivity = Date.now();
    const loadStart = Date.now();
    let rejectStalledLoad;
    const stalledLoad = new Promise((_, reject) => {
      rejectStalledLoad = reject;
    });
    loadingTimeout = setInterval(() => {
      if (myToken !== loadToken) {
        clearInterval(loadingTimeout);
        loadingTimeout = null;
        return;
      }
      const idleFor = Date.now() - lastShakaActivity;
      const elapsed = Math.round((Date.now() - loadStart) / 1000);
      if (elapsed >= 10 && currentChannel) {
        showTuneElapsed(currentChannel.name, elapsed);
      }
      if (idleFor >= (vod ? VOD_TIMEOUT : 15000) || Date.now() - loadStart > 60000) {
        clearInterval(loadingTimeout);
        loadingTimeout = null;
        logEvent(
          'WARN',
          'Load stalled (idle ' +
            Math.round(idleFor / 1000) +
            's, lastREQ=' +
            lastShakaReq +
            ', lastRESP=' +
            lastShakaResp +
            ')',
        );
        showError('This channel is not responding. It may be turned off right now.');
        // #16: drop our reference once the destroy is kicked off — the
        // pending load() rejects from here and its catch recreates the
        // player if this tune is still current. Without this the next
        // switch double-destroys a dead instance (the "destroy hung" loop).
        if (player) player.destroy().catch(() => {});
        player = null;
        if (videoElement) {
          videoElement.src = '';
          videoElement.load();
        }
        // Some Tizen builds never reject load() after destroy(). Settle the
        // race explicitly so the catch path can recover or show an error.
        const error = new Error('Load timed out');
        error.code = 1003;
        error.loadStalled = true;
        if (rejectStalledLoad) rejectStalledLoad(error);
      }
    }, 5000);

    // Note: do not add a side fetch of the master here — it doubles requests
    // and feeds server rate-limit storms.
    if (myToken !== loadToken) return false;

    // Detect MIME type for direct TS/MP4 stream URLs (common in IPTV playlists).
    // Without this hint, Shaka may fail to identify the format and show a black screen.
    // A probed format (BUG-014) takes priority over URL-pattern detection.
    // Look the probe up by clean channel URL: `url` may carry a `?_t` cache
    // buster (BUG-017) while the probe is stored under the original URL.
    const mimeType = vodHint || sniffedMimeUrls.get(channel.url) || detectMimeType(url);
    const tLoad = Date.now();
    // Seek during Shaka initialization. After load() the HTML video duration
    // can still be NaN while the initial segments are being appended.
    const startTime =
      (channel.catalogItem || (channel.youtube && channel.resume > 0 && !channel.resumeApplied)) && channel.resume > 0
        ? channel.resume
        : undefined;
    let loadPromise;
    if (mimeType) {
      logEvent('INFO', 'Detected MIME type: ' + mimeType + ' for ' + url.slice(0, 80));
      loadPromise = player.load(url, startTime, mimeType);
    } else if (startTime !== undefined) {
      loadPromise = player.load(url, startTime);
    } else {
      loadPromise = player.load(url);
    }
    await Promise.race([loadPromise, stalledLoad]);
    if (myToken !== loadToken) return false;
    if (channel.youtube && startTime !== undefined) channel.resumeApplied = true;
    clearInterval(loadingTimeout);
    loadingTimeout = null;

    // Load done — first frame is up. Hand buffering state to the pill UI.
    initialLoadPending = false;
    showLoading(false);
    if (isBuffering && bufferingCallback) bufferingCallback(true, getBufferingPercent());
    reconnectAttempts = 0;
    consecutiveErrors = 0;
    lastResortAttempts = 0;
    videoErrorCount = 0;
    hardReloads = 0;
    // Autoplay miss: make sure the fresh load actually plays instead of
    // sitting paused with the channel name on screen.
    if (videoElement && videoElement.paused && !userPaused) tryResumeVideo();
    startStallWatchdog();
    if (!channel.radio) startBlackWatchdog();
    logEvent(
      'INFO',
      'Loaded: ' +
        (channel.name || channel.url.slice(0, 60)) +
        ' (destroy ' +
        (tInit - tDestroy) +
        'ms, init ' +
        (tLoad - tInit) +
        'ms, load ' +
        (Date.now() - tLoad) +
        'ms)',
    );
    return true;
  } catch (error) {
    if (myToken !== loadToken) return false;
    clearInterval(loadingTimeout);
    loadingTimeout = null;

    initialLoadPending = false;
    showLoading(false);
    videoErrorCount = 0;

    if (error && error.code === 7000) return false;
    if (
      error &&
      error.loadStalled &&
      channel.youtube &&
      !channel.drm &&
      avplay.isAvailable() &&
      !avplayFailedUrls.has(channel.url)
    ) {
      logEvent('WARN', 'Shaka load stalled — trying Samsung AVPlay');
      avplayPreferredUrls.add(channel.url);
      return loadChannel(channel);
    }
    if (canRetryAtlasFormat(error, channel)) return retryAtlasFormat(channel, error);
    if (channel.tryNextSource && error && error.code === 4000 && !sniffTriedUrls.has(channel.url)) {
      sniffTriedUrls.add(channel.url);
      const mime = await probeChannelFormat(channel);
      if (myToken !== loadToken) return false;
      if (mime) {
        sniffedMimeUrls.set(channel.url, mime);
        return loadChannel(channel);
      }
    }
    // The automatic source queue owns startup recovery, not the retry loop
    // for a single fixed URL. Never schedule both for the same failure.
    if (channel.tryNextSource && channel.tryNextSource()) return false;

    // After a timeout, the player was destroyed above. Recreate it so the
    // next channel switch works.
    if (error && (error.message === 'Load timed out' || error.name === 'DestroyedError')) {
      logEvent('WARN', 'Load abandoned — recreating player for next attempt');
      const el = videoElement;
      await destroyPlayer(el);
      if (el && myToken === loadToken) {
        await initPlayer(el);
      }
      // #16: only the still-current tune may schedule its own retry.
      if (myToken === loadToken && reconnectAttempts < 3) {
        scheduleReconnect();
      } else if (myToken === loadToken) {
        showError('Could not load this channel after several tries. It may be turned off or not available on your TV.');
        logEvent('ERROR', 'Reconnect limit reached — ' + (channel.name || channel.url.slice(0, 60)));
      }
      return false;
    }

    // Shaka could not guess the stream format from the URL (error 4000).
    // Many IPTV servers hide the channel type behind tokenized links with no
    // file extension. Probe the first bytes and retry with the right hint.
    if (error && error.code === 4000 && currentChannel && !sniffTriedUrls.has(currentChannel.url)) {
      sniffTriedUrls.add(currentChannel.url);
      const crashedChannel = currentChannel;
      const tokenAtCatch = loadToken;
      probeChannelFormat(crashedChannel).then((mime) => {
        if (tokenAtCatch !== loadToken) return; // user switched channels meanwhile
        if (!mime) {
          logEvent('WARN', 'Could not identify channel format: ' + crashedChannel.url.slice(0, 100));
          showError('This channel could not be identified. Try a different channel.');
          return;
        }
        sniffedMimeUrls.set(crashedChannel.url, mime);
        logEvent(
          'INFO',
          'Identified channel format: ' + mime + ' for ' + crashedChannel.url.slice(0, 80) + ' — retrying',
        );
        loadChannel(crashedChannel);
      });
      return false;
    }

    if (isRecoverable(error)) {
      logEvent('WARN', 'Load failed (recoverable ' + error.code + ')');
      if (reconnectAttempts < 3) {
        scheduleReconnect();
      } else if (shouldTryNative(error) && myToken === loadToken) {
        // Last resort: the native pipeline ignores CORS and survives relays
        // that defeat the browser stack (e.g. workers without ACAO headers).
        // Tried once — a native failure is recorded and never retried.
        logEvent('WARN', 'Shaka retries exhausted — trying native playback');
        const okNative = await switchToAvplay();
        if (myToken !== loadToken) return false;
        return okNative === true;
      } else {
        showError(getErrorMessage(error) + ' — channel may be turned off');
      }
      return false;
    }

    // BUG-017: tokenized servers reject loads with 403/401 when the token
    // went stale between playlist fetch and segment fetch. Every loadChannel()
    // refetches the master playlist (fresh token), so retry twice first.
    if (error && error.code === 1001 && currentChannel && reconnectAttempts < 2) {
      const status = error.data && error.data[1];
      if (status === 403 || status === 401) {
        logEvent('WARN', 'Access denied at load (' + status + ') — retrying with fresh token');
        scheduleReconnect();
        return false;
      }
    }

    if (isNativeLoadCrash(error) && currentChannel && !pdtFallbackUrls.has(currentChannel.url)) {
      // Retry once with HLS program-date-time sync disabled (BUG-013): some
      // HLS streams crash inside Shaka's PDT handling, which v1.7.0 enabled.
      pdtFallbackUrls.add(currentChannel.url);
      const crashedChannel = currentChannel;
      const tokenAtCatch = loadToken;
      logEvent(
        'WARN',
        'Native crash loading channel — retrying without PDT sync: ' +
          (crashedChannel.name || crashedChannel.url.slice(0, 80)),
      );
      setTimeout(() => {
        if (tokenAtCatch === loadToken) loadChannel(crashedChannel);
      }, 1200);
      return false;
    }

    if (isNativeLoadCrash(error)) {
      logEvent(
        'ERROR',
        'Channel failed to load (native crash): ' +
          (currentChannel ? currentChannel.name + ' | ' + currentChannel.url.slice(0, 100) : '?') +
          ' — ' +
          (error.message || ''),
      );
      if (typeof console !== 'undefined') console.error('Channel load crashed inside Shaka:', error, error.stack);
      showError(
        'This channel could not start — it uses a stream format this player could not handle. Try another channel.',
      );
      return false;
    }

    logEvent('ERROR', 'Failed to load — ' + getErrorMessage(error));
    showError(getErrorMessage(error));
    return false;
  }
}

async function destroyPlayer(keepElement) {
  stopStallWatchdog();
  stopBlackWatchdog();
  useAvplay = false;
  clearTimeout(reconnectTimer);
  clearInterval(loadingTimeout);
  loadingTimeout = null;
  clearTimeout(stalledTimer);
  reconnectPending = false;
  if (player) {
    const t0 = Date.now();
    try {
      // Two-phase teardown: unload first (stops streaming, detaches MSE,
      // closes CDM sessions while the engine is still coherent), then
      // destroy the shell. A straight destroy() hangs on Tizen when network
      // or EME work is mid-flight — leaked ClearKey sessions then fail later
      // DRM tunes intermittently ("sometimes plays, sometimes not").
      await Promise.race([
        player.unload(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('unload-timeout')), 2000)),
      ]);
    } catch {
      logEvent('WARN', 'Player unload hung — forcing destroy');
    }
    try {
      // destroy() hanging forever == eternal spinner, so force on after 5s.
      await Promise.race([
        player.destroy(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('destroy-timeout')), 5000)),
      ]);
      logEvent('INFO', 'Player destroy took ' + (Date.now() - t0) + 'ms');
    } catch {
      logEvent('WARN', 'Player destroy hung (' + (Date.now() - t0) + 'ms) — continuing anyway');
    }
    player = null;
  }
  if (videoElement) {
    if (videoElement.removeAttribute) videoElement.removeAttribute('src');
    videoElement.load();
  }
  currentChannel = null;
  isBuffering = false;
  if (!keepElement) {
    videoElement = null;
  }
}

function isTransientBlip(error) {
  if (!error || typeof error.code !== 'number') return false;
  if (error.code === 1002 || error.code === 1003) return true;
  if (error.code === 1001) {
    const status = error.data && error.data[1];
    if (!status) return true;
    return status >= 500 || status === 429 || status === 408;
  }
  return false;
}

function isRenderingFrames() {
  try {
    return (
      !!videoElement &&
      !videoElement.paused &&
      !videoElement.ended &&
      videoElement.readyState >= 3 &&
      videoElement.currentTime > 0
    );
  } catch {
    return false;
  }
}

// Same-URL grace reload for 401/403: backs off instead of hammering, and
// is generation-guarded — a newer tune must not be clobbered by a stale
// timer, which previously caused duplicate reloads and bogus "retry 0/3"
// logs after a successful recovery.
function scheduleForbiddenReload(status, attempt) {
  reconnectAttempts = Math.max(reconnectAttempts, 1);
  const tokenAtSchedule = loadToken;
  const channelAtSchedule = currentChannel;
  setTimeout(() => {
    if (tokenAtSchedule !== loadToken) return;
    logEvent('INFO', status + ' retry ' + attempt + '/3 — reloading channel');
    if (channelAtSchedule) loadChannel(channelAtSchedule);
  }, forbiddenRetryDelay(attempt));
}

function handlePlayerError(error) {
  if (!error) return;

  // Ignore interruptions from switching channels
  if (error.code === 7000) return;

  try {
    const sinceAdapt = lastAdaptationAt ? Math.round((Date.now() - lastAdaptationAt) / 1000) + 's' : 'n/a';
    logEvent(
      'ERROR',
      'Shaka error code=' + error.code + ' height=' + (getActiveHeight() || '?') + ' sinceAdapt=' + sinceAdapt,
    );
  } catch {}

  console.error('Shaka error:', error);

  // Suppress errors while auto-advance is pending
  if (advancePending) return;

  // The load rejection owns startup recovery. Don't launch a second native
  // tune if Shaka also emits the same error as an event.
  if (canRetryAtlasFormat(error, currentChannel)) {
    if (!initialLoadPending) retryAtlasFormat(currentChannel, error);
    return;
  }

  // Transient upstream blip (5xx/429/408, HTTP_ERROR, TIMEOUT) while frames
  // are actually rendering: Shaka retries the failed update internally, so
  // tearing down the player here turns every hiccup into a visible restart
  // loop. Reset the slate and let playback continue; a genuine outage stalls
  // the video and the stall watchdog handles that path.
  if (isTransientBlip(error) && isRenderingFrames()) {
    consecutiveErrors = 0;
    return;
  }

  if (
    !initialLoadPending &&
    currentChannel &&
    currentChannel.tryNextSource &&
    !isRenderingFrames() &&
    currentChannel.tryNextSource()
  )
    return;
  consecutiveErrors++;

  // Native crash inside Shaka during playback — retry once with HLS PDT sync
  // disabled (BUG-013), unless we are still inside load() (its catch handles
  // that path).
  if (isNativeLoadCrash(error) && !loadingTimeout) {
    if (currentChannel && !pdtFallbackUrls.has(currentChannel.url)) {
      pdtFallbackUrls.add(currentChannel.url);
      logEvent(
        'WARN',
        'Native crash during playback — reloading without PDT sync: ' +
          (currentChannel.name || currentChannel.url.slice(0, 80)),
      );
      loadChannel(currentChannel);
      return;
    }
    logEvent(
      'ERROR',
      'Playback crashed (native): ' +
        (currentChannel ? currentChannel.name + ' | ' + currentChannel.url.slice(0, 100) : '?') +
        ' — ' +
        (error.message || ''),
    );
    if (typeof console !== 'undefined') console.error('Shaka runtime crash:', error, error.stack);
    showError(
      'This channel stopped unexpectedly — it uses a stream format this player could not handle. Try another channel.',
    );
    return;
  }

  // 401/403 (BAD_HTTP_STATUS, code 1001, status in data[1]) on a segment:
  // same-URL reloads only win inside the server grace window (the token is
  // frozen into the channel object), so two fast grace reloads with backoff,
  // then ONE playlist refetch for a fresh link (see onTokenExpired), then
  // the terminal advance below. BUG-021 follow-up: tokenized servers also
  // answer 401 mid-playback when the token dies — same recovery, not a
  // terminal login error.
  if (error.code === 1001 && currentChannel) {
    const status = error.data && error.data[1];
    if (status === 403 || status === 401) {
      lastResortAttempts++;
      const policy = tokenRecoveryDecision(lastResortAttempts);
      if (policy === 'reload') {
        logEvent('WARN', status + ' on segment — retry ' + lastResortAttempts + '/3');
        scheduleForbiddenReload(status, lastResortAttempts);
        return;
      }
      if (policy === 'refresh') {
        logEvent('WARN', status + ' persists after reloads — refetching playlist for a fresh link');
        if (tokenExpiredCallback) {
          tokenExpiredCallback(currentChannel);
        } else {
          scheduleForbiddenReload(status, lastResortAttempts);
        }
        return;
      }
      // 'advance': falls through to the terminal handling below.
    }
  }

  if (isRecoverable(error)) {
    // After 3 consecutive errors, force a hard reload (cache-bust + fresh edge).
    // Budgeted per tune: without a cap this loops destroy/create forever and
    // the TV eventually kills the app on endless buffering.
    if (consecutiveErrors >= 3) {
      consecutiveErrors = 0;
      hardReloads++;
      if (hardReloadDecision(hardReloads) === 'giveup') {
        giveUpTune();
        return;
      }
      loadChannel(currentChannel);
      return;
    }
    scheduleReconnect();
    return;
  }

  // Live segment 404 after a successful load: master/variant/init all loaded,
  // so the link itself is good — this segment fell off the live edge or its
  // per-request token died. Reload for a fresh edge instead of condemning
  // the link. Budgeted per URL (see segment404* above): persistent 404s still
  // end on the terminal error below. An initial-load 404 (initialLoadPending)
  // means the link itself is dead.
  if (error.code === 1001 && currentChannel && !initialLoadPending && error.data && error.data[1] === 404) {
    const decision = segment404Decision(
      segment404Url ? { url: segment404Url, attempts: segment404Attempts, lastAt: segment404LastAt } : null,
      currentChannel.url,
      Date.now(),
    );
    segment404Url = decision.state.url;
    segment404Attempts = decision.state.attempts;
    segment404LastAt = decision.state.lastAt;
    if (decision.retry) {
      logEvent(
        'WARN',
        'Live segment 404 — reload ' +
          segment404Attempts +
          '/3 for a fresh edge: ' +
          (currentChannel.name || currentChannel.url.slice(0, 80)),
      );
      loadChannel(currentChannel);
      return;
    }
  }

  logEvent(
    'ERROR',
    'Unrecoverable error ' +
      error.code +
      ' (' +
      (currentChannel && currentChannel.name ? currentChannel.name : 'unknown') +
      ') — ' +
      getErrorMessage(error),
  );
  showError(getErrorMessage(error));

  // Auto-advance to next channel after 3 failed 401/403 retries
  if (error.code === 1001 && channelAdvanceCallback) {
    const status = error.data && error.data[1];
    if ((status === 403 || status === 401) && lastResortDecision(lastResortAttempts) === 'advance') {
      advancePending = true;
      logEvent('INFO', '3 retries exhausted — advancing to next channel');
      showError('This channel link has expired. Moving to the next channel...');
      const advanceToken = loadToken;
      setTimeout(() => {
        // #16: never yank the user away from a channel they picked meanwhile.
        if (advanceToken !== loadToken) return;
        advancePending = false;
        logEvent('INFO', 'Advancing channel');
        channelAdvanceCallback();
      }, 4000);
    }
  }
}

// 4032 means the browser has no usable variant, not necessarily that the
// Samsung hardware decoder cannot play it. YouTube decoder and MediaSource
// quota errors (3016/3017) are also client-side rejections worth one native
// attempt. Keep the exact source and token, and never retry a URL that already
// failed natively.
function canRetryAtlasFormat(error, channel) {
  if (
    !error ||
    !channel ||
    channel.drm ||
    !avplay.isAvailable() ||
    avplayFailedUrls.has(channel.url) ||
    avplayPreferredUrls.has(channel.url)
  ) {
    return false;
  }
  if (error.code === 4032) {
    return !!(channel.catalogItem || channel.youtube || atlasStream(channel.url));
  }
  return !!(channel.youtube && (error.code === 3016 || error.code === 3017));
}

function retryAtlasFormat(channel, error) {
  const code = error && error.code ? ' (' + error.code + ')' : '';
  logEvent('WARN', 'Browser rejected stream format' + code + ' — trying Samsung AVPlay');
  avplayPreferredUrls.add(channel.url);
  // Re-enter the normal native path to invalidate stale Shaka events and
  // cancel scheduled retries before tearing the browser player down.
  return loadChannel(channel);
}

// Native last resort for loads the browser stack cannot complete: CORS-blocked
// relays (HTTP_ERROR 1002 with no usable response), timeouts, and status-less
// failures. A server that explicitly answered (e.g. 404) is excluded — native
// would get the same answer. Tried once per URL: desktop has no native stack,
// and native failures are recorded in avplayFailedUrls by loadViaAvplay.
function shouldTryNative(error) {
  if (!error || !currentChannel) return false;
  if (!avplay.isAvailable()) return false;
  if (avplayFailedUrls.has(currentChannel.url)) return false;
  if (error.code === 1002 || error.code === 1003) return true;
  if (error.code === 1001 && !(error.data && error.data[1])) return true;
  return false;
}

function isRecoverable(error) {
  if (!error) return false;
  // Shaka error codes below match shaka-player 5.x (see lib/util/error.js):
  //   1000 UNSUPPORTED_SCHEME (never transient)
  //   1001 BAD_HTTP_STATUS   (status is error.data[1])
  //   1002 HTTP_ERROR        (request failed for a non-server reason)
  //   1003 TIMEOUT           (no response at all)
  if (error.code === 1000) return false;
  // BAD_HTTP_STATUS — retry server failures and "no status", not client errors
  if (error.code === 1001) {
    const status = error.data && error.data[1];
    if (!status) return true;
    return status >= 500 || status === 429 || status === 408;
  }
  // HTTP_ERROR / TIMEOUT — always transient, retry
  if (error.code === 1002 || error.code === 1003) return true;
  // MediaSource operation errors — recover by reloading (destroys corrupted MediaSource)
  if (error.code === 3014 || error.code === 3015 || error.code === 3016) return true;
  // BUG-017: live/tokenized servers (e.g. kliv) serve stale segments that fail
  // to transmux (3018), and Shaka then disables the only variant which
  // surfaces as 4032 CONTENT_UNSUPPORTED_BY_BROWSER. A fresh load refetches
  // the master playlist (new token) and clears the disabled state.
  if (error.code === 3018 || error.code === 4032) return true;
  return false;
}

function scheduleReconnect() {
  if (reconnectPending || !currentChannel) return;
  reconnectPending = true;
  reconnectAttempts++;
  const tokenAtSchedule = loadToken;
  const channelAtSchedule = currentChannel;
  logEvent('WARN', 'Reconnecting (attempt ' + reconnectAttempts + ')');
  // Live recovery: fast initial retry, cap at 10s
  const delay = Math.min(1000 * reconnectAttempts, 10000);

  reconnectTimer = setTimeout(() => {
    reconnectPending = false;
    // #16: a dead channel's pending retry must not clobber the next tune —
    // only fire when nothing switched channels meanwhile.
    if (tokenAtSchedule !== loadToken) return;
    if (currentChannel && currentChannel === channelAtSchedule) {
      loadChannel(currentChannel);
    }
  }, delay);
}

// Liveness proof while a load hangs: the tune veil keeps counting seconds
// so a slow connect never looks frozen on a bare logo.
function showTuneElapsed(name, seconds) {
  const veil = document.getElementById('loading');
  const nameEl = document.getElementById('loading-name');
  if (veil && nameEl && !veil.classList.contains('hidden')) {
    nameEl.textContent = (name || 'Loading') + ' • ' + seconds + 's';
  }
}

function startStallWatchdog() {
  stopStallWatchdog();
  lastStallTime = videoElement ? videoElement.currentTime : 0;
  lastStallCheck = Date.now();
  stallDeferrals = 0;
  stallWatchdogTimer = setInterval(() => {
    if (!videoElement || videoElement.ended) return;
    if (
      shouldResumePlayback({
        paused: videoElement.paused,
        ended: videoElement.ended,
        userPaused,
      })
    ) {
      // Late stale teardown (or autoplay miss) paused the video behind our
      // back — resume it. A rejected play() must not return here forever:
      // the frozen clock below is unreachable while paused, so give a
      // YouTube source one bounded native-recovery attempt.
      tryResumeVideo();
      if (currentChannel && currentChannel.youtube && !currentChannel.drm && Date.now() - lastStallCheck > 15000) {
        if (avplay.isAvailable() && !avplayFailedUrls.has(currentChannel.url)) {
          logEvent('WARN', 'YouTube playback did not start — trying Samsung AVPlay');
          onBlackScreen();
        } else {
          stopStallWatchdog();
          stopBlackWatchdog();
          logEvent('ERROR', 'YouTube playback did not start and native fallback is unavailable');
          showError('This YouTube video could not start on your TV. Try another video.');
        }
      }
      return;
    }
    if (videoElement.paused) return; // user's own pause — leave alone
    const now = videoElement.currentTime;
    if (now === lastStallTime && Date.now() - lastStallCheck > 15000) {
      // Slow, not stuck: Shaka fetched recently (segments flowing, decoder
      // waiting, or its own retry cycle running) — re-baseline and keep
      // waiting instead of trampling a recovery already in flight. Bounded:
      // a chatty-but-starved stream still escalates after ~60s frozen.
      if (isNetworkActive(lastShakaActivity, Date.now())) {
        stallDeferrals++;
        if (!stallPatienceExceeded(stallDeferrals)) {
          lastStallTime = now;
          lastStallCheck = Date.now();
          return;
        }
        logEvent('WARN', 'Stall persists with live network — restarting anyway');
      }
      if (
        currentChannel &&
        currentChannel.youtube &&
        !currentChannel.drm &&
        avplay.isAvailable() &&
        !avplayFailedUrls.has(currentChannel.url)
      ) {
        // A frozen YouTube frame is not a Shaka reconnect problem. Use the
        // same bounded native recovery as a load that never starts.
        logEvent('WARN', 'YouTube playback stalled — trying Samsung AVPlay');
        onBlackScreen();
        return;
      }
      consecutiveErrors++;
      logEvent('WARN', 'Stall detected (no progress for 15s)');
      if (currentChannel && currentChannel.tryNextSource && currentChannel.tryNextSource()) return;
      if (consecutiveErrors >= 3) {
        consecutiveErrors = 0;
        hardReloads++;
        // Budgeted per tune — see handlePlayerError above. A channel that
        // never produces frames must end on a message, not on an app kill.
        if (hardReloadDecision(hardReloads) === 'giveup') {
          giveUpTune();
          return;
        }
        logEvent('INFO', '3 stalls — hard reloading channel');
        loadChannel(currentChannel);
      } else {
        scheduleReconnect();
      }
      return;
    }
    if (now !== lastStallTime) {
      lastStallTime = now;
      lastStallCheck = Date.now();
      stallDeferrals = 0;
    }
  }, 2000);
}

function stopStallWatchdog() {
  if (stallWatchdogTimer) {
    clearInterval(stallWatchdogTimer);
    stallWatchdogTimer = null;
  }
}

// play() as a statement: tolerates old engines where play() returns
// undefined. Rejections are logged (a failing resume means the src was
// wiped — the frozen clock below then escalates to a reload).
function tryResumeVideo() {
  try {
    if (!videoElement) return;
    const pending = videoElement.play();
    if (pending && typeof pending.catch === 'function') {
      pending.catch((e) => {
        logEvent('WARN', 'Resume attempt failed: ' + (e && e.name ? e.name : e));
      });
    }
  } catch (e) {
    logEvent('WARN', 'Resume attempt threw: ' + (e && e.message ? e.message : e));
  }
}

// Terminal give-up for a tune that never produces frames: tear everything
// down and say so — then STOP. No timers, no reloads. Retrying forever is
// what wedged the app on endless buffering until the TV killed it. The user
// can still tune away (keys work again) or hit reload for a fresh budget.
function giveUpTune() {
  stopStallWatchdog();
  stopBlackWatchdog();
  clearTimeout(reconnectTimer);
  reconnectPending = false;
  consecutiveErrors = 0;
  initialLoadPending = false;
  if (bufferingCallback) bufferingCallback(false);
  const el = videoElement;
  const label = currentChannel ? currentChannel.name || currentChannel.url.slice(0, 60) : '?';
  destroyPlayer(el).catch(() => {});
  logEvent('ERROR', 'Giving up tune after 3 hard reloads — ' + label);
  showError('This channel stopped responding. Try another channel, or reload to try again.');
}

// BUG-020: zero presented frames while data is present means the browser
// decoder rejected the stream (interlaced MBAFF, …). Migrate to native.
// Ground truth is requestVideoFrameCallback (presented frames); the decoded-
// frame counter is only a fallback (a stuck decoder can still count frames).
function startBlackWatchdog() {
  stopBlackWatchdog();
  const tokenAtStart = loadToken;
  blackWatchTimer = setTimeout(() => {
    blackWatchTimer = null;
    if (tokenAtStart !== loadToken || useAvplay || !currentChannel) return;
    if (avplayFailedUrls.has(currentChannel.url)) return;
    if (!videoElement || videoElement.paused) return;
    if (videoElement.readyState < 2) return;
    if (typeof videoElement.requestVideoFrameCallback === 'function') {
      let painted = false;
      try {
        videoElement.requestVideoFrameCallback(() => {
          painted = true;
        });
      } catch {
        return;
      }
      setTimeout(() => {
        if (tokenAtStart !== loadToken || useAvplay || !currentChannel) return;
        if (videoElement && videoElement.paused) return;
        if (!painted) onBlackScreen();
      }, 3000);
      return;
    }
    let total = -1;
    try {
      const q = videoElement.getVideoPlaybackQuality();
      if (q) total = q.totalVideoFrames || 0;
    } catch {
      return;
    }
    if (total >= 0 && total < 5) onBlackScreen();
  }, 9000);
}

function onBlackScreen() {
  if (!currentChannel || avplayFailedUrls.has(currentChannel.url)) return;
  if (!avplay.isAvailable()) {
    if (currentChannel.tryNextSource && currentChannel.tryNextSource()) return;
    logEvent('ERROR', 'Undecodable stream, no native fallback: ' + currentChannel.url.slice(0, 100));
    showError('This channel uses a format the TV browser cannot display. Try a native player app for this channel.');
    return;
  }
  avplayPreferredUrls.add(currentChannel.url);
  switchToAvplay();
}

function stopBlackWatchdog() {
  if (blackWatchTimer) {
    clearTimeout(blackWatchTimer);
    blackWatchTimer = null;
  }
}

function avplayStreamUrl(channel) {
  return withAuthQuery(channel.url, channel.authQuery);
}

async function loadViaAvplay(channel, myToken) {
  showLoading(true);
  hideError();
  if (videoElement) videoElement.classList.add('hidden');
  avplay.onBuffering((buffering, percent) => {
    if (myToken !== loadToken) return;
    showLoading(false);
    if (typeof percent === 'number') avplayBufferPercent = percent;
    if (bufferingCallback) bufferingCallback(buffering, percent);
  });
  avplay.onError((type) => {
    if (myToken !== loadToken) return;
    avplayFailedUrls.add(channel.url);
    avplayPreferredUrls.delete(channel.url);
    if (channel.tryNextSource && channel.tryNextSource()) return;
    logEvent('ERROR', 'Native playback failed (' + type + '): ' + (channel.name || channel.url.slice(0, 60)));
    showError('This channel could not play on your TV. Try another channel.');
  });
  let referer = null;
  if (channel.customHeaders) {
    for (const [k, v] of Object.entries(channel.customHeaders)) {
      if (k.toLowerCase() === 'referer') referer = v;
    }
  }
  const ok = await avplay.play(avplayStreamUrl(channel), {
    userAgent: channel.userAgent || null,
    referer,
    timeoutMs: isAtlasVod(channel.url) || channel.youtube ? VOD_TIMEOUT : undefined,
    onEnded: () => {
      if (myToken === loadToken && channel.onEnded) channel.onEnded();
    },
  });
  if (myToken !== loadToken) return false;
  showLoading(false);
  if (!ok) {
    avplayFailedUrls.add(channel.url);
    avplayPreferredUrls.delete(channel.url);
    if (channel.tryNextSource && channel.tryNextSource()) return false;
    showError('This channel could not play on your TV. Try another channel.');
    return false;
  }
  avplayPaused = false;
  useAvplay = true;
  if (channel.youtube && channel.resume > 0 && !channel.resumeApplied) {
    // AVPlay has started its first frame here; seek in the PLAYING state.
    // Mark it applied so a reload does not jump back to the original resume.
    if (avplay.seek(channel.resume, () => {})) channel.resumeApplied = true;
  }
  if (bufferingCallback) bufferingCallback(false);
  notifyPlayback();
  hideError();
  reconnectAttempts = 0;
  consecutiveErrors = 0;
  lastResortAttempts = 0;
  hardReloads = 0;
  logEvent('INFO', 'Playing natively: ' + (channel.name || channel.url.slice(0, 60)));
  return true;
}

async function switchToAvplay() {
  const channel = currentChannel;
  const tokenAtSwitch = loadToken;
  if (!channel || !avplay.isAvailable()) return false;
  if (channel.youtube) {
    // A Shaka fallback must continue at the current picture, not at the
    // original resume point (or at zero after a successful resumed load).
    const state = moviePosition();
    if (state && Number.isFinite(state.time)) {
      if (state.time > 0) channel.resume = state.time;
      channel.resumeApplied = false;
    }
  }
  stopBlackWatchdog();
  stopStallWatchdog();
  logEvent('WARN', 'No frames rendered — switching to native playback: ' + (channel.name || channel.url.slice(0, 80)));
  if (player) {
    try {
      // Tizen can leave destroy() pending when Shaka is stuck on a request.
      // Bound this teardown too, otherwise the native recovery never starts.
      await Promise.race([
        player.destroy(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('destroy-timeout')), 5000)),
      ]);
    } catch {}
    player = null;
  }
  if (tokenAtSwitch !== loadToken) return false;
  return loadViaAvplay(channel, tokenAtSwitch);
}

// Force-reload the current channel (e.g. from R key or remote)
export function setAutoQuality(enabled) {
  if (useAvplay) return;
  if (!player) return;
  player.configure({ abr: { enabled } });
}

export function reloadChannel() {
  if (useAvplay && currentChannel) {
    const ch = currentChannel;
    consecutiveErrors = 0;
    advancePending = false;
    lastResortAttempts = 0;
    hardReloads = 0;
    tuneAttempt = 0; // loadChannel++ makes this a fresh first try
    loadChannel(ch);
    return;
  }
  if (!currentChannel) return;
  consecutiveErrors = 0;
  advancePending = false;
  lastResortAttempts = 0;
  hardReloads = 0;
  tuneAttempt = 0; // loadChannel++ makes this a fresh first try
  clearTimeout(reconnectTimer);
  reconnectPending = false;
  loadChannel(currentChannel);
}

export function stop() {
  ++loadToken;
  if (probeController) probeController.abort();
  avplay.stop();
  userPaused = false;
  if (videoElement) videoElement.classList.remove('hidden');
  showPlayState(false);
  destroyPlayer(videoElement).catch(() => {});
  showLoading(false);
  hideError();
}

let avplayPaused = false;
let avplayBufferPercent = 0;

export function togglePlay(action = 'playpause') {
  if (!useAvplay && !videoElement) return;
  const paused = useAvplay ? avplayPaused : videoElement.paused;
  if ((action === 'play' && !paused) || (action === 'pause' && paused)) return;
  if (useAvplay) {
    avplayPaused = !paused;
    if (paused) avplay.resume();
    else avplay.pause();
  } else {
    userPaused = !paused;
    if (paused) tryResumeVideo();
    else videoElement.pause();
  }
}

export function moviePosition() {
  if (useAvplay) {
    const state = avplay.position();
    return state && { ...state, paused: avplayPaused };
  }
  if (!videoElement) return null;
  return { time: videoElement.currentTime, duration: videoElement.duration, paused: videoElement.paused };
}

export function seekMovie(delta, onFailure) {
  const state = moviePosition();
  if (!state || !Number.isFinite(state.duration) || state.duration <= 0 || !Number.isFinite(state.time)) return false;
  const target = Math.max(0, Math.min(state.duration - 1, state.time + delta));
  if (useAvplay) return avplay.seek(target, onFailure);
  try {
    videoElement.currentTime = target;
    return true;
  } catch {
    return false;
  }
}

export function isNativeAvailable() {
  return avplay.isAvailable();
}

export function getPlayer() {
  return player;
}

export function getBufferingPercent() {
  if (useAvplay) return avplayBufferPercent;
  if (!videoElement) return 0;
  const buffered = videoElement.buffered;
  let end = 0;
  for (let i = 0; i < buffered.length; i++) {
    if (buffered.start(i) <= videoElement.currentTime && videoElement.currentTime <= buffered.end(i)) {
      end = buffered.end(i);
    }
  }
  const ahead = Math.max(0, end - videoElement.currentTime);
  return Math.min(100, Math.round((ahead / 20) * 100));
}

export function getResolutions() {
  if (useAvplay || !player) return [];
  const tracks = player.getVariantTracks();
  const heights = [...new Set(tracks.map((t) => t.height))].filter(Boolean).sort((a, b) => a - b);
  return heights;
}

export function selectResolution(height) {
  if (useAvplay || !player) return false;

  if (height == null) {
    player.configure({ abr: { enabled: true } });
    return true;
  }

  const tracks = player.getVariantTracks().filter((t) => t.height === height);
  if (!tracks.length) return false;
  player.configure({ abr: { enabled: false } });
  player.selectVariantTrack(tracks[0], true);
  return true;
}

// Multi-audio channels (languages, commentary, …): Shaka exposes the
// audio adaptations compatible with the current video track. Selecting one
// keeps video ABR running — only the audio switches.
export function getSubtitleTracks() {
  if (useAvplay) return avplay.tracks('TEXT');
  try {
    return player ? player.getTextTracks() : [];
  } catch {
    return [];
  }
}

export function selectSubtitle(id) {
  if (useAvplay) return avplay.selectTrack('TEXT', id);
  try {
    const track = id === null ? null : getSubtitleTracks().find((t) => t.id === id);
    if (track === undefined) return false;
    player.selectTextTrack(track);
    return true;
  } catch {
    return false;
  }
}

export function getAudioTracks() {
  if (useAvplay) return avplay.tracks('AUDIO');
  if (!player) return [];
  try {
    return player.getAudioTracks().map((t) => ({
      id: t.id,
      language: t.language || '',
      label: t.label || '',
      active: !!t.active,
    }));
  } catch {
    return [];
  }
}

export function getActiveAudioId() {
  const active = getAudioTracks().find((t) => t.active);
  return active ? active.id : null;
}

export function selectAudioTrackById(id) {
  if (useAvplay) return avplay.selectTrack('AUDIO', id);
  if (!player || id == null) return;
  try {
    const track = player.getAudioTracks().find((t) => t.id === id);
    if (track) player.selectAudioTrack(track);
  } catch (e) {
    console.warn('Audio select failed:', e);
  }
}

export function getVideoElement() {
  return videoElement;
}

// Loading veil (spinner + channel name, centered): showLoading(false) drops
// only the spinner — the name stays put through the buffering phase until
// the first frame (hideLoading) or an error clears the stage.
function showLoading(show) {
  const el = document.getElementById('loading');
  if (el) el.classList.toggle('hidden', !show);
  const spinner = el ? el.querySelector('.spinner') : null;
  if (spinner) spinner.classList.toggle('hidden', !show);
}

function hideLoading() {
  const el = document.getElementById('loading');
  if (el) el.classList.add('hidden');
}

function showPlayState(paused) {
  const el = document.getElementById('play-state');
  if (el) {
    el.classList.toggle('hidden', !paused);
  }
}

function showError(message) {
  hideLoading();
  const el = document.getElementById('error');
  if (el) {
    el.textContent = message;
    el.classList.remove('hidden');
  }
}

function hideError() {
  const el = document.getElementById('error');
  if (el) {
    el.classList.add('hidden');
  }
}

function getErrorMessage(error) {
  if (!error) return 'Something went wrong. Please try another channel.';

  const code = error.code;

  // Simple, non-technical messages users can understand and report back
  const messages = {
    1000: 'This channel link uses a type your TV cannot open.',
    1001: 'The channel server rejected the request. It may be blocking this app right now.',
    1002: 'Could not connect to the channel stream. The server may be down or blocking the app right now.',
    1003: 'The channel took too long to respond. It may be slow or turned off right now.',
    1004: 'This channel link is not valid.',
    1005: 'This channel link is not valid.',
    7000: 'Channel loading was interrupted.',
    2000: 'This channel contains text data the app could not read.',
    2001: 'This channel contains text data the app could not read.',
    2002: 'This channel contains text data the app could not read.',
    2003: 'This channel contains text with an unknown encoding.',
    2004: 'This channel contains text data that could not be decoded.',
    2005: 'This channel contains data that could not be read.',
    2006: 'This channel contains captions the app could not read.',
    6000: 'This channel uses a protection type that is not recognized.',
    6001: 'This channel is protected and your TV cannot play protected channels.',
    6002: 'Could not set up playback for this channel. Please restart the app and try again.',
    6007: 'This channel is protected but the key could not be obtained.',
    6020: 'This channel is protected and your TV does not support this type of protection.',
    3000: 'This channel could not play on your TV.',
    3001: 'This channel uses stream values your TV could not process.',
    3002: 'This channel could not play on your TV.',
    3003: 'This channel could not play on your TV.',
    3016: 'This channel could not be decoded on your TV. Try a different channel.',
    3017: 'This channel is too high quality for this TV. Try a lower-quality channel.',
    3018: 'The live stream broke up. Trying again — if it persists, try another channel.',
    4000: 'This channel could not be identified. Try a different channel.',
    4032: 'This channel stopped playing in a format your TV accepts. Trying again — if it persists, try another channel.',
  };

  // BAD_HTTP_STATUS (1001): the real HTTP status is in error.data[1].
  if (code === 1001) {
    const status = error.data && error.data[1];
    if (status === 403) return 'This channel is not allowed to play. You may need a subscription or different access.';
    if (status === 401)
      return 'This channel is not allowing access right now. Its link may have expired — try again in a bit.';
    if (status === 404) return 'This channel was not found. The link may have changed.';
    if (typeof status === 'number' && status >= 500)
      return 'The channel server is having problems. Please try again later.';
    if (typeof status === 'number' && status)
      return 'Channel returned an error (code ' + status + '). Please try again.';
    if (status) return 'Could not load this channel. Please try again.';
    return 'The channel server rejected the request. It may be blocking this app right now.';
  }

  if (messages[code]) {
    return messages[code];
  }

  if (error.message) {
    return error.message.substring(0, 100);
  }

  return 'Something went wrong (error ' + code + '). Please try another channel or restart the app.';
}
