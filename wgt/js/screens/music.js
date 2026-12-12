/* Atlas Client — YouTube Music screen (via server /api/music/*) */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const HC = () => window.Atlas.uiHelper;

  let state = { q: '', results: [], playingId: null, loading: false };

  async function render(container, ctx) {
    state = { q: '', results: [], playingId: null, loading: false };
    container.innerHTML = `
      <div class="screen-head">
        <div>
          <div class="eyebrow">MUSIC</div>
          <h1 class="screen-title">Music</h1>
          <p class="screen-sub">Ad-free YouTube audio, resolved through the server</p>
        </div>
      </div>
      <div class="screen-actions" style="gap:12px;margin-bottom:16px">
        <input id="music-search" class="input" style="max-width:440px" placeholder="Search songs…" value="">
        <button class="btn primary focusable" id="btn-search" type="button">${window.AtlasIcons.icon('search', 18)}Search</button>
      </div>
      <div id="music-results" class="list"></div>
    `;

    const searchInput = container.querySelector('#music-search');
    const results = container.querySelector('#music-results');

    container.querySelector('#btn-search').addEventListener('click', () => doSearch(ctx));
    searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(ctx); });

    async function doSearch(ctx) {
      const q = searchInput.value.trim();
      if (!q) { results.innerHTML = HC().emptyState('Search for a track', 'Type a song or artist name above.', 'music'); return; }
      state.loading = true;
      results.innerHTML = skeletonList(8);
      try {
        const res = await ctx.api.musicSearch(q, 12, { timeout: 30000 });
        state.results = (res && res.results) || [];
      } catch (err) {
        results.innerHTML = HC().emptyState('Search failed', util().escapeHtml(err && err.message || ''), 'music');
        state.loading = false;
        return;
      }
      state.loading = false;
      draw(ctx);
    }

    function skeletonList(n) {
      return Array.from({ length: n }, () => '<div class="skeleton-stat"></div>').join('');
    }

    function draw(ctx) {
      const results = container.querySelector('#music-results');
      const list = state.results;
      if (!list.length) { results.innerHTML = HC().emptyState('No results', 'No tracks found. Try a different search.', 'music'); return; }
      results.innerHTML = list.map((t, i) => `
        <div class="media-card focusable ${state.playingId === t.video_id ? 'active-track' : ''}" data-i="${i}" data-id="${util().escapeAttr(t.video_id)}" data-title="${util().escapeAttr(t.title)}" data-author="${util().escapeAttr(t.author || '')}" data-duration="${t.duration_seconds || 0}" data-thumb="${util().escapeAttr(t.thumbnail || '')}">
          <div class="media-thumb" style="${t.thumbnail ? `background-image:url('${util().escapeAttr(t.thumbnail)}');background-size:cover;background-position:center` : ''};width:72px;height:72px;border-radius:12px;overflow:hidden;background-color:#10192B;color:var(--secondary)">
            ${t.thumbnail ? '' : window.AtlasIcons.icon('music', 30)}
          </div>
          <div class="media-info">
            <div class="media-name">${util().escapeHtml(t.title || 'Untitled')}</div>
            <div class="media-meta">${util().escapeHtml(t.author || '')}${t.duration_seconds ? ' · ' + util().fmtDuration(t.duration_seconds) : ''}</div>
          </div>
          <button class="btn small primary focusable music-play" type="button">${window.AtlasIcons.icon('play', 17)}Play</button>
        </div>`).join('');
      results.querySelectorAll('.music-play').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const card = btn.closest('.media-card');
          playTrack(card.dataset, ctx, results);
        });
      });
      results.querySelectorAll('.media-card').forEach(card => {
        card.addEventListener('click', () => playTrack(card.dataset, ctx, results));
      });
    }

    async function playTrack(dataset, ctx, results) {
      const videoId = dataset.id;
      if (!videoId) return;
      state.playingId = videoId;
      draw(ctx);
      const title = dataset.title;
      const author = dataset.author;
      try {
        const streamUrl = ctx.api.musicStreamUrl(videoId);
        ctx.player.playAudio(streamUrl, { title: title, sub: author, art: dataset.thumb || '' });
      } catch (err) {
        ctx.ui.toast(err && err.message || 'Could not play track', 'error', 4200);
      }
    }

    // Show a hint until the user searches
    results.innerHTML = `<div class="empty">${window.AtlasIcons.icon('music', 64)}<h3>Music</h3><p>Search for anything — the server resolves it and serves the audio to you.</p></div>`;
    setTimeout(() => { try { window.Atlas.focus.setFocus && window.Atlas.focus.setFocus(searchInput); } catch (e) {} }, 220);
  }

  window.Screens = window.Screens || {};
  window.Screens.music = { id: 'music', render };
})();
