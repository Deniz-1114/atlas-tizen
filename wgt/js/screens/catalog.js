/* Atlas Client — Catalog/discovery screen: paginated grid with See-All
   navigation from Home sections/genre chips. Mirrors Android CatalogScreen:
   discover mode (category/genre) and person mode (credits), type chips on
   genre discovery, "Daha Fazla Yükle" pagination button. */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const HC = () => window.Atlas.uiHelper;

  function mapDiscoverResponse(res) {
    if (!res) return [];
    if (Array.isArray(res)) return res;
    if (Array.isArray(res.items)) return res.items;
    if (Array.isArray(res.results)) return res.results;
    return [];
  }

  function mapPersonResponse(res) {
    if (!res) return [];
    if (Array.isArray(res)) return res;
    if (Array.isArray(res.items)) return res.items;
    return [];
  }

  async function render(container, ctx) {
    const route = ctx.route || {};
    const mode = route.mode || 'discover';
    const title = route.title || 'Discover';
    const category = route.category || '';
    const genreId = Number(route.genreId) || 0;
    const personId = Number(route.personId) || 0;
    const initialMediaType = route.mediaType || '';

    let selectedType = initialMediaType;
    let items = [];
    let page = 1;
    let hasMore = mode !== 'person';
    let loadingInitial = true;
    let loadingMore = false;

    container.innerHTML = `
      <div class="screen-head">
        <div style="display:flex;align-items:center;gap:14px;min-width:0;flex:1">
          <button class="btn icon focusable" id="catalog-back" type="button" aria-label="Geri">${window.AtlasIcons.icon('back', 22)}</button>
          <div style="min-width:0">
            <div class="eyebrow">${mode === 'person' ? 'PERSON' : 'CATALOG'}</div>
            <h1 class="screen-title" style="font-size:26px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${util().escapeHtml(title)}</h1>
            <p class="screen-sub" id="catalog-count">Yükleniyor…</p>
          </div>
        </div>
      </div>
      ${mode === 'discover' && genreId > 0 ? `
        <div class="chip-row" id="catalog-type-chips" style="margin:6px 0 12px">
          <button class="chip focusable ${selectedType === '' ? 'active' : ''}" data-type="" type="button">Tümü</button>
          <button class="chip focusable ${selectedType === 'movie' ? 'active' : ''}" data-type="movie" type="button">Filmler</button>
          <button class="chip focusable ${selectedType === 'series' ? 'active' : ''}" data-type="series" type="button">Diziler</button>
        </div>` : '<div style="height:8px"></div>'}
      <div id="catalog-grid" class="grid"></div>
      ${mode !== 'person' ? '<div id="catalog-more" style="display:flex;justify-content:center;padding:22px 0 10px"></div>' : '<div id="catalog-more"></div>'}
    `;

    const grid = container.querySelector('#catalog-grid');
    const moreEl = container.querySelector('#catalog-more');
    const countEl = container.querySelector('#catalog-count');

    container.querySelector('#catalog-back').addEventListener('click', () => ctx.back());

    // ── Loading ──────────────────────────────────────────────────
    function renderCard(it) {
      const tmp = document.createElement('div');
      tmp.innerHTML = HC().posterCard(it, { type: it.type }, {});
      const card = tmp.firstElementChild;
      card.addEventListener('click', () => window.Screens.vod.open(it.id, it.type || 'movie', ctx));
      return card;
    }

    function draw() {
      if (loadingInitial) {
        grid.innerHTML = Array.from({ length: 9 }, () => '<div class="skeleton-stat"></div>').join('');
        return;
      }
      grid.innerHTML = '';
      if (!items.length) {
        grid.innerHTML = HC().emptyState('Bu kategoride içerik bulunamadı.', mode === 'person' ? 'Bu kişi için görünür içerik bulunamadı.' : 'Try another genre or category.', 'search');
      } else {
        for (const it of items) grid.appendChild(renderCard(it));
      }
      countEl.textContent = mode === 'person' ? 'Filmografi & Yapımlar' : `Sayfa ${page} · ${items.length} içerik`;
      drawMore();
    }

    function drawMore() {
      // Auto-load near the end
      const show = hasMore && !loadingMore && mode !== 'person';
      moreEl.innerHTML = '';
      if (show) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn focusable';
        btn.innerHTML = `${window.AtlasIcons.icon('chevronDown', 18)} Daha Fazla Yükle`;
        btn.addEventListener('click', () => { void loadPage(page + 1, false); });
        moreEl.appendChild(btn);
      } else if (loadingMore) {
        moreEl.innerHTML = '<div class="spinner"></div>';
      }
    }

    async function loadPage(targetPage, reset) {
      if (reset) { loadingInitial = true; page = 1; selectedType = initialMediaType; }
      else {
        if (loadingMore || !hasMore) return;
        loadingMore = true;
        drawMore();
      }
      draw();
      try {
        let fetched;
        if (mode === 'person') {
          const res = await ctx.api.tmdbPerson(personId, { timeout: 30000 });
          fetched = mapPersonResponse(res);
        } else {
          const res = await ctx.api.tmdbDiscover(category, selectedType, genreId, targetPage, { timeout: 30000 });
          fetched = mapDiscoverResponse(res);
        }
        fetched = (fetched || []).filter(it => it && (it.title || it.name));
        if (reset) {
          items = dedupe(fetched);
          hasMore = mode !== 'person' && fetched.length > 0;
          loadingInitial = false;
          page = 1;
        } else {
          const merged = dedupe([...items, ...fetched]);
          hasMore = fetched.length > 0 && merged.length > items.length;
          items = merged;
          page = targetPage;
          loadingMore = false;
        }
      } catch (err) {
        if (reset) { loadingInitial = false; items = []; hasMore = false; }
        else { loadingMore = false; hasMore = false; }
        ctx.ui.toast(err && err.message || 'Could not load catalog', 'error', 4200);
      } finally {
        draw();
      }
    }

    function dedupe(list) {
      const seen = new Set();
      const out = [];
      for (const it of list) {
        const key = `${it.type || ''}:${it.id || ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(it);
      }
      return out;
    }

    // Genre type chips (discover mode + genreId>0)
    const chipsWrap = container.querySelector('#catalog-type-chips');
    if (chipsWrap) {
      chipsWrap.querySelectorAll('[data-type]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (btn.dataset.type === selectedType) return;
          selectedType = btn.dataset.type;
          chipsWrap.querySelectorAll('[data-type]').forEach(b => b.classList.toggle('active', b === btn));
          void loadPage(1, true);
        });
      });
    }

    // Near-bottom auto-load (throttled) — Android loads page N+1 when the grid is near the end.
    let scrollTimer = 0;
    function nearEnd() {
      const view = document.getElementById('view');
      if (!view) return false;
      const total = view.scrollHeight || 0;
      const bottom = (view.scrollTop || 0) + (view.clientHeight || 0);
      return total > 0 && bottom >= total - 420;
    }
    function onScroll() {
      if (mode === 'person') return;
      if (!hasMore || loadingInitial || loadingMore) return;
      if (!nearEnd()) return;
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => { void loadPage(page + 1, false); }, 260);
    }

    const view = document.getElementById('view');
    if (view) view.addEventListener('scroll', onScroll);

    ctx.cleanup && ctx.cleanup(() => {
      clearTimeout(scrollTimer);
      if (view) view.removeEventListener('scroll', onScroll);
    });

    await loadPage(1, true);
  }

  window.Screens = window.Screens || {};
  window.Screens.catalog = { id: 'catalog', render };
})();
