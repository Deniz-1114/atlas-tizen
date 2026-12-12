/* Atlas Client — Internet Radio screen: catalog, directory search, custom stations */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const HC = () => window.Atlas.uiHelper;

  let state = { stations: [], catalog: null, country: '', q: '', err: null };

  async function render(container, ctx) {
    state = { stations: [], catalog: null, country: '', q: '', err: null };
    container.innerHTML = `
      <div class="screen-head">
        <div>
          <div class="eyebrow">INTERNET RADIO</div>
          <h1 class="screen-title">Radio</h1>
          <p class="screen-sub">Radio Browser directory + custom stations</p>
        </div>
        <div class="screen-actions">
          <button class="btn focusable" id="btn-add-station" type="button">${window.AtlasIcons.icon('plus', 18)}Add station</button>
          <button class="btn focusable" id="btn-refresh" type="button">${window.AtlasIcons.icon('refresh', 18)}Refresh catalog</button>
        </div>
      </div>
      <div class="screen-actions" style="gap:12px;flex-wrap:wrap;margin-bottom:14px">
        <input id="radio-search" class="input" style="max-width:340px" placeholder="Search directory (name, tag…)" value="">
        <select id="radio-country" class="input" style="width:auto;min-width:150px">
          <option value="TR">TR · Turkey</option>
          <option value="BG">BG · Bulgaria</option>
          <option value="AZ">AZ · Azerbaijan</option>
          <option value="CY">CY · Cyprus</option>
          <option value="ALL">ALL · worldwide</option>
        </select>
        <button class="btn primary focusable" id="btn-search" type="button">${window.AtlasIcons.icon('search', 18)}Search</button>
      </div>
      <div id="radio-catalog-line" class="url-box" style="margin-bottom:14px;font-size:14px;display:none"></div>
      <div id="radio-results" class="list"></div>
    `;

    const searchInput = container.querySelector('#radio-search');
    const countrySelect = container.querySelector('#radio-country');
    const catalogLine = container.querySelector('#radio-catalog-line');
    const results = container.querySelector('#radio-results');

    container.querySelector('#btn-add-station').addEventListener('click', () => addStationModal(container, ctx));
    container.querySelector('#btn-refresh').addEventListener('click', async () => {
      ctx.ui.overlay('Refreshing radio catalog…');
      try {
        const res = await ctx.api.radioCatalogRefresh();
        ctx.ui.toast('Catalog refreshed — ' + (res && res.count || 0) + ' stations', 'success');
        await loadStations(container, ctx);
      } catch (err) {
        ctx.ui.toast(err && err.message || 'Refresh failed', 'error', 4200);
      }
      ctx.ui.hideOverlay();
    });

    container.querySelector('#btn-search').addEventListener('click', () => doSearch(container, ctx));
    countrySelect.addEventListener('change', async () => {
      try { await ctx.api.radioCountrySet(countrySelect.value); } catch (e) {}
      await loadStations(container, ctx);
    });
    searchInput.addEventListener('input', util().debounce(() => {
      state.q = searchInput.value;
      doSearch(container, ctx);
    }, 380));

    await loadStations(container, ctx);
    doSearch(container, ctx, true);

    async function loadStations(container, ctx) {
      try {
        const res = await ctx.api.radioList({ timeout: 30000 });
        state.stations = (res && res.stations) || [];
        state.catalog = (res && res.catalog) || null;
        if (state.catalog && state.catalog.country) {
          countrySelect.value = state.catalog.country;
        }
      } catch (err) {
        state.err = err && err.message || '';
      }
      // Refresh the saved stations summary
      const enabled = state.stations.filter(s => s.enabled);
      const total = state.stations.length;
      catalogLine.style.display = 'block';
      catalogLine.innerHTML = `
        <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap">
          <span><b>${util().escapeHtml(state.catalog ? (state.catalog.country || '') : '')}</b> · ${total} saved · ${enabled.length} enabled</span>
          <span class="muted small">${state.catalog ? 'Refreshed ' + util().fmtTimeAgo(state.catalog.fetched_at) : ''}${state.catalog && state.catalog.stale ? ' · stale' : ''}</span>
        </div>`;
    }

    async function doSearch(container, ctx, initial) {
      const q = searchInput.value.trim();
      const country = countrySelect.value;
      results.innerHTML = skeletonList(6);
      try {
        const res = await ctx.api.radioBrowse(q, q ? country : '', q ? '' : null, 24, { timeout: 30000 });
        const list = (res && res.stations) || [];
        drawDirectory(container, list, q, country, ctx);
      } catch (err) {
        if (!initial) results.innerHTML = HC().emptyState('Directory search failed', util().escapeHtml(err && err.message || ''), 'radio');
      }
      // After directory results, also show saved stations with play controls
      drawSaved(container, ctx);
    }

    function skeletonList(n) {
      return Array.from({ length: n }, () => '<div class="skeleton-stat"></div>').join('');
    }

    function drawDirectory(container, list, q, country, ctx) {
      const results = container.querySelector('#radio-results');
      if (!list.length) {
        // No directory results — keep saved stations below
        results.innerHTML = q ? '<div class="empty" style="padding:34px">Directory returned no stations</div>' : '';
        return;
      }
      results.innerHTML = '<div class="eyebrow" style="margin:6px 0 10px">Directory matches</div>' + list.map(st => `
        <div class="radio-card focusable" data-name="${util().escapeAttr(st.name || '')}" data-url="${util().escapeAttr(st.url || '')}" data-logo="${util().escapeAttr(st.logo || '')}" data-uuid="${util().escapeAttr(st.stationuuid || st.uuid || '')}">
          ${st.logo ? `<img class="radio-art" src="${util().escapeAttr(st.logo)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">` : `<div class="radio-art">${window.AtlasIcons.icon('radio', 28)}</div>`}
          <div class="media-info">
            <div class="radio-name">${util().escapeHtml(st.name || '')}</div>
            <div class="radio-meta">${util().escapeHtml(st.genre || '')} · ${util().escapeHtml(st.country || '')}${st.bitrate ? ' · ' + st.bitrate + ' kb/s' : ''}${st.codec ? ' · ' + util().escapeHtml(st.codec) : ''}</div>
          </div>
          <button class="btn small primary focusable radio-play" type="button">${window.AtlasIcons.icon('play', 16)}Play</button>
          ${st.stationuuid || st.uuid ? `<button class="btn small ghost focusable radio-import" type="button">${window.AtlasIcons.icon('plus', 16)}Import</button>` : ''}
        </div>`).join('');
      results.querySelectorAll('.radio-play').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const card = btn.closest('.radio-card');
          const url = card.dataset.url;
          const name = card.dataset.name;
          const logo = card.dataset.logo;
          const uuid = card.dataset.uuid;
          if (uuid) ctx.api.radioClick(uuid).catch(() => {});
          ctx.player.playAudio(url, { title: name, sub: 'Directory · ' + (country || ''), art: logo });
        });
      });
      results.querySelectorAll('.radio-import').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const card = btn.closest('.radio-card');
          const uuid = card.dataset.uuid;
          if (!uuid) return;
          btn.disabled = true;
          try {
            const res = await ctx.api.radioImport(uuid);
            const st = (res && res.station) || null;
            ctx.ui.toast('Imported ' + (st ? st.name : 'station'), 'success');
            await loadStations(container, ctx);
            await doSearch(container, ctx);
          } catch (err) { ctx.ui.toast(err && err.message || 'Import failed', 'error', 4200); btn.disabled = false; }
        });
      });
    }

    function drawSaved(container, ctx) {
      const results = container.querySelector('#radio-results');
      const saved = state.stations;
      if (!saved.length) return;
      const wrap = document.createElement('div');
      wrap.innerHTML = `<div class="eyebrow" style="margin:18px 0 10px">Saved · ${saved.filter(s => s.enabled).length} enabled</div>` + saved.map(st => `
        <div class="radio-card focusable ${st.enabled ? '' : 'disabled'}" data-id="${util().escapeAttr(st.id)}" data-name="${util().escapeAttr(st.name)}" data-url="${util().escapeAttr(st.url)}" data-logo="${util().escapeAttr(st.logo || '')}" data-enabled="${st.enabled ? '1' : ''}" data-uuid="${util().escapeAttr(st.stationuuid || '')}">
          ${st.logo ? `<img class="radio-art" src="${util().escapeAttr(st.logo)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">` : `<div class="radio-art">${window.AtlasIcons.icon('radio', 28)}</div>`}
          <div class="media-info">
            <div class="radio-name">${util().escapeHtml(st.name)} ${st.builtin ? '<span class="muted small">· built-in</span>' : '<span class="muted small">· custom</span>'}</div>
            <div class="radio-meta">${util().escapeHtml(st.genre || '')}${st.country ? ' · ' + util().escapeHtml(st.country) : ''}</div>
          </div>
          <button class="btn small primary focusable radio-play" type="button">${window.AtlasIcons.icon('play', 16)}Play</button>
          <button class="btn small focusable radio-toggle" type="button">${st.enabled ? window.AtlasIcons.icon('eye', 15) + 'Hide' : window.AtlasIcons.icon('eyeOff', 15) + 'Show'}</button>
          <button class="btn small danger focusable radio-del" type="button">${window.AtlasIcons.icon('trash', 15)}</button>
        </div>`).join('');
      results.appendChild(wrap);

      wrap.querySelectorAll('.radio-play').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const card = btn.closest('.radio-card');
          const uuid = card.dataset.uuid;
          if (uuid) ctx.api.radioClick(uuid).catch(() => {});
          ctx.player.playAudio(card.dataset.url, { title: card.dataset.name, sub: 'Radio · saved', art: card.dataset.logo });
        });
      });
      wrap.querySelectorAll('.radio-toggle').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const card = btn.closest('.radio-card');
          const id = card.dataset.id;
          const enabled = card.dataset.enabled !== '1';
          try {
            await ctx.api.radioUpdate(id, { enabled });
            ctx.ui.toast((enabled ? 'Enabled · ' : 'Disabled · ') + card.dataset.name, 'success');
            await loadStations(container, ctx);
            await doSearch(container, ctx);
          } catch (err) { ctx.ui.toast(err && err.message || 'Could not update', 'error', 4200); }
        });
      });
      wrap.querySelectorAll('.radio-del').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const card = btn.closest('.radio-card');
          const id = card.dataset.id;
          ctx.ui.confirm('Delete station', 'Delete <b>' + util().escapeHtml(card.dataset.name) + '</b> from the saved list?', 'Delete', { danger: true, onConfirm: async () => {
            try {
              await ctx.api.radioDelete(id);
              ctx.ui.toast('Deleted', 'success');
              await loadStations(container, ctx);
              await doSearch(container, ctx);
            } catch (err) { ctx.ui.toast(err && err.message || 'Delete failed', 'error', 4200); }
          } });
        });
      });
    }
  }

  function addStationModal(container, ctx) {
    ctx.ui.modal({
      title: 'Add custom station',
      sub: 'Adds a station you control in the saved list',
      body: `
        <form id="add-station-form">
          <div class="field"><label>Name</label><input id="st-name" class="input focusable" placeholder="My Radio"></div>
          <div class="field"><label>Stream URL</label><input id="st-url" class="input focusable" placeholder="https://…/stream"></div>
          <div class="form-row">
            <div class="field"><label>Genre</label><input id="st-genre" class="input focusable" placeholder="Pop, Jazz…"></div>
            <div class="field"><label>Country</label><input id="st-country" class="input focusable" placeholder="TR"></div>
          </div>
          <div class="field"><label>Logo URL (optional)</label><input id="st-logo" class="input focusable" placeholder="https://…/logo.png"></div>
        </form>`,
      actions: [
        { label: 'Cancel', onClick: () => {} },
        { label: 'Add', primary: true, onClick: async () => {
            const name = document.getElementById('st-name').value.trim();
            const url = document.getElementById('st-url').value.trim();
            const genre = document.getElementById('st-genre').value.trim();
            const country = document.getElementById('st-country').value.trim();
            const logo = document.getElementById('st-logo').value.trim();
            if (!name || !url) { ctx.ui.toast('Name and URL required', 'error'); return false; }
            try {
              await ctx.api.radioAdd({ name, url, genre, country, logo });
              ctx.ui.toast('Station added', 'success');
              await render(container, ctx);
              return true;
            } catch (err) {
              ctx.ui.toast(err && err.message || 'Add failed', 'error', 4200);
              return false;
            }
          } },
      ],
      onMount: (root) => {
        const form = root.querySelector('#add-station-form');
        const first = root.querySelector('#st-name');
        form.addEventListener('submit', (e) => e.preventDefault());
        setTimeout(() => { first && first.focus(); }, 80);
      },
    });
  }

  window.Screens = window.Screens || {};
  window.Screens.radio = { id: 'radio', render };
})();
