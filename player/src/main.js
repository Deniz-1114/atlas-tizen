import { channelLogo, logoUrl } from './logos.js';
import { INTENT_OPERATION, parseIntent } from './intent.js';
import { stationItem, backupMovies, identity, subtitleUrl, matchingTrack } from './catalog.js';
import { accountScreen } from './account.js';
import { createHub } from './hub.js';
import {
  isAtlasVod,
  atlasStream,
  sourcePlaybackUrl,
  rankedSourceNames,
  requestSources,
  shouldRankSources,
} from './atlas.js';
import { getSettings, saveSettings, getActivePlaylist, getHiddenGroups, APP_VERSION } from './config.js';
import { youtubeStreamUrl } from './youtube.js';
import * as player from './player.js';
import * as ui from './ui.js';
import * as remote from './remote.js';
import * as settings from './settings.js';
import { fetchPlaylistEntry, fetchPlaylistWithRetry, escapeHtml } from './utils.js';
import { ICONS } from './icons.js';
import { filterDisplayChannels, findResumeIndex, findIntentIndex, tuneSuperseded } from './logic.js';

let currentIndex = 0;
let channels;
let selectedGroup = null;
let bufferingInterval = null;
let bufferingActive = false;
let cleanupListeners = [];

// Boot recovery: the boot tune uses cached (possibly stale-token) URLs while
// the background refresh fetches fresh ones. If nothing is playing once the
// refresh lands, re-tune the latest intent with its fresh URL.
let playbackStarted = false;
let tuneSucceeded = false;
let lastIntent = null;
// Fast-zap sequence: overlapping tune bodies from a burst of presses share
// one video element — only the latest press may touch the player.
let tuneSeq = 0;

/* Responsive TV scaling: detect screen size and set CSS variable */
function applyResponsiveScale() {
  const sw = screen.width || 1920;
  const sh = screen.height || 1080;
  const scale = Math.max(sw / 1920, sh / 1080, 1.35);
  document.documentElement.style.setProperty('--tv-scale', scale);
}
applyResponsiveScale();

function getDisplayChannels() {
  return filterDisplayChannels(channels, getHiddenGroups(), selectedGroup);
}

const BOOT_TITLE = 'ATLAS';
const BOOT_TAGLINE = 'Live TV and movies';
const BOOT_TITLE_DELAY = 500;
const BOOT_TITLE_CHAR = 90;
const BOOT_TAGLINE_GAP = 200;
const BOOT_TAGLINE_CHAR = 40;
let bootTypewriterTimer = null;
let bootShownAt = 0;
let bootTypewriterEnd = 0;
const BOOT_MIN_MS = 1500; // logo stays at least this long on every launch
const BOOT_ZOOM_MS = 700; // fly-into-the-logo exit
const BOOT_IDLE_HOLD_MS = 1500; // extra hold after tagline when no playlist fetch runs
const BOOT_READ_MS = 1800; // linger once all text is up so it can be read

function showBootSplash(statusText) {
  const el = document.getElementById('boot-splash');
  const statusEl = document.getElementById('boot-status');
  const typeEl = document.getElementById('boot-typewriter');
  const loadingEl = document.getElementById('boot-loading');
  const verEl = document.getElementById('boot-version');
  if (!el) return;
  if (statusEl && statusText) statusEl.textContent = statusText;
  if (verEl) verEl.textContent = 'v' + APP_VERSION;
  // Reset animation state
  const titleEl = document.getElementById('boot-logo-text');
  if (titleEl) {
    titleEl.textContent = '';
    titleEl.classList.add('typing');
  }
  if (typeEl) {
    typeEl.textContent = '';
    typeEl.classList.remove('done');
  }
  if (loadingEl) {
    loadingEl.style.animation = 'none';
    loadingEl.offsetHeight;
    loadingEl.style.animation = '';
  }
  const logo = document.getElementById('boot-logo');
  if (logo) logo.classList.remove('zoom-in');
  el.classList.remove('hidden', 'fade-out', 'zooming');
  bootShownAt = Date.now();
  // Stage 1: icon is already visible — type the title, then the tagline.
  clearTimeout(bootTypewriterTimer);
  bootTypewriterEnd =
    bootShownAt +
    BOOT_TITLE_DELAY +
    BOOT_TITLE.length * BOOT_TITLE_CHAR +
    BOOT_TAGLINE_GAP +
    BOOT_TAGLINE.length * BOOT_TAGLINE_CHAR;
  startTypewriter(titleEl, BOOT_TITLE, BOOT_TITLE_CHAR, BOOT_TITLE_DELAY, () => {
    if (titleEl) {
      titleEl.classList.remove('typing');
    }
    startTypewriter(typeEl, BOOT_TAGLINE, BOOT_TAGLINE_CHAR, BOOT_TAGLINE_GAP);
  });
}

function startTypewriter(el, text, charDelay, startDelay, onDone) {
  if (!el) {
    if (onDone) onDone();
    return;
  }
  let i = 0;
  bootTypewriterTimer = setTimeout(function tick() {
    if (i < text.length) {
      el.textContent = text.slice(0, i + 1);
      i++;
      bootTypewriterTimer = setTimeout(tick, charDelay);
    } else {
      el.classList.add('done');
      if (onDone) onDone();
    }
  }, startDelay);
}

function hideBootSplash(holdAfterTypeMs = 0, onDone = null) {
  const el = document.getElementById('boot-splash');
  const finish = () => {
    if (typeof onDone === 'function') onDone();
  };
  if (!el || el.classList.contains('hidden')) {
    finish();
    return;
  }
  // Hold the logo for a beat AND until the tagline finishes typing
  // (plus an optional extra hold for the idle/no-fetch path),
  // then fly into it before fading the overlay.
  const waitMin = Math.max(0, BOOT_MIN_MS - (Date.now() - bootShownAt));
  const waitType = Math.max(0, bootTypewriterEnd - Date.now()) + holdAfterTypeMs;
  const wait = Math.max(waitMin, waitType) + BOOT_READ_MS;
  setTimeout(() => {
    clearTimeout(bootTypewriterTimer);
    el.classList.add('zooming');
    const logo = document.getElementById('boot-logo');
    if (logo) logo.classList.add('zoom-in');
    setTimeout(() => {
      el.classList.add('fade-out');
      setTimeout(() => {
        el.classList.add('hidden');
        el.classList.remove('fade-out', 'zooming');
        if (logo) logo.classList.remove('zoom-in');
        finish();
      }, 500);
    }, BOOT_ZOOM_MS);
  }, wait);
}

const LAST_SEEN_KEY = 'en_last_seen_version';

