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
      <div id="lib-filters" class="screen-actions" style="gap:10px;margin-bottom:16px">
        <button class="chip active focusable" data-t="all" type="button">All</button>
        <button class="chip focusable" data-t="movie" type="button">Movies</button>
        <button class="chip focusable" data-t="series" type="button">Series</button>
        <button class="chip focusable" data-t="anime" type="button">Anime</button>
      </div>
      <div id="lib-grid" class="grid grid-4"></div>
    `;

    const grid = container.querySelector('#lib-grid');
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

    const filters = container.querySelectorAll('#lib-filters .chip');
    const state = { type: 'all' };
    filters.forEach(btn => btn.addEventListener('click', (e) => {
      state.type = e.currentTarget.dataset.t;
      filters.forEach(b => b.classList.toggle('active', b.dataset.t === state.type));
      draw();
    }));

    function draw() {
      const list = state.type === 'all' ? items : items.filter(i => i.type === state.type);
      if (!list.length) {
        grid.innerHTML = HC().emptyState('Library is empty', 'Add titles from the Home hero / rails or via /api/library.', 'heart');
        return;
      }
      grid.innerHTML = '';
      for (const it of list) {
        const card = document.createElement('div');
        card.className = 'card-poster focusable';
        card.innerHTML = HC().posterCard({ id: it.tmdb_id, type: it.type, title: it.title, year: it.year, poster_url: it.poster_url, rating: 0 }, {}, { library: true, id: it.id });
        const main = card.firstElementChild;
        main.addEventListener('click', () => window.Screens.vod.open(it.tmdb_id, it.type === 'anime' ? 'anime' : it.type, ctx));
        grid.appendChild(card);
      }
    }

    draw();
  }

  window.Screens = window.Screens || {};
  window.Screens.library = { id: 'library', render };
})();
