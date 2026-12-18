// Native playback via Samsung AVPlay (webapis.avplay).
// Fallback for (a) streams the browser decoder cannot render (e.g. interlaced
// MBAFF H264 — buffering completes, zero frames painted, no Shaka error) and
// (b) loads the browser stack cannot complete (e.g. CORS-blocked relays — the
// native pipeline ignores CORS, same as standalone players). The native path
// is tried once per URL; failures are recorded so it never loops.
// Absent outside Tizen (desktop dev) — every function guards and no-ops.

let avObject = null;
let bufferingCallback = null;
let errorCallback = null;
let readyResolve = null;
let readyTimer = null;
let firstFrameSeen = false;
// BUG-020 regression guard: never touch the native instance unless we
// actually opened it — a stray stop()/close() on every channel load hung
// all playback on some firmwares.
let active = false;
let sessionId = 0;

export function isAvailable() {
  try {
    return typeof window !== 'undefined' && !!window.webapis && !!window.webapis.avplay;
  } catch {
    return false;
  }
}

function el() {
  if (!avObject) avObject = document.getElementById('avplayer');
  return avObject;
}

function clearReadyTimer() {
  if (readyTimer) {
    clearTimeout(readyTimer);
    readyTimer = null;
  }
}

function resolveReady(ok) {
  clearReadyTimer();
  const cb = readyResolve;
  readyResolve = null;
  if (cb) cb(ok);
}

export function onBuffering(callback) {
  bufferingCallback = callback;
}

export function onError(callback) {
  errorCallback = callback;
}

// Opens url natively. Resolves true once the first frame plays, false on
// error/timeout. Rejects never — always resolves.
export function play(url, { userAgent, referer, timeoutMs = 15000, onEnded } = {}) {
  return new Promise((resolve) => {
    if (!isAvailable()) {
      resolve(false);
      return;
    }
    stop();
    const generation = sessionId;
    const obj = el();
    if (!obj) {
      resolve(false);
      return;
    }
    obj.classList.remove('hidden');
    firstFrameSeen = false;
    readyResolve = resolve;
    try {
      const avplay = window.webapis.avplay;
      // Configure the opened session (IDLE), not the unopened player (NONE).
      avplay.open(url);
      active = true;
      try {
        if (userAgent) avplay.setStreamingProperty('USER_AGENT', userAgent);
        if (referer) avplay.setStreamingProperty('REFERRER', referer);
      } catch {}
      avplay.setListener({
        onbufferingstart: () => {
          if (generation !== sessionId) return;
          if (bufferingCallback) bufferingCallback(true);
        },
        onbufferingprogress: (percent) => {
          if (generation !== sessionId) return;
          if (bufferingCallback) bufferingCallback(true, percent);
        },
        onbufferingcomplete: () => {
          if (generation !== sessionId) return;
          if (bufferingCallback) bufferingCallback(false);
        },
        oncurrentplaytime: () => {
          if (generation !== sessionId) return;
          if (!firstFrameSeen) {
            firstFrameSeen = true;
            if (bufferingCallback) bufferingCallback(false);
            resolveReady(true);
          }
        },
        onerror: (type) => {
          if (generation !== sessionId) return;
          if (errorCallback) errorCallback(type);
          resolveReady(false);
        },
        onstreamcompleted: () => {
          if (generation !== sessionId) return;
          resolveReady(true);
          if (onEnded) onEnded();
        },
      });
      avplay.setDisplayRect(0, 0, 1920, 1080);
      avplay.prepareAsync(
        () => {
          if (generation !== sessionId) return;
          try {
            avplay.play();
          } catch {
            resolveReady(false);
          }
        },
        () => {
          if (generation === sessionId) resolveReady(false);
        },
      );
      readyTimer = setTimeout(() => resolveReady(firstFrameSeen), timeoutMs);
    } catch {
      resolveReady(false);
    }
  });
}

export function pause() {
  try {
    if (active && isAvailable()) window.webapis.avplay.pause();
  } catch {}
}

export function resume() {
  try {
    if (active && isAvailable()) window.webapis.avplay.play();
  } catch {}
}

export function stop() {
  sessionId++;
  resolveReady(false);
  firstFrameSeen = false;
  if (active) {
    active = false;
    try {
      if (isAvailable()) {
        window.webapis.avplay.stop();
        window.webapis.avplay.close();
      }
    } catch {}
  }
  const obj = avObject || document.getElementById('avplayer');
  if (obj) obj.classList.add('hidden');
}

// AVPlay uses milliseconds; expose seconds like HTMLMediaElement.
export function position() {
  if (!active || !isAvailable()) return null;
  try {
    const api = window.webapis.avplay;
    return { time: api.getCurrentTime() / 1000, duration: api.getDuration() / 1000 };
  } catch {
    return null;
  }
}

export function seek(seconds, onFailure) {
  if (!active || !isAvailable()) return false;
  try {
    const api = window.webapis.avplay;
    const session = errorCallback;
    api.seekTo(
      // Samsung rejects an exact zero seek; 1 ms is the nearest safe start.
      Math.max(1, Math.round(seconds * 1000)),
      () => {},
      () => {
        if (active && session === errorCallback) onFailure();
      },
    );
    return true;
  } catch {
    return false;
  }
}

export function tracks(type) {
  if (!active || !isAvailable()) return [];
  try {
    const api = window.webapis.avplay;
    const selected = api.getCurrentStreamInfo().find((t) => t.type === type);
    return api
      .getTotalTrackInfo()
      .filter((t) => t.type === type)
      .map((t) => {
        let extra = {};
        try {
          extra = JSON.parse(t.extra_info);
        } catch {}
        return {
          id: t.index,
          language: extra.language || extra.track_lang || '',
          active: !!selected && selected.index === t.index,
        };
      });
  } catch {
    return [];
  }
}

export function selectTrack(type, id) {
  if (!active || !isAvailable()) return false;
  try {
    const api = window.webapis.avplay;
    if (id !== null) api.setSelectTrack(type, id);
    if (type === 'TEXT') api.setSilentSubtitle(id === null);
    return true;
  } catch {
    return false;
  }
}
