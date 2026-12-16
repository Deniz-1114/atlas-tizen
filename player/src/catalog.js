import { logoUrl } from './logos.js';
import { atlasParam, atlasStream, isAtlasVod } from './atlas.js';
// Atlas Android uses the same identity for discovery, streaming and subtitles.
// Do not send a library mutation to start a stream.
export function query(fields) {
  return Object.keys(fields)
    .filter((k) => fields[k] !== undefined && fields[k] !== null)
    .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(fields[k]))
    .join('&');
}

export function identity(item) {
  return {
    type: item.type || 'movie',
    tmdb_id: item.id,
    title: item.title,
    original_title: item.original_title || '',
    year: item.year || '',
    season: item.season || 1,
    episode: item.episode || 1,
  };
}

export function mediaKey(item) {
  return [item.type || 'movie', item.id, item.season || 0, item.episode || 0].join(':');
}

export function displayTitle(item) {
  return item.episode ? `${item.title} · S${item.season} E${item.episode}` : item.title;
}

export function movieChannel(base, item, source = {}, resume = 0) {
  const params = {
    ...identity(item),
    provider: source.provider_id || 'auto',
    audio: source.audio_type || 'auto',
    quality: source.quality || 'auto',
  };
  return {
    name: displayTitle(item),
    url: base + '/stream/resolve?' + query(params),
    catalogItem: item,
    resume,
    automaticMovie: params.provider === 'auto',
    provider: source.provider_name || source.provider_id || 'Automatic',
  };
}

export function sourceOptions(sources) {
  const seen = new Set();
  const result = [];
  for (const s of sources || []) {
    if (!s || !s.provider_id) continue;
    const choices = [s.quality, ...(Array.isArray(s.available_qualities) ? s.available_qualities : [])].filter(Boolean);
    if (!choices.length) choices.push('auto');
    for (const quality of choices) {
      const key = JSON.stringify([s.provider_id, s.audio_type, quality]);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ ...s, quality });
    }
  }
  return result;
}

