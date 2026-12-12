/* Atlas Client — Home screen: hero, continue watching, genre discovery,
   and the sectioned carousels with See All → catalog. Mirrors the Android
   home: continue-watching rail, hero, genre chips + genre discovery,
   library + trending + popular/top-rated sections in a fixed order. */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const HC = () => window.Atlas.uiHelper;

  // Stale-while-revalidate. In-memory for the session.
  const CACHE_TTL_MS = 120000;
  let cache = null;
  let inflight = null;

  // Android's TMDB genre map (Turkish names → server genre ids).
  const TMDB_GENRE_IDS = {
    'Aksiyon': 28, 'Macera': 12, 'Animasyon': 16, 'Komedi': 35, 'Suç': 80,
    'Belgesel': 99, 'Dram': 18, 'Aile': 10751, 'Fantastik': 14, 'Bilim Kurgu': 878,
    'Tarih': 36, 'Korku': 27, 'Müzik': 10402, 'Gizem': 9648, 'Romantik': 10749,
    'Gerilim': 53, 'Savaş': 10752, 'Vahşi Batı': 37, 'Bilim Kurgu & Fantazi': 878,
    'Aksiyon ve Macera': 28, 'Bilim-Kurgu': 878,
  };
  const GENRE_ALL = 'Tümü';
  const DEFAULT_GENRES = ['Aksiyon', 'Komedi', 'Dram', 'Bilim Kurgu', 'Korku', 'Animasyon', 'Gerilim'];

  const SECTION_ORDER = ['library', 'trending', 'popular_movies', 'popular_series', 'popular_anime', 'top_movies', 'top_series'];
  const SECTION_DEFS = {
    library: { title: 'Kitaplığım', icon: 'heart', seeAll: null },
    trending: { title: 'Haftanın Trendleri', icon: 'bolt', seeAll: { title: 'Haftanın Trendleri', category: 'trending', mediaType: '' } },
    popular_movies: { title: 'Popüler Filmler', icon: 'film', seeAll: { title: 'Popüler Filmler', category: 'popular_movies', mediaType: 'movie' } },
    popular_series: { title: 'Popüler Diziler', icon: 'tv', seeAll: { title: 'Popüler Diziler', category: 'popular_series', mediaType: 'series' } },
    popular_anime: { title: 'Popüler Animeler', icon: 'clapper', seeAll: { title: 'Popüler Animeler', category: 'popular_anime', mediaType: 'anime' } },
    top_movies: { title: 'En Yüksek Puanlı Filmler', icon: 'star', seeAll: { title: 'En Yüksek Puanlı Filmler', category: 'top_rated_movies', mediaType: 'movie' } },
    top_series: { title: 'En Yüksek Puanlı Diziler', icon: 'filmstrip', seeAll: { title: 'En Yüksek Puanlı Diziler', category: 'top_rated_series', mediaType: 'series' } },
  };

  async function fetchFresh(ctx) {
    if (inflight) return inflight;
    inflight = Promise.allSettled([
      ctx.api.status({ timeout: 12000 }),
      ctx.api.tmdbHome({ timeout: 20000 }),
      ctx.api.libraryList({ timeout: 15000 }).catch(() => []),
    ]).then(([r1, r2, r3]) => {
      const info = r1.status === 'fulfilled' ? r1.value : null;
      const home = r2.status === 'fulfilled' ? r2.value : null;
      const lib = r3.status === 'fulfilled' && Array.isArray(r3.value) ? r3.value : [];
      const error = (r1.status === 'rejected' ? r1.reason : null) || (r2.status === 'rejected' ? r2.reason : null);
      cache = { at: Date.now(), info, home, library: lib, error: error && error.message ? error.message : '' };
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

  function openItem(it, ctx) {
    window.Screens.vod.open(it.id, it.type || 'movie', ctx);
  }

  function playContinueWatching(item, ctx) {
    if (!item || !item.tmdbId) return;
    const series = item.mediaType === 'series' || item.mediaType === 'anime';
    const type = item.mediaType === 'anime' ? 'anime' : (series ? 'series' : 'movie');
    const s = item.season || 1, e = item.episode || 1;
    const url = ctx.api.streamUrl({ type, tmdbId: item.tmdbId, title: item.title, originalTitle: item.originalTitle, year: item.year, season: s, episode: e, provider: 'auto' });
    const subBase = { type, tmdbId: item.tmdbId, title: item.title, originalTitle: item.originalTitle, year: item.year, lang: 'tr', format: 'vtt', provider: 'auto' };
    if (series) { subBase.season = s; subBase.episode = e; }
    const subs = [{ url: ctx.api.subtitleUrl(subBase), label: 'Türkçe', lang: 'tr', default: true }];
    const args = {
      isLive: false,
      mediaType: item.mediaType, tmdbId: Number(item.tmdbId) || 0,
      title: item.title, originalTitle: item.originalTitle || '', year: item.year || '',
      season: s, episode: e,
      totalEpisodes: item.totalEpisodes || 1,
      seasonEpisodeCounts: item.seasonEpisodeCounts || {},
      posterUrl: item.posterUrl || '', backdropUrl: item.backdropUrl || '',
      subtitle: item.subtitle || (series ? `S${s}•E${e}` : ''),
    };
    const meta = {
      title: `${item.title}${item.subtitle ? ' — ' + item.subtitle : ''}`,
      sub: `${item.year || ''} · ${args.mediaType}`,
      art: item.posterUrl || '',
      subs,
    };
    ctx.player.playVideo(url, meta, {
      continueWatching: args,
      onNext: (next) => {
        playContinueWatching(Object.assign({}, item, next), ctx);
      },
    });
  }

  function libraryItem(it) {
    // Map a library record to a display item (poster + type).
    return {
      id: Number(it.tmdb_id || it.id || 0),
      type: it.type || 'movie',
      title: it.title || '—',
      year: it.year || '',
      poster_url: it.poster_url || '',
      backdrop_url: it.backdrop_url || '',
      rating: 0,
      genres: Array.isArray(it.genres) ? it.genres : [],
    };
  }

  // ── Continue watching ─────────────────────────────────────────
  function renderContinueWatching(container, ctx) {
    const el = container.querySelector('#home-continue');
    if (!el) return;
    const store = window.Atlas && window.Atlas.store;
    const list = store ? store.getContinueWatching() : [];
    if (!list.length) { el.innerHTML = ''; el.style.display = 'none'; return; }
    el.style.display = '';
    el.innerHTML = `<div class="rail-title">${window.AtlasIcons.icon('clock', 22)}Devam Et</div>`;
    const rail = document.createElement('div');
    rail.className = 'rail';
    for (const it of list.slice(0, 12)) {
      const pct = it.durationMs > 0 ? Math.min(100, (it.positionMs / it.durationMs) * 100) : 0;
      const tmp = document.createElement('div');
      tmp.innerHTML = HC().posterCard(it, { type: it.mediaType }, {});
      const card = tmp.firstElementChild;
      card.classList.add('cw-card');
      card.setAttribute('data-key', it.key);
      card.querySelector('.poster-bg')?.insertAdjacentHTML('beforeend', `<div class="cw-progress"><div class="cw-progress-fill" style="width:${pct.toFixed(1)}%"></div></div>`);
      card.querySelector('.meta')?.insertAdjacentHTML('beforeend', `<span class="cw-remain">${util().fmtDuration(Math.max(0, ((it.durationMs - it.positionMs) || 0) / 1000)) || ''}</span>`);
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'cw-remove';
      removeBtn.setAttribute('aria-label', 'Remove from continue watching');
      removeBtn.innerHTML = window.AtlasIcons.icon('close', 13);
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        store && store.removeContinueWatching(it.key);
        renderContinueWatching(container, ctx);
      });
      card.appendChild(removeBtn);
      card.addEventListener('click', () => playContinueWatching(it, ctx));
      rail.appendChild(card);
    }
    el.appendChild(rail);
  }

  // ── Hero ───────────────────────────────────────────────────────
  function renderHero(el, it, ctx) {
    if (!it) return;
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
    const btn = el.querySelector('[data-hero]');
    if (btn) btn.addEventListener('click', () => openItem(it, ctx));
  }

  // ── Rails + See All ────────────────────────────────────────────
  function renderRail(el, opts, ctx) {
    const items = (opts.items || []).filter(Boolean).slice(0, 14);
    if (!items.length) return null;
    const section = document.createElement('div');
    const head = document.createElement('div');
    head.className = 'rail-title';
    head.innerHTML = `${window.AtlasIcons.icon(opts.icon || 'film', 22)}<span class="rail-title-text">${util().escapeHtml(opts.title)}</span>`;
    section.appendChild(head);
    if (opts.seeAll) {
      const seeAll = document.createElement('button');
      seeAll.type = 'button';
      seeAll.className = 'rail-seeall focusable';
      seeAll.innerHTML = `Tümünü Gör ${window.AtlasIcons.icon('chevronRight', 14)}`;
      seeAll.addEventListener('click', () => {
        ctx.go('catalog', {
          mode: 'discover',
          title: opts.seeAll.title,
          category: opts.seeAll.category || '',
          mediaType: opts.seeAll.mediaType || '',
          genreId: opts.seeAll.genreId || 0,
          personId: 0,
        });
      });
      head.appendChild(seeAll);
    }
    const rail = document.createElement('div');
    rail.className = 'rail';
    for (const it of items) {
      const tmp = document.createElement('div');
      tmp.innerHTML = HC().posterCard(it, { type: it.type }, {});
      const card = tmp.firstElementChild;
      card.addEventListener('click', () => openItem(it, ctx));
      rail.appendChild(card);
    }
    section.appendChild(rail);
    el.appendChild(section);
    return section;
  }

  // ── Genre chips + genre discovery ─────────────────────────────
  function allUniqueItems(home) {
    const seen = new Set();
    const out = [];
    for (const k of ['trending', 'popular_movies', 'popular_series', 'popular_anime', 'top_rated_movies', 'top_rated_series']) {
      for (const it of (home[k] || [])) {
        if (!it) continue;
        const key = `${it.type || ''}:${it.id || ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(it);
      }
    }
    return out;
  }

  function availableGenres(allUnique) {
    const counts = new Map();
    for (const item of allUnique) {
      for (const g of (item.genres || [])) {
        if (!g) continue;
        counts.set(g, (counts.get(g) || 0) + 1);
      }
    }
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).map(e => e[0]).slice(0, 10);
    if (top.length) return [GENRE_ALL, ...top];
    return [GENRE_ALL, ...DEFAULT_GENRES];
  }

  function genreMatches(allUnique, genre) {
    if (genre === GENRE_ALL) return [];
    return allUnique.filter(item =>
      (item.genres || []).some(g => g && g.toLowerCase() === genre.toLowerCase()) ||
      (genre === 'Animasyon' && item.type === 'anime')
    );
  }

  function renderGenreSection(container, home, ctx, selectedGenre, allUnique) {
    const el = container.querySelector('#home-genre-zone');
    if (!el) return;
    const matches = genreMatches(allUnique, selectedGenre);
    const movies = matches.filter(it => it.type === 'movie');
    const series = matches.filter(it => it.type !== 'movie');
    const matchedKey = Object.keys(TMDB_GENRE_IDS).find(k => k.toLowerCase() === selectedGenre.toLowerCase());
    const mappedGenreId = matchedKey ? TMDB_GENRE_IDS[matchedKey] : 28;
    el.innerHTML = '';

    if (movies.length) {
      renderRail(el, {
        title: `${selectedGenre} Filmleri`,
        icon: 'film',
        items: movies,
        seeAll: { title: `${selectedGenre} Filmleri`, category: '', mediaType: 'movie', genreId: mappedGenreId },
      }, ctx);
    }
    if (series.length) {
      renderRail(el, {
        title: `${selectedGenre} Dizileri & Animeler`,
        icon: 'tv',
        items: series,
        seeAll: { title: `${selectedGenre} Dizileri`, category: '', mediaType: 'series', genreId: mappedGenreId },
      }, ctx);
    }

    const pill = document.createElement('div');
    pill.style.cssText = 'padding:16px 0 6px';
    pill.innerHTML = `<button class="btn primary focusable" id="genre-all-btn" type="button" style="width:100%;justify-content:center;padding:16px 22px">${window.AtlasIcons.icon('grid', 20)}Tüm ${util().escapeHtml(selectedGenre)} İçeriklerini Keşfet</button>`;
    el.appendChild(pill);

    const btn = el.querySelector('#genre-all-btn');
    if (btn) btn.addEventListener('click', () => {
      ctx.go('catalog', {
        mode: 'discover',
        title: `${selectedGenre} Keşfet`,
        category: '',
        mediaType: '',
        genreId: mappedGenreId,
        personId: 0,
      });
    });
  }

  function renderSections(el, home, ctx) {
    const libraryItems = (cache && cache.library ? cache.library : []).map(libraryItem);
    const sectionData = {
      library: libraryItems,
      trending: home.trending || [],
      popular_movies: home.popular_movies || [],
      popular_series: home.popular_series || [],
      popular_anime: home.popular_anime || [],
      top_movies: home.top_rated_movies || [],
      top_series: home.top_rated_series || [],
    };
    for (const key of SECTION_ORDER) {
      const def = SECTION_DEFS[key];
      const items = (sectionData[key] || []).filter(Boolean);
      if (!items.length) continue;
      renderRail(el, {
        title: def.title,
        icon: def.icon,
        items,
        seeAll: def.seeAll ? { title: def.seeAll.title, category: def.seeAll.category, mediaType: def.seeAll.mediaType } : null,
      }, ctx);
    }
  }

  function renderGenreZone(container, home, ctx) {
    const chipsEl = container.querySelector('#home-genre-chips');
    if (!chipsEl) return;
    const railsEl = container.querySelector('#home-rails');
    const genreZoneEl = container.querySelector('#home-genre-zone');
    const allUnique = allUniqueItems(home);
    const genres = availableGenres(allUnique);
    const selected = container.dataset.genre || GENRE_ALL;

    chipsEl.innerHTML = genres.map(g => `<button class="chip focusable ${g === selected ? 'active' : ''}" data-genre="${util().escapeAttr(g)}" type="button">${util().escapeHtml(g)}</button>`).join('');
    chipsEl.querySelectorAll('[data-genre]').forEach(btn => {
      btn.addEventListener('click', () => {
        container.dataset.genre = btn.dataset.genre;
        renderGenreZone(container, home, ctx);
      });
    });

    if (selected === GENRE_ALL) {
      if (genreZoneEl) genreZoneEl.innerHTML = '';
      if (railsEl) {
        railsEl.innerHTML = '';
        renderSections(railsEl, home, ctx);
      }
      return;
    }

    // Genre discovery mode: genre sections replace the standard rails.
    if (railsEl) railsEl.innerHTML = '';
    renderGenreSection(container, home, ctx, selected, allUnique);
  }

  function renderHeroAndRails(home, container, ctx) {
    if (!home) return;
    const heroEl = container.querySelector('#home-hero');
    if (home.hero && heroEl) renderHero(heroEl, home.hero, ctx);
    renderGenreZone(container, home, ctx);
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

      <div id="home-continue" class="hidden"></div>

      <div id="home-hero"></div>

      <div id="home-genre-chips-wrap">
        <div id="home-genre-chips" class="genre-chips"></div>
      </div>

      <div id="home-genre-zone"></div>
      <div id="home-rails"></div>

      <div class="rail-title">${window.AtlasIcons.icon('bolt', 24)}Quick actions</div>
      <div class="grid grid-2" id="home-actions"></div>`}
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
    const warmHome = cache ? cache.home : null;
    if (cache) {
      renderStats(cache.info, container, ctx);
      renderContinueWatching(container, ctx);
      renderHeroAndRails(cache.home, container, ctx);
    }

    const fresh = await fetchFresh(ctx);
    if (!container.isConnected) return;

    if (fresh && fresh.info) {
      renderStats(fresh.info, container, ctx);
    } else if (!cache) {
      window.Atlas.app.setError('Unreachable');
      const statsWrap = container.querySelector('#home-stats-wrap');
      if (statsWrap) statsWrap.innerHTML = HC().emptyState('Could not reach the server', util().escapeHtml(fresh && fresh.error || ''), 'wifi');
    }

    const home = fresh ? fresh.home : (cache ? cache.home : null);
    const lib = fresh ? fresh.library : (cache ? cache.library : []);
    cache = Object.assign({}, cache || {}, { info: fresh ? fresh.info : (cache && cache.info), home, library: lib });

    renderContinueWatching(container, ctx);
    renderHeroAndRails(home, container, ctx);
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
