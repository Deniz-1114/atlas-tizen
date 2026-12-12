/* Atlas Client — bootstrap, router and global UI helpers */
(function () {
  'use strict';

  const util = () => window.Atlas.util;
  const api = () => window.Atlas.api;

  const App = {
    api: null,
    ui: null,
    focus: null,
    player: null,
    state: null,
    current: null,
    previous: null,
    history: [],
    views: {},
  };

  let modalStack = [];

  /* ── Toasts ──────────────────────────────────────────────────── */

  function toast(msg, kind, ms) {
    const wrap = document.getElementById('toasts');
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || 'info');
    const icon = kind === 'success' ? 'check' : kind === 'error' ? 'alert' : kind === 'warning' ? 'alert' : 'info';
    t.innerHTML = (window.AtlasIcons ? window.AtlasIcons.icon(icon, 20) : '') + '<span>' + util().escapeHtml(msg) + '</span>';
    wrap.appendChild(t);
    setTimeout(() => { t.classList.add('leaving'); setTimeout(() => t.remove(), 350); }, ms || 2600);
  }

  /* ── Modal ───────────────────────────────────────────────────── */

  function rectVisibleEl(el) {
    if (!el || !el.isConnected) return false;
    try { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; } catch (e) { return false; }
  }

  // The element that opened the modal — focus returns to it on close so the
  // dpad user stays where they were instead of jumping to the top of the screen.
  function pickModalTrigger() {
    try {
      const a = document.activeElement;
      if (!a || a === document.body || !a.closest) return null;
      if (a.closest('#view') || a.closest('#tabbar') || a.closest('.topbar')) return a;
      // Allow triggers inside an already-open modal (nested pickers).
      if (a.closest('.modal')) return a;
      return null;
    } catch (e) { return null; }
  }

  function focusNext(stack, top) {
    // Focus restoration on modal close. Order: the element that opened this
    // modal (when it lives in the modal underneath or the app still shows it),
    // then the next modal's trigger/first control, then the first view control.
    setTimeout(() => {
      try {
        const trigger = top && top.trigger;
        const stackRemains = stack.length > 0;
        if (trigger && rectVisibleEl(trigger)) {
          if (!stackRemains) { window.Atlas.focus.setFocus(trigger); return; }
          const next = stack[stack.length - 1];
          if (next && next.el && next.el.contains(trigger)) { window.Atlas.focus.setFocus(trigger); return; }
        }
        if (stackRemains) {
          const next = stack[stack.length - 1];
          const all = Array.from(next.el.querySelectorAll('.focusable')).filter(e => !e.disabled && rectVisibleEl(e));
          if (all.length) { window.Atlas.focus.setFocus(all[0]); return; }
        }
      } catch (e) {}
      try { window.Atlas.focus.focusFirst(document.getElementById('view')); } catch (e) {}
    }, 60);
  }

  function closeModal() {
    if (!modalStack.length) return;
    const top = modalStack.pop();
    // If the modal is the topmost one, remove the overlay chrome entirely.
    top.root.classList.add('hidden');
    setTimeout(() => { top.root.remove(); top.el.remove(); }, 60);
    top.onClose && top.onClose();
    if (!modalStack.length) {
      const root0 = document.getElementById('modal-root');
      root0 && root0.classList.add('hidden');
    }
    focusNext(modalStack, top);
  }

  function modal(opts) {
    // opts: { title, sub, wide, body (html string), actions:[{label, icon, primary, danger, onClick}], onMount(rootEl), onClose }
    // Each call creates its own backdrop+panel so modals can stack (Promises / nested dialogs).
    const stackRoot = document.getElementById('modal-root');
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.addEventListener('click', () => closeModal());
    const el = document.createElement('div');
    el.className = 'modal' + (opts.wide ? ' wide' : '');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    const body = (opts.body || '');
    const actions = (opts.actions || []);
    el.innerHTML = `
      <button class="modal-close focusable" type="button" aria-label="Close">${window.AtlasIcons ? window.AtlasIcons.icon('close', 20) : ''}</button>
      <div class="modal-head">
        ${opts.title ? `<h2>${util().escapeHtml(opts.title)}</h2>` : ''}
        ${opts.sub ? `<p class="modal-sub">${opts.sub}</p>` : ''}
      </div>
      <div class="body">${body}</div>
      ${actions.length ? `<div class="modal-actions">${actions.map((a, i) => `<button class="btn ${a.primary ? 'primary' : ''} ${a.danger ? 'danger' : ''} focusable" data-action="${i}" type="button">${a.icon ? window.AtlasIcons.icon(a.icon, 19) : ''}${util().escapeHtml(a.label)}</button>`).join('')}</div>` : ''}
    `;
    const zIndex = 100 + modalStack.length * 10;
    backdrop.style.zIndex = zIndex;
    el.style.zIndex = zIndex + 1;
    stackRoot.appendChild(backdrop);
    stackRoot.appendChild(el);
    stackRoot.classList.remove('hidden');

    const trigger = pickModalTrigger();

    const handle = {
      root: backdrop,
      el: el,
      close: () => closeModal(),
      onClose: opts.onClose,
      done: false,
      trigger: trigger,
    };
    modalStack.push(handle);

    el.querySelector('.modal-close').addEventListener('click', () => closeModal());

    actions.forEach((a, i) => {
      const btn = el.querySelector(`[data-action="${i}"]`);
      if (!btn) return;
      btn.addEventListener('click', async () => {
        // If onClick returns a falsy value or a promise that resolves to falsy, keep the modal open.
        const res = a.onClick ? await a.onClick(handle) : undefined;
        if (res === undefined || res === true) closeModal();
      });
    });

    if (opts.onMount) opts.onMount(el, handle);

    // Focus first focusable inside the modal
    setTimeout(() => {
      const all = Array.from(el.querySelectorAll('.focusable')).filter(e => !e.disabled);
      if (all.length) window.Atlas.focus.setFocus(all[0]);
    }, 50);
    return handle;
  }

  function confirm(title, body, okLabel, opts) {
    modal({
      title,
      body: `<p class="modal-sub">${body}</p>`,
      actions: [
        { label: 'Cancel', onClick: () => {} },
        { label: okLabel || 'Confirm', primary: !(opts && opts.danger), danger: !!(opts && opts.danger), onClick: (h) => { opts && opts.onConfirm && opts.onConfirm(h); } },
      ],
    });
  }

  /* ── Forms ──────────────────────────────────────────────────── */

  function promptModal(opts) {
    // opts: { title, sub, label, placeholder, inputType, default, actionLabel, wide, onSubmit(value) }
    modal({
      title: opts.title,
      sub: opts.sub || '',
      wide: opts.wide,
      body: `
        <form id="prompt-form" class="form" autocomplete="off" data-atlas-submit="true">
          <div class="field">
            <label>${util().escapeHtml(opts.label || 'Value')}</label>
            ${opts.multiline ? `<textarea id="prompt-input" class="input focusable" rows="6" placeholder="${util().escapeAttr(opts.placeholder || '')}">${util().escapeHtml(opts.default || '')}</textarea>`
                              : `<input id="prompt-input" class="input focusable" ${opts.type ? `type="${util().escapeAttr(opts.type)}"` : ''} placeholder="${util().escapeAttr(opts.placeholder || '')}" value="${util().escapeAttr(opts.default || '')}">`}
          </div>
        </form>`,
      actions: [
        { label: 'Cancel', onClick: () => {} },
        { label: opts.actionLabel || 'Save', primary: true, onClick: (h) => {
            const v = document.getElementById('prompt-input');
            const val = v ? v.value : '';
            if (opts.onSubmit) opts.onSubmit(val, h);
            return true;
          } },
      ],
      onMount: (root) => {
        const form = root.querySelector('#prompt-form');
        const input = root.querySelector('#prompt-input');
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const v = input ? input.value : '';
          if (opts.onSubmit) opts.onSubmit(v);
          closeModal();
        });
        input && input.focus ? null : null;
        setTimeout(() => { input && input.focus && input.focus(); }, 80);
      },
    });
  }

  function overlay(text) {
    const ov = document.getElementById('overlay');
    document.getElementById('overlay-text').textContent = text || 'Loading…';
    ov.classList.remove('hidden');
  }

  function hideOverlay() {
    document.getElementById('overlay').classList.add('hidden');
  }

  /* ── Tabs ───────────────────────────────────────────────────── */

  const TABS = [
    { id: 'home', label: 'Home', icon: 'home' },
    { id: 'search', label: 'Search', icon: 'search' },
    { id: 'live', label: 'Live TV', icon: 'live' },
    { id: 'media', label: 'Media', icon: 'folder' },
    { id: 'radio', label: 'Radio', icon: 'radio' },
    { id: 'music', label: 'Music', icon: 'music' },
    { id: 'library', label: 'Library', icon: 'film2' },
    { id: 'admin', label: 'Admin', icon: 'settings' },
  ];

  function renderTabs() {
    const nav = document.getElementById('tabbar');
    nav.innerHTML = TABS.map(t => `
      <button class="tab focusable ${App.current === t.id ? 'active' : ''}" data-tab="${t.id}" type="button" role="tab" aria-selected="${App.current === t.id}">
        ${window.AtlasIcons.icon(t.icon, 21)}
        <span>${util().escapeHtml(t.label)}</span>
      </button>`).join('');
    nav.querySelectorAll('.tab').forEach(btn => {
      btn.addEventListener('click', () => go(btn.dataset.tab));
    });
  }

  /* ── Router ─────────────────────────────────────────────────── */

  async function go(id, opts = {}) {
    if (!(id in window.Screens)) return;
    if (App.cleanup) { try { App.cleanup(); } catch (e) {} App.cleanup = null; }
    if (App.current && App.current !== id) App.history.push(App.current);
    if (App.history.length > 12) App.history.shift();
    App.current = id;
    renderTabs();
    const view = document.getElementById('view');
    view.innerHTML = '';
    view.scrollTop = 0;
    const screen = window.Screens[id];
    const route = opts && typeof opts === 'object' ? opts : {};
    const ctx = {
      go,
      route,
      ui: { toast, modal, confirm, promptModal, overlay, hideOverlay },
      api: App.api,
      state: window.Atlas.state,
      player: window.Atlas.player,
      screens: window.Screens,
      app: App,
      back: () => goBack(),
      cleanup: (fn) => { App.cleanup = fn; },
    };
    try {
      await screen.render(view, ctx);
    } catch (err) {
      console.error('Screen error', err);
      view.innerHTML = `<div class="empty"><h3>Something went wrong</h3><p>${util().escapeHtml(err && err.message || String(err))}</p></div>`;
    }
    ctx.focus = window.Atlas.focus;
    setTimeout(() => { try { window.Atlas.focus.focusFirst(view); } catch (e) {} }, 80);
  }

  function goBack() {
    if (modalStack.length) { closeModal(); return; }
    const prev = App.history.pop();
    if (prev && prev !== App.current) { go(prev, { fromBack: true }); }
  }

  /* ── Tabs wiring ────────────────────────────────────────────── */

  function wire() {
    // Top bar buttons
    const status = document.getElementById('btn-server-status');
    status.innerHTML = `<span class="dot" id="status-dot"></span><span id="status-text">—</span>`;
    status.addEventListener('click', () => go('admin'));

    const btnConnect = document.getElementById('btn-connect');
    btnConnect.innerHTML = window.AtlasIcons.icon('settings', 24);
    btnConnect.addEventListener('click', () => openConnectionModal());

    window.addEventListener('atlas:back', () => {
      if (modalStack.length) { closeModal(); return; }
      goBack();
    });
  }

  /* ── Status chip ────────────────────────────────────────────── */

  function setStatusChip(stateName, text) {
    const chip = document.getElementById('btn-server-status');
    if (!chip) return;
    chip.setAttribute('data-state', stateName);
    const t = chip.querySelector('#status-text');
    if (t) t.textContent = text;
  }

  function setConnected(text) { setStatusChip('connected', text || 'Connected'); }
  function setConnecting(text) { setStatusChip('connecting', text || 'Connecting…'); }
  function setError(text) { setStatusChip('error', text || 'Not connected'); }

  /* ── Connection modal ──────────────────────────────────────── */

  function openConnectionModal() {
    const s = window.Atlas.state.get();
    const multiUser = !!s.sessionToken;
    const body = `
      <form id="conn-form" autocomplete="off">
        <div class="field">
          <label>Server URL</label>
          <input id="conn-url" class="input focusable" placeholder="http://192.168.1.50:8085" value="${util().escapeAttr(s.serverUrl)}">
        </div>
        <div class="form-row">
          <div class="field">
            <label>Basic auth user</label>
            <input id="conn-user" class="input focusable" placeholder="optional" value="${util().escapeAttr(s.basicUser)}">
          </div>
          <div class="field">
            <label>Basic auth password</label>
            <input id="conn-pass" class="input focusable" type="password" placeholder="optional" value="${util().escapeAttr(s.basicPass)}">
          </div>
        </div>
        <div class="field">
          <label>Admin API token</label>
          <input id="conn-token" class="input focusable" type="password" placeholder="X-Atlas-Token (mutate routes)" value="${util().escapeAttr(s.adminToken)}">
        </div>
        ${multiUser ? `<div class="form-note">Multi-user session: <b>${util().escapeHtml(s.sessionUser)}</b> — the API calls use this session.</div>` : ''}
      </form>
      <div class="form-note" style="margin-top:14px">
        The app stores the URL and credentials locally on this device. Loopback servers work fine. For multi-user mode, sign in on the <b>Admin → Session</b> panel instead.
      </div>`;

    modal({
      title: 'Server settings',
      sub: 'Connect the Atlas client to an anthology-dav server',
      wide: true,
      body,
      actions: [
        { label: 'Test connection', icon: 'wifi', onClick: async () => {
            const url = document.getElementById('conn-url').value;
            const user = document.getElementById('conn-user').value;
            const pass = document.getElementById('conn-pass').value;
            const token = document.getElementById('conn-token').value;
            window.Atlas.state.update({ serverUrl: util().normalizeServerUrl(url), basicUser: user.trim(), basicPass: pass, adminToken: token.trim() });
            setConnecting('Testing…');
            try {
              const h = await App.api.health({ timeout: 15000 });
              setConnected(h.status === 'ok' ? `Atlas v${h.version || '1'} · online` : 'Server online');
              toast('Connected — ' + (h.version ? 'v' + h.version : ''), 'success');
              closeModal();
              go('home');
            } catch (err) {
              setError('Unreachable');
              toast(err && err.message || 'Connection failed', 'error', 4200);
            }
            return true;
          } },
          { label: 'Save', primary: true, onClick: () => {
              const url = document.getElementById('conn-url').value;
              const user = document.getElementById('conn-user').value;
              const pass = document.getElementById('conn-pass').value;
              const token = document.getElementById('conn-token').value;
              window.Atlas.state.update({ serverUrl: util().normalizeServerUrl(url), basicUser: user.trim(), basicPass: pass, adminToken: token.trim() });
              toast('Saved', 'success');
              closeModal();
              go('home');
              return true;
            } },
      ],
      onMount: (root) => {
        const form = root.querySelector('#conn-form');
        const first = root.querySelector('#conn-url');
        form.addEventListener('submit', (e) => { e.preventDefault(); /* keep open */ });
        setTimeout(() => { first && first.focus(); }, 80);
      },
    });
  }

  /* ── Boot ───────────────────────────────────────────────────── */

  let bootStarted = false;

  async function boot() {
    if (bootStarted) return;
    bootStarted = true;
    const APINS = window.Atlas.api;
    App.api = new APINS.API(() => window.Atlas.state.get());
    window.Atlas.focus.init();
    window.Atlas.player = window.Atlas.player || null;
    renderTabs();
    wire();

    // Icon mounts + JS injection guards
    document.getElementById('btn-connect').innerHTML = window.AtlasIcons.icon('settings', 24);

    const s = window.Atlas.state.get();
    if (s.serverUrl) {
      setConnecting('Connecting…');
      try {
        const h = await App.api.health({ timeout: 10000 });
        setConnected('Atlas · ' + (h.version || '1'));
      } catch (e) { setError('Unreachable'); }
    } else {
      setError('Not connected');
    }

    // Initial screen
    await go('home');

    // If not configured, open the connection modal.
    if (!s.serverUrl) {
      const t = setTimeout(() => {
        const cur = window.Atlas.state.get();
        if (!cur.serverUrl) openConnectionModal();
      }, 500);
      window.__atlasConnTimer = t;
    }
  }

  window.Atlas = window.Atlas || {};
  window.Atlas.app = App;
  window.Atlas.app.go = go;
  window.Atlas.app.goBack = goBack;
  window.Atlas.app.ui = { toast, modal, confirm, promptModal, overlay, hideOverlay };
  window.Atlas.app.openConnectionModal = openConnectionModal;
  window.Atlas.app.setStatusChip = setStatusChip;
  window.Atlas.app.setConnected = setConnected;
  window.Atlas.app.setError = setError;
  window.Atlas.app.setConnecting = setConnecting;

  document.addEventListener('DOMContentLoaded', boot);
})();
