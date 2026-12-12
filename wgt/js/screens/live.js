/* Atlas Client — Live TV screen: catalog, groups, favorites, health, EPG, playback */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const HC = () => window.Atlas.uiHelper;

  const DISPLAY_LIMIT = 120;

  let state = {
    search: '',
    group: '',
    favoritesOnly: false,
    showHidden: false,
    showAll: false,
    channels: [],
    groups: [],
    health: null,
    epgMap: {},
  };

  function currentChannels() {
    let list = [...state.channels];
    if (!state.showHidden) list = list.filter(c => !c.hidden);
    if (state.favoritesOnly) list = list.filter(c => c.favorite);
    if (state.group) list = list.filter(c => c.clean_group === state.group || c.group === state.group);
    const q = state.search.trim().toLowerCase();
    if (q) list = list.filter(c => [c.name, c.group, c.clean_group, c.id].join(' ').toLowerCase().includes(q));
    return list;
  }

  async function render(container, ctx) {
    resetState();
    container.innerHTML = `
      <div class="screen-head">
        <div>
          <div class="eyebrow">LIVE TV & EPG</div>
          <h1 class="screen-title">Live TV</h1>
          <p class="screen-sub">${state.channels.length || ''} channels · favorites, groups, health & guide</p>
        </div>
        <div class="screen-actions">
          <button class="btn focusable" id="btn-bulk" type="button">${window.AtlasIcons.icon('bolt', 18)}Bulk actions</button>
          <button class="btn focusable" id="btn-check" type="button">${window.AtlasIcons.icon('refresh', 18)}Health check</button>
        </div>
      </div>
      <div class="screen-actions" style="margin-bottom:14px;gap:10px;flex-wrap:wrap">
        <input id="live-search" class="input" style="max-width:420px" placeholder="Search channels… (or set favorites)" value="${util().escapeAttr(state.search)}">
        <button class="chip focusable ${state.favoritesOnly ? 'active' : ''}" id="chip-fav" type="button">${window.AtlasIcons.icon('star', 15)}Favorites</button>
        <button class="chip focusable" id="chip-hidden" type="button">${window.AtlasIcons.icon('eye', 15)}Show hidden</button>
        <button class="chip focusable" id="chip-reset" type="button">${window.AtlasIcons.icon('rotate', 15)}Reset</button>
      </div>
      <div id="live-summary" class="screen-actions" style="gap:10px;flex-wrap:wrap;margin-bottom:14px"></div>
      <div id="live-groups" class="rail" style="padding-bottom:10px"></div>
      <div id="live-grid" class="grid grid-3"></div>
    `;

    container.querySelector('#btn-bulk').addEventListener('click', () => bulkModal(ctx));
    container.querySelector('#btn-check').addEventListener('click', () => runHealthCheck(ctx, container));
    container.querySelector('#chip-fav').addEventListener('click', (e) => { state.favoritesOnly = !state.favoritesOnly; e.currentTarget.classList.toggle('active', state.favoritesOnly); redraw(); });
    container.querySelector('#chip-hidden').addEventListener('click', (e) => { state.showHidden = !state.showHidden; e.currentTarget.classList.toggle('active', state.showHidden); redraw(); });
    container.querySelector('#chip-reset').addEventListener('click', () => { state.search = ''; state.group = ''; state.favoritesOnly = false; state.showHidden = false; render2(); });

    const searchInput = container.querySelector('#live-search');
    searchInput.addEventListener('input', util().debounce(() => { state.search = searchInput.value; redraw(); }, 260));

    let channels = null;
    const epgPromise = ctx.api.liveEpg(null, { timeout: 20000 }).catch(() => null);
    const healthPromise = ctx.api.liveHealth({ timeout: 20000 }).catch(() => null);
    try {
      const channelsPromise = ctx.api.liveChannels(true, { timeout: 25000 });
      channels = await channelsPromise;
    } catch (err) {
      container.querySelector('#live-grid').innerHTML = HC().emptyState('Could not load channels', util().escapeHtml(err && err.message || ''), 'live');
      return;
    }

    state.channels = (channels && channels.channels) || [];
    state.groups = Array.from(new Set(state.channels.map(c => c.clean_group || c.group || 'Other'))).sort();

    // groups chips
    const groupsEl = container.querySelector('#live-groups');
    groupsEl.innerHTML = ['<button class="chip focusable" data-group="" type="button">All</button>',
      ...state.groups.map(g => `<button class="chip focusable" data-group="${util().escapeAttr(g)}" type="button">${util().escapeHtml(g)}</button>`)].join('');
    groupsEl.querySelectorAll('[data-group]').forEach(btn => btn.addEventListener('click', (e) => {
      state.group = e.currentTarget.dataset.group || '';
      groupsEl.querySelectorAll('[data-group]').forEach(b => b.classList.toggle('active', (b.dataset.group || '') === state.group));
      redraw();
    }));

    // live re-render after pref mutation
    const onRefresh = () => { syncFromState(container, ctx); };
    window.addEventListener('atlas:live-refresh', onRefresh);
    if (ctx.cleanup) ctx.cleanup(() => {
      window.removeEventListener('atlas:live-refresh', onRefresh);
      if (liveFallbackCleanup) { try { liveFallbackCleanup(); } catch (e) {} liveFallbackCleanup = null; }
    });

    // summary
    const health = await healthPromise.catch(() => null);
    state.health = health;
    const epg = await epgPromise.catch(() => null);
    if (epg && epg.items) {
      state.epgMap = {};
      for (const item of epg.items) state.epgMap[item.channel_id] = item;
    }

    renderSummary(container, health);
    redraw();

    function redraw() {
      const grid = container.querySelector('#live-grid');
      const items = currentChannels();
      if (!items.length) {
        grid.innerHTML = HC().emptyState('No channels match', 'Try clearing the search or filter', 'search');
        return;
      }
      const shown = state.showAll ? items : items.slice(0, DISPLAY_LIMIT);
      grid.innerHTML = shown.map(ch => channelCardHTML(ch)).join('')
        + (items.length > shown.length ? `<button class="btn focusable" id="live-more" type="button">Show all ${items.length} channels <span style="opacity:.72">(+${items.length - shown.length} more)</span></button>` : '');
      grid.querySelectorAll('.ch-card').forEach(el => {
        const ch = state.channels.find(c => c.id === el.dataset.id);
        if (ch) el.addEventListener('click', () => channelModal(ch, container, ctx));
      });
      const moreBtn = grid.querySelector('#live-more');
      if (moreBtn) moreBtn.addEventListener('click', () => { state.showAll = true; redraw(); });
    }

    function channelCardHTML(ch) {
      const now = state.epgMap[ch.id];
      const nowText = now && now.now ? now.now.title : '';
      const healthState = healthDot(ch);
      return `
        <button type="button" data-id="${util().escapeAttr(ch.id)}" class="ch-card focusable${ch.favorite ? ' favorite' : ''}">
          <img src="${util().escapeAttr(logoUrl(ch))}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">
          <div class="ch-info">
            <div class="ch-name">${util().escapeHtml(ch.custom_name || ch.name || 'Channel')} ${ch.favorite ? '★' : ''}</div>
            <div class="ch-group">${util().escapeHtml(ch.clean_group || ch.group || '')}</div>
            ${nowText ? `<div class="ch-epg">${window.AtlasIcons.icon('clock', 13)}<span>${util().escapeHtml(nowText)}</span></div>` : ''}
          </div>
          <span class="health-dot ${healthState}" title="Stream health"></span>
        </button>`;
    }

    function render2() {
      // reset re-render
      render(container, ctx);
    }

    function syncFromState(c, ctx2) {
      if (!c.isConnected) return;
      const grid = c.querySelector('#live-grid');
      if (!grid) return;
      redraw();
    }

    function logoUrl(ch) {
      try {
        const logo = ch.logo || '';
        if (logo) return ctx.api.liveLogoUrl(ch.id);
      } catch (e) {}
      return '';
    }

    function healthDot(ch) {
      const hb = state.health && state.health.channel_health;
      const n = hb ? (hb[ch.id] || hb['tv:' + ch.id]) : null;
      const status = n ? (n.status || 'unknown') : 'unknown';
      if (status === 'ok') return 'ok';
      if (status === 'geo') return 'geo';
      if (status === 'dead') return 'dead';
      if (status === 'unknown') return 'unknown';
      return 'unknown';
    }

    function renderSummary(container, health) {
      const el = container.querySelector('#live-summary');
      if (!el) return;
      const s = state.health && state.health.summary;
      if (!s) { el.innerHTML = ''; return; }
      const chips = [
        { label: `SEC: ${s.ok_count || 0}/${s.total || 0}`, className: 'good' },
        { label: `Geo: ${s.geo_count || 0}`, className: 'warn' },
        { label: `Dead: ${s.dead_count || 0}`, className: 'bad' },
        { label: `Unknown: ${s.unknown_count || 0}`, className: '' },
        s.running ? { label: 'Check running…', className: 'warn' } : { label: 'Check idle', className: '' },
      ];
      el.innerHTML = chips.map(c => `<span class="chip ${c.className}">${util().escapeHtml(c.label)}</span>`).join('');
    }
  }

    function resetState() {
    state = { search: '', group: '', favoritesOnly: false, showHidden: false, showAll: false, channels: [], groups: [], health: null, epgMap: {} };
  }

  // Singleton live-fallback listener trio, owned by the live screen (not per modal).
  let liveFallbackCleanup = null;

  function registerLiveFallback(handlers) {
    if (liveFallbackCleanup) {
      try { liveFallbackCleanup(); } catch (e) {}
      liveFallbackCleanup = null;
    }
    window.addEventListener('atlas:playback-error', handlers.error);
    window.addEventListener('atlas:playback-ready', handlers.ready);
    window.addEventListener('atlas:playback-end', handlers.ended);
    liveFallbackCleanup = () => {
      window.removeEventListener('atlas:playback-error', handlers.error);
      window.removeEventListener('atlas:playback-ready', handlers.ready);
      window.removeEventListener('atlas:playback-end', handlers.ended);
    };
  }

  async function runHealthCheck(ctx, container) {
    const btn = container.querySelector('#btn-check');
    if (btn) { btn.disabled = true; btn.innerHTML = window.AtlasIcons.icon('refresh', 18) + 'Checking…'; }
    try {
      const res = await ctx.api.liveHealthCheck(false);
      ctx.ui.toast(`Health check started — ${res && res.summary ? res.summary.total : 0} channels queued`, 'success');
    } catch (err) {
      ctx.ui.toast(err && err.message || 'Health check failed', 'error', 4200);
    }
    if (btn) { btn.disabled = false; btn.innerHTML = window.AtlasIcons.icon('refresh', 18) + 'Health check'; }
  }

  function bulkModal(ctx) {
    ctx.ui.modal({
      title: 'Bulk channel actions',
      sub: 'Applies to all channels at once (uses /api/live/prefs/bulk)',
      wide: true,
      body: `<div class="grid grid-2">
        <button class="btn focusable" data-bulk="hide_geo" type="button">${window.AtlasIcons.icon('eyeOff', 20)}Hide geo-blocked</button>
        <button class="btn focusable" data-bulk="hide_dead" type="button">${window.AtlasIcons.icon('eyeOff', 20)}Hide unavailable</button>
        <button class="btn focusable" data-bulk="unhide_all" type="button">${window.AtlasIcons.icon('eye', 20)}Unhide all</button>
        <button class="btn focusable" data-bulk="reset_all" type="button">${window.AtlasIcons.icon('rotate', 20)}Reset all prefs</button>
      </div>`,
      actions: [{ label: 'Close' }],
      onMount: (root) => {
        root.querySelectorAll('[data-bulk]').forEach(btn => {
          btn.addEventListener('click', async () => {
            try {
              const res = await ctx.api.livePrefsBulk(btn.dataset.bulk);
              ctx.ui.toast(`Affected: ${res && res.affected || 0}`, 'success');
              window.dispatchEvent(new Event('atlas:back'));
            } catch (err) {
              ctx.ui.toast(err && err.message || 'Bulk action failed', 'error', 4200);
            }
          });
        });
      },
    });
  }

  function channelModal(ch, container, ctx) {
    const currentChannelId = ch.id;
    // Resolved lazily inside each action so we always use fresh channel data.
    const current = () => state.channels.find(c => c.id === currentChannelId) || ch;

    const epgNow = state.epgMap[ch.id] && state.epgMap[ch.id].now;
    const epgNext = state.epgMap[ch.id] && state.epgMap[ch.id].next;
    const healthStatus = (state.health && state.health.channel_health && (state.health.channel_health[ch.id] || state.health.channel_health['tv:' + ch.id])) || null;

    ctx.ui.overlay('Loading channel…');
    Promise.all([
      ctx.api.liveEpgSchedule(ch.id, { timeout: 20000 }).catch(() => null),
      ctx.api.liveSources(ch.id, { timeout: 30000 }).catch(() => null),
    ]).then(async ([scheduleRes, sourcesRes]) => {
      ctx.ui.hideOverlay();
      const sched = (scheduleRes && scheduleRes.schedule) || [];
      const srcs = (sourcesRes && sourcesRes.sources) || [];
      const srcsList = srcs.slice(0, 8);

      // Choose the best source text the server's substring matcher can honor.
      function pickSourcePref(s, list) {
        const same = (list || []).filter(x => (x.name || '') === (s.name || ''));
        if (same.length > 1) return s.title || s.name || '';
        return s.name || s.title || '';
      }

      function liveSourcesItems() {
        // Alive sources first (same ordering as the Android client).
        return srcsList.map((s, i) => ({
          id: 'src' + i,
          pref: pickSourcePref(s, srcsList),
          title: s.title || s.name || 'Source',
          sub: [s.quality, s.format, s.latency_ms ? s.latency_ms + 'ms' : ''].filter(Boolean).join(' · '),
          alive: s.alive,
          health: s.health_status || 'unknown',
        })).sort((a, b) => (b.alive === true ? 1 : 0) - (a.alive === true ? 1 : 0));
      }

      // ── Live fallback state (mirrors Android PlayerScreen) ──────
      let banner = null;            // { el, clearTimer }
      let retryCount = 0;           // ≤ 1 retry before provider switch
      const triedProviders = new Set();
      let currentProvider = null;   // provider/source name of the current attempt
      let genToken = 0;             // generation token cancels stale timeouts

      function sourceReliabilityScore(providerName) {
        const store = window.Atlas && window.Atlas.store;
        if (!store || !providerName) return 0.5;
        try { return store.reliabilityScore(providerName); } catch (e) { return 0.5; }
      }

      function setBanner(text) {
        const playerRoot = document.getElementById('player');
        if (!playerRoot) return;
        if (!banner) {
          banner = { el: null, clearTimer: null };
        }
        if (!text) {
          clearTimeout(banner.clearTimer);
          if (banner.el) { banner.el.remove(); banner.el = null; }
          return;
        }
        if (!banner.el) {
          banner.el = document.createElement('div');
          banner.el.id = 'live-status-banner';
          playerRoot.appendChild(banner.el);
        }
        banner.el.textContent = text;
      }

      function clearBanner(delayMs) {
        clearTimeout(banner && banner.clearTimer);
        banner = banner || {};
        banner.clearTimer = setTimeout(() => setBanner(null), delayMs || 2600);
      }

      function clearBannerImmediate() {
        clearTimeout(banner && banner.clearTimer);
        if (banner && banner.el) { banner.el.remove(); banner.el = null; }
      }

      function fallbackSources() {
        const items = liveSourcesItems();
        const tried = new Set(triedProviders);
        return items
          .filter(it => !tried.has(String(it.title || it.pref || '').toLowerCase()) && !tried.has(String(it.pref || '').toLowerCase()))
          .sort((a, b) => {
            const aliveScore = (b.alive === true ? 1 : 0) - (a.alive === true ? 1 : 0);
            if (aliveScore !== 0) return aliveScore;
            return sourceReliabilityScore(b.title || b.pref) - sourceReliabilityScore(a.title || a.pref);
          });
      }

      function playSource(pref, chosenTitle) {
        const items = liveSourcesItems();
        const provider = (chosenTitle || pref || '').trim() || null;
        currentProvider = provider;
        triedProviders.add(String(provider || '').toLowerCase());
        const cfg = items.length ? {
          label: 'Kaynaklar',
          items,
          currentPref: pref !== undefined ? pref : null,
          onSelect: async (item) => { currentProvider = item.title || item.pref; retryCount = 0; triedProviders.delete(String(currentProvider || '').toLowerCase()); triedProviders.add(String(pref || '').toLowerCase()); playSource(item.pref, item.title); },
        } : null;
        const url = ctx.api.liveStreamUrl(currentChannelId, pref);
        ctx.player.playVideo(url, {
          title: (current().custom_name || current().name || 'Live TV'),
          sub: 'Live TV' + (chosenTitle ? ' · ' + chosenTitle : ''),
          art: ctx.api.liveLogoUrl(currentChannelId),
          subs: [],
        }, { isLive: true, sources: cfg, provider });
      }

      // ── Error + ready handling (live fallback) ─────────────────
      async function handleLiveError() {
        if (!isLiveOpen()) return;
        const token = ++genToken;
        retryCount++;
        if (retryCount <= 1) {
          setBanner('Bağlantı yenileniyor…');
          setTimeout(() => {
            if (token !== genToken || !isLiveOpen()) return;
            setBanner(null);
            playSource();
          }, 1200);
          return;
        }
        // Retry exhausted → switch to the best untried reliable source.
        const triedCount = triedProviders.size;
        if (triedCount <= 3) {
          setBanner('Alternatif kaynak aranıyor…');
          const fallbacks = fallbackSources();
          const fallback = fallbacks[0];
          if (fallback) {
            const fallbackName = fallback.title || fallback.pref || '';
            triedProviders.add(String(fallbackName).toLowerCase());
            setBanner(`Yedek kaynağa geçildi: ${fallbackName}`);
            clearTimeout(banner.clearTimer);
            banner.clearTimer = setTimeout(() => setBanner(null), 3200);
            playSource(fallback.pref, fallbackName);
            return;
          }
        }
        setBanner(null);
        ctx.ui.toast('Canlı yayın başlatılamadı — uygun kaynak bulunamadı', 'error', 4200);
      }

      function isLiveOpen() {
        try {
          const p = ctx.player && ctx.player.state ? ctx.player.state() : null;
          return !!(p && p.isLive);
        } catch (e) { return false; }
      }

      function onReady() {
        // Playback ready — reset retry state, clear the banner (Android clears after 2.5s).
        retryCount = 0;
        genToken++;
        if (banner && banner.el) setBanner(null);
      }

      registerLiveFallback({
        error: () => { void handleLiveError(); },
        ready: () => onReady(),
        ended: () => {
          clearBannerImmediate();
          retryCount = 0;
          genToken++;
        },
      });

      const body = `
        <div class="list">
          <div class="list-row" style="border-color:rgba(125,211,252,0.35)">
            <div class="grow">
              <div class="row-title" style="font-size:22px">${window.AtlasIcons.icon('play', 20)} ${util().escapeHtml(ch.custom_name || ch.name)}</div>
              <div class="row-sub">${util().escapeHtml(ch.clean_group || ch.group || '')} · ${util().escapeHtml(healthStatus ? healthStatus.status : 'unknown')}</div>
            </div>
          </div>
        </div>
        <div class="badge-row" style="display:flex;gap:8px;margin:14px 0;flex-wrap:wrap">
          ${epgNow ? `<span class="chip good">Now · ${util().escapeHtml(epgNow.title || '')}</span>` : '<span class="chip">No EPG now</span>'}
          ${epgNext ? `<span class="chip">Next · ${util().escapeHtml(epgNext.title || '')}</span>` : ''}
          ${healthStatus ? `<span class="chip ${healthStatus.status === 'ok' ? 'good' : healthStatus.status === 'geo' ? 'warn' : healthStatus.status === 'dead' ? 'bad' : ''}">Health: ${util().escapeHtml(healthStatus.status)}${healthStatus.latency_ms ? ' · ' + healthStatus.latency_ms + 'ms' : ''}</span>` : ''}
          ${ch.favorite ? `<span class="chip" style="background:rgba(248,180,119,0.15);border-color:rgba(248,180,119,0.45);color:#F8B477">★ Favorite</span>` : ''}
          ${ch.hidden ? `<span class="chip bad">Hidden</span>` : ''}
        </div>
        <div class="modal-section">
          <div class="eyebrow">Schedule</div>
          <div class="list" style="margin-top:10px">
            ${sched.slice(0, 5).map(p => `
              <div class="list-row" style="padding:12px 14px">
                <div class="grow" style="display:flex;gap:12px;align-items:center">
                  <span class="muted" style="min-width:88px;font-variant-numeric:tabular-nums">${util().fmtUnix(p.start_unix)} → ${util().fmtUnix(p.stop_unix)}</span>
                  <span style="min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${util().escapeHtml(p.title || '')}</span>
                </div>
              </div>`).join('') || '<p class="form-note">No EPG data available.</p>'}
          </div>
        </div>
        ${srcsList.length ? `
        <div class="modal-section">
          <div class="eyebrow">Stream sources — tap a source to play it</div>
          <div class="list" style="margin-top:10px">
            ${[...srcsList].sort((a, b) => (b.alive === true ? 1 : 0) - (a.alive === true ? 1 : 0)).map((s) => `
              <button class="list-row focusable live-source-row" type="button" data-pref="${util().escapeAttr(pickSourcePref(s, srcsList))}" data-title="${util().escapeAttr(s.title || s.name || 'Source')}" style="padding:12px 14px;text-align:left;width:100%">
                <span class="health-dot ${s.alive ? 'ok' : 'dead'}"></span>
                <div class="grow"><div class="row-title">${util().escapeHtml(s.title || s.name || 'Source')}</div><div class="row-sub">${util().escapeHtml(s.quality || '')} · ${util().escapeHtml(s.format || '')}${s.latency_ms ? ' · ' + s.latency_ms + 'ms' : ''}</div></div>
                <span class="muted">${window.AtlasIcons.icon('play', 18)}</span>
              </button>`).join('')}
          </div>
        </div>` : ''}
      `;

      const modal = ctx.ui.modal({
        title: ch.custom_name || ch.name,
        sub: util().escapeHtml(ch.clean_group || ch.group || ''),
        wide: true,
        body,
        onClose: () => {
          // The modal closing (e.g. Play pressed) must NOT kill the fallback —
          // the stream keeps playing in the player. Keep the singleton listeners.
        },
        actions: [
          { label: ch.favorite ? 'Unfavorite' : '★ Favorite', primary: false, icon: 'star', onClick: () => { mutatePref(currentChannelId, current(), ctx, ch => ({ favorite: !ch.favorite }), 'Favorite updated'); return true; } },
          { label: ch.hidden ? 'Unhide' : 'Hide', icon: ch.hidden ? 'eye' : 'eyeOff', danger: !ch.hidden, onClick: () => { mutatePref(currentChannelId, current(), ctx, ch => ({ hidden: !ch.hidden }), 'Visibility updated'); return true; } },
          { label: 'Rename', icon: 'edit', onClick: () => {
              const cur = current();
              ctx.ui.promptModal({ title: 'Rename channel', label: 'Display name', placeholder: cur.custom_name || cur.name, default: cur.custom_name || '', actionLabel: 'Save', onSubmit: (v) => {
                  mutatePref(currentChannelId, current(), ctx, ch => ({ custom_name: v }), 'Renamed');
                } }); return true;
            } },
          { label: 'Set group', icon: 'sliders', onClick: () => {
              const cur = current();
              ctx.ui.promptModal({ title: 'Set group', label: 'Group name', placeholder: cur.custom_group || cur.clean_group || '', default: cur.custom_group || '', actionLabel: 'Save', onSubmit: (v) => {
                  mutatePref(currentChannelId, current(), ctx, ch => ({ custom_group: v }), 'Group updated');
                } }); return true;
            } },
          { label: 'Copy playlist link', icon: 'copy', onClick: () => {
              const url = ctx.api.liveStreamUrl(currentChannelId);
              util().copyText(url).then(ok => ctx.ui.toast(ok ? 'Stream URL copied' : 'Could not copy', ok ? 'success' : 'error'));
              return true;
            } },
          { label: 'Play', primary: true, icon: 'play', onClick: () => {
              playSource();
              return true;
            } },
          { label: 'Close' },
        ],
      });

      modal.el.querySelectorAll('.live-source-row').forEach(row => {
        row.addEventListener('click', () => playSource(row.dataset.pref, row.dataset.title));
      });

      async function mutatePref(id, current, ctx2, fn, toastMsg) {
        const patch = fn(current);
        const pref = {};
        for (const k of Object.keys(patch)) if (patch[k] !== undefined) pref[k] = patch[k];
        try {
          ctx.ui.overlay('Saving…');
          await ctx.api.livePrefUpdate(id, pref);
          ctx.ui.hideOverlay();
          ctx.ui.toast(toastMsg, 'success');
          // reload channels silently
          ctx.api.liveChannels(true, { timeout: 25000 }).then(d => {
            state.channels = (d && d.channels) || [];
            state.groups = Array.from(new Set(state.channels.map(c => c.clean_group || c.group || 'Other'))).sort();
            window.dispatchEvent(new CustomEvent('atlas:live-refresh'));
          }).catch(() => {});
        } catch (err) {
          ctx.ui.hideOverlay();
          ctx.ui.toast(err && err.message || 'Failed to update', 'error', 4200);
        }
      }


    }).catch(err => {
      ctx.ui.hideOverlay();
      ctx.ui.toast(err && err.message || 'Could not load channel', 'error', 4200);
    });
  }

  function resetState2() {}

  window.Screens = window.Screens || {};
  window.Screens.live = { id: 'live', render };
})();