export async function catalogRequest(
  base,
  route,
  params = {},
  options = {},
  timeoutMs = route === 'sources' ? 35000 : 12000,
) {
  const suffix = query(params);
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Atlas timed out. Check the server and retry.'));
        if (controller) controller.abort();
      }, timeoutMs);
    });
    const request = fetch(
      base + '/api/' + route + (suffix ? '?' + suffix : ''),
      controller ? { ...options, signal: controller.signal } : options,
    ).then((response) => {
      if (!response.ok) {
        const error = new Error('Atlas returned HTTP ' + response.status);
        error.status = response.status;
        throw error;
      }
      return response.json();
    });
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// Keep a small metadata snapshot per title, never signed playback URLs or
// entire nested recommendation trees. Isolate each server's viewing history.
export function collection(base, kind) {
  const key = 'atlas:' + base + ':' + kind;
  function read() {
    try {
      const list = JSON.parse(localStorage.getItem(key));
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }
  function find(item) {
    return read().find((entry) => mediaKey(entry) === mediaKey(item));
  }
  function update(item, remove = false) {
    const list = read().filter((entry) => mediaKey(entry) !== mediaKey(item));
    if (!remove) {
      const { id, type, title, year, original_title, poster_url, backdrop_url, season, episode, position, duration } =
        item;
      list.unshift({
        id,
        type,
        title,
        year,
        original_title,
        poster_url,
        backdrop_url,
        season,
        episode,
        position,
        duration,
      });
    }
    try {
      localStorage.setItem(key, JSON.stringify(list.slice(0, 100)));
      return true;
    } catch {
      return false;
    }
  }
  return { read, find, update, clear: () => localStorage.removeItem(key) };
}

// The resolver normally does its own selection. Only ask for a candidate list
// after failure; try distinct providers rather than each provider's qualities.
export function backupMovies(base, channel, sources) {
  const seen = new Set(['auto']);
  const candidates = [];
  for (const source of sourceOptions(sources)) {
    if (seen.has(source.provider_id)) continue;
    seen.add(source.provider_id);
    candidates.push(movieChannel(base, channel.catalogItem, source, channel.resume));
    if (candidates.length === 3) break;
  }
  return candidates;
}

export function libraryChannel(channel) {
  if (!isAtlasVod(channel.url)) return channel;
  const url = new URL(channel.url);
  const read = (key) => atlasParam(url, key);
  if (!Number(read('tmdb_id'))) return channel;
  const item = {
    id: Number(read('tmdb_id')),
    type: read('type') || 'movie',
    title: read('title') || channel.name,
    year: read('year'),
    original_title: read('original_title'),
    poster_url: channel.logo,
  };
  if (read('episode')) {
    item.season = Number(read('season')) || 1;
    item.episode = Number(read('episode'));
  }
  const provider = read('provider') || 'auto';
  return {
    ...channel,
    catalogItem: item,
    provider: provider === 'auto' ? 'Automatic' : provider,
    automaticMovie: provider === 'auto',
  };
}

export function matchingTrack(tracks, language) {
  const aliases = { tr: ['tr', 'tur'], en: ['en', 'eng'], bg: ['bg', 'bul'] };
  if (!aliases[language]) return null;
  return (
    tracks.find((t) =>
      aliases[language].includes(
        String(t.language || '')
          .toLowerCase()
          .split(/[-_]/)[0],
      ),
    ) || null
  );
}

export function subtitleUrl(base, channel, lang) {
  const provider = atlasParam(new URL(channel.url), 'provider');
  return (
    base +
    '/sub/resolve?' +
    query({ ...identity(channel.catalogItem), lang, format: 'vtt', provider: provider || 'auto' })
  );
}

// Preserve stable station identity, not a temporary playback URL.
export function stationItem(channel) {
  return {
    type: channel.radio ? 'radio' : 'live',
    id: JSON.stringify([channel.group || '', channel.name]),
    title: channel.name,
  };
}

// Preserve the provider's section order and each station's original playback
// metadata, even when channels from different groups are interleaved.
export function liveSections(channels) {
  const groups = new Map();
  for (const channel of channels) {
    const label = (channel.group || '').trim() || 'Ungrouped';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(channel);
  }
  return Array.from(groups, ([label, stations]) => ({ label, stations }));
}

// Android renders the direct logo field from /api/live/channels. Atlas M3U
// exports instead point to a proxy that returns 1x1 images for some hosts.
// Join by the full stream ID, not tvg-id, name, or position. Never replace
// the playlist's stream URL, pinned source, custom groups or channel order.
export async function withLiveLogos(channels, playlistUrl) {
  if (!/\/live\.m3u8?(?:[?#]|$)/i.test(playlistUrl)) return channels;
  try {
    const playlist = new URL(playlistUrl);
    if (!/^https?:$/.test(playlist.protocol) || playlist.username || playlist.password) return channels;
    const base = playlist.origin + playlist.pathname.replace(/\/live\.m3u8?$/i, '');
    const ids = channels.map((ch) => {
      const stream = ch && atlasStream(ch.url);
      return stream && atlasParam(stream, 'id');
    });
    if (!ids.some(Boolean)) return channels;
    const data = await catalogRequest(base, 'live/channels', {}, { credentials: 'omit', redirect: 'error' }, 3000);
    const logos = new Map();
    for (const item of data.channels || []) {
      if (!item || !item.id) continue;
      const logo = logoUrl(item.logo, base + '/');
      if (logo) logos.set(item.id, logo);
    }
    return channels.map((ch, index) => {
      const logo = logos.get(ids[index]);
      return logo ? { ...ch, logo } : ch;
    });
  } catch {
    // Older servers and offline metadata must not stop live playback.
    return channels;
  }
}

export function liveEntries(base, data) {
  return (data.channels || [])
    .filter((ch) => ch && ch.id && ch.name)
    .map((ch, index) => ({
      name: ch.name,
      logo: logoUrl(ch.logo, base + '/'),
      channelNumber: index + 1,
      group: ch.clean_group || ch.group || null,
      url: base + '/live/stream?id=' + encodeURIComponent(ch.id),
      station: true,
    }));
}

export function libraryTitles(data) {
  return data
    .filter((item) => item && Number(item.tmdb_id) > 0 && item.title)
    .map((item) => ({ ...item, id: Number(item.tmdb_id), type: item.type === 'tv' ? 'series' : item.type || 'movie' }));
}