const CHANGELOG = [
  {
    version: '3.2.11',
    sections: [
      {
        type: 'added',
        items: [
          'Hand off playback from the launcher app: movies, series, anime and live channels open from a minimal payload.',
        ],
      },
    ],
  },
  {
    version: '3.2.9',
    sections: [
      {
        type: 'fixed',
        items: [
          'YouTube HLS auto quality starts conservatively and upgrades as bandwidth allows.',
          'YouTube decoder and quota errors now use a bounded AVPlay fallback.',
        ],
      },
    ],
  },
  {
    version: '3.2.8',
    sections: [
      {
        type: 'added',
        items: [
          'YouTube playback now has movie-like controls and TV-local resume.',
          'YouTube HLS quality can be automatic or selected from available heights.',
        ],
      },
      {
        type: 'fixed',
        items: ['YouTube thumbnails no longer cover the navigation on older Tizen browsers.'],
      },
    ],
  },
  {
    version: '3.2.7',
    sections: [
      {
        type: 'fixed',
        items: [
          'YouTube videos that stay paused or stop advancing after loading now fall back to AVPlay.',
          'Native playback clears the loading/title overlays, and a stuck Shaka teardown cannot block the fallback.',
        ],
      },
    ],
  },
  {
    version: '3.2.6',
    sections: [
      {
        type: 'fixed',
        items: ['A stalled YouTube Shaka load now falls back to AVPlay instead of leaving the loading screen forever.'],
      },
    ],
  },
  {
    version: '3.2.5',
    sections: [
      {
        type: 'fixed',
        items: [
          'YouTube HLS/MP4 sources use the server-reported format instead of unreliable proxy-URL detection.',
          'YouTube playback falls back to AVPlay when Shaka attach stalls or rejects the source (4032).',
          'A delayed boot-time attach no longer destroys the active channel player.',
        ],
      },
    ],
  },
  {
    version: '3.2.4',
    sections: [
      {
        type: 'fixed',
        items: [
          'Resume-progress on poster cards: a thin track with a coral fill sized to what you watched.',
          'Category buttons get their fill back.',
          'Searchbar is borderless; the search textbox no longer shows a focus ring.',
          'Poster cards have padding, so the focus ring no longer clips the year line.',
        ],
      },
    ],
  },
  {
    version: '3.2.3',
    sections: [
      {
        type: 'changed',
        items: [
          'Search is now its own page in the nav bar: movies/TV shows and YouTube videos in one page. The YouTube page no longer carries a search bar.',
          'Live TV is now a split view: categories on the left, channels in the selected category on the right.',
          'Side margins on every page; the hero keeps its full-bleed look.',
        ],
      },
    ],
  },
  {
    version: '3.2.2',
    sections: [
      {
        type: 'changed',
        items: [
          'Implemented the exact Netflix-style UI from Stitch screens: pill-shaped top navigation, full-width hero banner, poster cards with focus states, pill search input, category pills, and the atlas.png logo.',
        ],
      },
      {
        type: 'fixed',
        items: [
          'Movie posters and backdrops now load from TMDB relative paths instead of showing blank cards.',
          'YouTube video thumbnails and channel avatars load correctly again.',
        ],
      },
    ],
  },
  {
    version: '3.2.1',
    sections: [
      {
        type: 'fixed',
        items: [
          'Movie posters and backdrops now load from TMDB relative paths instead of showing blank cards.',
          'YouTube video thumbnails and channel avatars load correctly again.',
        ],
      },
      {
        type: 'changed',
        items: [
          'Implemented Netflix-style UI from Stitch project: pill-shaped top nav, full-width hero banner, large poster cards, translucent top navigation, and glowing focus states.',
        ],
      },
    ],
  },
  {
    version: '3.2.0',
    sections: [
      {
        type: 'changed',
        items: [
          'Redesigned the hub with a Netflix-inspired theme: deep black background, red accents, full-width hero banner, large poster cards, translucent top navigation, and glowing focus states.',
        ],
      },
      {
        type: 'fixed',
        items: [
          'Movie posters and backdrops now load from TMDB relative paths instead of showing blank cards.',
          'YouTube video thumbnails and channel avatars load correctly again.',
        ],
      },
    ],
  },
  {
    version: '3.1.1',
    sections: [
      {
        type: 'added',
        items: ['Hub navigation now uses persistent top tabs with D-pad movement between navigation and content.'],
      },
      {
        type: 'changed',
        items: ['Refreshed the hub hero, glass surfaces, cards, focus states and transitions.'],
      },
    ],
  },
  {
    version: '3.0.0',
    sections: [
      {
        type: 'added',
        items: [
          'YouTube: Home, Subscriptions, For you, History and Watch Later feeds, search, channel pages and profiles, and per-video detail pages with a Watch Later toggle.',
          'A cinematic streaming interface: rounded thumbnails, pill chips and frosted-glass bars.',
        ],
      },
      {
        type: 'fixed',
        items: [
          'YouTube streams play through the server-resolved URL; Search and Library feeds match the server cards.',
        ],
      },
    ],
  },
  {
    version: '3.0.0-alpha.7',
    sections: [
      {
        type: 'fixed',
        items: ['Pages now scroll on older TVs when you move the focus.'],
      },
    ],
  },
  {
    version: '3.0.0-alpha.6',
    sections: [
      {
        type: 'fixed',
        items: ['Pages now scroll to keep the D-pad focus visible while you navigate.'],
      },
    ],
  },
  {
    version: '3.0.0-alpha.5',
    sections: [
      {
        type: 'fixed',
        items: ['Live TV now uses the same channel logo URLs as Atlas Android when available.'],
      },
    ],
  },
  {
    version: '3.0.0-alpha.4',
    sections: [
      {
        type: 'added',
        items: [
          'Channel logos in Live TV, search, My List, History and the now-playing bar. Missing logos show channel initials.',
        ],
      },
    ],
  },
  {
    version: '3.0.0-alpha.3',
    sections: [
      {
        type: 'added',
        items: ['Browse Live TV by server section or choose All Channels. Press Back to return to your section.'],
      },
    ],
  },
  {
    version: '3.0.0-alpha.2',
    sections: [
      {
        type: 'added',
        items: [
          'Sign in to multi-user Atlas servers and access your own library.',
          'Customize browser subtitle size, color, background and timing in Playback settings.',
        ],
      },
      { type: 'fixed', items: ['Large libraries use smaller pages. Confirmation buttons also work with a pointer.'] },
    ],
  },
  {
    version: '3.0.0-alpha.1',
    sections: [
      {
        type: 'added',
        items: [
          'Connect once in Settings → Channel Source → Add Playlist → Atlas Server.',
          'Explore movies, series, live TV and radio. Search and play titles without adding them to the server library.',
          'Choose providers, resume watching, and save favorites on your TV.',
        ],
      },
      { type: 'fixed', items: ['The title bar now disappears after autoplay and session restore.'] },
    ],
  },
  {
    version: '2.2.0-beta.1',
    sections: [
      {
        type: 'added',
        items: [
          'Movies and episodes: press OK to pause or resume, Left or Right to skip 10 seconds, and Back to stop.',
          'See the title, progress and remote shortcuts during playback. Press Up for the list or Down for the menu.',
        ],
      },
    ],
  },
  {
    version: '2.1.1',
    sections: [
      {
        type: 'added',
        items: [
          'Automatic mode ranks live sources by health, quality and latency and tries alternatives if playback fails.',
          'If the browser rejects a live format (4032), Atlas tries the same source in Samsung AVPlay.',
        ],
      },
      {
        type: 'fixed',
        items: ['Live source selection on older Samsung TVs.', 'Playback starts after activating a playlist.'],
      },
    ],
  },
  {
    version: '2.1.0',
    sections: [
      { type: 'added', items: ['Atlas for Samsung TV, with the Android app’s sunset logo and coral theme.'] },
      { type: 'changed', items: ['Save more than three playlists. App update checks have been removed.'] },
      { type: 'fixed', items: ['More time for Atlas Server to find a movie or episode and detect its format.'] },
    ],
  },
  {
    version: '2.0.0',
    sections: [
      {
        type: 'added',
        items: [
          'Press Right and choose Sources to switch Atlas streams without duplicate channels.',
          'Check source quality, availability and latency, or choose Automatic to let Atlas decide.',
        ],
      },
    ],
  },
];

function checkWhatsNew() {
  try {
    const lastSeen = localStorage.getItem(LAST_SEEN_KEY);
    if (lastSeen === APP_VERSION) return false;
    return true;
  } catch {
    return true;
  }
}

function markVersionSeen() {
  try {
    localStorage.setItem(LAST_SEEN_KEY, APP_VERSION);
  } catch {}
}

function showWhatsNew() {
  const modal = document.getElementById('whats-new-modal');
  const body = document.getElementById('whats-new-body');
  const verEl = document.getElementById('whats-new-version');
  const closeBtn = document.getElementById('whats-new-close');
  if (!modal || !body) return;

  if (verEl) verEl.textContent = 'v' + APP_VERSION;
  const iconMap = {
    added: [ICONS.check, 'added'],
    fixed: [ICONS.warning, 'fixed'],
    changed: [ICONS.arrowRight, 'changed'],
  };
  let html = '';
  for (const entry of CHANGELOG) {
    if (entry.version === '1.0.0') break;
    html += '<div class="wn-section">';
    html += '<div class="wn-section-title">v' + entry.version + '</div>';
    for (const sec of entry.sections) {
      const [icon, cls] = iconMap[sec.type] || ['\u2022', 'added'];
      for (const item of sec.items) {
        html +=
          '<div class="wn-item"><span class="wn-icon ' + cls + '">' + icon + '</span><span>' + item + '</span></div>';
      }
    }
    html += '</div>';
  }
  body.innerHTML = html;
  modal.classList.remove('hidden');
  // Focus the button for remote/keyboard navigation
  closeBtn.focus();
  // Also handle keyboard Enter/Escape for desktop
  const onKey = (e) => {
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      document.removeEventListener('keydown', onKey);
      closeWhatsNew();
    }
  };
  document.addEventListener('keydown', onKey);
}

function hideBootSplashAndMaybeWhatsNew(holdAfterTypeMs = 0, onDone = null) {
  // The modal waits for the splash to be fully gone — a fixed timer raced
  // the zoom/fade exit and popped it over the splash mid-load.
  hideBootSplash(holdAfterTypeMs, () => {
    if (typeof onDone === 'function') onDone();
    if (checkWhatsNew()) {
      setTimeout(showWhatsNew, 300);
    }
  });
}

function isWhatsNewOpen() {
  const el = document.getElementById('whats-new-modal');
  return el && !el.classList.contains('hidden');
}

function closeWhatsNew() {
  const modal = document.getElementById('whats-new-modal');
  if (modal) modal.classList.add('hidden');
  markVersionSeen();
}

