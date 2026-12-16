// Older Tizen engines implement URL but not URL.searchParams. Keep the raw
// query pairs so switching sources never re-encodes server tokens or IDs.
function decodeParam(value) {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

function queryPairs(url) {
  return url.search ? url.search.slice(1).split('&') : [];
}

export function atlasParam(url, key) {
  for (const pair of queryPairs(url)) {
    const [name, ...parts] = pair.split('=');
    if (decodeParam(name) === key) return decodeParam(parts.join('='));
  }
  return null;
}

// Use the stream ID, not tvg-id: Atlas strips the tv: prefix from tvg-id.
export function atlasStream(value) {
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol) || !url.pathname.endsWith('/live/stream')) return null;
    return atlasParam(url, 'id') ? url : null;
  } catch {
    return null;
  }
}

export function sourcePlaybackUrl(stream, name) {
  const url = new URL(stream.href);
  const pairs = queryPairs(url).filter((pair) => {
    const key = decodeParam(pair.split('=')[0]);
    return key !== 'src' && key !== 'source';
  });
  if (name) pairs.push('source=' + encodeURIComponent(name));
  url.search = pairs.join('&');
  return url.href;
}

export async function discoverSources(stream, signal) {
  const url = new URL(sourcePlaybackUrl(stream, ''));
  url.pathname = url.pathname.replace(/\/live\/stream$/, '/api/live/sources');
  const response = await fetch(url.href, signal ? { signal } : {});
  if (!response.ok) throw new Error('Source discovery failed');
  const { sources } = await response.json();
  return (sources || []).filter((s) => s && typeof s.name === 'string' && s.name.trim());
}

// Fetch on early Tizen cannot be aborted. Still settle the UI on timeout
// or dismissal, and let the caller discard responses from previous tunes.
export function requestSources(stream, timeout = 20000) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let abort;
  const cancelled = new Promise((_, reject) => {
    abort = () => {
      if (controller) controller.abort();
      reject(new Error('Source request cancelled'));
    };
  });
  const timer = setTimeout(abort, timeout);
  const result = Promise.race([discoverSources(stream, controller && controller.signal), cancelled]);
  // Promise.finally is also absent on some older TVs.
  result.then(
    () => clearTimeout(timer),
    () => clearTimeout(timer),
  );
  return { result, abort };
}

// Rank every Atlas live channel unless the user or playlist chose a source.
// Choosing Automatic explicitly clears even an indexed playlist selection.
export function shouldRankSources(stream, source) {
  if (!stream || source) return false;
  if (source === '') return true;
  const preferred = atlasParam(stream, 'source') || '';
  return atlasParam(stream, 'src') === null && (!preferred || preferred.toLowerCase() === 'auto');
}

function resolution(value) {
  const q = String(value || '').toLowerCase();
  const height = q.match(/\b(2160|1440|1080|720|576|540|480|360|240)p?\b/);
  if (height) return Number(height[1]);
  return { '4k': 2160, uhd: 2160, fhd: 1080, hd: 720, sd: 480 }[q] || 0;
}

export function rankedSourceNames(sources) {
  // A fresh probe beats a cached health check. Avoid known failures; keep
  // untested backups behind verified sources. Prefer TV-friendly Full HD.
  const ranked = sources
    .filter((s) => s.health_status !== 'geo' && s.health_status !== 'dead')
    .map((s, index) => ({
      name: s.name.trim(),
      health: s.alive ? 2 : s.health_status === 'ok' ? 1 : 0,
      quality: Math.min(1080, resolution(s.quality)),
      latency: s.latency_ms > 0 ? Number(s.latency_ms) : Infinity,
      index,
    }));
  ranked.sort((a, b) => b.health - a.health || b.quality - a.quality || a.latency - b.latency || a.index - b.index);
  const names = [];
  const seen = new Set(['auto', '']);
  for (const candidate of ranked) {
    const key = candidate.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(candidate.name);
  }
  return names;
}

export function sourceDetails(source) {
  const online = source.alive || source.health_status === 'ok';
  const status = online
    ? 'Online'
    : source.health_status === 'geo'
      ? 'Geo-blocked'
      : source.health_status === 'dead'
        ? 'Offline'
        : 'Backup';
  const latency = online && source.latency_ms > 0 ? `${source.latency_ms} ms` : '';
  return [source.quality, status, latency].filter(Boolean).join(' · ');
}

// The Android resolver can spend 18s searching providers before it even opens
// the winning stream. Do not apply live TV's short tune timeout here.
export const VOD_TIMEOUT = 35000;

export function isAtlasVod(value) {
  if (!value || !value.includes('/stream/resolve?')) return false;
  try {
    const url = new URL(value);
    return (
      /^https?:$/.test(url.protocol) &&
      url.pathname.endsWith('/stream/resolve') &&
      (atlasParam(url, 'tmdb_id') !== null || atlasParam(url, 'title') !== null)
    );
  } catch {
    return false;
  }
}

// Some Atlas versions emit http:// links even for an HTTPS playlist request.
// Only repair the same server's resolver links, not third-party media URLs.
export function atlasVodUrl(value, playlist) {
  if (!playlist || !playlist.startsWith('https://') || !isAtlasVod(value)) return value;
  const url = new URL(value);
  if (url.protocol === 'http:' && url.host === new URL(playlist).host) {
    return value.replace(/^http:/i, 'https:');
  }
  return value;
}

export function vodMimeType(contentType) {
  const type = (contentType || '').split(';')[0].trim().toLowerCase();
  if (/^(audio|application)\/(x-mpegurl|mpegurl|vnd\.apple\.mpegurl)$/.test(type))
    return 'application/vnd.apple.mpegurl';
  if (type === 'application/dash+xml' || type.startsWith('video/')) return type;
  return null;
}
