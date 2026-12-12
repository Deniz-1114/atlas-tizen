/* Atlas Client — Library screen (saved VOD titles) */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const HC = () => window.Atlas.uiHelper;

  async function render(container, ctx) {
    container.innerHTML = `
      <div class="screen-head">
        <div>
          <div class="eyebrow">LIBRARY</div>
          <h1 class="screen-title">Library</h1>
          <p class="screen-sub">Titles you saved via /api/library</p>
        </div>
        <div class="screen-actions">
          <button class="btn focusable" id="btn-playlist" type="button">${window.AtlasIcons.icon('copy', 18)}Copy playlist URL</button>
        </div>
      </div>
      <div class="field" style="margin-bottom:14px">
        <input id="lib-search" class="input focusable" placeholder="Search titles…" autocomplete="off">
      </div>
      <div id="lib-filters" class="screen-actions" style="gap:10px;margin-bottom:16px">
        <button class="chip active focusable" data-t="all" type="button">All</button>
        <button class="chip focusable" data-t="movie" type="button">Movies</button>
        <button class="chip focusable" data-t="series" type="button">Series</button>
        <button class="chip focusable" data-t="anime" type="button">Anime</button>
      </div>
      <p class="form-note" id="lib-section" style="margin-bottom:12px">Your saved titles</p>
      <div id="lib-grid" class="grid grid-4"></div>
    `;

    const grid = container.querySelector('#lib-grid');
    const searchInput = container.querySelector('#lib-search');
    const filters = container.querySelector('#lib-filters');
    const section = container.querySelector('#lib-section');

    grid.innerHTML = '<div class="skeleton-stat"></div><div class="skeleton-stat"></div><div class="skeleton-stat"></div><div class="skeleton-stat"></div>';

    container.querySelector('#btn-playlist').addEventListener('click', () => {
      const url = ctx.api.playlistUrl({ id: '', type: 'all' });
      util().copyText(url).then(ok => ctx.ui.toast(ok ? 'Library playlist URL copied' : 'Could not copy', ok ? 'success' : 'error'));
    });

    let items = [];
    try {
      items = await ctx.api.libraryList({ timeout: 20000 });
      if (!Array.isArray(items)) items = [];
    } catch (err) {
      grid.innerHTML = HC().emptyState('Could not load library', util().escapeHtml(err && err.message || ''), 'heart');
      return;
    }

    const state = { type: 'all', query: '' };
    const libChips = container.querySelectorAll('#lib-filters .chip');
    libChips.forEach(btn => btn.addEventListener('click', (e) => {
      state.type = e.currentTarget.dataset.t;
      libChips.forEach(b => b.classList.toggle('active', b.dataset.t === state.type));
      drawLibrary();
    }));

    let searchTimer = null;
    let searchSeq = 0;
    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      const q = searchInput.value.trim();
      searchTimer = setTimeout(() => runSearch(q), q ? 350 : 0);
    });
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { clearTimeout(searchTimer); runSearch(searchInput.value.trim()); }
      if (e.key === 'Escape') { searchInput.value = ''; state.query = ''; filters.style.display = ''; section.textContent = 'Your saved titles'; drawLibrary(); searchInput.blur(); }
    });

    async function runSearch(q) {
      const seq = ++searchSeq;
      if (!q) {
        state.query = '';
        filters.style.display = '';
        section.textContent = 'Your saved titles';
        drawLibrary();
        return;
      }
      state.query = q;
      filters.style.display = 'none';
      section.textContent = 'Searching…';
      grid.innerHTML = '<div class="skeleton-stat"></div><div class="skeleton-stat"></div><div class="skeleton-stat"></div><div class="skeleton-stat"></div>';
      try {
        const res = await ctx.api.search(q, { timeout: 25000 });
        if (seq !== searchSeq) return;
        const results = (res && Array.isArray(res)) ? res : [];
        section.textContent = `${results.length} result${results.length === 1 ? '' : 's'} for “${q}”`;
        renderResults(results);
      } catch (err) {
        if (seq !== searchSeq) return;
        section.textContent = 'Search failed';
        grid.innerHTML = HC().emptyState('Search failed', util().escapeHtml(err && err.message || ''), 'search');
      }
    }

    function renderResults(results) {
      if (!results.length) {
        grid.innerHTML = HC().emptyState('No results', 'Try a different title.', 'search');
        return;
      }
      grid.innerHTML = '';
      for (const it of results.slice(0, 40)) {
        const tmp = document.createElement('div');
        tmp.innerHTML = HC().posterCard(it, { type: it.type }, {});
        const card = tmp.firstElementChild;
        card.addEventListener('click', () => window.Screens.vod.open(it.id, it.type || 'movie', ctx));
        grid.appendChild(card);
      }
    }

    function drawLibrary() {
      const list = state.type === 'all' ? items : items.filter(i => i.type === state.type);
      if (!list.length) {
        grid.innerHTML = HC().emptyState('Library is empty', 'Add titles from the Home hero / rails or via /api/library.', 'heart');
        return;
      }
      grid.innerHTML = '';
      for (const it of list) {
        const tmp = document.createElement('div');
        tmp.innerHTML = HC().posterCard({ id: it.tmdb_id, type: it.type, title: it.title, year: it.year, poster_url: it.poster_url, rating: 0 }, {}, { library: true, id: it.id });
        const card = tmp.firstElementChild;
        card.addEventListener('click', () => window.Screens.vod.open(it.tmdb_id, it.type === 'anime' ? 'anime' : it.type, ctx));
        grid.appendChild(card);
      }
    }

    drawLibrary();
  }

  window.Screens = window.Screens || {};
  window.Screens.library = { id: 'library', render };
})();