async function init() {
  const videoEl = document.getElementById('video');
  if (!player.initPlayer(videoEl)) {
    document.body.innerHTML =
      '<div style="text-align:center;padding:40px;color:#fff;">' +
      '<h2>App cannot start</h2>' +
      '<p>Your device does not support the video playback needed for this app. Please try restarting the app or updating your TV software.</p>' +
      '</div>';
    return;
  }

  remote.init(handleRemoteAction);

  registerTizenKeys();

  // Cold launch: read the inbound app-control request (if any) right away.
  // The appcontrol event listener registered above also covers the
  // already-running case.
  handleAppControl();

  document.addEventListener('tizenhwkey', (e) => {
    if (e.keyName === 'back') {
      e.preventDefault();
      handleRemoteAction('back');
    }
  });

  const s = getSettings();
  const activePlaylist = getActivePlaylist();

  const autoRefresh = s.autoRefreshPlaylist !== false;

  if (activePlaylist && activePlaylist.atlasBase) {
    channels = s.channels || [];
    startPlayer();
    hideBootSplashAndMaybeWhatsNew();
    return;
  }
  if (autoRefresh && activePlaylist && activePlaylist.url) {
    // Auto-refresh: always fetch fresh playlist on boot.
    if (s.channels && s.channels.length > 0) {
      // Cached channels available — show instantly, refresh in background.
      channels = s.channels;
      startPlayer();
      showBootSplash('Updating playlist...');
      refreshChannelsInBackground().then((ok) => {
        hideBootSplashAndMaybeWhatsNew(0, () => {
          if (ok === false) showStaleCacheNotice();
        });
      });
    } else {
      // No cached channels — show splash while fetching (with retries).
      showBootSplash('Downloading playlist...');
      try {
        const newChannels = await fetchPlaylistWithRetry(activePlaylist);
        saveSettings({ channels: newChannels, channelsFetched: new Date().toISOString() });
        channels = newChannels;
        hideBootSplashAndMaybeWhatsNew();
        startPlayer();
      } catch (e) {
        console.warn('Failed to fetch playlist:', e.message);
        hideBootSplashAndMaybeWhatsNew();
        showFirstRun();
      }
    }
  } else if (s.channels && s.channels.length > 0) {
    // Auto-refresh OFF: load from localStorage only, no network fetch —
    // hold the splash 1.5s past the tagline so it doesn't flash by.
    channels = s.channels;
    startPlayer();
    showBootSplash('Loading...');
    hideBootSplashAndMaybeWhatsNew(BOOT_IDLE_HOLD_MS);
  } else if (activePlaylist && activePlaylist.url) {
    // No cached channels but has playlist URL — fetch once to bootstrap.
    showBootSplash('Loading playlist...');
    try {
      const newChannels = await fetchPlaylistWithRetry(activePlaylist);
      saveSettings({ channels: newChannels, channelsFetched: new Date().toISOString() });
      channels = newChannels;
      hideBootSplashAndMaybeWhatsNew();
      startPlayer();
    } catch (e) {
      console.warn('Failed to fetch playlist:', e.message);
      hideBootSplashAndMaybeWhatsNew();
      showFirstRun();
    }
  } else {
    showFirstRun();
  }
}

function cleanupEventListeners() {
  cleanupListeners.forEach(({ element, event, handler }) => {
    if (element && element.removeEventListener) {
      element.removeEventListener(event, handler);
    }
  });
  cleanupListeners = [];
  if (bufferingInterval) {
    clearInterval(bufferingInterval);
    bufferingInterval = null;
  }
}

function addCleanupListener(element, event, handler) {
  if (element && element.addEventListener) {
    element.addEventListener(event, handler);
    cleanupListeners.push({ element, event, handler });
  }
}

// Desktop test relay sidebar entry: hidden unless on a local test host with
// Settings → Playback → Proxy menu enabled. Called on boot and every time
// Settings closes (settings.hide() never fires the onClose callback).
function refreshProxyMenu() {
  const host = (typeof window !== 'undefined' && window.location.hostname) || '';
  const isLocalhost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(host);
  const show = isLocalhost && getSettings().showProxyMenu === true;
  const btn = document.getElementById('proxy-toggle-btn');
  if (btn) btn.classList.toggle('hidden', !show);
  const label = document.getElementById('proxy-testing-label');
  if (label) label.classList.toggle('hidden', !show);
}

let hub = null;
let progressTimer = null;

// ── Inbound app-control playback handoff ───────────────────────────────────
// A launcher app hands Atlas a playback intent (movie/series/anime/live) via
// the one custom Tizen app-control operation shared with the launcher. We act
// only on that operation and reply with a result/failure. The intent is queued
// until a matching Atlas server is active, only the newest pending intent is
// consumed, and stale async results are discarded so an old response never
// starts an obsolete stream. No playback logic is duplicated here — the hub's
// existing launch path and the normal selectChannel path are reused.
let pendingIntent = null;
let appControlToken = null;
let appControlConsumeSeq = 0;

function appControlReq() {
  try {
    if (!window.tizen || !window.tizen.application) return null;
    const app = window.tizen.application.getCurrentApplication();
    return app && app.getRequestedAppControl ? app.getRequestedAppControl() : null;
  } catch {
    return null;
  }
}

function appControlPayloadValue(req) {
  try {
    const data = req && req.appControl && Array.isArray(req.appControl.data) ? req.appControl.data : [];
    const found = data.find((d) => d && d.key === 'payload');
    return found && Array.isArray(found.value) ? found.value[0] : undefined;
  } catch {
    return undefined;
  }
}

function replyAppControlAck(req, status) {
  try {
    if (!window.tizen || !window.tizen.ApplicationControlData) return;
    req.replyResult([new window.tizen.ApplicationControlData('status', [status])]);
  } catch {
    /* Best effort — the launcher may not care about a reply. */
  }
}

function showAppControlNotice(message) {
  try {
    ui.showTransientNotice(message);
  } catch {
    /* Notice is best-effort; never block the intent. */
  }
}

function handleAppControl() {
  const req = appControlReq();
  if (!req) return;
  const operation = req.appControl && req.appControl.operation;
  const payload = appControlPayloadValue(req);
  const token = operation + '|' + (req.callerAppId || '') + '|' + String(payload);
  if (token === appControlToken) return; // already handled (load + event overlap)
  appControlToken = token;
  if (operation !== INTENT_OPERATION) {
    try {
      req.replyFailure();
    } catch {}
    return;
  }
  let intent;
  try {
    intent = parseIntent(payload);
  } catch (err) {
    try {
      req.replyFailure();
    } catch {}
    showAppControlNotice((err && err.message) || 'Ignoring an invalid playback request.');
    return;
  }
  replyAppControlAck(req, 'received');
  pendingIntent = intent;
  // Surface a clear message when the requested server is not the connected one
  // — never silently switch or mix server identities.
  if (hub && hub.base !== intent.atlasBase) {
    showAppControlNotice('Atlas playback request targets a different server — connect to it in Settings to continue.');
  }
  tryConsumePendingIntent();
}

function tryConsumePendingIntent() {
  if (!pendingIntent) return;
  const intent = pendingIntent;
  if (!hub || hub.base !== intent.atlasBase) return; // wait for a matching server
  // Not a real hub yet (e.g. the multi-user sign-in screen): keep pending.
  if (typeof hub.playItem !== 'function' || typeof hub.request !== 'function') return;
  pendingIntent = null;
  consumeIntent(intent);
}

function consumeIntent(intent) {
  const mySeq = ++appControlConsumeSeq;
  if (intent.kind === 'live') {
    playLiveIntent(intent, mySeq);
    return;
  }
  if (mySeq !== appControlConsumeSeq) return;
  if (!hub) return;
  // Reuse the existing hub launch path (movieChannel + actions.play).
  hub.playItem(intent.item, {}, 0);
}

async function playLiveIntent(intent, mySeq) {
  if (!hub) return;
  const base = intent.atlasBase;
  let data;
  try {
    data = await hub.request('live/channels', {});
  } catch {
    if (mySeq !== appControlConsumeSeq) return;
    showAppControlNotice('Could not load live channels from this Atlas server.');
    return;
  }
  if (mySeq !== appControlConsumeSeq) return;
  const liveList = (data && data.channels) || [];
  const found = liveList.find((ch) => ch && ch.id === intent.channelId);
  if (!found) {
    if (mySeq !== appControlConsumeSeq) return;
    showAppControlNotice('That live channel is not available on this Atlas server.');
    return;
  }
  // Build a single-channel list in the same shape the normal live path uses.
  const liveChannel = {
    name: found.name,
    logo: logoUrl(found.logo, base + '/'),
    channelNumber: liveList.indexOf(found) + 1,
    group: found.clean_group || found.group || null,
    url: base + '/live/stream?id=' + encodeURIComponent(found.id),
    station: true,
  };
  playSingleChannel(liveChannel);
}

// Register the Tizen app-control event listener as early as possible so a warm
// handoff is caught even before the playlist/boot flow finishes.
window.addEventListener('appcontrol', handleAppControl);

function playSingleChannel(channel) {
  if (hub) hub.hide();
  document.body.style.overflow = '';
  document.getElementById('player-container').classList.remove('hidden');
  channels = [channel];
  ui.refreshChannelList(channels);
  ui.showGroupChannels('All Channels');
  ui.closeAllOverlays();
  ui.selectChannel(0, true);
}

let nextTimer = null;
let pendingNext = null;
function cancelNext() {
  clearInterval(nextTimer);
  pendingNext = null;
  document.getElementById('up-next').classList.add('hidden');
}

