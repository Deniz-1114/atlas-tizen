/* Atlas Client — Admin screen: sources, EPG/scheduler, backup, preferences */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const HC = () => window.Atlas.uiHelper;

  let state = { data: null, uiPrefs: null, backup: null, err: null };

  async function render(container, ctx) {
    state = { data: null, uiPrefs: null, backup: null, err: null, auth: null, providers: null };
    container.innerHTML = `
      <div class="screen-head">
        <div>
          <div class="eyebrow">ADMIN</div>
          <h1 class="screen-title">Admin</h1>
          <p class="screen-sub">Server configuration — extra sources, EPG, backup &amp; preferences</p>
        </div>
        <div class="screen-actions">
          <button class="btn focusable" id="btn-backup" type="button">${window.AtlasIcons.icon('download', 18)}Backup</button>
          <button class="btn focusable" id="btn-reload" type="button">${window.AtlasIcons.icon('refresh', 18)}Reload</button>
        </div>
      </div>

      <div id="admin-content">
        <div class="skeleton-stat"></div><div class="skeleton-stat"></div><div class="skeleton-stat"></div>
      </div>
    `;

    container.querySelector('#btn-reload').addEventListener('click', async () => {
      const btn = container.querySelector('#btn-reload');
      btn.disabled = true;
      try {
        ctx.ui.overlay('Reloading live catalog…');
        const res = await ctx.api.liveReload();
        ctx.ui.toast('Catalog reloaded', 'success');
      } catch (err) { ctx.ui.toast(err && err.message || 'Reload failed', 'error', 4200); }
      ctx.ui.hideOverlay();
      btn.disabled = false;
      await load();
    });
    container.querySelector('#btn-backup').addEventListener('click', () => backupModal(ctx));

    await load();

    async function load() {
      try {
        const [data, prefs, auth, providers] = await Promise.all([
          ctx.api.liveExtraSources({ timeout: 30000 }).catch(() => null),
          ctx.api.uiPrefsGet({ timeout: 15000 }).catch(() => null),
          ctx.api.authMe({ timeout: 15000 }).catch(() => null),
          ctx.api.providers({ timeout: 15000 }).catch(() => null),
        ]);
        state.data = data;
        state.uiPrefs = (prefs && prefs.prefs) || null;
        state.auth = auth;
        state.providers = Array.isArray(providers) ? providers : null;
      } catch (err) {
        state.err = err && err.message || '';
      }
      renderContent(container, ctx);
    }

    function renderContent(container, ctx) {
      const wrap = container.querySelector('#admin-content');
      if (!wrap) return;
      const d = state.data;
      const stats = (d && d.stats) || null;
      const config = (d && d.config) || null;
      const epg = (d && d.epg_status) || null;
      const scheduler = (d && d.scheduler) || null;
      const prefs = (d && d.prefs) || null;
      const presets = (d && d.presets) || [];
      const regions = (d && d.epg_regions) || [];
      const prefs2 = state.uiPrefs || {};

      const totalChannels = stats ? (stats.total_channels || 0) : 0;
      const baseChannels = stats ? (stats.base_channels || 0) : 0;
      const extraChannels = stats ? (stats.extra_channels || 0) : 0;
      const backups = stats ? (stats.extra_backups || 0) : 0;

      wrap.innerHTML = `
        <div class="stat-grid" style="grid-template-columns:repeat(3,1fr)">
          <div class="stat"><div class="stat-val" style="color:var(--secondary)">${util().fmtCount(totalChannels)}</div><div class="stat-lbl">Channels total</div></div>
          <div class="stat"><div class="stat-val" style="color:var(--tertiary)">${util().fmtCount(extraChannels)}</div><div class="stat-lbl">Extra channels</div></div>
          <div class="stat"><div class="stat-val" style="color:var(--good)">${util().fmtCount(backups)}</div><div class="stat-lbl">Backups added</div></div>
        </div>

        <div class="grid grid-2" style="margin-top:18px">
          <!-- Extra sources -->
          <div class="panel">
            <div class="panel-title">${window.AtlasIcons.icon('globe', 24)}Extra sources</div>
            <div class="panel-body" style="display:flex;flex-direction:column;gap:14px">
              <div class="field" style="display:flex;align-items:center;gap:12px">
                <input id="admin-include-new" type="checkbox" class="focusable" ${config && config.include_new_channels ? 'checked' : ''}>
                <label for="admin-include-new" class="small" style="cursor:pointer">Include new channels from extra sources</label>
              </div>
              <div class="field">
                <label class="small muted">Built-in presets</label>
                <div class="chip-grid" id="admin-presets">
                  ${presets.map(p => `
                    <button class="chip focusable ${config && config.enabled_builtins && config.enabled_builtins.includes(p.id) ? 'active' : ''}" data-preset="${util().escapeAttr(p.id)}" type="button">${util().escapeHtml(p.name || p.id)}</button>
                  `).join('') || '<p class="form-note">No presets available.</p>'}
                </div>
              </div>
              <div class="field">
                <label class="small muted">Custom URL list</label>
                <div id="admin-custom-sources" class="list" style="margin-top:8px">
                  ${(config && config.custom_sources ? config.custom_sources : []).map(src => `
                    <div class="list-row" style="padding:10px 12px">
                      <div class="grow" style="min-width:0">
                        <div class="row-title small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${util().escapeHtml(src.name || src.id)}</div>
                        <div class="row-sub small">${util().escapeHtml(src.kind || 'url')} · ${util().escapeHtml(src.url || src.file_name || '')}</div>
                      </div>
                      <button class="btn small danger focusable" data-del-source="${util().escapeAttr(src.id)}" type="button">${window.AtlasIcons.icon('trash', 15)}</button>
                    </div>`).join('') || '<p class="form-note">No custom lists — add a remote URL or upload an M3U file.</p>'}
                </div>
              </div>
              <div style="display:flex;gap:10px;flex-wrap:wrap">
                <button class="btn small focusable" id="btn-add-url" type="button">${window.AtlasIcons.icon('plus', 15)}Add URL list</button>
                <button class="btn small focusable" id="btn-upload-file" type="button">${window.AtlasIcons.icon('upload', 15)}Upload M3U file</button>
              </div>
              <div class="field">
                <label class="small muted">EPG regions</label>
                <div class="chip-grid" id="admin-epg">
                  ${regions.map(r => `
                    <button class="chip focusable ${config && config.enabled_epg_regions && config.enabled_epg_regions.includes(r.code) ? 'active' : ''}" data-epg="${util().escapeAttr(r.code)}" type="button">${util().escapeHtml(r.name || r.code)}</button>
                  `).join('') || '<p class="form-note">No regions available.</p>'}
                </div>
              </div>
              <div class="form-row">
                <div class="field"><label class="small muted">Auto-refresh (h)</label>
                  <select id="admin-refresh" class="input focusable">
                    ${[0, 6, 12, 24].map(h => `<option value="${h}" ${config && config.auto_refresh_hours === h ? 'selected' : ''}>${h === 0 ? 'Off' : h + ' hours'}</option>`).join('')}
                  </select>
                </div>
                <div class="field"><label class="small muted">Auto health check</label>
                  <label class="small" style="display:flex;align-items:center;gap:8px;margin-top:4px">
                    <input id="admin-healthcheck" type="checkbox" class="focusable" ${config && config.auto_health_check ? 'checked' : ''}> Include after refresh
                  </label>
                </div>
              </div>
              <button class="btn primary focusable" id="btn-save-sources" type="button">${window.AtlasIcons.icon('check', 18)}Save sources config</button>
            </div>
          </div>

          <!-- EPG & scheduler -->
          <div class="grid" style="gap:16px">
            <div class="panel">
              <div class="panel-title">${window.AtlasIcons.icon('calendar', 24)}EPG</div>
              <div class="panel-body">
                <div class="stat-grid" style="grid-template-columns:1fr 1fr">
                  <div class="stat"><div class="stat-val">${util().fmtCount(epg ? epg.total_programmes : 0)}</div><div class="stat-lbl">Programmes</div></div>
                  <div class="stat"><div class="stat-val">${util().fmtCount(epg ? epg.channels_matched : 0)}</div><div class="stat-lbl">Matched channels</div></div>
                </div>
                <div class="url-box" style="margin-top:12px;font-size:14px;line-height:1.6">
                  <div><span class="muted">Regions: </span>${epg && epg.active_regions ? util().escapeHtml(epg.active_regions.join(', ')) : '—'}</div>
                  <div><span class="muted">Custom URLs: </span>${epg ? util().fmtCount(epg.custom_urls ? epg.custom_urls.length : 0) : '—'}</div>
                  <div><span class="muted">Refreshing: </span>${epg && epg.refreshing ? 'Yes' : 'No'}</div>
                  ${epg && epg.last_updated ? `<div><span class="muted">Last updated: </span>${util().fmtTimeAgo(epg.last_updated)}</div>` : ''}
                </div>
                <button class="btn focusable" id="btn-epg-refresh" type="button" style="margin-top:12px">${window.AtlasIcons.icon('refresh', 17)}Refresh EPG now</button>
              </div>
            </div>
            <div class="panel">
              <div class="panel-title">${window.AtlasIcons.icon('clock', 24)}Scheduler</div>
              <div class="panel-body">
                <div class="url-box" style="font-size:14px;line-height:1.8">
                  <div><span class="muted">Enabled: </span>${scheduler ? (scheduler.enabled ? 'Yes' : 'No') : '—'}</div>
                  <div><span class="muted">Interval: </span>${scheduler ? scheduler.interval_hours + ' h' : '—'}</div>
                  <div><span class="muted">Auto health check: </span>${scheduler ? (scheduler.auto_health_check ? 'Yes' : 'No') : '—'}</div>
                  <div><span class="muted">Running: </span>${scheduler ? (scheduler.running ? 'Yes' : 'No') : '—'}</div>
                  ${scheduler && scheduler.last_run_at ? `<div><span class="muted">Last run: </span>${util().fmtTimeAgo(scheduler.last_run_at)}</div>` : ''}
                  ${scheduler && scheduler.next_run_at ? `<div><span class="muted">Next run: </span>${util().fmtTimeAgo(scheduler.next_run_at)}</div>` : ''}
                  ${scheduler && scheduler.last_error ? `<div style="color:var(--bad)"><span class="muted">Last error: </span>${util().escapeHtml(scheduler.last_error)}</div>` : ''}
                </div>
              </div>
            </div>
            <div class="panel">
              <div class="panel-title">${window.AtlasIcons.icon('settings', 24)}UI preferences</div>
              <div class="panel-body">
                <div class="form-row">
                  <div class="field"><label class="small muted">Theme</label>
                    <select id="admin-theme" class="input focusable">
                      <option value="dark" ${prefs2.theme === 'dark' ? 'selected' : ''}>Dark</option>
                      <option value="light" ${prefs2.theme === 'light' ? 'selected' : ''}>Light</option>
                    </select>
                  </div>
                  <div class="field"><label class="small muted">Palette</label>
                    <select id="admin-palette" class="input focusable">
                      ${['coral', 'ocean', 'forest', 'violet'].map(p => `<option value="${p}" ${prefs2.palette === p ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field"><label class="small muted">Language</label>
                    <select id="admin-lang" class="input focusable">
                      <option value="en" ${prefs2.lang === 'en' ? 'selected' : ''}>English</option>
                      <option value="tr" ${prefs2.lang === 'tr' ? 'selected' : ''}>Türkçe</option>
                    </select>
                  </div>
                </div>
                <button class="btn focusable" id="btn-save-prefs" type="button" style="margin-top:10px">${window.AtlasIcons.icon('check', 17)}Save UI prefs</button>
              </div>
            </div>
          </div>
        </div>

        <div class="panel" style="margin-top:18px">
          <div class="panel-title">${window.AtlasIcons.icon('shield', 24)}Session</div>
          <div class="panel-body">${sessionBodyHtml(state.auth)}</div>
        </div>

        <div class="panel" style="margin-top:18px">
          <div class="panel-title">${window.AtlasIcons.icon('bolt', 24)}VOD providers</div>
          <div class="panel-body">
            <p class="form-note" style="margin-bottom:12px">${state.providers ? state.providers.length + ' stream providers known to this server. Tap a provider to see its details.' : 'Loading provider list…'}</p>
            <div class="chip-grid" id="admin-providers">
              ${state.providers ? state.providers.map(p => `<button class="chip focusable" data-prov="${util().escapeAttr(p.id || '')}" type="button" title="${util().escapeAttr(p.domain || '')}">${util().escapeHtml(p.title || p.name || p.id)}</button>`).join('') : ''}
            </div>
          </div>
        </div>
      `;

      wireAdminActions(container, ctx, { presets, regions, config });
    }

    function wireAdminActions(container, ctx, refs) {
      const cfg = state.data && state.data.config ? JSON.parse(JSON.stringify(state.data.config)) : { include_new_channels: false, enabled_builtins: [], custom_sources: [], enabled_epg_regions: [], custom_epg_urls: [], auto_refresh_hours: 0, auto_health_check: false };

      container.querySelectorAll('[data-preset]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.preset;
          const arr = cfg.enabled_builtins || [];
          const idx = arr.indexOf(id);
          if (idx >= 0) arr.splice(idx, 1); else arr.push(id);
          cfg.enabled_builtins = arr;
          btn.classList.toggle('active');
        });
      });

      container.querySelectorAll('[data-epg]').forEach(btn => {
        btn.addEventListener('click', () => {
          const code = btn.dataset.epg;
          const arr = cfg.enabled_epg_regions || [];
          const idx = arr.indexOf(code);
          if (idx >= 0) arr.splice(idx, 1); else arr.push(code);
          cfg.enabled_epg_regions = arr;
          btn.classList.toggle('active');
        });
      });

      container.querySelectorAll('[data-del-source]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.delSource;
          ctx.ui.confirm('Delete custom source', 'Delete this custom source?', 'Delete', { danger: true, onConfirm: async () => {
            try {
              await ctx.api.liveExtraSourcesDelete(id);
              ctx.ui.toast('Source deleted', 'success');
              await load();
            } catch (err) { ctx.ui.toast(err && err.message || 'Delete failed', 'error', 4200); }
          } });
        });
      });

      container.querySelector('#btn-add-url').addEventListener('click', () => addUrlModal(ctx, () => load()));

      container.querySelector('#btn-upload-file').addEventListener('click', () => uploadFileModal(ctx, () => load()));

      container.querySelector('#btn-save-sources').addEventListener('click', async () => {
        const includeNew = container.querySelector('#admin-include-new').checked;
        const autoRefresh = parseInt(container.querySelector('#admin-refresh').value || '0', 10);
        const autoHc = container.querySelector('#admin-healthcheck').checked;
        const next = Object.assign({}, cfg, {
          include_new_channels: includeNew,
          auto_refresh_hours: autoRefresh,
          auto_health_check: autoHc,
        });
        try {
          ctx.ui.overlay('Saving…');
          await ctx.api.liveExtraSourcesUpdate(next);
          ctx.ui.hideOverlay();
          ctx.ui.toast('Sources config saved', 'success');
          await load();
        } catch (err) {
          ctx.ui.hideOverlay();
          ctx.ui.toast(err && err.message || 'Save failed', 'error', 4200);
        }
      });

      container.querySelector('#btn-epg-refresh').addEventListener('click', async () => {
        ctx.ui.overlay('Refreshing EPG…');
        try {
          await ctx.api.liveEpgRefresh();
          ctx.ui.toast('EPG refresh started', 'success');
          await load();
        } catch (err) { ctx.ui.toast(err && err.message || 'Refresh failed', 'error', 4200); }
        ctx.ui.hideOverlay();
      });

      // VOD providers
      container.querySelectorAll('[data-prov]').forEach(btn => {
        btn.addEventListener('click', () => {
          const p = (state.providers || []).find(x => x.id === btn.dataset.prov);
          if (!p) return;
          ctx.ui.toast((p.title || p.name || p.id) + (p.domain ? ' · ' + p.domain : p.category ? ' · ' + p.category : ''), 'info', 4200);
        });
      });

      // Session (multi-user auth)
      const sSignIn = container.querySelector('#btn-session-signin');
      if (sSignIn) sSignIn.addEventListener('click', () => sessionModal(ctx, 'login', async () => { await load(); }));
      const sRegister = container.querySelector('#btn-session-register');
      if (sRegister) sRegister.addEventListener('click', () => sessionModal(ctx, 'register', async () => { await load(); }));
      const sSignOut = container.querySelector('#btn-session-signout');
      if (sSignOut) sSignOut.addEventListener('click', async () => {
        try { await ctx.api.authLogout().catch(() => {}); } finally {
          ctx.state.clearSession();
          ctx.ui.toast('Signed out', 'success');
          await load();
        }
      });

      container.querySelector('#btn-save-prefs').addEventListener('click', async () => {
        const theme = container.querySelector('#admin-theme').value;
        const palette = container.querySelector('#admin-palette').value;
        const lang = container.querySelector('#admin-lang').value;
        try {
          await ctx.api.uiPrefsSet(theme, palette, lang);
          ctx.ui.toast('UI preferences saved', 'success');
        } catch (err) { ctx.ui.toast(err && err.message || 'Save failed', 'error', 4200); }
      });
    }
  }

  function addUrlModal(ctx, onDone) {
    ctx.ui.modal({
      title: 'Add URL list',
      sub: 'Adds a remote M3U playlist to the extra sources',
      body: `
        <form id="add-url-form" autocomplete="off">
          <div class="field"><label>Name</label><input id="url-name" class="input focusable" placeholder="My list"></div>
          <div class="field"><label>M3U URL</label><input id="url-url" class="input focusable" placeholder="https://…/playlist.m3u"></div>
        </form>`,
      actions: [
        { label: 'Cancel' },
        { label: 'Add', primary: true, onClick: async () => {
            const name = document.getElementById('url-name').value.trim();
            const url = document.getElementById('url-url').value.trim();
            if (!name || !url) { ctx.ui.toast('Name and URL required', 'error'); return false; }
            try {
              const d = await ctx.api.liveExtraSources({ timeout: 30000 }).catch(() => null);
              const next = d ? JSON.parse(JSON.stringify(d.config)) : { include_new_channels: false, enabled_builtins: [], custom_sources: [], enabled_epg_regions: [], custom_epg_urls: [], auto_refresh_hours: 0, auto_health_check: false };
              next.custom_sources = next.custom_sources || [];
              next.custom_sources.push({ id: 'custom-' + Date.now(), name, kind: 'url', url, enabled: true });
              await ctx.api.liveExtraSourcesUpdate(next);
              ctx.ui.toast('Source added', 'success');
              onDone();
              return true;
            } catch (err) { ctx.ui.toast(err && err.message || 'Add failed', 'error', 4200); return false; }
          } },
      ],
      onMount: (root) => { setTimeout(() => { const i = root.querySelector('#url-name'); i && i.focus && i.focus(); }, 80); },
    });
  }

  function uploadFileModal(ctx, onDone) {
    const hasPicker = typeof navigator.showOpenFilePicker === 'function';
    ctx.ui.modal({
      title: 'Upload M3U file',
      sub: 'Uploads an .m3u file to the server (max ~6 MB)',
      body: `
        <div class="field"><label>File</label><div id="upload-file-info" class="url-box" style="min-height:44px">${hasPicker ? 'No file chosen yet' : 'File picker unavailable in this runtime'}</div></div>
        <div class="form-note" style="margin-top:14px">Used to add a local playlist as an extra source.</div>`,
      actions: [
        { label: 'Choose file', icon: 'folder', primary: true, onClick: () => pick(ctx, onDone) },
        { label: 'Close', onClick: () => {} },
      ],
    });

    async function pick(ctx2, onDone2) {
      if (!hasPicker) return;
      try {
        const [handle] = await navigator.showOpenFilePicker({ types: [{ description: 'M3U playlists', accept: { 'application/x-mpegURL': ['.m3u', '.m3u8'], 'text/plain': ['.m3u'] } }], multiple: false });
        const file = await handle.getFile();
        if (file.size > 6 * 1024 * 1024) { ctx2.ui.toast('File too large (6 MB limit)', 'error', 4200); return; }
        const info = document.getElementById('upload-file-info');
        info.textContent = `${file.name} · ${util().fmtBytes(file.size)}`;
        ctx2.ui.overlay('Uploading ' + file.name + '…');
        const content = await file.text();
        await ctx2.api.liveExtraSourcesUpload(file.name, content);
        ctx2.ui.hideOverlay();
        ctx2.ui.toast('Uploaded ' + file.name, 'success');
        onDone2();
      } catch (err) {
        ctx2.ui.hideOverlay();
        if (err && err.name !== 'AbortError') ctx2.ui.toast(err && err.message || 'Upload failed', 'error', 4200);
      }
    }
  }

  function sessionBodyHtml(auth) {
    if (!auth) {
      return '<div class="form-note">Could not reach the auth status endpoint — check the server connection.</div>';
    }
    if (!auth.multi_user) {
      return `
        <div class="form-note">
          <b>Single-user mode.</b> No session is required — the app talks to the server via Basic auth / admin API token from the connection settings.
        </div>`;
    }
    if (auth.user) {
      return `
        <div class="url-box" style="font-size:15px;display:flex;align-items:center;gap:12px;justify-content:space-between;flex-wrap:wrap">
          <div>
            <div class="small muted" style="letter-spacing:.08em">SIGNED IN</div>
            <div style="font-size:19px;font-weight:800">${util().escapeHtml(auth.user.username || 'user')}</div>
          </div>
          <button class="btn danger focusable" id="btn-session-signout" type="button">${window.AtlasIcons.icon('logout', 17)}Sign out</button>
        </div>`;
    }
    return `
      <div class="form-note" style="margin-bottom:12px">This server runs multi-user mode. Sign in to use cloud features &amp; per-user sessions.</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn primary focusable" id="btn-session-signin" type="button">${window.AtlasIcons.icon('key', 17)}Sign in</button>
        <button class="btn focusable" id="btn-session-register" type="button">${window.AtlasIcons.icon('plus', 17)}Create account</button>
      </div>`;
  }

  function sessionModal(ctx, mode, onSuccess) {
    const isLogin = mode === 'login';
    ctx.ui.modal({
      title: isLogin ? 'Sign in' : 'Create account',
      sub: isLogin ? 'Sign in to this Atlas server' : 'Register a new account on this server',
      body: `
        <form id="session-form" autocomplete="off">
          <div class="field"><label>Username</label><input id="session-user" class="input focusable" placeholder="username"></div>
          <div class="field"><label>Password</label><input id="session-pass" class="input focusable" type="password" placeholder="password"></div>
        </form>`,
      actions: [
        { label: 'Cancel' },
        { label: isLogin ? 'Sign in' : 'Create account', primary: true, onClick: async () => {
            const username = document.getElementById('session-user').value.trim();
            const password = document.getElementById('session-pass').value;
            if (!username || !password) { ctx.ui.toast('Username and password required', 'error'); return false; }
            ctx.ui.overlay(isLogin ? 'Signing in…' : 'Creating account…');
            try {
              const res = isLogin ? await ctx.api.authLogin(username, password) : await ctx.api.authRegister(username, password);
              const token = res && res.token;
              const user = res && res.user && res.user.username;
              if (!token) { ctx.ui.hideOverlay(); ctx.ui.toast('Server did not return a session token', 'error', 4200); return false; }
              ctx.state.update({ sessionToken: token, sessionUser: user || username });
              ctx.ui.hideOverlay();
              ctx.ui.toast(isLogin ? 'Signed in as ' + (user || username) : 'Account created — signed in', 'success');
              try { await onSuccess(); } catch (e) {}
              return true;
            } catch (err) {
              ctx.ui.hideOverlay();
              ctx.ui.toast(err && err.message || 'Authentication failed', 'error', 4200);
              return false;
            }
          } },
      ],
      onMount: (root) => {
        const form = root.querySelector('#session-form');
        if (form) form.addEventListener('submit', (e) => { e.preventDefault(); });
        setTimeout(() => { const i = root.querySelector('#session-user'); i && i.focus && i.focus(); }, 80);
      },
    });
  }

  function backupModal(ctx) {
    ctx.ui.modal({
      title: 'Backup & restore',
      sub: 'Download a full server backup (config, library, playlists) — or restore one',
      wide: true,
      body: `
        <div class="field"><label>Export</label><div class="form-note">Downloads a JSON bundle of the full server state (.json).</div></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">
          <button class="btn primary focusable" id="btn-backup-download" type="button">${window.AtlasIcons.icon('download', 19)}Download backup</button>
        </div>
        <div class="modal-section">
          <div class="eyebrow">Restore</div>
          <div class="form-note" style="margin-top:8px">Paste a previously exported bundle to restore the server. This overwrites current state.</div>
          <textarea id="backup-restore-input" class="input focusable" rows="5" placeholder="Paste backup JSON…" style="margin-top:10px;resize:vertical"></textarea>
        </div>`,
      actions: [
        { label: 'Restore', primary: false, danger: true, onClick: async () => {
            const input = document.getElementById('backup-restore-input');
            const raw = input ? input.value.trim() : '';
            if (!raw) { ctx.ui.toast('Paste a backup JSON first', 'error'); return false; }
            let bundle;
            try { bundle = JSON.parse(raw); }
            catch (e) { ctx.ui.toast('Invalid JSON', 'error'); return false; }
            ctx.ui.overlay('Restoring backup…');
            try {
              await ctx.api.backupRestore(bundle);
              ctx.ui.hideOverlay();
              ctx.ui.toast('Backup restored', 'success');
              return true;
            } catch (err) {
              ctx.ui.hideOverlay();
              ctx.ui.toast(err && err.message || 'Restore failed', 'error', 4800);
              return false;
            }
          } },
        { label: 'Close' },
      ],
      onMount: (root, handle) => {
        root.querySelector('#btn-backup-download').addEventListener('click', async () => {
          root.querySelector('#btn-backup-download').disabled = true;
          try {
            const bundle = await ctx.api.backupGet();
            downloadBackup(bundle, ctx);
            handle.close();
          } catch (err) {
            root.querySelector('#btn-backup-download').disabled = false;
            ctx.ui.toast(err && err.message || 'Backup failed', 'error', 4800);
          }
        });
      },
    });

    function downloadBackup(bundle, ctx2) {
      try {
        const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'atlas-server-backup-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        ctx2.ui.toast('Backup downloaded', 'success');
      } catch (err) {
        ctx2.ui.toast(err && err.message || 'Download failed', 'error', 4800);
      }
    }
  }

  window.Screens = window.Screens || {};
  window.Screens.admin = { id: 'admin', render };
})();
