/* Atlas Client — Home screen: server status, featured hero, rails */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const HC = () => window.Atlas.uiHelper;

  // Stale-while-revalidate: show cached data instantly and refresh in the
  // background. Cache lives in-memory for the session (page reload is the
  // hard reset) and re-validates after TTL.
  const CACHE_TTL_MS = 120000;
  let cache = null;      // { at, info, home }
  let inflight = null;   // shared promise so rapid re-renders don't double-fetch

  async function fetchFresh(ctx) {
    if (inflight) return inflight;
    inflight = Promise.allSettled([
      ctx.api.status({ timeout: 12000 }),
      ctx.api.tmdbHome({ timeout: 20000 }),
    ]).then(([r1, r2]) => {
      const info = r1.status === 'fulfilled' ? r1.value : null;
      const home = r2.status === 'fulfilled' ? r2.value : null;
      const error = (r1.status === 'rejected' ? r1.reason : null) || (r2.status === 'rejected' ? r2.reason : null);
      cache = { at: Date.now(), info, home, error: error && error.message ? error.message : '' };
      inflight = null;
      return cache;
    }).catch(() => { inflight = null; return null; });
    return inflight;
  }

  function renderStats(info, container, ctx) {
    if (!info) return;
    window.Atlas.app.setConnected('Atlas · ' + (info.version || '1'));
    const statsWrap = container.querySelector('#home-stats-wrap');
    if (statsWrap) {
      statsWrap.className = 'stat-grid';
      statsWrap.innerHTML = [
        HC().statCard('Providers', fmtCount(info.providers_count), 'VOD engines', 'bolt'),
        HC().statCard('Library', fmtCount(info.library_count), 'Saved titles', 'film2'),
        HC().statCard('Live TV', fmtCount(info.live_channels_count), 'Channels', 'live'),
        HC().statCard('Local media', fmtCount(info.local_media_count), 'Audio & video', 'folder'),
        HC().statCard('Radio', fmtCount(info.radio_stations_count), 'Enabled stations', 'radio'),
        HC().statCard('Users', info.multi_user ? 'Active' : 'Single', 'Session model', 'users'),
      ].join('');
    }
    renderQuickActions(container, ctx, info);
  }

  function renderHeroAndRails(home, container, ctx) {
    if (!home) return;
    const heroEl = container.querySelector('#home-hero');
    const railsEl = container.querySelector('#home-rails');
    if (home.hero && heroEl) renderHero(heroEl, home.hero, ctx);
    if (railsEl) renderRails(railsEl, home, ctx);
  }

  async function render(container, ctx) {
    const s = ctx.state.get();
    const hasServer = !!s.serverUrl;

    container.innerHTML = `
      <div class="screen-head">
        <div>
          <div class="eyebrow">ATLAS SERVER</div>
          <h1 class="screen-title">Home</h1>
          <p class="screen-sub">${hasServer ? util().escapeHtml(s.serverUrl) : 'No server configured'}</p>
        </div>
        <div class="screen-actions">
          <button class="btn primary focusable" id="btn-connect-home" type="button">${window.AtlasIcons.icon('wifi', 19)}${hasServer ? 'Server settings' : 'Connect'}</button>
        </div>
      </div>

      ${!hasServer ? `
        <div class="empty" style="padding-top:48px">
          ${window.AtlasIcons.icon('wifi', 64)}
          <h3>No server connected</h3>
          <p>Point this app at your Atlas server (the embedded <b>anthology-dav</b> engine from Atlas Server Android) to browse live TV, VOD, local media and radio.</p>
          <button class="btn primary focusable" id="btn-connect-inline" type="button">${window.AtlasIcons.icon('settings', 19)}Server settings</button>
        </div>` : `
      <div id="home-stats-wrap">
        <div class="skeleton-stat"></div><div class="skeleton-stat"></div><div class="skeleton-stat"></div><div class="skeleton-stat"></div><div class="skeleton-stat"></div><div class="skeleton-stat"></div>
      </div>

      <div id="home-hero"></div>

      <div class="rail-title">${window.AtlasIcons.icon('bolt', 24)}Quick actions</div>
      <div class="grid grid-2" id="home-actions"></div>

      <div id="home-rails"></div>`}
    `;

    const connect = container.querySelector('#btn-connect-home, #btn-connect-inline');
    if (connect) connect.addEventListener('click', () => window.Atlas.app.openConnectionModal());

    if (!hasServer) {
      setTimeout(() => { try { window.Atlas.focus.focusFirst(container); } catch (e) {} }, 80);
      return;
    }

    // ── Health + TMDB home (stale-while-revalidate) ───────────
    const now = Date.now();
    const warm = cache && (now - cache.at) < CACHE_TTL_MS;
    if (cache) {
      // Show the previous snapshot instantly, even if it's stale.
      renderStats(cache.info, container, ctx);
      renderHeroAndRails(cache.home, container, ctx);
    }

    const fresh = await fetchFresh(ctx);
    if (!container.isConnected) return; // user navigated away

    if (fresh && fresh.info) {
      renderStats(fresh.info, container, ctx);
    } else if (!cache) {
      window.Atlas.app.setError('Unreachable');
      const statsWrap = container.querySelector('#home-stats-wrap');
      if (statsWrap) statsWrap.innerHTML = HC().emptyState('Could not reach the server', util().escapeHtml(fresh && fresh.error || ''), 'wifi');
    }

    renderHeroAndRails(fresh ? fresh.home : (cache ? cache.home : null), container, ctx);

    function openItem(it) { window.Screens.vod.open(it.id, it.type || 'movie', ctx); }
  }

  function renderHero(el, it, ctx) {
    const poster = it.poster_url || '';
    const backdrop = it.backdrop_url || poster;
    el.innerHTML = `
      <div class="hero">
        <div class="hero-bg" style="background-image:url('${util().escapeAttr(backdrop)}')"></div>
        <div class="hero-content">
          ${poster ? `<img class="hero-art" src="${util().escapeAttr(poster)}" alt="${util().escapeAttr(it.title || '')}" loading="lazy" decoding="async" onerror="this.style.display='none'">` : ''}
          <div class="hero-info">
            <span class="kicker">${window.AtlasIcons.icon('bolt', 13)} Featured · ${util().escapeHtml(it.year || '')}</span>
            <h2>${util().escapeHtml(it.title || '')}</h2>
            <div class="hero-meta">
              <span class="chip">${util().escapeHtml(it.type || '')}</span>
              ${it.rating ? `<span class="chip good">★ ${Number(it.rating).toFixed(1)}</span>` : ''}
              ${it.year ? `<span class="chip">${util().escapeHtml(it.year)}</span>` : ''}
            </div>
            ${it.overview ? `<p class="hero-overview">${util().escapeHtml(it.overview)}</p>` : ''}
            <div class="modal-actions" style="margin-top:16px">
              <button class="btn primary focusable" data-hero="1" type="button">${window.AtlasIcons.icon('play', 20)}Details</button>
            </div>
          </div>
        </div>
      </div>`;
    el.querySelector('[data-hero]').addEventListener('click', () => window.Screens.vod.open(it.id, it.type || 'movie', ctx));
  }

  function renderRails(el, home, ctx) {
    if (!home) return;
    const defs = [
      { title: 'Trending this week', icon: 'bolt', items: home.trending || [] },
      { title: 'Popular movies', icon: 'film', items: home.popular_movies || [] },
      { title: 'Popular series', icon: 'tv', items: home.popular_series || [] },
      { title: 'Popular anime', icon: 'clapper', items: home.popular_anime || [] },
    ];
    el.innerHTML = '';
    for (const def of defs) {
      const items = (def.items || []).filter(Boolean).slice(0, 14);
      if (!items.length) continue;
      const section = document.createElement('div');
      section.innerHTML = `<div class="rail-title">${window.AtlasIcons.icon(def.icon, 22)}${util().escapeHtml(def.title)}</div>`;
      const rail = document.createElement('div');
      rail.className = 'rail';
      for (const it of items) {
        const tmp = document.createElement('div');
        tmp.innerHTML = HC().posterCard(it, { type: it.type }, {});
        const card = tmp.firstElementChild;
        card.addEventListener('click', () => window.Screens.vod.open(it.id, it.type || 'movie', ctx));
        rail.appendChild(card);
      }
      section.appendChild(rail);
      el.appendChild(section);
    }
  }

  function renderQuickActions(container, ctx, info) {
    const el = container.querySelector('#home-actions');
    if (!el) return;
    const s = ctx.state.get();
    const base = (s.serverUrl || '').replace(/\/+$/, '');
    const actions = [
      { icon: 'external', title: 'Web UI', sub: base + '/', type: 'webui' },
      { icon: 'live', title: 'Live TV', sub: `${fmtCount(info.live_channels_count || 0)} channels · /live.m3u`, type: 'nav:live' },
      { icon: 'film2', title: 'VOD library', sub: `${fmtCount(info.library_count || 0)} titles · /playlist.m3u`, type: 'nav:library' },
      { icon: 'folder', title: 'Local media', sub: `${fmtCount(info.local_media_count || 0)} files · /media.m3u`, type: 'nav:media' },
      { icon: 'radio', title: 'Internet radio', sub: `${fmtCount(info.radio_stations_count || 0)} stations · /radio.m3u`, type: 'nav:radio' },
      { icon: 'music', title: 'Music', sub: 'YouTube audio via server', type: 'nav:music' },
      { icon: 'tv', title: 'WebDAV', sub: (info.webdav_root || base + '/dav/'), type: 'webdav' },
      { icon: 'fileText', title: 'XMLTV guide', sub: base + '/guide.xml.gz', type: 'guide' },
    ];
    el.innerHTML = actions.map((a, i) => `
      <button class="btn focusable action-btn" data-idx="${i}" type="button" style="justify-content:flex-start;padding:16px 18px">
        ${window.AtlasIcons.icon(a.icon, 22)}
        <span style="text-align:left;min-width:0">
          <span style="display:block;font-size:16px;font-weight:800">${util().escapeHtml(a.title)}</span>
          <span style="display:block;font-size:12px;color:var(--text-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${util().escapeHtml(String(a.sub))}</span>
        </span>
      </button>`).join('');
    el.querySelectorAll('.action-btn').forEach((btn, i) => {
      btn.addEventListener('click', () => {
        const a = actions[i];
        if (a.type.startsWith('nav:')) { ctx.go(a.type.slice(4)); return; }
        const text = a.type === 'guide' ? (base + '/guide.xml.gz') : a.sub;
        util().copyText(text).then(ok => ctx.ui.toast(ok ? a.title + ' URL copied' : 'Could not copy URL', ok ? 'success' : 'error'));
      });
    });
  }

  function fmtCount(n) { return window.Atlas.util.fmtCount(n || 0); }

  window.Screens = window.Screens || {};
  window.Screens.home = { id: 'home', render };
})();