async function movieEnded() {
  if (!hub || hub.visible() || !movie || !tuneSucceeded) return;
  const item = movie.catalogItem;
  const token = tuneSeq;
  tuneSucceeded = false;
  clearInterval(progressTimer);
  hideMovieControls();
  if (movie.youtube) {
    hub.youtubeProgress.clear(movie.youtubeVideo);
    return leavePlayback();
  }
  if (!item) return leavePlayback();
  hub.history.update({ ...item, position: 0 });
  if (!item.episode || getSettings().autoNext === false) return leavePlayback();
  let next;
  try {
    const season = await hub.request('tmdb/season', { id: item.id, season: item.season });
    next = (season.episodes || []).find((ep) => ep.episode_number === item.episode + 1);
  } catch {
    /* Back to details if the next title cannot be confirmed. */
  }
  if (token !== tuneSeq) return;
  if (!next || settings.isVisible()) return leavePlayback();
  pendingNext = {
    ...item,
    episode: next.episode_number,
    overview: [next.name, next.overview].filter(Boolean).join(' — '),
  };
  let seconds = 10;
  const banner = document.getElementById('up-next');
  banner.classList.remove('hidden');
  const tick = () => {
    if (!seconds) return playNext();
    banner.textContent = `Episode ${next.episode_number} in ${seconds--}s · OK Play · Back Cancel`;
  };
  tick();
  nextTimer = setInterval(tick, 1000);
}

function playNext() {
  const next = pendingNext;
  cancelNext();
  if (next && hub) hub.nextEpisode(next);
}

async function applyMoviePreferences(channel, token) {
  const { movieText, movieAudio } = getSettings();
  const audio = matchingTrack(player.getAudioTracks(), movieAudio);
  if (audio && !audio.active) {
    player.selectAudioTrackById(audio.id);
    ui.setSelectedAudio(audio.id);
  }
  if (!movieText || movieText === 'auto') return;
  if (movieText === 'off') {
    player.selectSubtitle(null);
    return;
  }
  let text = matchingTrack(player.getSubtitleTracks(), movieText);
  const engine = player.getPlayer();
  if (!text && engine && engine.addTextTrackAsync) {
    try {
      text = await engine.addTextTrackAsync(
        subtitleUrl(hub.base, channel, movieText),
        movieText,
        'subtitle',
        'text/vtt',
        '',
        movieText.toUpperCase(),
      );
    } catch {
      /* Some titles have no external subtitles for this language. */
    }
  }
  if (token !== tuneSeq) return;
  if (text && player.selectSubtitle(text.id)) updateSubtitles(text.id);
  else ui.showTransientNotice('Preferred subtitles unavailable for this stream.');
}

function updateSubtitles(preferredId) {
  const button = document.getElementById('subtitle-btn');
  const tracks = player.getSubtitleTracks();
  button.classList.toggle('hidden', !tracks.length);
  let selected = tracks.findIndex((track) => (preferredId === undefined ? track.active : track.id === preferredId));
  function label() {
    const track = tracks[selected];
    button.innerHTML =
      'Subtitles: ' +
      escapeHtml(track ? track.label || track.language || 'Track ' + (selected + 1) : 'Off') +
      ' ' +
      ICONS.chevronRight;
  }
  label();
  button.onclick = () => {
    const next = selected + 1 >= tracks.length ? -1 : selected + 1;
    if (!player.selectSubtitle(next < 0 ? null : tracks[next].id))
      return ui.showTransientNotice('Subtitle track not available.');
    selected = next;
    label();
  };
}

function rememberMovie() {
  if (!hub || !movie || !tuneSucceeded) return;
  const state = player.moviePosition();
  if (!state || !Number.isFinite(state.duration) || state.duration <= 0) return;
  if (movie.youtube) {
    hub.youtubeProgress.save(movie.youtubeVideo, state);
    return;
  }
  if (!movie.catalogItem || !(state.time > 0)) return;
  const position = state.time >= state.duration * 0.95 ? 0 : Math.floor(state.time);
  hub.history.update({ ...movie.catalogItem, position, duration: state.duration });
}

function leavePlayback(chooseSource = false) {
  cancelNext();
  document.getElementById('radio-display').classList.add('hidden');
  const item = movie && movie.catalogItem;
  const at = item && player.moviePosition();
  rememberMovie();
  clearInterval(progressTimer);
  hideMovieControls();
  ++tuneSeq;
  if (autoDiscovery) autoDiscovery.abort();
  autoDiscovery = null;
  lastIntent = null;
  movie = null;
  player.stop();
  ui.closeAllOverlays();
  ui.stopInactivityTimer();
  ui.stopCursorAutoHide();
  document.getElementById('now-playing').classList.add('hidden');
  if (chooseSource && item) hub.sources(item, (at && at.time) || 0);
  else hub.show();
}

/* Play a YouTube video from the YouTube section. The video arrives with
   metadata only — the stream URL is resolved on demand through the server's
   /api/youtube/stream endpoint (proxied by the server) and tuned like a
   single-channel source, so the player's Shaka/HLS path does the rest.
   History is recorded fire-and-forget, matching the web UI's behavior. */
async function playYouTube(video, resumeAt) {
  if (!hub || !video || !video.id) return;
  document.body.style.overflow = '';
  document.getElementById('player-container').classList.remove('hidden');
  ui.closeAllOverlays();
  showProgress('Resolving YouTube stream\u2026');
  let stream;
  try {
    stream = await hub.request('youtube/stream', { id: video.id }, null, 45000);
  } catch {
    if (!hub) return;
    hideProgress();
    ui.showTransientNotice('Could not resolve this video. Check Atlas Server and try again.');
    hub.show();
    return;
  }
  if (!video.id) return;
  const url = youtubeStreamUrl(hub.base, stream);
  if (!url) {
    hideProgress();
    ui.showTransientNotice('Could not resolve a playable stream for this video — it may be restricted.');
    hub.show();
    return;
  }
  const saved = hub.youtubeProgress.get(video);
  const savedAt = Number(saved && saved.position);
  const requestedAt = Number(resumeAt);
  const resume =
    resumeAt === undefined
      ? Number.isFinite(savedAt) && savedAt > 0
        ? savedAt
        : 0
      : Number.isFinite(requestedAt)
        ? Math.max(0, requestedAt)
        : 0;
  if (resumeAt === 0) hub.youtubeProgress.clear(video);
  // Fire-and-forget watch history — the web UI records on play too.
  hub
    .request(
      'youtube/history',
      {},
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile_id: 'default', video: { ...video } }),
      },
    )
    .catch(() => {});
  const channel = {
    name: video.title,
    url,
    youtube: true,
    youtubeFormat: stream && stream.format,
    youtubeVideo: video,
    resume,
  };
  channels = [channel];
  ui.refreshChannelList(channels);
  ui.showGroupChannels('All Channels');
  hideProgress();
  ui.selectChannel(0, true);
}

function openServer() {
  const active = getActivePlaylist();
  if (hub) hub.hide();
  hub = null;
  if (!active || !active.atlasBase) return false;
  const entries = getSettings().playlists.filter((p) => p.atlasBase === active.atlasBase);
  const actions = {
    play(list, index) {
      document.body.style.overflow = '';
      document.getElementById('player-container').classList.remove('hidden');
      channels = list;
      ui.refreshChannelList(channels);
      ui.showGroupChannels('All Channels');
      ui.closeAllOverlays();
      ui.selectChannel(index, true);
    },
    settings: showSettingsPage,
    confirm: (message, yes) =>
      ui.showConfirmDialog(message, (ok) => {
        if (ok) yes();
      }),
    exit: confirmExit,
    signOut(expired = false) {
      if (hub) hub.hide();
      hub = accountScreen(
        active.atlasBase,
        actions,
        (session) => {
          hub = createHub(active.atlasBase, entries, actions, session);
          hub.show();
          tryConsumePendingIntent();
        },
        expired,
      );
      hub.show();
    },
    playYouTube: (video, resume) => playYouTube(video, resume),
  };
  if (active.multiUser) {
    clearInterval(progressTimer);
    cancelNext();
    ++tuneSeq;
    if (autoDiscovery) autoDiscovery.abort();
    movie = null;
    player.stop();
    ui.closeAllOverlays();
    actions.signOut();
    return true;
  }
  hub = createHub(active.atlasBase, entries, actions);
  leavePlayback();
  tryConsumePendingIntent();
  return true;
}

