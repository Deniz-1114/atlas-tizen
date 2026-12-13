// Use the stream ID, not tvg-id: Atlas strips the tv: prefix from tvg-id.
export function atlasStream(value) {
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol) || !url.pathname.endsWith('/live/stream')) return null;
    return url.searchParams.get('id') ? url : null;
  } catch {
    return null;
  }
}

export function sourcePlaybackUrl(stream, name) {
  const url = new URL(stream.href);
  url.searchParams.delete('src');
  url.searchParams.delete('source');
  if (name) url.searchParams.set('source', name);
  return url.href;
}

export async function discoverSources(stream, signal) {
  const url = new URL(sourcePlaybackUrl(stream, ''));
  url.pathname = url.pathname.replace(/\/live\/stream$/, '/api/live/sources');
  const response = await fetch(url.href, { signal });
  if (!response.ok) throw new Error('Source discovery failed');
  const { sources } = await response.json();
  return (sources || []).filter((s) => s && typeof s.name === 'string' && s.name.trim());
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
      (url.searchParams.has('tmdb_id') || url.searchParams.has('title'))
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
