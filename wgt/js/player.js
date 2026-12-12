/* Atlas Client — media player (video / audio) with OSD, TV controls and a
   source (kaynaklar) panel that lets the user switch streams/providers. */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const icons = () => window.AtlasIcons;

  const ROOT = document.getElementById('player');
  const VIDEO = document.getElementById('player-video');
  const AUDIO = document.getElementById('player-audio');
  const OSD = document.getElementById('player-osd');
  const OSDTitle = document.getElementById('osd-title');
  const OSDSub = document.getElementById('osd-sub');
  const OSDArt = document.getElementById('osd-art');
  const ProgressFill = document.getElementById('osd-progress-fill');
  const ProgressHandle = document.getElementById('osd-progress-handle');
  const OsdProgress = document.getElementById('osd-progress');
  const OsdBack = document.getElementById('osd-back');
  const OsdPlayPause = document.getElementById('osd-playpause');
  const OsdStop = document.getElementById('osd-stop');
  const OSDSources = document.getElementById('osd-sources');
  const Status = document.getElementById('player-status');

  let hls = null;
  let rafId = 0;
  let osdHideTimer = 0;
  let sourcesPanel = null;
  let sourcesList = null;

  let state = {
    current: null,
    playing: false,
    isLive: false,
    mode: null,
    sources: null,        // { label, items, load, onSelect, currentPref, open, loading, activeIndex }
    continueArgs: null,   // continue-watching args (non-live video plays only)
    resumeKey: null,
    resumeSeek: null,     // ms to seek once metadata is known
    provider: null,
    feedbackRecorded: false,  // source success recorded this play
    lastContinueMs: 0,
    onNext: null,
    nextTimer: null,
    nextEl: null,
  };

  function iconRefresh() {
    OsdPlayPause.innerHTML = icons().icon(state.playing ? 'pause' : 'play', 34);
    OsdBack.innerHTML = icons().icon('close', 24);
    OsdStop.innerHTML = icons().icon('stop', 24);
  }

  function setStatus(msg, error) {
    if (!msg) { Status.classList.add('hidden'); Status.textContent = ''; return; }
    Status.classList.remove('hidden');
    Status.classList.toggle('error', !!error);
    Status.textContent = msg;
  }

  function hideOsdTimer() {
    clearTimeout(osdHideTimer);
    osdHideTimer = setTimeout(() => OSD.classList.add('osd-hidden'), 3500);
  }

  function showOsd() {
    OSD.classList.remove('osd-hidden');
    hideOsdTimer();
  }

  function progressLoop() {
    cancelAnimationFrame(rafId);
    const tick = () => {
      if (!document.hidden) {
        if (state.mode === 'video') updateProgress(VIDEO);
        else if (state.mode === 'audio') updateProgress(AUDIO);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function updateProgress(el) {
    if (!el || isNaN(el.duration) || !isFinite(el.duration) || el.duration === 0) {
      // Live stream or unknown duration
      ProgressFill.style.width = state.playing ? '100%' : '0%';
      ProgressFill.style.background = 'linear-gradient(90deg, #F59879, #7DD3FC)';
      ProgressHandle.style.left = '100%';
      OSDArt.classList.add('live-badge');
      OSDArt.textContent = '';
      return;
    }
    const pct = Math.min(100, (el.currentTime / el.duration) * 100);
    ProgressFill.style.width = pct + '%';
    ProgressFill.style.background = 'linear-gradient(90deg, #F59879, #F8B477)';
    ProgressHandle.style.left = pct + '%';
    OSDArt.classList.remove('live-badge');
  }

  function setMeta(meta) {
    if (!meta) return;
    OSDTitle.textContent = meta.title || 'Now playing';
    OSDSub.textContent = meta.sub || '';
    if (meta.art) {
      OSDArt.src = meta.art;
      OSDArt.classList.add('show');
    } else {
      OSDArt.removeAttribute('src');
      OSDArt.classList.remove('show');
    }
  }

  /* ── Kaynaklar (sources) panel ──────────────────────────────── */

  function normalizeSources(opts) {
    if (!opts) return null;
    const s = opts.sources;
    if (!s) return null;
    if (typeof s.onSelect !== 'function') return null;
    return {
      label: s.label || 'Kaynaklar',
      items: Array.isArray(s.items) ? s.items.slice() : null,   // null = lazy (loaded on open)
      load: typeof s.load === 'function' ? s.load : null,
      onSelect: s.onSelect,
      currentPref: s.currentPref !== undefined ? s.currentPref : null,
      open: false,
      loading: false,
      activeIndex: 0,
    };
  }

  function buildSourcesPanel() {
    if (sourcesPanel) return;
    const panel = document.createElement('div');
    panel.className = 'player-sources hidden';
    panel.id = 'player-sources';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Kaynaklar');
    panel.innerHTML = '<div class="player-sources-head">'
      + '<span class="player-sources-title">' + icons().icon('list', 20) + '<span id="player-sources-label">Kaynaklar</span></span>'
      + '<span class="player-sources-hint">↑↓ navigate · Enter select · Back close</span>'
      + '</div>'
      + '<div class="player-sources-list" id="player-sources-list"></div>';
    ROOT.appendChild(panel);
    sourcesPanel = panel;
    sourcesList = panel.querySelector('#player-sources-list');
  }

  // Toggle the Kaynaklar panel from the always-visible pill.
  if (OSDSources) {
    OSDSources.addEventListener('click', () => {
      const s = state.sources;
      if (s && s.open) closeSourcesPanel();
      else openSourcesPanel();
    });
  }

  function updateSourcesPill() {
    if (!OSDSources) return;
    const s = state.sources;
    if (!s || !s.onSelect) { OSDSources.classList.add('hidden'); return; }
    OSDSources.classList.remove('hidden');
    OSDSources.innerHTML = icons().icon('list', 18) + '<span>' + util().escapeHtml(s.label || 'Kaynaklar') + '</span>';
    OSDSources.classList.toggle('active', !!s.open);
  }

  function hideSourcesPanel() {
    if (sourcesPanel) sourcesPanel.classList.add('hidden');
    if (state.sources) state.sources.open = false;
    updateSourcesPill();
  }

  function renderSourcesLoading() {
    if (!sourcesList) return;
    sourcesList.innerHTML = '<div class="player-sources-loading"><div class="spinner"></div><div>Finding available sources…</div></div>';
  }

  function renderSourcesError() {
    if (!sourcesList) return;
    sourcesList.innerHTML = '<div class="player-sources-empty">Could not load sources.</div>';
  }

  function isItemCurrent(s, it) {
    if (!s || !it) return false;
    if (it.current === true) return true;
    if (s.currentPref !== undefined && s.currentPref !== null) {
      if (it.pref !== undefined && it.pref === s.currentPref) return true;
      if (it.id !== undefined && it.id === s.currentPref) return true;
    }
    return false;
  }

  function renderSourcesList(items) {
    if (!sourcesList) return;
    const s = state.sources;
    if (!items || !items.length) {
      sourcesList.innerHTML = '<div class="player-sources-empty">No active sources found.</div>';
      return;
    }
    sourcesList.innerHTML = items.map((it, i) => {
      const dot = it.alive === false ? 'dead' : (it.health && it.health !== 'unknown' ? it.health : (it.alive ? 'ok' : 'unknown'));
      return '<button class="player-source-row' + (i === (s ? s.activeIndex : 0) ? ' active' : '') + '" data-idx="' + i + '" type="button">'
        + '<span class="health-dot ' + dot + '"></span>'
        + '<span class="player-source-main"><span class="player-source-title">' + util().escapeHtml(it.title || 'Source') + '</span>'
        + (it.sub ? '<span class="player-source-sub">' + util().escapeHtml(it.sub) + '</span>' : '') + '</span>'
        + (isItemCurrent(s, it) ? '<span class="player-source-current">current</span>' : '')
        + '</button>';
    }).join('');
    sourcesList.querySelectorAll('.player-source-row').forEach(row => {
      row.addEventListener('click', () => activateSource(row.dataset.idx));
    });
  }

  function currentIndex(items) {
    const s = state.sources;
    if (!items || !items.length) return 0;
    const idx = items.findIndex(it => isItemCurrent(s, it));
    return idx >= 0 ? idx : 0;
  }

  function updateActiveRow() {
    const s = state.sources;
    if (!s || !sourcesList) return;
    const rows = sourcesList.querySelectorAll('.player-source-row');
    rows.forEach((row, i) => row.classList.toggle('active', i === s.activeIndex));
    const act = sourcesList.querySelector('.player-source-row.active');
    if (act) { try { act.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
  }

  async function openSourcesPanel() {
    const s = state.sources;
    if (!s || !s.onSelect) return;
    buildSourcesPanel();
    s.open = true;
    sourcesPanel.classList.remove('hidden');
    OSDSources.classList.add('active');
    const labelEl = document.getElementById('player-sources-label');
    if (labelEl) labelEl.textContent = s.label || 'Kaynaklar';
    showOsd();
    if (s.items !== null && s.items.length) {
      s.activeIndex = currentIndex(s.items);
      renderSourcesList(s.items);
      updateActiveRow();
      return;
    }
    // Lazy path: show spinner, then load.
    s.loading = true;
    s.activeIndex = 0;
    renderSourcesLoading();
    try {
      const items = s.load ? await s.load() : [];
      if (state.sources !== s) return;   // replay happened while loading
      s.loading = false;
      s.items = Array.isArray(items) ? items.slice() : [];
      s.activeIndex = currentIndex(s.items);
      renderSourcesList(s.items);
      updateActiveRow();
    } catch (e) {
      if (state.sources !== s) return;
      s.loading = false;
      renderSourcesError();
    }
  }

  function moveSources(delta) {
    const s = state.sources;
    if (!s || !s.open || !s.items || !s.items.length) return;
    s.activeIndex = (s.activeIndex + delta + s.items.length) % s.items.length;
    updateActiveRow();
  }

  function activateSource(idx) {
    const s = state.sources;
    if (!s || !s.open || !s.items || !s.items.length) return;
    const i = parseInt(idx, 10);
    if (isNaN(i) || i < 0 || i >= s.items.length) return;
    const item = s.items[i];
    closeSourcesPanel();
    try {
      const res = s.onSelect(item);
      if (res && typeof res.catch === 'function') res.catch(err => console.error('source switch failed', err));
    } catch (e) {
      console.error('source switch failed', e);
    }
  }

  function closeSourcesPanel() {
    const s = state.sources;
    if (s) s.open = false;
    if (sourcesPanel) sourcesPanel.classList.add('hidden');
    if (OSDSources) OSDSources.classList.remove('active');
  }

  function recordSourceOnceReady() {
    if (state.feedbackRecorded) return;
    state.feedbackRecorded = true;
    recordSourceFeedback(state.provider, true);
    window.dispatchEvent(new CustomEvent('atlas:playback-ready', { detail: { url: state.current ? state.current.url : undefined } }));
  }

  function getResumeMs(key) {
    if (!key) return 0;
    const s = store();
    if (!s) return 0;
    try { return Math.max(0, Number(s.getResume(key)) || 0); } catch (e) { return 0; }
  }

  function maybeSeekResume() {
    const targetMs = state.resumeSeek;
    if (!targetMs || targetMs < 10000) return;
    if (state.mode !== 'video') return;
    try {
      const targetSec = targetMs / 1000;   // store is ms, video.currentTime is seconds
      if (isFinite(VIDEO.duration) && VIDEO.duration > 0) {
        VIDEO.currentTime = Math.min(targetSec, Math.max(0, VIDEO.duration - 1));
      } else {
        VIDEO.currentTime = targetSec;
      }
      state.resumeSeek = 0;
    } catch (e) {}
  }

  /* ── HLS / video / audio ──────────────────────────────────────── */

  function teardownHls() {
    if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
  }

  function teardownVideo() {
    teardownHls();
    try { VIDEO.pause(); } catch (e) {}
    try {
      for (const track of Array.from(VIDEO.querySelectorAll('track'))) track.remove();
    } catch (e) {}
    VIDEO.removeAttribute('src');
    VIDEO.load();
  }

  function teardownAudio() {
    try { AUDIO.pause(); } catch (e) {}
    AUDIO.removeAttribute('src');
    AUDIO.load();
  }

  function show() {
    ROOT.classList.remove('hidden');
    document.body.classList.add('player-open');
    try { if (window.Atlas && window.Atlas.focus) window.Atlas.focus.clearFocus(); } catch (e) {}
    showOsd();
    progressLoop();
  }

  function hide() {
    cancelAnimationFrame(rafId);
    ROOT.classList.add('hidden');
    document.body.classList.remove('player-open');
    clearTimeout(osdHideTimer);
  }

  /**
   * Play a video URL (VOD / live TV / video media).
   * meta: { title, sub, art, subs: [{url, label, lang, default}] }
   * opts.sources: { label, items[]|load(), onSelect, currentPref } — Kaynaklar panel.
   * opts.resumeKey / opts.resumeMs — seek to resume position once metadata is known.
   * opts.continueWatching — args { mediaType, tmdbId, title, originalTitle, year, season, episode,
   *   posterUrl, backdropUrl, subtitle, totalEpisodes, seasonEpisodeCounts } — saved every ~10s,
   *   updated on pause/stop, and completed on end.
   * opts.provider — stream provider id used for reliability feedback (record on ready/error).
   */
  async function playVideo(url, meta, opts = {}) {
    const resolvedState = { url, meta };
    teardownVideo();
    setStatus('Loading…');
    state.current = { ...meta, url };
    state.mode = 'video';
    state.isLive = !!opts.isLive;
    state.sources = normalizeSources(opts);
    state.continueArgs = (!state.isLive && opts.continueWatching) ? Object.assign({}, opts.continueWatching) : null;
    state.resumeKey = opts.resumeKey || (state.isLive ? null : (state.continueArgs && store() ? store().resumeKeyOf(state.continueArgs.mediaType, state.continueArgs.tmdbId, state.continueArgs.season, state.continueArgs.episode) : null));
    state.resumeSeek = state.isLive ? null : getResumeMs(state.resumeKey);
    state.provider = opts.provider || null;
    state.feedbackRecorded = false;
    state.lastContinueMs = 0;
    state.onNext = (typeof opts.onNext === 'function') ? opts.onNext : null;
    clearAutoNext();
    hideSourcesPanel();
    setMeta(meta);
    OSD.classList.remove('osd-hidden');
    show();

    // Add <track> subtitle elements
    const subs = (meta && meta.subs) || opts.subs || [];
    for (const sub of subs) {
      if (!sub || !sub.url) continue;
      try {
        const track = document.createElement('track');
        track.src = sub.url;
        track.kind = sub.kind || 'subtitles';
        track.label = sub.label || 'Subtitles';
        track.srclang = sub.lang || 'en';
        if (sub.default) track.default = true;
        VIDEO.appendChild(track);
      } catch (e) {}
    }

    // Use native HLS if the device supports it, else hls.js.
    // For server-derived streams (/stream/resolve, /live/stream) we cannot tell by URL
    // whether the response is HLS or a direct MP4/TS — sniff the content type first.
    const nativeHls = VIDEO.canPlayType && VIDEO.canPlayType('application/vnd.apple.mpegurl');
    let isHls = /\.m3u8(\?|$)/i.test(url) || opts.hls === true;
    const serverDerived = /\/(stream|live)\/resolve?/i.test(url) || /\/live\/stream\?/i.test(url);
    if (serverDerived && !nativeHls) {
      try {
        const res = await fetch(url, { method: 'HEAD', credentials: 'omit', cache: 'no-cache' });
        const ct = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
        isHls = /mpegurl|vnd\.apple\.mpegurl/i.test(ct);
      } catch (e) { isHls = false; }
    }
    if (isHls && !nativeHls && typeof Hls !== 'undefined' && Hls.isSupported()) {
      hls = new Hls({ debug: false, enableWorker: true, lowLatencyMode: !!opts.isLive });
      hls.loadSource(url);
      hls.attachMedia(VIDEO);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setStatus('');
        maybeSeekResume();
        recordSourceOnceReady();
        VIDEO.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (evt, data) => {
        if (data && data.fatal) {
          setStatus('Playback error: ' + (data.details || 'stream failed'), true);
          recordSourceFeedback(state.provider, false);
          window.dispatchEvent(new CustomEvent('atlas:playback-error', { detail: { reason: data.details } }));
        }
      });
    } else {
      VIDEO.src = url;
      VIDEO.addEventListener('canplay', () => {
        setStatus('');
        maybeSeekResume();
        recordSourceOnceReady();
        VIDEO.play().catch(() => {});
      }, { once: true });
      VIDEO.addEventListener('loadedmetadata', () => { maybeSeekResume(); }, { once: true });
      VIDEO.addEventListener('error', () => {
        setStatus('Cannot play this stream (unsupported codec or unreachable server)', true);
        recordSourceFeedback(state.provider, false);
        window.dispatchEvent(new CustomEvent('atlas:playback-error', { detail: {} }));
      }, { once: true });
      VIDEO.play().catch(() => {});
    }

    updateSourcesPill();
    return resolvedState;
  }

  /**
   * Play an audio stream (radio / music / local audio). audio can also show artwork.
   */
  async function playAudio(url, meta, opts = {}) {
    teardownAudio();
    setStatus('Loading…');
    state.current = { ...meta, url };
    state.mode = 'audio';
    state.isLive = !!opts.isLive;
    state.sources = null;
    hideSourcesPanel();
    setMeta(meta);
    show();
    AUDIO.src = url;
    AUDIO.addEventListener('canplay', () => { setStatus(''); AUDIO.play().catch(() => {}); }, { once: true });
    AUDIO.addEventListener('error', () => {
      setStatus('Cannot stream audio', true);
      window.dispatchEvent(new CustomEvent('atlas:playback-error', { detail: {} }));
    }, { once: true });
    try { await AUDIO.play(); } catch (e) { /* browser will retry in canplay */ }
    updateSourcesPill();
    return state.current;
  }

  function toggle() {
    if (state.mode === 'video') {
      if (VIDEO.paused) { VIDEO.play().catch(() => {}); } else { VIDEO.pause(); }
    } else if (state.mode === 'audio') {
      if (AUDIO.paused) { AUDIO.play().catch(() => {}); } else { AUDIO.pause(); }
    }
  }

  function seek(delta) {
    const el = state.mode === 'video' ? VIDEO : AUDIO;
    if (!el || !isFinite(el.duration)) return;
    el.currentTime = Math.max(0, Math.min(el.duration, el.currentTime + delta));
  }

  function stop() {
    // Save continue-watching at the moment of stopping (Android disposes similarly).
    if (state.continueArgs) {
      try {
        const el = state.mode === 'video' ? VIDEO : AUDIO;
        const pos = el ? (el.currentTime || 0) * 1000 : 0;
        const dur = el && isFinite(el.duration) ? el.duration * 1000 : 0;
        state.lastContinueMs = 0;
        saveContinueWatchingNow();
      } catch (e) {}
    }
    teardownVideo();
    teardownAudio();
    setStatus('');
    state.current = null; state.playing = false; state.mode = null;
    state.continueArgs = null; state.resumeKey = null; state.resumeSeek = null; state.provider = null;
    state.feedbackRecorded = false; state.lastContinueMs = 0; state.onNext = null;
    clearAutoNext();
    closeSourcesPanel();
    state.sources = null;
    hideSourcesPanel();
    updateSourcesPill();
    hide();
    iconRefresh();
    window.dispatchEvent(new CustomEvent('atlas:playback-end'));
  }

  function store() { return window.Atlas && window.Atlas.store ? window.Atlas.store : null; }

  function clearAutoNext() {
    if (state.nextTimer) { clearInterval(state.nextTimer); state.nextTimer = null; }
    if (state.nextEl) { state.nextEl.remove(); state.nextEl = null; }
  }

  // Auto-next countdown overlay — appears when a series/anime episode finishes.
  function showAutoNextCountdown(args, next) {
    clearAutoNext();
    if (!args || !next) return;
    const playerRoot = document.getElementById('player');
    if (!playerRoot) return;
    let secs = 5;
    const el = document.createElement('div');
    el.id = 'auto-next-countdown';
    el.innerHTML = `
      <div class="an-kicker">Sonraki bölüm hazır</div>
      <div class="an-title">${esc(next.subtitle || ('S' + (next.season || 1) + 'E' + (next.episode || 1)))}</div>
      <div class="an-sub">${esc(args.title || '')}</div>
      <div class="an-progress"><div class="an-progress-fill" id="an-fill"></div></div>
      <div class="an-count" id="an-count">${secs}</div>
      <div class="an-actions">
        <button class="btn primary focusable" id="an-now" type="button">${window.AtlasIcons.icon('play', 18)}Şimdi Oynat</button>
        <button class="btn focusable" id="an-later" type="button">Sonra</button>
      </div>`;
    playerRoot.appendChild(el);
    state.nextEl = el;
    const fill = el.querySelector('#an-fill');
    const count = el.querySelector('#an-count');
    const update = () => { count.textContent = secs; if (fill) fill.style.width = Math.max(0, (secs / 5) * 100) + '%'; };
    update();
    const fire = () => {
      const nextArgs = next;
      clearAutoNext();
      try { if (state.onNext) state.onNext(nextArgs); } catch (e) {}
    };
    state.nextTimer = setInterval(() => {
      secs--;
      if (secs <= 0) { fire(); return; }
      update();
    }, 1000);
    el.querySelector('#an-now').addEventListener('click', () => fire());
    el.querySelector('#an-later').addEventListener('click', () => clearAutoNext());
  }

  function esc(s) {
    const u = window.Atlas && window.Atlas.util;
    return u ? u.escapeHtml(s == null ? '' : s) : String(s == null ? '' : s);
  }

  // Continue watching persistence — non-live video only. Throttled by caller.
  function saveContinueWatchingNow() {
    const s = store();
    const args = state.continueArgs;
    if (!s || !args) return;
    const el = state.mode === 'video' ? VIDEO : AUDIO;
    const pos = el ? (el.currentTime || 0) * 1000 : 0;
    const dur = el && isFinite(el.duration) ? el.duration * 1000 : 0;
    try { s.saveContinueWatching(args, pos, dur); } catch (e) {}
  }

  // Save every ~10s (throttled from the timeupdate handler).
  function maybeSaveContinueWatching() {
    const args = state.continueArgs;
    if (!args) return;
    const now = Date.now();
    if (now - state.lastContinueMs < 10000) return;
    state.lastContinueMs = now;
    saveContinueWatchingNow();
  }

  function recordSourceFeedback(provider, working) {
    const s = store();
    if (!s || !provider) return;
    try { s.recordSourceFeedback(provider, working); } catch (e) {}
  }

  // Sync UI state as playback state changes.
  function syncPlaying() {
    const el = state.mode === 'video' ? VIDEO : state.mode === 'audio' ? AUDIO : null;
    if (!el) return;
    state.playing = !el.paused && !el.ended;
    iconRefresh();
  }

  // Event hooks
  VIDEO.addEventListener('play', () => { state.playing = true; iconRefresh(); syncOsdTime(); });
  VIDEO.addEventListener('pause', syncPlaying);
  VIDEO.addEventListener('ended', () => {
    syncPlaying();
    // Save continue-watching with the final position — Android removes the finished item.
    if (state.continueArgs) {
      const args = state.continueArgs;
      try {
        const el = state.mode === 'video' ? VIDEO : AUDIO;
        const pos = el && isFinite(el.duration) ? el.duration * 1000 : 0;
        state.lastContinueMs = 0;
        store() && store().saveContinueWatching(args, pos, pos);
      } catch (e) {}
      const s = window.Atlas && window.Atlas.store;
      const next = s ? s.nextEpisode(args) : null;
      if (next) showAutoNextCountdown(args, next);
    }
  });
  VIDEO.addEventListener('timeupdate', () => { updateProgress(VIDEO); syncOsdTime(); maybeSaveContinueWatching(); });
  AUDIO.addEventListener('play', () => { state.playing = true; iconRefresh(); syncOsdTime(); });
  AUDIO.addEventListener('pause', syncPlaying);
  AUDIO.addEventListener('ended', syncPlaying);
  AUDIO.addEventListener('timeupdate', () => { updateProgress(AUDIO); syncOsdTime(); });

  function syncOsdTime() {
    const el = state.mode === 'video' ? VIDEO : AUDIO;
    if (!el || !state.mode) return;
    const t = fmtRange(el);
    if (OSDSub && OSDTitle) {
      const orig = state.current && state.current.sub;
      OSDSub.textContent = orig ? `${orig}  ·  ${t}` : t;
    }
  }

  function fmtRange(el) {
    if (state.isLive) return 'LIVE';
    if (!isFinite(el.duration)) return '';
    const cur = util().fmtMs((el.currentTime || 0) * 1000);
    const dur = util().fmtMs((el.duration || 0) * 1000);
    if (!dur) return '';
    return `${cur} / ${dur}`;
  }

  // Osd controls
  OsdPlayPause.addEventListener('click', (e) => { e.preventDefault(); toggle(); showOsd(); });
  OsdStop.addEventListener('click', (e) => { e.preventDefault(); stop(); });
  OsdBack.addEventListener('click', (e) => { e.preventDefault(); stop(); window.dispatchEvent(new CustomEvent('atlas:back')); });
  OsdProgress.addEventListener('click', (e) => {
    const el = state.mode === 'video' ? VIDEO : AUDIO;
    if (!el || !isFinite(el.duration) || el.duration === 0) return;
    const r = OsdProgress.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    el.currentTime = pct * el.duration;
  });

  // TV remote keys while the player is open
  window.addEventListener('atlas:playerKey', (e) => {
    showOsd();
    const key = e.detail && e.detail.key;
    const s = state.sources;

    // While the Kaynaklar panel is open it owns the keys.
    if (s && s.open) {
      if (key === 'ArrowDown') { moveSources(1); return; }
      if (key === 'ArrowUp') { moveSources(-1); return; }
      if (key === 'Enter' || key === ' ') { activateSource(s.activeIndex); return; }
      if (key === 'ArrowLeft' || key === 'ArrowRight') { closeSourcesPanel(); return; }
      if (key === 'Escape' || key === 'Backspace') { closeSourcesPanel(); return; }
      return;
    }

    if (key === 'Enter' || key === ' ') { toggle(); return; }
    if (key === 'ArrowLeft') { seek(-10); return; }
    if (key === 'ArrowRight') { seek(10); return; }
    if (key === 'ArrowUp') { setVolume(Math.min(1, (state.mode === 'video' ? VIDEO.volume : AUDIO.volume) + 0.1)); return; }
    if (key === 'ArrowDown') { setVolume(Math.max(0, (state.mode === 'video' ? VIDEO.volume : AUDIO.volume) - 0.1)); return; }
    if (key === 'Escape' || key === 'Backspace') { stop(); window.dispatchEvent(new CustomEvent('atlas:back')); return; }
  });

  // While audio is playing, keep the OSD visible (no fullscreen hide)
  function setVolume(v) {
    if (state.mode === 'video') VIDEO.volume = v;
    else if (state.mode === 'audio') AUDIO.volume = v;
  }

  iconRefresh();

  window.Atlas = window.Atlas || {};
  window.Atlas.player = {
    playVideo,
    playAudio,
    toggle,
    seek,
    stop,
    showOsd,
    setVolume,
    state: () => ({ ...state }),
    sourcesState: () => (state.sources ? { ...state.sources, items: state.sources.items ? state.sources.items.slice() : null } : null),
    openSourcesPanel: () => openSourcesPanel(),
    closeSourcesPanel: () => closeSourcesPanel(),
  };
})();