function startPlayer() {
  // BUG-018: must also initialize the shell with zero channels. Otherwise a
  // fresh install that backs out of Settings lands on a dead player page
  // (no UI wiring, Settings unreachable).
  channels = channels || [];

  cleanupEventListeners();
  sortChannels(channels);

  settings.init(document.getElementById('settings-page'), {
    onPlaylistFetched: (newChannels) => {
      rememberMovie();
      clearInterval(progressTimer);
      sortChannels(newChannels);
      channels = newChannels;
      ui.refreshChannelList(channels);
      settings.hide();
      ui.stopInactivityTimer();
      refreshProxyMenu();
      if (openServer()) return;
      // Activation must tune a channel, not just populate the sidebar. The
      // Sources button belongs to the tuned channel, not the playlist.
      if (!channels.length) {
        showEmptyState();
        return;
      }
      showPlayer();
      ui.showGroupChannels('All Channels');
      restoreLastSession();
    },
    onClose: () => {
      settings.hide();
      ui.stopInactivityTimer();
      refreshProxyMenu();
      ui.refreshGroupVisibility();
      selectedGroup = ui.getSelectedGroup();
      showPlayer();
    },
  });

  ui.init(channels, handleChannelSelect);

  const overlaySettings = getSettings();
  ui.setOverlayVisibility({
    watermark: overlaySettings.showWatermark !== false,
  });

  ui.setAutoCloseCallback(() => {
    if (settings.isVisible()) {
      settings.hide();
      refreshProxyMenu();
      ui.refreshGroupVisibility();
      selectedGroup = ui.getSelectedGroup();
      showPlayer();
      ui.stopInactivityTimer();
    }
  });
  ui.setResolutionCallback((height) => {
    if (player.selectResolution(height) === false && height !== null) {
      ui.showTransientNotice('Quality is unavailable for this stream.');
      return false;
    }
    return true;
  });

  ui.setAudioCallback((id) => {
    if (player.selectAudioTrackById(id) === false) return ui.showTransientNotice('Audio track unavailable.');
    ui.setSelectedAudio(id);
  });

  let playPauseButton = document.getElementById('playpause-button');
  if (playPauseButton) {
    addCleanupListener(playPauseButton, 'click', (e) => {
      e.stopPropagation();
      player.togglePlay();
      rememberMovie();
      if (movie) showMovieControls();
    });
  }

  let refreshStreamBtn = document.getElementById('refresh-stream-btn');
  if (refreshStreamBtn) {
    addCleanupListener(refreshStreamBtn, 'click', () => {
      showProgress('Reloading');
      player.reloadChannel();
    });
  }
  let refreshChannelsBtn = document.getElementById('refresh-channels-btn');
  if (refreshChannelsBtn) {
    addCleanupListener(refreshChannelsBtn, 'click', async () => {
      showProgress('Refreshing');
      await refreshChannels();
      hideProgress();
    });
  }

  let settingsBtn = document.getElementById('settings-btn');
  if (settingsBtn) {
    addCleanupListener(settingsBtn, 'click', () => {
      showSettingsPage();
    });
  }

  onboardingTypes.forEach((type, index) => {
    addCleanupListener(document.getElementById('onboard-' + type), 'click', () => {
      onboardFocus = index;
      selectOnboarding();
    });
  });

  // Desktop test relay toggle: visible only on local test hosts (localhost,
  // loopback, .local, LAN IPs — never in the TV build, which runs from
  // file:// with an empty hostname) AND when enabled in Settings → Playback.
  // Off by default, so release users never see it.
  refreshProxyMenu();

  let proxyToggleBtn = document.getElementById('proxy-toggle-btn');
  if (proxyToggleBtn) {
    addCleanupListener(proxyToggleBtn, 'click', () => {
      const ch = ui.getCurrentChannel();
      if (!ch) return;
      const s = getSettings();
      const map = { ...(s.proxyChannels || {}) };
      const on = !map[ch.url];
      if (on) map[ch.url] = true;
      else delete map[ch.url];
      saveSettings({ proxyChannels: map });
      ch.useProxy = on;
      ui.setProxyToggleLabel(on);
      player.reloadChannel();
    });
  }

  let videoEl = document.getElementById('video');
  addCleanupListener(videoEl, 'ended', movieEnded);
  addCleanupListener(videoEl, 'playing', () => {
    playbackStarted = true;
    videoEl.style.visibility = '';
    hideProgress();
    ui.hideBuffering();
    ui.hideEmptyLogo();
  });
  addCleanupListener(videoEl, 'click', () => {
    player.togglePlay();
    if (movie) showMovieControls();
  });

  addCleanupListener(videoEl, 'play', () => {
    let btn = document.getElementById('playpause-button');
    if (btn) btn.innerHTML = ICONS.pause;
  });
  addCleanupListener(document, 'visibilitychange', () => {
    if (document.hidden) rememberMovie();
  });
  addCleanupListener(videoEl, 'pause', () => {
    rememberMovie();
    let btn = document.getElementById('playpause-button');
    if (btn) btn.innerHTML = ICONS.play;
  });

  addCleanupListener(document, 'fullscreenchange', () => {
    if (!document.fullscreenElement && ui.isFullscreenMode()) {
      ui.exitFullscreenMode();
    }
  });

  player.onBuffering((buffering, percent) => {
    bufferingActive = buffering;
    if (buffering) {
      const p = percent != null ? percent : player.getBufferingPercent();
      ui.showBuffering(p);
      updateProgressPercent(p);
    } else {
      ui.hideBuffering();
    }
  });
  player.onPlayback(() => {
    // AVPlay renders outside the HTML video element, so its playback never
    // produces the video element's `playing` event. Clear the same overlays
    // there instead of leaving the channel title over a frozen-looking frame.
    playbackStarted = true;
    bufferingActive = false;
    hideProgress();
    ui.hideBuffering();
    ui.hideEmptyLogo();
  });
  // Silent-retry counter for the single-narrative status line.
  player.onTuneAttempt((n) => {
    ui.setTuneAttempt(n);
  });
  bufferingInterval = setInterval(() => {
    if (bufferingActive) {
      ui.updateBuffering(player.getBufferingPercent());
    }
  }, 500);

  player.onTrackChange((track) => {
    ui.setSelectedAudio(player.getActiveAudioId());
    if (track && track.height && movie && movie.youtube) ui.setSelectedResolution(track.height);
  });

  player.onChannelAdvance(() => {
    const next = (currentIndex + 1) % channels.length;
    ui.selectChannel(next);
  });

  player.onTokenExpired((deadChannel) => {
    handleStaleToken(deadChannel);
  });

  if (openServer()) return;
  if (channels.length === 0) {
    showEmptyState();
    return;
  }
  restoreLastSession();
}

// Boot resume: replay the last channel + group view instead of channel 0.
// Falls back to channel 0 when nothing was saved, the channel is gone, or
// its group is now hidden. Identity is the channel URL (stable across
// playlist refresh and re-sort); a raw index would rot on every fetch.
function restoreLastSession() {
  const firstVisible = filterDisplayChannels(channels, getHiddenGroups(), 'all')[0];
  if (!firstVisible) {
    ui.showEmptyLogo('All groups are hidden — enable a group in Settings');
    return;
  }
  let idx = channels.indexOf(firstVisible);
  try {
    const s = getSettings();
    const at = findResumeIndex(channels, s && s.lastChannelUrl, getHiddenGroups());
    if (at >= 0) {
      const ch = channels[at];
      const g = (ch && ch.group) || 'Ungrouped';
      idx = at;
      const groups = ui.getGroups().map((x) => x.name);
      const savedView = s.lastGroup === 'all' ? 'All Channels' : s.lastGroup;
      if (savedView && groups.includes(savedView) && (savedView === 'All Channels' || savedView === g)) {
        ui.showGroupChannels(savedView);
      } else if (groups.includes(g)) {
        ui.showGroupChannels(g);
      } else {
        ui.showGroupChannels('All Channels');
      }
      selectedGroup = ui.getSelectedGroup();
    }
  } catch {}
  ui.selectChannel(idx, true);
}

function showEmptyState() {
  showPlayer();
  const active = getActivePlaylist();
  ui.showEmptyLogo(
    !active || !active.url
      ? 'No playlist yet — open Settings to add one and start watching'
      : 'This playlist has no channels — check the URL or try another',
  );
  const nameEl = document.getElementById('channel-name');
  if (nameEl) nameEl.textContent = 'No channels';
  const infoEl = document.getElementById('channel-info');
  if (infoEl) infoEl.textContent = 'Open Settings to add a playlist';
}

function showFirstRun() {
  // First launch (or fetch failure with nothing cached): land on the player
  // shell with its empty state — never strand the user on Settings. The
  // menu opens showing the Settings button, and a hint names the Blue key.
  channels = channels || [];
  startPlayer();
  ui.toggleRightSidebar();
  showBootSplash('Loading...');
  const s = getSettings();
  const fresh = (s.playlists || []).length === 0 && (s.channels || []).length === 0;
  if (fresh) {
    // True first install: offer the source choice directly, no hint toast.
    // Skip if the user already opened Settings meanwhile.
    hideBootSplash(BOOT_IDLE_HOLD_MS, () => {
      if (!settings.isVisible()) showOnboarding();
    });
    return;
  }
  hideBootSplashAndMaybeWhatsNew(BOOT_IDLE_HOLD_MS, () => {
    setTimeout(() => {
      if (!isWhatsNewOpen()) ui.showFirstRunHint();
    }, 1200);
  });
}

/* First-run source picker: Atlas Server, M3U playlist or Xtream login, straight into the
   matching Settings add form. Shown only on true first installs. */
const onboardingTypes = ['atlas', 'm3u', 'xtream'];
let onboardFocus = 0;

function isOnboardingOpen() {
  const el = document.getElementById('onboarding-modal');
  return el && !el.classList.contains('hidden');
}

function showOnboarding() {
  const modal = document.getElementById('onboarding-modal');
  if (!modal) return;
  // Fresh installs have no changelog to catch up on — don't stack What's New.
  markVersionSeen();
  onboardFocus = 0;
  modal.classList.remove('hidden');
  updateOnboardFocus();
}

