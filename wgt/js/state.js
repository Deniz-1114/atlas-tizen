/* Atlas Client — app state & persisted settings */
(function () {
  'use strict';

  const SETTINGS_KEY = 'atlas_client_settings_v2';

  const DEFAULTS = {
    serverUrl: '',          // e.g. "http://192.168.1.50:8085"
    basicUser: '',
    basicPass: '',
    adminToken: '',
    sessionToken: '',       // multi-user session (from /api/auth/login)
    sessionUser: '',
    themeMode: 'dark',      // dark / light (server ui-prefs)
    language: 'en',
  };

  function load() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { ...DEFAULTS };
      const parsed = JSON.parse(raw);
      return { ...DEFAULTS, ...parsed };
    } catch (e) {
      return { ...DEFAULTS };
    }
  }

  let settings = load();

  const Listeners = [];
  function notify() { for (const fn of Listeners) { try { fn(settings); } catch (e) {} } }

  function subscribe(fn) { Listeners.push(fn); return () => { const i = Listeners.indexOf(fn); if (i >= 0) Listeners.splice(i, 1); }; }

  function update(patch) {
    settings = { ...settings, ...patch };
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
    notify();
    return settings;
  }

  function get() { return { ...settings }; }

  function clearSession() {
    return update({ sessionToken: '', sessionUser: '' });
  }

  window.Atlas = window.Atlas || {};
  window.Atlas.state = {
    get,
    update,
    subscribe,
    clearSession,
    DEFAULTS,
    SETTINGS_KEY,
  };
})();
