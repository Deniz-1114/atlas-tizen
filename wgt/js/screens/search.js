/* Atlas Client — Search screen: dedicated search tab with type filters,
   recent searches, trending preview, and an "only playable" toggle.
   Mirrors Android SearchScreen. */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const HC = () => window.Atlas.uiHelper;

  const TYPE_FILTERS = [
    { key: 'all', label: 'Tümü' },
    { key: 'movie', label: 'Filmler' },
    { key: 'series', label: 'Diziler' },
    { key: 'anime', label: 'Animeler' },
  ];

  function card(it, ctx) {
    const tmp = document.createElement('div');
    tmp.innerHTML = HC().posterCard(it, { type: it.type }, {});
    const el = tmp.firstElementChild;
    el.addEventListener('click', () => {
      const type = it.type === 'anime' ? 'anime' : (it.type === 'series' ? 'series' : 'movie');
      window.Screens.vod.open(it.id, type, ctx);
    });
    return el;
  }

  async function render(container, ctx) {
    const store = window.Atlas && window.Atlas.store;

    container.innerHTML = `
      <div class="screen-head">
        <div>
          <div class="eyebrow">SEARCH</div>
          <h1 class="screen-title">Ara</h1>
          <p class="screen-sub">Film, dizi veya anime ara…</p>
        </div>
      </div>

      <input id="search-input" class="input" type="text" placeholder="Film, dizi veya anime ara..." autocomplete="off" spellcheck="false" data-autofocus>

      <div class="chip-row" id="search-chips" style="margin:14px 0 16px">
        ${TYPE_FILTERS.map(f => `<button class="chip focusable ${f.key === 'all' ? 'active' : ''}" data-type="${f.key}" type="button">${f.label}</button>`).join('')}
        <button class="chip focusable" id="chip-playable" type="button">${window.AtlasIcons.icon('bolt', 14)}Sadece oynanabilir</button>
      </div>

      <div id="search-status" class="form-note" style="min-height:20px;margin-bottom:8px"></div>

      <section id="search-recent" class="hidden" style="margin-bottom:16px">
        <div class="eyebrow" style="margin-bottom:10px">Son aramalar</div>
        <div id="search-recent-list" class="chip-row"></div>
      </section>

      <section id="search-trending">
        <div class="eyebrow" style="margin-bottom:10px">Bu hafta popüler</div>
        <div id="search-trending-grid" class="grid"></div>
      </section>

      <section id="search-results" class="hidden">
        <div class="rail-title" id="search-results-head">Sonuçlar</div>
        <div id="search-results-grid" class="grid"></div>
      </section>
    `;

    const input = container.querySelector('#search-input');
    const statusEl = container.querySelector('#search-status');
    const recentWrap = container.querySelector('#search-recent');
    const recentList = container.querySelector('#search-recent-list');
    const trendingWrap = container.querySelector('#search-trending');
    const trendingGrid = container.querySelector('#search-trending-grid');
    const resultsWrap = container.querySelector('#search-results');
    const resultsHead = container.querySelector('#search-results-head');
    const resultsGrid = container.querySelector('#search-results-grid');

    let query = '';
    let typeFilter = 'all';
    let onlyPlayable = false;
    let results = [];
    let sourceAvailability = {};
    let sequence = 0;
    let debounceTimer = null;
    let checking = false;

    // ── Recent searches ─────────────────────────────────────────
    function drawRecent() {
      if (!store) { recentWrap.classList.add('hidden'); return; }
      const recent = store.getRecentSearches();
      if (!recent.length) { recentWrap.classList.add('hidden'); return; }
      recentWrap.classList.remove('hidden');
      recentList.innerHTML = '';
      for (const r of recent) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip focusable';
        chip.innerHTML = `${window.AtlasIcons.icon('clock', 12)}${util().escapeHtml(r.q)}`;
        chip.addEventListener('click', () => { input.value = r.q; query = r.q; runSearchNow(); });
        const del = document.createElement('span');
        del.innerHTML = window.AtlasIcons.icon('close', 11);
        del.setAttribute('role', 'button');
        del.setAttribute('aria-label', 'Sil');
        del.addEventListener('click', (e) => {
          e.stopPropagation();
          store.removeRecentSearch(r.q);
          drawRecent();
        });
        chip.appendChild(del);
        recentList.appendChild(chip);
      }
    }

    // ── Trending preview ────────────────────────────────────────
    async function renderTrending() {
      trendingWrap.classList.remove('hidden');
      trendingGrid.innerHTML = Array.from({ length: 6 }, () => '<div class="skeleton-stat"></div>').join('');
      try {
        const home = await ctx.api.tmdbHome({ timeout: 20000 });
        if (!container.isConnected) return;
        const trending = (home && home.trending) || [];
        trendingGrid.innerHTML = '';
        if (!trending.length) {
          trendingWrap.classList.add('hidden');
          return;
        }
        for (const it of trending.slice(0, 12)) trendingGrid.appendChild(card(it, ctx));
      } catch (e) {
        if (!container.isConnected) return;
        trendingWrap.classList.add('hidden');
      }
    }

    // ── Search ─────────────────────────────────────────────────
    function displayedItems() {
      const base = query.trim().length >= 2 ? results : [];
      const filtered = typeFilter === 'all' ? base : base.filter(it => it.type === typeFilter);
      if (!onlyPlayable || query.trim().length < 2) return filtered;
      return filtered.filter(it => sourceAvailability[`${it.type}:${it.id}`] === true);
    }

    function drawResults() {
      const items = displayedItems();
      const searching = false;
      if (query.trim().length < 2) {
        resultsWrap.classList.add('hidden');
        trendingWrap.classList.remove('hidden');
        return;
      }
      trendingWrap.classList.add('hidden');
      resultsWrap.classList.remove('hidden');
      resultsHead.innerHTML = `${window.AtlasIcons.icon('search', 20)}<span>${items.length} sonuç</span>`;
      resultsGrid.innerHTML = '';
      if (!items.length) {
        resultsGrid.innerHTML = HC().emptyState('Sonuç bulunamadı', 'Farklı bir arama deneyin.', 'search');
        return;
      }
      for (const it of items.slice(0, 48)) resultsGrid.appendChild(card(it, ctx));
    }

    async function runSearchNow() {
      const q = query.trim();
      if (q.length < 2) {
        results = [];
        sourceAvailability = {};
        statusEl.textContent = '';
        drawRecent();
        drawResults();
        renderTrending();
        return;
      }
      const seq = ++sequence;
      statusEl.textContent = 'Aranıyor…';
      resultsWrap.classList.remove('hidden');
      resultsGrid.innerHTML = Array.from({ length: 8 }, () => '<div class="skeleton-stat"></div>').join('');
      trendingWrap.classList.add('hidden');
      try {
        const found = await ctx.api.search(q, { timeout: 25000 });
        if (seq !== sequence || !container.isConnected) return;
        results = Array.isArray(found) ? found : [];
        statusEl.textContent = results.length ? `${results.length} sonuç` : 'Sonuç yok';
        if (results.length && store) store.addRecentSearch(q);
        drawRecent();
        await maybeCheckPlayable(seq, q);
      } catch (err) {
        if (seq !== sequence || !container.isConnected) return;
        results = [];
        statusEl.textContent = 'Arama hatası';
        resultsGrid.innerHTML = HC().emptyState('Arama hatası', util().escapeHtml(err && err.message || ''), 'search');
      }
    }

    async function maybeCheckPlayable(seq, q) {
      if (!onlyPlayable || !results.length) { drawResults(); return; }
      const need = results.slice(0, 20).filter(it => sourceAvailability[`${it.type}:${it.id}`] === undefined);
      if (!need.length) { drawResults(); return; }
      checking = true;
      statusEl.textContent = 'Kaynak kontrol ediliyor…';
      try {
        const checked = {};
        const limit = 4;
        let idx = 0;
        async function worker() {
          while (idx < need.length) {
            const item = need[idx++];
            const key = `${item.type}:${item.id}`;
            try {
              const params = { type: item.type, tmdbId: item.id, title: item.title, originalTitle: item.original_title || '', year: item.year || '', season: 1, episode: 1 };
              const res = await ctx.api.sources(params, { timeout: 20000 });
              checked[key] = (res && Array.isArray(res.sources) && res.sources.length > 0);
            } catch (e) { checked[key] = false; }
          }
        }
        await Promise.all(Array.from({ length: Math.min(limit, need.length) }, () => worker()));
        if (seq !== sequence || !container.isConnected) return;
        sourceAvailability = Object.assign({}, sourceAvailability, checked);
      } finally {
        checking = false;
      }
      statusEl.textContent = results.length ? `${results.length} sonuç` : 'Sonuç yok';
      drawResults();
    }

    // ── Chip wiring ─────────────────────────────────────────────
    const chipsWrap = container.querySelector('#search-chips');
    chipsWrap.querySelectorAll('[data-type]').forEach(btn => {
      btn.addEventListener('click', () => {
        typeFilter = btn.dataset.type;
        chipsWrap.querySelectorAll('[data-type]').forEach(b => b.classList.toggle('active', b === btn));
        drawResults();
      });
    });
    const playableBtn = container.querySelector('#chip-playable');
    playableBtn.addEventListener('click', () => {
      onlyPlayable = !onlyPlayable;
      playableBtn.classList.toggle('active', onlyPlayable);
      if (onlyPlayable) {
        // Re-check availability for current results (deduped above)
        const q = query.trim();
        const seq = sequence;
        void maybeCheckPlayable(seq, q);
      } else {
        drawResults();
      }
    });

    // ── Input wiring ────────────────────────────────────────────
    input.addEventListener('input', () => {
      query = input.value;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => runSearchNow(), 350);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { clearTimeout(debounceTimer); runSearchNow(); }
      if (e.key === 'Escape') {
        if (input.value) { input.value = ''; query = ''; runSearchNow(); }
        else ctx.back();
      }
      if (e.key === 'ArrowDown' && !input.value) {
        // Move to the first result when the field is empty (e.g. returning from results)
        setTimeout(() => { try { const f = container.querySelector('#search-results .rail-card, #search-trending .rail-card'); if (f) window.Atlas.focus.setFocus(f); } catch (err) {} }, 40);
      }
    });

    // ── Initial render ──────────────────────────────────────────
    drawRecent();
    renderTrending();
    drawResults();
  }

  window.Screens = window.Screens || {};
  window.Screens.search = { id: 'search', render };
})();
