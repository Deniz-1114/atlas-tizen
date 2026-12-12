/* Atlas Client — shared screen templates (posters, rails, cards, empty states). */
(function () {
  'use strict';

  const util = () => window.Atlas.util;

  function esc(s) { return util().escapeHtml(s); }

  function posterCard(item, meta, opts) {
    meta = meta || {};
    opts = opts || {};
    const title = item && item.title ? item.title : '—';
    const year = item && item.year ? `<span>${esc(item.year)}</span>` : '';
    const type = item && item.type ? item.type : meta.type;
    const rating = meta.rating || (item && item.rating) || 0;
    const poster = (item && item.poster_url) || meta.poster || '';
    const backdrop = (item && item.backdrop_url) || meta.backdrop || '';
    const badge = type ? `<span class="badge">${esc(String(type))}</span>` : '';
    const fav = meta.favorite ? '<span class="badge" style="background:#F8B477;color:#1A0E08">★</span>' : '';
    const content = poster ? `<img class="poster" src="${esc(poster)}" alt="${esc(title)}" loading="lazy" decoding="async" onerror="this.style.display='none'">` : `<div class="poster-placeholder">${esc((title || '?').slice(0, 2).toUpperCase())}</div>`;
    return `
      <div class="card rail-card focusable ${opts.cls || ''}" data-id="${esc(meta.id || '')}" data-tmdb="${(item && item.id) || ''}" data-type="${esc(type || '')}">
        <div class="poster-bg">${badge}${fav}${content}</div>
        <h3>${esc(title)}</h3>
        <div class="meta">${year}${rating ? `<span>★ ${Number(rating).toFixed(1)}</span>` : ''}${meta.sub || ''}</div>
      </div>`;
  }

  function rail(title, items, meta, opts) {
    opts = opts || {};
    const el = document.createElement('div');
    el.className = 'rail-section';
    el.innerHTML = `<div class="rail-title">${window.AtlasIcons ? window.AtlasIcons.icon(opts.icon || 'film', 24) : ''}${esc(title)}${opts.sub ? `<span class="rail-sub">${esc(opts.sub)}</span>` : ''}</div><div class="rail">${(items || []).map(it => posterCard(it, Object.assign({}, meta || {}, { type: meta && meta.type, href: meta && meta.href }), opts)).join('') || emptyInline('No items')}</div>`;
    return el;
  }

  function emptyInline(text) {
    return `<div class="empty" style="padding:34px">${window.AtlasIcons ? window.AtlasIcons.icon('info', 26) : ''}<p>${esc(text)}</p></div>`;
  }

  function statCard(label, value, sub, icon) {
    return `<div class="stat-card">
      <div class="stat-label">${icon ? window.AtlasIcons.icon(icon, 17) : ''}${esc(label)}</div>
      <div class="stat-value">${esc(value)}</div>
      ${sub ? `<div class="stat-sub">${esc(sub)}</div>` : ''}
    </div>`;
  }

  function emptyState(title, body, iconName) {
    return `<div class="empty">${window.AtlasIcons ? window.AtlasIcons.icon(iconName || 'info', 56) : ''}<h3>${esc(title)}</h3><p>${esc(body || '')}</p></div>`;
  }

  function posterUrl(item) {
    return (item && (item.poster_url || item.posterUrl || item.poster_path)) || '';
  }

  function typeLabel(t) {
    const m = { movie: 'Film', series: 'Dizi', anime: 'Anime', tv: 'Dizi' };
    return m[t] || (t ? String(t).toUpperCase() : '');
  }

  function fmtBytes(n) { return util().fmtBytes(n); }

  function fmtTime(sec) { return util().fmtDuration(sec); }

  window.Atlas = window.Atlas || {};
  window.Atlas.uiHelper = { esc, posterCard, rail, statCard, emptyState, typeLabel, posterUrl, fmtBytes, fmtTime };
})();
