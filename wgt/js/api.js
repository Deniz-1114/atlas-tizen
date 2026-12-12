/* Atlas Client — server API client.
   Covers every endpoint the Atlas server exposes (health, status, live TV,
   media, radio, music, VOD/TMDB, auth, backup, ui-prefs, providers, sources). */
(function () {
  'use strict';

  const util = () => window.Atlas.util;

  class ApiError extends Error {
    constructor(message, status, code, payload) {
      super(message);
      this.name = 'ApiError';
      this.status = status || 0;
      this.code = code || '';
      this.payload = payload || null;
    }
  }

  function isMultiUser(settings) {
    return !!(settings && settings.sessionToken);
  }

  function authHeaders(settings, opts = {}) {
    const h = {};
    const basic = settings && settings.basicUser;
    if (settings && settings.sessionToken) {
      // Multi-user session: Bearer token (also works for WebDAV/library routes).
      h['Authorization'] = 'Bearer ' + settings.sessionToken;
    } else if (basic) {
      const pass = settings.basicPass || '';
      const b64 = base64Encode(settings.basicUser + ':' + pass);
      h['Authorization'] = 'Basic ' + b64;
    }
    if (settings && settings.adminToken && !settings.sessionToken) {
      // Admin token for mutating calls (single-user mode).
      h['X-Atlas-Token'] = settings.adminToken;
    }
    if (opts.json && !h['Content-Type']) h['Content-Type'] = 'application/json';
    if (opts.contentType) h['Content-Type'] = opts.contentType;
    if (opts.headers) Object.assign(h, opts.headers);
    return h;
  }

  function base64Encode(s) {
    // Works for unicode credentials (TV remotes / Turkish chars in usernames).
    try {
      return btoa(unescape(encodeURIComponent(s)));
    } catch (e) {
      try { return btoa(s); } catch (e2) { return ''; }
    }
  }

  class API {
    constructor(getSettings) {
      this.getSettings = getSettings;
    }

    base() {
      const s = this.getSettings();
      return util().normalizeServerUrl(s.serverUrl);
    }

    url(path) { return this.base() + path; }

    baseWithPath() { return this.base(); }

    // Multi-user mode: append the session token so playback URLs work in <video>/<audio>.
    withToken(pathOrUrl) {
      const s = this.getSettings();
      if (s && s.sessionToken && !/[?&]token=/.test(pathOrUrl)) {
        const sep = pathOrUrl.includes('?') ? '&' : '?';
        return pathOrUrl + sep + 'token=' + encodeURIComponent(s.sessionToken);
      }
      return pathOrUrl;
    }

    withBase(pathOrUrl) {
      return this.withToken(this.base() + pathOrUrl);
    }

    setTimeout(timeoutMs) {
      // fetch with timeout via AbortController.
      const c = new AbortController();
      const t = setTimeout(() => c.abort(), timeoutMs || 30000);
      return { signal: c.signal, done: () => clearTimeout(t) };
    }

    // Core request helper.
    async request(path, opts = {}) {
      const settings = this.getSettings();
      const base = this.base();
      if (!base) throw new ApiError('Server URL not configured', 0, 'no_server');
      const timeout = opts.timeout || 45000;
      const { signal, done } = this.setTimeout(timeout);
      try {
        const res = await fetch(base + path, {
          method: opts.method || 'GET',
          headers: authHeaders(settings, opts),
          body: opts.body !== undefined ? opts.body : undefined,
          signal,
          credentials: 'omit',      // we pass auth explicitly; no cookies needed
        });
        done();
        if (opts.raw) {
          return await res.text();
        }
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            const msg = (data && (data.error || data.message)) || `Server returned ${res.status}`;
            throw new ApiError(msg, res.status, (data && data.code) || '', data);
          }
          return data;
        }
        // Non-JSON (playlist text, text/vtt, draw.io etc.)
        const text = await res.text();
        if (!res.ok) {
          throw new ApiError(text.slice(0, 200) || `Server returned ${res.status}`, res.status, '', null);
        }
        return text;
      } catch (err) {
        done();
        if (err instanceof ApiError) throw err;
        if (err && err.name === 'AbortError') throw new ApiError('Request timed out', 0, 'timeout');
        throw new ApiError('Cannot reach server — check URL, network and server is running', 0, 'unreachable');
      }
    }

    async requestText(path, opts = {}) { return this.request(path, { ...opts, raw: true }); }

    async requestBlob(path, opts = {}) {
      const settings = this.getSettings();
      const base = this.base();
      if (!base) throw new ApiError('Server URL not configured', 0, 'no_server');
      const { signal, done } = this.setTimeout(opts.timeout || 45000);
      try {
        const res = await fetch(base + path, { method: opts.method || 'GET', headers: authHeaders(settings, opts), signal });
        done();
        if (!res.ok) throw new ApiError(`Server returned ${res.status}`, res.status, '');
        return await res.blob();
      } catch (err) {
        done();
        if (err instanceof ApiError) throw err;
        throw new ApiError('Cannot reach server — check URL, network and server is running', 0, 'unreachable');
      }
    }

    /* ── Health / status ── */

    health(opts) { return this.request('/api/status', opts); }

    status(opts) { return this.request('/api/status', opts); }

    providers(opts) { return this.request('/api/providers', opts); }

    authMe(opts) { return this.request('/api/auth/me', opts); }

    authLogin(username, password) {
      return this.request('/api/auth/login', { method: 'POST', json: true, body: JSON.stringify({ username, password }) });
    }

    authRegister(username, password) {
      return this.request('/api/auth/register', { method: 'POST', json: true, body: JSON.stringify({ username, password }) });
    }

    authLogout() { return this.request('/api/auth/logout', { method: 'POST' }); }

    uiPrefsGet(opts) { return this.request('/api/ui-prefs', opts); }

    uiPrefsSet(theme, palette, lang) {
      return this.request('/api/ui-prefs', { method: 'PUT', json: true, body: JSON.stringify({ theme, palette, lang }) });
    }

    /* ── Live TV ── */

    liveChannels(includeHidden, opts) {
      return this.request('/api/live/channels' + (includeHidden ? '?include_hidden=1' : ''), opts);
    }

    liveHealth(opts) { return this.request('/api/live/health', opts); }

    liveHealthCheck(force) {
      return this.request('/api/live/health/check' + (force ? '?force=1' : ''), { method: 'POST' });
    }

    liveEpg(id, opts) {
      const q = id ? '?id=' + encodeURIComponent(id) : '';
      return this.request('/api/live/epg' + q, opts);
    }

    liveEpgGuide(limit, opts) {
      return this.request('/api/live/epg?mode=guide' + (limit ? '&limit=' + encodeURIComponent(limit) : ''), opts);
    }

    liveEpgSchedule(id, opts) {
      return this.request('/api/live/epg?id=' + encodeURIComponent(id) + '&mode=schedule', opts);
    }

    liveEpgStatus(opts) { return this.request('/api/live/epg/status', opts); }

    liveEpgRefresh() { return this.request('/api/live/epg/refresh', { method: 'POST' }); }

    liveScheduler(opts) { return this.request('/api/live/scheduler', opts); }

    liveExtraSources(opts) { return this.request('/api/live/extra-sources', opts); }

    liveExtraSourcesUpdate(cfg) {
      return this.request('/api/live/extra-sources', { method: 'PUT', json: true, body: JSON.stringify(cfg) });
    }

    liveExtraSourcesUpload(name, content) {
      return this.request('/api/live/extra-sources/upload', { method: 'POST', json: true, body: JSON.stringify({ name, content }) });
    }

    liveExtraSourcesDelete(id) {
      return this.request('/api/live/extra-sources/' + encodeURIComponent(id), { method: 'DELETE' });
    }

    liveReload() { return this.request('/api/live/reload', { method: 'POST' }); }

    liveLogoUrl(id) { return this.base() + '/live/logo?id=' + encodeURIComponent(id); }

    liveSources(id, opts) { return this.request('/api/live/sources?id=' + encodeURIComponent(id), opts); }

    liveStreamUrl(id, source) {
      const q = new URLSearchParams({ id });
      if (source) q.set('source', source);
      return this.withToken(this.base() + '/live/stream?' + q.toString());
    }

    livePrefs(opts) { return this.request('/api/live/prefs', opts); }

    livePrefUpdate(id, pref) {
      return this.request('/api/live/prefs/' + encodeURIComponent(id), { method: 'PUT', json: true, body: JSON.stringify(pref) });
    }

    livePrefDelete(id) { return this.request('/api/live/prefs/' + encodeURIComponent(id), { method: 'DELETE' }); }

    livePrefsBulk(action) {
      return this.request('/api/live/prefs/bulk', { method: 'POST', json: true, body: JSON.stringify({ action }) });
    }

    livePlaylistUrl() { return this.withToken(this.base() + '/live.m3u'); }

    livePlaylistDownloadUrl() { return this.withToken(this.base() + '/live.m3u?download=1'); }

    guideUrl() { return this.withToken(this.base() + '/guide.xml.gz'); }

    guideUrlRaw() { return this.withToken(this.base() + '/guide.xml'); }

    /* ── Local media ── */

    mediaList(kind, opts) {
      const q = kind ? '?type=' + encodeURIComponent(kind) : '';
      return this.request('/api/media' + q, opts);
    }

    mediaDelete(id) { return this.request('/api/media/' + encodeURIComponent(id), { method: 'DELETE' }); }

    mediaUpload(fileName, rawBody, opts = {}) {
      const name = encodeURIComponent(fileName || 'upload.bin');
      const headers = { 'X-File-Name': name };
      // Let the caller control Content-Type via opts; default to binary.
      headers['Content-Type'] = opts.contentType || 'application/octet-stream';
      const settings = this.getSettings();
      const base = this.base();
      if (!base) throw new ApiError('Server URL not configured', 0, 'no_server');
      const { signal, done } = this.setTimeout(opts.timeout || 180000);
      return fetch(base + '/api/media/upload', {
        method: 'POST',
        headers: authHeaders(settings, { headers }),
        body: rawBody,
        signal,
      }).then(async res => {
        done();
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new ApiError((data && data.error) || `Upload failed with ${res.status}`, res.status, '', data);
        return data;
      }).catch(err => {
        done();
        if (err instanceof ApiError) throw err;
        if (err && err.name === 'AbortError') throw new ApiError('Upload timed out', 0, 'timeout');
        throw new ApiError('Cannot reach server — check URL and server is running', 0, 'unreachable');
      });
    }

    mediaPlaylistUrl(kind) {
      const q = kind ? '?type=' + encodeURIComponent(kind) : '';
      return this.withToken(this.base() + '/media.m3u' + q);
    }

    mediaFileUrl(item) {
      if (!item) return '';
      // Prefer the server-provided URL, but still append ?token= for multi-user sessions.
      const url = item.url || (this.base() + '/media/file/' + encodeURIComponent(item.id) + '/' + encodeURIComponent(item.name || ''));
      return this.withToken(url);
    }

    /* ── Radio ── */

    radioList(opts) { return this.request('/api/radio', opts); }

    radioBrowse(q, country, tag, limit, opts) {
      const params = [];
      if (q) params.push('q=' + encodeURIComponent(q));
      if (country) params.push('country=' + encodeURIComponent(country));
      if (tag) params.push('tag=' + encodeURIComponent(tag));
      if (limit) params.push('limit=' + encodeURIComponent(limit));
      return this.request('/api/radio/browse' + (params.length ? '?' + params.join('&') : ''), opts);
    }

    radioAdd(body) { return this.request('/api/radio', { method: 'POST', json: true, body: JSON.stringify(body) }); }

    radioUpdate(id, patch) { return this.request('/api/radio/' + encodeURIComponent(id), { method: 'PUT', json: true, body: JSON.stringify(patch) }); }

    radioDelete(id) { return this.request('/api/radio/' + encodeURIComponent(id), { method: 'DELETE' }); }

    radioImport(uuid) { return this.request('/api/radio/import/' + encodeURIComponent(uuid), { method: 'POST' }); }

    radioClick(uuid) { return this.request('/api/radio/click/' + encodeURIComponent(uuid), { method: 'POST' }); }

    radioCatalogRefresh() { return this.request('/api/radio/catalog/refresh', { method: 'POST', timeout: 60000 }); }

    radioCountryGet(opts) { return this.request('/api/radio/country', opts); }

    radioCountrySet(country) { return this.request('/api/radio/country', { method: 'PUT', json: true, body: JSON.stringify({ country }) }); }

    radioPlaylistUrl() { return this.withToken(this.base() + '/radio.m3u'); }

    /* ── Music ── */

    musicSearch(q, limit, opts) {
      const p = new URLSearchParams({ q });
      if (limit) p.set('limit', String(limit));
      return this.request('/api/music/search?' + p.toString(), opts);
    }

    musicResolve(idOrQ, opts) {
      const q = idOrQ && /^[A-Za-z0-9_-]{6,}$/.test(idOrQ) ? { id: idOrQ } : { q: idOrQ };
      return this.request('/api/music/resolve?' + new URLSearchParams(q).toString(), opts);
    }

    musicStreamUrl(id) {
      return this.withToken(this.base() + '/api/music/stream/' + encodeURIComponent(id));
    }

    /* ── TMDB / Library ── */

    tmdbHome(opts) { return this.request('/api/tmdb/home', opts); }

    tmdbDetails(id, type, opts) { return this.request('/api/tmdb/details?id=' + encodeURIComponent(id) + '&type=' + encodeURIComponent(type), opts); }

    tmdbSeason(id, season, opts) { return this.request('/api/tmdb/season?id=' + encodeURIComponent(id) + '&season=' + encodeURIComponent(season), opts); }

    tmdbDiscover(category, type, genreId, page, opts) {
      const p = new URLSearchParams({ category });
      if (type) p.set('type', type);
      if (genreId) p.set('genre_id', String(genreId));
      if (page) p.set('page', String(page));
      return this.request('/api/tmdb/discover?' + p.toString(), opts);
    }

    tmdbPerson(id, opts) { return this.request('/api/tmdb/person?id=' + encodeURIComponent(id), opts); }

    search(q, opts) {
      if (!q) return Promise.resolve([]);
      return this.request('/api/search?q=' + encodeURIComponent(q), opts);
    }

    sources(params, opts) {
      const q = new URLSearchParams();
      if (params.type) q.set('type', params.type);
      if (params.tmdbId) q.set('tmdb_id', String(params.tmdbId));
      if (params.title) q.set('title', params.title);
      if (params.originalTitle) q.set('original_title', params.originalTitle);
      if (params.year) q.set('year', params.year);
      if (params.season) q.set('season', String(params.season));
      if (params.episode) q.set('episode', String(params.episode));
      return this.request('/api/sources?' + q.toString(), opts);
    }

    libraryList(opts) { return this.request('/api/library', opts); }

    libraryAdd(item) { return this.request('/api/library/add', { method: 'POST', json: true, body: JSON.stringify(item) }); }

    libraryRemove(id) {
      return this.request('/api/library/remove', { method: 'POST', json: true, body: JSON.stringify({ id }) });
    }

    libraryProvider(id, provider) {
      return this.request('/api/library/provider', { method: 'POST', json: true, body: JSON.stringify({ id, provider }) });
    }

    playlistUrl(params) {
      const q = new URLSearchParams();
      if (params && params.id) q.set('id', params.id);
      if (params && params.type) q.set('type', params.type);
      if (params && params.season) q.set('season', String(params.season));
      if (params && params.episode) q.set('episode', String(params.episode));
      if (params && params.provider) q.set('provider', params.provider);
      if (params && params.audio) q.set('audio', params.audio);
      if (params && params.quality) q.set('quality', params.quality);
      const qs = q.toString();
      return this.withToken(this.base() + '/playlist.m3u' + (qs ? '?' + qs : ''));
    }

    streamUrl(params) {
      const q = new URLSearchParams();
      q.set('type', params.type || 'movie');
      if (params.tmdbId) q.set('tmdb_id', String(params.tmdbId));
      if (params.title) q.set('title', params.title);
      if (params.originalTitle) q.set('original_title', params.originalTitle);
      if (params.year) q.set('year', params.year);
      if (params.season) q.set('season', String(params.season));
      if (params.episode) q.set('episode', String(params.episode));
      if (params.provider) q.set('provider', params.provider);
      if (params.audio) q.set('audio', params.audio);
      if (params.quality) q.set('quality', params.quality);
      return this.withToken(this.base() + '/stream/resolve?' + q.toString());
    }

    subtitleUrl(params) {
      const q = new URLSearchParams();
      q.set('type', params.type || 'movie');
      if (params.tmdbId) q.set('tmdb_id', String(params.tmdbId));
      if (params.title) q.set('title', params.title);
      if (params.originalTitle) q.set('original_title', params.originalTitle);
      if (params.year) q.set('year', params.year);
      if (params.season) q.set('season', String(params.season));
      if (params.episode) q.set('episode', String(params.episode));
      q.set('lang', params.lang || 'en');
      q.set('format', params.format || 'vtt');
      if (params.provider) q.set('provider', params.provider);
      return this.withToken(this.base() + '/sub/resolve?' + q.toString());
    }

    /* ── Backup ── */

    backupGet() { return this.request('/api/backup', { timeout: 60000 }); }

    backupRestore(bundle) {
      return this.request('/api/backup/restore', { method: 'POST', json: true, body: JSON.stringify(bundle), timeout: 60000 });
    }

    /* ── Search / status helpers ── */

    searchLivePlaylistUrl() { return this.withToken(this.base() + '/live.m3u'); }
  }

  window.Atlas = window.Atlas || {};
  window.Atlas.api = { API, ApiError };
})();
