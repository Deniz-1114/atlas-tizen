/* Atlas Client — local persistence: resume positions, continue watching,
   source reliability, recent searches. Mirrors the Android client's behavior
   (keyed resume for movies/series/anime, 24-entry continue watching, per-provider
   working/problem counts). */
(function () {
  'use strict';

  const RESUME_KEY = 'atlas_resume_v1';
  const CONTINUE_KEY = 'atlas_continue_v1';
  const RELIABILITY_KEY = 'atlas_source_reliability_v1';
  const RECENT_KEY = 'atlas_recent_searches_v1';
  const CONTINUE_LIMIT = 24;
  const RESUME_MIN_MS = 10000;
  const RESUME_TAIL_MS = 20000;

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  /* ── Resume positions ─────────────────────────────────────────── */

  function getResume(key) {
    if (!key) return 0;
    const map = readJSON(RESUME_KEY, {});
    const v = Number(map[key]);
    return v >= RESUME_MIN_MS ? Math.round(v) : 0;
  }

  function saveResume(key, positionMs, durationMs) {
    if (!key) return;
    const pos = Number(positionMs) || 0;
    const dur = Number(durationMs) || 0;
    const map = readJSON(RESUME_KEY, {});
    if (pos < RESUME_MIN_MS || (dur > 0 && pos >= dur - RESUME_TAIL_MS)) {
      delete map[key];
    } else {
      map[key] = Math.round(pos);
      const keys = Object.keys(map);
      if (keys.length > 200) delete map[keys[0]];
    }
    writeJSON(RESUME_KEY, map);
  }

  /* ── Continue watching ────────────────────────────────────────── */

  function resumeKeyOf(mediaType, tmdbId, season, episode) {
    return `${mediaType}:${tmdbId}:s${season || 1}e${episode || 1}`;
  }

  function getContinueWatching() {
    const list = readJSON(CONTINUE_KEY, []);
    return Array.isArray(list) ? list.slice().sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0)) : [];
  }

  function saveContinueWatching(args, positionMs, durationMs) {
    if (!args || !args.tmdbId || !args.title || args.isLive) return;
    const key = resumeKeyOf(args.mediaType, args.tmdbId, args.season, args.episode);
    if (!key) return;
    saveResume(key, positionMs, durationMs);
    const finished = (durationMs > 0 && positionMs >= durationMs - RESUME_TAIL_MS);
    let list = getContinueWatching();
    list = list.filter(it => !(Number(it.tmdbId) === Number(args.tmdbId) && it.mediaType === args.mediaType));
    if (!finished && (positionMs || 0) >= RESUME_MIN_MS) {
      list.unshift({
        key,
        title: args.title,
        subtitle: args.subtitle || '',
        mediaType: args.mediaType,
        tmdbId: Number(args.tmdbId) || 0,
        originalTitle: args.originalTitle || '',
        year: args.year || '',
        season: args.season || 1,
        episode: args.episode || 1,
        totalEpisodes: args.totalEpisodes || 1,
        posterUrl: args.posterUrl || '',
        backdropUrl: args.backdropUrl || '',
        positionMs: Math.round(positionMs || 0),
        durationMs: Math.round(durationMs || 0),
        seasonEpisodeCounts: args.seasonEpisodeCounts || {},
        updatedAtMs: Date.now(),
      });
    }
    list = list.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0)).slice(0, CONTINUE_LIMIT);
    writeJSON(CONTINUE_KEY, list);
  }

  /* ── Next-episode resolution (mirrors Android PlaybackArgs.nextEpisode) ── */
  function nextEpisode(args) {
    if (!args || args.isLive || args.mediaType === 'movie') return null;
    const counts = args.seasonEpisodeCounts || {};
    const currentSeason = Number(args.season) || 1;
    const currentEpisode = Number(args.episode) || 1;
    const seasonCount = Number(counts[currentSeason] || args.totalEpisodes || 0);
    if (currentEpisode < seasonCount) {
      const next = currentEpisode + 1;
      return Object.assign({}, args, {
        episode: next,
        season: currentSeason,
        subtitle: `S${currentSeason} • E${next}`,
      });
    }
    const nextSeason = Object.keys(counts).map(Number).filter(s => s > currentSeason).sort((a, b) => a - b)[0];
    if (!nextSeason) return null;
    const nextCount = Number(counts[nextSeason] || 0);
    if (nextCount <= 0) return null;
    return Object.assign({}, args, {
      season: nextSeason,
      episode: 1,
      totalEpisodes: nextCount,
      subtitle: `S${nextSeason} • E1`,
    });
  }

  function removeContinueWatching(key) {
    if (!key) return;
    let list = getContinueWatching().filter(it => it.key !== key);
    writeJSON(CONTINUE_KEY, list);
    const map = readJSON(RESUME_KEY, {});
    if (map[key]) { delete map[key]; writeJSON(RESUME_KEY, map); }
  }

  /* ── Source reliability ───────────────────────────────────────── */

  function sourceReliability() { return readJSON(RELIABILITY_KEY, {}); }

  function recordSourceFeedback(providerId, working) {
    const key = String(providerId || '').trim().toLowerCase().slice(0, 120);
    if (!key) return;
    const map = sourceReliability();
    const cur = map[key] || { working: 0, problems: 0 };
    map[key] = working
      ? { working: Math.min(9999, (cur.working || 0) + 1), problems: cur.problems || 0 }
      : { working: cur.working || 0, problems: Math.min(9999, (cur.problems || 0) + 1) };
    writeJSON(RELIABILITY_KEY, map);
  }

  function reliabilityScore(providerId) {
    const key = String(providerId || '').trim().toLowerCase();
    const s = sourceReliability()[key];
    if (!s) return 0.5;
    const w = s.working || 0, p = s.problems || 0;
    return (w + 1.0) / (w + p + 2.0);
  }

  /* ── Recent searches ──────────────────────────────────────────── */

  function getRecentSearches() {
    const list = readJSON(RECENT_KEY, []);
    return Array.isArray(list) ? list.slice() : [];
  }

  function addRecentSearch(q) {
    const query = String(q || '').trim();
    if (query.length < 2 || query.length > 200) return;
    let list = getRecentSearches().filter(x => x.q.toLowerCase() !== query.toLowerCase());
    list.unshift({ q: query, updatedAt: Date.now() });
    writeJSON(RECENT_KEY, list.slice(0, 8));
  }

  function removeRecentSearch(q) {
    const list = getRecentSearches().filter(x => x.q.toLowerCase() !== String(q || '').trim().toLowerCase());
    writeJSON(RECENT_KEY, list);
  }

  /* ── Storage wipe (used by tests / admin) ─────────────────────── */

  function clearContinueWatching() {
    writeJSON(CONTINUE_KEY, []);
    writeJSON(RESUME_KEY, {});
  }

  window.Atlas = window.Atlas || {};
  window.Atlas.store = {
    getResume, saveResume,
    resumeKeyOf, getContinueWatching, saveContinueWatching, removeContinueWatching, nextEpisode,
    sourceReliability, recordSourceFeedback, reliabilityScore,
    getRecentSearches, addRecentSearch, removeRecentSearch,
    clearContinueWatching,
    CONTINUE_LIMIT,
  };
})();