function hideOnboarding() {
  const modal = document.getElementById('onboarding-modal');
  if (modal) modal.classList.add('hidden');
}

function updateOnboardFocus() {
  onboardingTypes.forEach((type, index) => {
    const button = document.getElementById('onboard-' + type);
    if (index === onboardFocus) button.setAttribute('data-focused', '');
    else button.removeAttribute('data-focused');
  });
}

function selectOnboarding() {
  const type = onboardingTypes[onboardFocus];
  hideOnboarding();
  showSettingsPage();
  settings.openAddForm(type);
}

function showPlayer() {
  if (hub && hub.visible()) return;
  document.body.style.overflow = '';
  const playerContainer = document.getElementById('player-container');
  if (playerContainer) playerContainer.classList.remove('hidden');
  const videoEl = document.getElementById('video');
  if (videoEl) videoEl.style.visibility = '';
  ui.showSidebarWithContent();
}

function showSettingsPage() {
  const playerContainer = document.getElementById('player-container');
  const nowPlaying = document.getElementById('now-playing');
  if (playerContainer) playerContainer.classList.add('hidden');
  if (nowPlaying) nowPlaying.classList.add('hidden');
  if (ui.isFullscreenMode()) {
    ui.exitFullscreenMode();
  }
  ui.closeAllOverlays();
  ui.stopCursorAutoHide();
  ui.stopInactivityTimer();
  document.body.style.overflow = 'hidden';
  settings.show();
}

// Readback forces style/layout (and with it, a composite) synchronously,
// so the tune veil is on screen before heavy teardown below.
function forcePaint() {
  try {
    void document.body.offsetHeight;
  } catch {}
}

let movie = null;
let movieTimer = null;
let titleTimer = null;
// Netflix/YouTube-style seek: consecutive quick seeks escalate 10s → 30s → 60s → 120s.
const SEEK_STEPS = [10, 30, 60, 120];
let seekStepIndex = 0;
let seekLastAt = 0;
let seekOverlayTimer = null;

function clearMovieTimer() {
  clearInterval(movieTimer);
  movieTimer = null;
}

function hideMovieControls() {
  clearMovieTimer();
  seekStepIndex = 0;
  seekLastAt = 0;
  clearTimeout(seekOverlayTimer);
  seekOverlayTimer = null;
  const overlay = document.getElementById('seek-overlay');
  if (overlay) overlay.classList.add('hidden');
  document.getElementById('movie-controls').classList.add('hidden');
}

function movieClock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const two = (n) => ('0' + n).slice(-2);
  return (hours ? hours + ':' : '') + two(minutes) + ':' + two(secs);
}

function showMovieControls() {
  // Re-showing the bar must not reset the seek streak or hide the overlay —
  // the pill from the last seek plays out while the bar re-appears.
  clearMovieTimer();
  if (!movie || ui.isSidebarOpen() || ui.isRightSidebarOpen()) return;
  const until = Date.now() + 5000;
  function update() {
    const state = player.moviePosition();
    if (!state || (!state.paused && Date.now() >= until)) return hideMovieControls();
    const { time, duration, paused } = state;
    document.getElementById('movie-time').textContent = movieClock(time);
    const remaining = Math.max(0, duration - time);
    document.getElementById('movie-remaining').textContent = duration > 0 ? '− ' + movieClock(remaining) : '';
    const percent = duration > 0 ? Math.max(0, Math.min(100, (100 * time) / duration)) : 0;
    document.getElementById('movie-progress').style.width = percent + '%';
    document.getElementById('movie-thumb').style.left = percent + '%';
    document.getElementById('movie-toggle').textContent = paused ? 'OK · Play' : 'OK · Pause';
  }
  document.getElementById('movie-title').textContent = [movie.name, movie.provider].filter(Boolean).join(' · ');
  document.getElementById('movie-controls').classList.remove('hidden');
  movieTimer = setInterval(update, 500);
  update();
}

function movieSeek(direction) {
  const now = Date.now();
  if (now - seekLastAt > 1500) seekStepIndex = 0;
  const step = SEEK_STEPS[seekStepIndex];
  const failed = () => ui.showTransientNotice('Seeking is unavailable for this stream.');
  const ok = player.seekMovie(direction * step, failed);
  if (!ok) {
    seekStepIndex = 0;
    seekLastAt = 0;
    return;
  }
  seekLastAt = now;
  seekStepIndex = Math.min(seekStepIndex + 1, SEEK_STEPS.length - 1);
  movieSeekOverlay(direction, step);
  showMovieControls();
}

function movieSeekOverlay(direction, step) {
  const overlay = document.getElementById('seek-overlay');
  const arrow = document.getElementById('seek-overlay-arrow');
  const label = document.getElementById('seek-overlay-step');
  if (!overlay || !arrow || !label) return;
  arrow.innerHTML = direction < 0 ? ICONS.replay10 : ICONS.forward10;
  label.textContent = (direction < 0 ? '− ' : '+ ') + step + 's';
  overlay.classList.remove('hidden');
  overlay.classList.remove('seek-pop');
  void overlay.offsetWidth;
  overlay.classList.add('seek-pop');
  clearTimeout(seekOverlayTimer);
  seekOverlayTimer = setTimeout(() => {
    if (overlay) overlay.classList.add('hidden');
  }, 1500);
}

let autoDiscovery = null;

