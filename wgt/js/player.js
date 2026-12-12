/* Atlas Client — media player (video / audio) with OSD and TV controls. */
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
  const Status = document.getElementById('player-status');

  let hls = null;
  let rafId = 0;
  let state = { current: null, playing: false, isLive: false, mode: null };
  let osdHideTimer = 0;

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
      if (state.mode === 'video') updateProgress(VIDEO);
      else if (state.mode === 'audio') updateProgress(AUDIO);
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
   */
  async function playVideo(url, meta, opts = {}) {
    const resolvedState = { url, meta };
    teardownVideo();
    setStatus('Loading…');
    state.current = { ...meta, url };
    state.mode = 'video';
    state.isLive = !!opts.isLive;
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
      hls.on(Hls.Events.MANIFEST_PARSED, () => { VIDEO.play().catch(() => {}); });
      hls.on(Hls.Events.ERROR, (evt, data) => {
        if (data && data.fatal) {
          setStatus('Playback error: ' + (data.details || 'stream failed'), true);
          window.dispatchEvent(new CustomEvent('atlas:playback-error', { detail: { reason: data.details } }));
        }
      });
    } else {
      VIDEO.src = url;
      VIDEO.addEventListener('canplay', () => { setStatus(''); VIDEO.play().catch(() => {}); }, { once: true });
      VIDEO.addEventListener('error', () => {
        setStatus('Cannot play this stream (unsupported codec or unreachable server)', true);
        window.dispatchEvent(new CustomEvent('atlas:playback-error', { detail: {} }));
      }, { once: true });
      VIDEO.play().catch(() => {});
    }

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
    setMeta(meta);
    show();
    AUDIO.src = url;
    AUDIO.addEventListener('canplay', () => { setStatus(''); AUDIO.play().catch(() => {}); }, { once: true });
    AUDIO.addEventListener('error', () => {
      setStatus('Cannot stream audio', true);
      window.dispatchEvent(new CustomEvent('atlas:playback-error', { detail: {} }));
    }, { once: true });
    try { await AUDIO.play(); } catch (e) { /* browser will retry in canplay */ }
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
    teardownVideo();
    teardownAudio();
    setStatus('');
    state.current = null; state.playing = false; state.mode = null;
    hide();
    iconRefresh();
    window.dispatchEvent(new CustomEvent('atlas:playback-end'));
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
  VIDEO.addEventListener('ended', syncPlaying);
  VIDEO.addEventListener('timeupdate', () => { updateProgress(VIDEO); syncOsdTime(); });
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
  };
})();