async function handleChannelSelect(channel, source, alternatives, backups) {
  cancelNext();
  document.getElementById('radio-display').classList.add('hidden');
  document.getElementById('subtitle-btn').classList.add('hidden');
  clearInterval(progressTimer);
  tuneSucceeded = false;
  if (autoDiscovery) autoDiscovery.abort();
  autoDiscovery = null;
  // Record the tune intent FIRST (before the paint-delay await below): the
  // background refresh may land while this tune is still yielding, and it
  // needs the latest intent to decide on a fresh-URL re-tune.
  const mySeq = ++tuneSeq;
  currentIndex = channels.indexOf(channel);
  // Keep playlist identity stable for resume, sorting and channel navigation.
  hideMovieControls();
  const stream = atlasStream(channel.url);
  const path = channel.url.split(/[?#]/)[0];
  movie =
    !channel.radio &&
    !stream &&
    (channel.youtube || isAtlasVod(channel.url) || /\/(movie|series)\/|\.(mp4|mkv|mov|webm|m4v)$/i.test(path))
      ? channel
      : null;
  // Autoplay and session restore skip fullscreen. Keep the live title brief
  // there too, and never duplicate the movie controls with a second bar.
  clearTimeout(titleTimer);
  const titleBar = document.getElementById('now-playing');
  const previousLogo = titleBar.querySelector('.station-logo');
  if (previousLogo) previousLogo.remove();
  if (!movie) titleBar.insertBefore(channelLogo(channel), titleBar.firstChild);
  titleBar.classList.toggle('hidden', !!movie);
  if (!movie) titleTimer = setTimeout(() => titleBar.classList.add('hidden'), 3000);
  const automatic = alternatives !== undefined || shouldRankSources(stream, source);
  const playbackUrl = () => (stream && source !== undefined ? sourcePlaybackUrl(stream, source) : channel.url);
  ui.setAtlasStream(automatic ? atlasStream(sourcePlaybackUrl(stream, '')) : atlasStream(playbackUrl()), (name) => {
    const original = channels.find((entry) => entry.url === channel.url);
    if (original) handleChannelSelect(original, name);
    else ui.showTransientNotice('Channel no longer in playlist');
  });
  if (hub && channel.catalogItem) {
    const sourceButton = document.getElementById('atlas-sources-btn');
    sourceButton.classList.remove('hidden');
    sourceButton.innerHTML = 'Sources: ' + escapeHtml(channel.provider || '') + ' ' + ICONS.chevronRight;
    sourceButton.onclick = () => leavePlayback(true);
  }
  const favorite = document.getElementById('station-save-btn');
  favorite.classList.toggle('hidden', !hub || !channel.station);
  favorite.onclick = null;
  if (hub && channel.station) {
    const ref = stationItem(channel);
    const label = () => (hub.favorites.find(ref) ? ICONS.check + ' In My List' : '+ My List');
    favorite.innerHTML = label();
    favorite.onclick = () => {
      if (!hub.favorites.update(ref, !!hub.favorites.find(ref))) return ui.showTransientNotice('Storage full.');
      favorite.innerHTML = label();
    };
  }
  document.getElementById('refresh-channels-btn').classList.toggle('hidden', !!hub);
  // Latest tune intent (name+group survive token rotation; URLs don't).
  lastIntent = { name: channel.name, group: channel.group || 'Ungrouped' };
  // Hard visual reset FIRST: one clean narrative (name + Connecting…),
  // every stale pill/error/progress from the previous tune hidden at once.
  ui.resetTuneStatus(channel && channel.name);
  hideProgress();
  ui.setAudioTracks([]);
  // Force the veil + name through layout before the teardown/load below
  // runs — on Tizen the first paint can otherwise stall until load
  // resolves, leaving a bare logo with no indication of what's happening.
  forcePaint();
  // Drop the video plane at once: on Tizen it renders above the web layer,
  // so without this the old/black frame covers the loading veil.
  const tuneVideo = document.getElementById('video');
  if (tuneVideo) tuneVideo.style.visibility = 'hidden';
  // Let the veil paint before the teardown/load below blocks the main thread.
  // On TV the first paint can otherwise only happen after load resolves,
  // so users see black instead of the spinner + name.
  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    try {
      requestAnimationFrame(() => setTimeout(finish, 30));
    } catch {
      finish();
    }
    setTimeout(finish, 350); // safety: never stall tuning
  });
  // Fast-zap burst: a newer press arrived while the veil was painting — the
  // player belongs to it now, so bail before touching anything. The UI above
  // already shows the latest channel; only the load is skipped.
  if (tuneSuperseded(mySeq, tuneSeq)) return;
  if (automatic && !alternatives) {
    autoDiscovery = requestSources(stream, 8000);
    try {
      alternatives = rankedSourceNames(await autoDiscovery.result);
    } catch {
      // Discovery is optional. The server can still resolve its default URL.
      alternatives = [];
    }
    if (mySeq !== tuneSeq) return;
    autoDiscovery = null;
    source = alternatives.shift() || '';
  }
  const playback = source !== undefined ? { ...channel, url: playbackUrl() } : { ...channel };
  if (channel.catalogItem || channel.youtube) playback.onEnded = movieEnded;
  if (automatic && source) {
    ui.setAutomaticSource(source);
    // One attempt per unique name. Finish with normal server resolution so
    // playback still works if the catalog was incomplete or stale.
    playback.tryNextSource = () => {
      if (mySeq !== tuneSeq) return false;
      const original = channels.find((entry) => entry.url === channel.url);
      if (!original) return false;
      handleChannelSelect(original, alternatives.shift() || '', alternatives);
      return true;
    };
  }
  // Stamp the active playlist so Channel Source cards can show "last played".
  try {
    const s = getSettings();
    const idx = s.activePlaylistIndex;
    if (s.playlists[idx]) {
      s.playlists[idx].lastPlayedAt = new Date().toISOString();
      saveSettings({ playlists: s.playlists });
    }
  } catch {}
  // Resume: remember what was playing (URL is stable across refresh/sort).
  try {
    selectedGroup = ui.getSelectedGroup();
    if (!hub) saveSettings({ lastChannelUrl: channel.url, lastGroup: selectedGroup });
  } catch {}
  ui.setProxyToggleLabel(!!(getSettings().proxyChannels || {})[channel.url]);
  const ok = await player.loadChannel(playback);
  if (mySeq !== tuneSeq) return;
  if (!ok && playback.tryNextSource && playback.tryNextSource()) return;
  if (!ok && hub && channel.catalogItem && (channel.automaticMovie || backups)) {
    if (!backups) {
      ui.showTransientNotice('Checking other movie providers…');
      try {
        const result = await hub.request('sources', identity(channel.catalogItem));
        if (mySeq !== tuneSeq) return;
        backups = backupMovies(hub.base, channel, result.sources);
      } catch {
        backups = [];
      }
    }
    if (mySeq !== tuneSeq) return;
    if (backups.length) {
      const next = backups.shift();
      channels[currentIndex] = next;
      return handleChannelSelect(next, undefined, undefined, backups);
    }
    ui.showTransientNotice('No playable provider found. Press Down to choose a source.');
  }
  tuneSucceeded = ok === true;
  if (ok && hub && (channel.catalogItem || channel.youtube)) {
    if (channel.catalogItem && channel.resume > 0 && !player.getPlayer()) {
      const state = player.moviePosition();
      const failed = () => ui.showTransientNotice('Could not restore your position on this stream.');
      if (!state || !player.seekMovie(channel.resume - state.time, failed)) failed();
    }
    progressTimer = setInterval(rememberMovie, 10000);
  }
  if (ok && hub && channel.station) hub.recent.update(stationItem(channel));
  if (ok && channel.radio) {
    document.getElementById('radio-name').textContent = channel.name;
    document.getElementById('radio-display').classList.remove('hidden');
  }
  if (ok) {
    updateSubtitles();
    ui.setAudioTracks(player.getAudioTracks());
    if (hub && channel.catalogItem) applyMoviePreferences(channel, mySeq);
  }
  if (ok && movie) showMovieControls();
  if (!ok) {
    hideProgress();
    ui.hideBuffering();
    ui.showEmptyLogo('');
  } else if (!bufferingActive) {
    // Fast channel: loaded with nothing left to buffer — drop the name toast.
    ui.hideBuffering();
  } else {
    // Still buffering after load: veil is gone, first frame not up yet.
    // Keep the center brand with the channel name under it until playback.
    ui.showEmptyLogo(channel.name);
  }
  ui.setResolutions(player.getResolutions());
  const activeHeight = player.getActiveHeight();
  ui.setSelectedResolution(movie && movie.youtube && activeHeight ? activeHeight : 'auto');
}

let progressActive = false;

function showProgress(text) {
  const el = document.getElementById('progress-toast');
  if (!el) return;
  progressActive = true;
  el.classList.remove('hidden');
  document.getElementById('progress-text').textContent = text;
}

function updateProgressPercent(percent) {
  if (!progressActive) return;
  const el = document.getElementById('progress-text');
  if (el && typeof percent === 'number') {
    el.textContent = 'Reloading ' + percent + '%';
  }
}

function hideProgress() {
  progressActive = false;
  const el = document.getElementById('progress-toast');
  if (el) el.classList.add('hidden');
}

let lastBackTime = 0;

async function refreshChannelsInBackground() {
  const active = getActivePlaylist();
  if (!active || !active.url) return true;
  try {
    const newChannels = await fetchPlaylistWithRetry(active);
    applyFreshChannels(newChannels);
    // The boot tune ran on pre-refresh (possibly stale-token) URLs. If it
    // never got anywhere, re-tune the same channel with its fresh URL
    // instead of stranding the user on the brand screen. Working playback
    // is never touched.
    if (!autoDiscovery && !playbackStarted && !tuneSucceeded && lastIntent) {
      const at = findIntentIndex(channels, lastIntent);
      if (at >= 0) ui.selectChannel(at, true);
    }
    return true;
  } catch (e) {
    console.warn('Background playlist refresh failed:', e.message);
    return false;
  }
}

// Swap in a freshly fetched channel list (persist + sort + repaint).
function applyFreshChannels(newChannels) {
  saveSettings({ channels: newChannels, channelsFetched: new Date().toISOString() });
  sortChannels(newChannels);
  channels = newChannels;
  ui.refreshChannelList(channels);
}

// Expired-token recovery: the player retried the frozen channel URL and the
// server still says 403/401, so mint a fresh link via the playlist instead.
// Re-tunes by name+group (URLs rotate); falls back to one last same-URL
// load (no budget reset) so the normal advance path ends it if the link is
// truly dead. Never yanks the user back if they already moved on.
async function handleStaleToken(deadChannel) {
  try {
    if (!deadChannel || !lastIntent) return;
    const deadGroup = deadChannel.group || 'Ungrouped';
    if (deadChannel.name !== lastIntent.name || deadGroup !== lastIntent.group) return;
    let fresh = null;
    try {
      const active = getActivePlaylist();
      if (active && active.url) fresh = await fetchPlaylistWithRetry(active);
    } catch (e) {
      console.warn('Stale-token playlist refetch failed:', e.message);
    }
    if (fresh) {
      applyFreshChannels(fresh);
      const at = findIntentIndex(channels, lastIntent);
      if (at >= 0 && channels[at].url !== deadChannel.url) {
        ui.selectChannel(at, true);
        return;
      }
    }
    player.loadChannel(deadChannel);
  } catch (e) {
    console.warn('Stale-token recovery failed:', e.message);
  }
}

// Background refresh failed after retries: the cached list is still on
// screen — say so (with its date) instead of failing silently.
function showStaleCacheNotice() {
  let when = '';
  try {
    const iso = getSettings().channelsFetched;
    if (iso) when = ' from ' + new Date(iso).toLocaleDateString();
  } catch {}
  ui.showTransientNotice('Playlist update failed — using saved list' + when);
}

function registerTizenKeys() {
  if (!window.tizen || !window.tizen.tvinputdevice) return;
  const keys = [
    'ColorF0Red',
    'ColorF1Green',
    'ColorF2Yellow',
    'ColorF3Blue',
    'MediaPlayPause',
    'MediaPlay',
    'MediaPause',
    'MediaStop',
    'MediaFastForward',
    'MediaRewind',
    'MediaTrackNext',
    'MediaTrackPrevious',
    'ChannelUp',
    'ChannelDown',
  ];
  for (const key of keys) {
    try {
      window.tizen.tvinputdevice.registerKey(key);
    } catch {
      console.warn('Failed to register Tizen key:', key);
    }
  }
}

// CH Up/Down (and Prev/Next keys): retune to the adjacent channel in the
// current group view, wrapping around.
function zapChannel(step) {
  const displayChannels = getDisplayChannels();
  if (displayChannels.length === 0) return;
  const currentDisplayIdx = displayChannels.indexOf(channels[currentIndex]);
  const idx = currentDisplayIdx >= 0 ? currentDisplayIdx : 0;
  const target = (idx + step + displayChannels.length) % displayChannels.length;
  currentIndex = channels.indexOf(displayChannels[target]);
  ui.selectChannel(currentIndex, true);
}

function confirmExit() {
  ui.showConfirmDialog('Exit the app?', (confirmed) => {
    if (confirmed) {
      if (window.tizen && window.tizen.application) {
        try {
          window.tizen.application.getCurrentApplication().exit();
        } catch {}
      } else {
        window.close();
      }
    }
  });
}

function handleRemoteAction(action, value) {
  if (action === 'back') {
    const now = Date.now();
    if (now - lastBackTime < 600) return;
    lastBackTime = now;
  }
  if (isOnboardingOpen()) {
    switch (action) {
      case 'left':
      case 'right':
      case 'up':
      case 'down':
        onboardFocus =
          (onboardFocus + (action === 'left' || action === 'up' ? -1 : 1) + onboardingTypes.length) %
          onboardingTypes.length;
        updateOnboardFocus();
        break;
      case 'select':
        selectOnboarding();
        break;
      case 'back':
        hideOnboarding();
        break;
      default:
        break;
    }
    return;
  }
  if (isWhatsNewOpen()) {
    switch (action) {
      case 'select':
      case 'back':
        closeWhatsNew();
        break;
    }
    return;
  }
  if (ui.isDialogOpen()) {
    switch (action) {
      case 'left':
      case 'right':
        ui.dialogNavigate(action === 'right' ? 1 : -1);
        break;
      case 'up':
      case 'down':
        ui.dialogNavigate(action === 'down' ? 1 : -1);
        break;
      case 'select':
        ui.dialogSelect();
        break;
      case 'back':
        ui.hideConfirmDialog();
        break;
      default:
        break;
    }
    return;
  }

  if (settings.isVisible()) {
    switch (action) {
      case 'up':
        settings.navigate(-1);
        break;
      case 'down':
        settings.navigate(1);
        break;
      case 'left':
        settings.navigateNav(-1);
        break;
      case 'right':
        settings.navigateNav(1);
        break;
      case 'select':
        settings.selectFocused();
        break;
      case 'back':
        settings.hide();
        refreshProxyMenu();
        ui.refreshGroupVisibility();
        selectedGroup = ui.getSelectedGroup();
        if (hub && hub.visible()) return;
        // BUG-018: with no playlist yet, initialize the empty shell so the
        // sidebars and Settings stay reachable.
        if (channels && channels.length > 0) {
          showPlayer();
        } else {
          startPlayer();
        }
        ui.stopInactivityTimer();
        break;
    }
    return;
  }

  if (pendingNext) {
    if (action === 'select' || action === 'play') playNext();
    else if (action === 'back' || action === 'stop') leavePlayback();
    return;
  }
  if (hub && hub.visible()) {
    hub.key(action);
    return;
  }

  if (ui.isRightSidebarOpen()) {
    switch (action) {
      case 'up':
        ui.rightSidebarNavigateUp();
        break;
      case 'down':
        ui.rightSidebarNavigateDown();
        break;
      case 'select':
        ui.rightSidebarSelect();
        break;
      case 'back':
        if (ui.closeAtlasSources()) return;
        ui.toggleRightSidebar();
        return;
      case 'left':
        ui.toggleRightSidebar();
        ui.toggleSidebar();
        break;
      case 'right':
        break;
      case 'channelUp':
        ui.toggleRightSidebar();
        zapChannel(1);
        break;
      case 'channelDown':
        ui.toggleRightSidebar();
        zapChannel(-1);
        break;
      default:
        break;
    }
    return;
  }

  if (ui.isSidebarOpen()) {
    const mode = ui.getSidebarMode();
    if (mode === 'search') {
      switch (action) {
        case 'up':
          ui.searchNavigate(-1);
          break;
        case 'down':
          ui.searchNavigate(1);
          break;
        case 'select':
          ui.searchSelect();
          break;
        case 'back':
          ui.exitSearch();
          break;
        case 'number':
          break; // typed into the search box natively
        default:
          break;
      }
      return;
    }
    if (mode === 'groups') {
      switch (action) {
        case 'up':
          ui.navigateGroupUp();
          break;
        case 'down':
          ui.navigateGroupDown();
          break;
        case 'channelUp':
          ui.navigateGroupDown();
          break;
        case 'channelDown':
          ui.navigateGroupUp();
          break;
        case 'select':
          ui.selectFocusedGroup();
          break;
        case 'left':
          break;
        case 'right':
          ui.toggleSidebar();
          ui.toggleRightSidebar();
          break;
        case 'back':
          ui.toggleSidebar();
          break;
        case 'number':
          ui.jumpToNumber(value);
          break;
        default:
          break;
      }
    } else {
      switch (action) {
        case 'up':
          ui.navigateUp();
          break;
        case 'down':
          ui.navigateDown();
          break;
        case 'channelUp':
          ui.navigateDown();
          break;
        case 'channelDown':
          ui.navigateUp();
          break;
        case 'select':
          ui.selectFocused();
          break;
        case 'left':
          if (ui.getGroups().length > 0) {
            ui.showGroupList();
          } else {
            ui.toggleSidebar();
          }
          break;
        case 'right':
          ui.toggleSidebar();
          ui.toggleRightSidebar();
          break;
        case 'back':
          ui.toggleSidebar();
          break;
        case 'playpause':
          player.togglePlay();
          break;
        case 'number':
          ui.jumpToNumber(value);
          break;
        case 'reload':
          player.reloadChannel();
          break;
        default:
          break;
      }
    }
    selectedGroup = ui.getSelectedGroup();
    currentIndex = ui.getCurrentIndex();
    return;
  }

  if (hub && (action === 'back' || action === 'stop' || (movie && action === 'up'))) {
    leavePlayback();
    return;
  }
  if (hub && channels[currentIndex] && channels[currentIndex].radio && action === 'select') action = 'playpause';
  // Only intercept full-screen movie controls, never menu navigation or live TV.
  if (movie) {
    if (['left', 'right', 'rewind', 'forward'].includes(action)) {
      movieSeek(action === 'left' || action === 'rewind' ? -1 : 1);
      return;
    }
    if (action === 'select') action = 'playpause';
    if (action === 'back') action = 'stop';
    if (action === 'up') action = 'left';
    if (action === 'down') action = 'right';
    hideMovieControls();
  }

  switch (action) {
    case 'up':
    case 'rewind':
    case 'prev':
      zapChannel(-1);
      break;
    case 'down':
    case 'forward':
    case 'next':
    case 'channelUp':
      zapChannel(1);
      break;
    case 'channelDown':
      zapChannel(-1);
      break;
    case 'left':
      ui.toggleSidebar();
      break;
    case 'right':
      ui.toggleRightSidebar();
      break;
    case 'select':
      ui.toggleSidebar();
      break;
    case 'back':
      confirmExit();
      break;
    case 'playpause':
    case 'play':
    case 'pause':
      player.togglePlay(action);
      rememberMovie();
      if (movie) showMovieControls();
      break;
    case 'stop':
      rememberMovie();
      movie = null;
      lastIntent = null;
      ++tuneSeq;
      if (autoDiscovery) autoDiscovery.abort();
      autoDiscovery = null;
      player.stop();
      ui.showEmptyLogo('Playback stopped — pick a channel to watch');
      ui.toggleSidebar();
      break;
    case 'red':
      // Reserved for future use
      break;
    case 'green':
      if (!ui.isSidebarOpen()) {
        ui.toggleSidebar();
      } else if (ui.getSidebarMode() !== 'groups' && ui.getGroups().length > 0) {
        ui.showGroupList();
      }
      break;
    case 'yellow':
      // Reserved for future use
      break;
    case 'blue':
      showSettingsPage();
      break;
    case 'number':
      ui.jumpToNumber(value, true);
      break;
    case 'reload':
      player.reloadChannel();
      break;
    default:
      break;
  }
}

function sortChannels(ch) {
  if (!ch || !ch.length) return;
  // Provider order (default): keep playlist file order. A–Z is opt-in.
  if (getSettings().channelSort !== 'name') return;
  ch.sort((a, b) => {
    if (!a || !b) return 0;
    // Sort by group first, then alphabetically by name within group
    const aGroup = (a.group || 'Ungrouped').toLowerCase();
    const bGroup = (b.group || 'Ungrouped').toLowerCase();
    if (aGroup !== bGroup) return aGroup.localeCompare(bGroup);
    return (a.name || '').localeCompare(b.name || '');
  });
}

export async function refreshChannels() {
  const active = getActivePlaylist();
  if (active && active.url) {
    try {
      const newChannels = await fetchPlaylistEntry(active);
      saveSettings({ channels: newChannels, channelsFetched: new Date().toISOString() });
      sortChannels(newChannels);
      channels = newChannels;
      ui.refreshChannelList(channels);
    } catch (e) {
      console.warn('Failed to refresh from playlist:', e.message);
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
