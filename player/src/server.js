// Atlas reports its primary LAN interface, not necessarily the address reachable
// by this TV. Use the advertised capabilities but retain the entered origin.
const feeds = [
  ['live_playlist_url', 'live.m3u', 'Live TV', 'live_channels_count'],
  ['playlist_url', 'playlist.m3u', 'Movies & Series', 'library_count'],
  ['radio_playlist_url', 'radio.m3u', 'Radio', 'radio_stations_count'],
  ['media_playlist_url', 'media.m3u', 'Local Media', 'local_media_count'],
];

export function serverAddress(value) {
  const input = value.trim();
  const full = /^https?:\/\//i.test(input);
  try {
    if (!input || /[\s?#@\\]/.test(input) || (!full && input.includes('://'))) throw new Error();
    const url = new URL(full ? input : 'http://' + input);
    if (!url.hostname || url.username || url.password || /^\//.test(input)) throw new Error();
    if (!full && !/:\d+$/.test(input.split('/')[0])) url.port = '8085';
    return url.href.replace(/\/+$/, '');
  } catch {
    throw new Error('Enter a server IP, hostname or HTTP(S) address, without credentials.');
  }
}

async function readStatus(base) {
  const response = await fetch(base + '/api/status');
  if (response.status === 401 || response.status === 403) throw new Error('This server requires authentication.');
  if (!response.ok) throw new Error('Server returned HTTP ' + response.status);
  const status = await response.json();
  const available = feeds.filter(([key]) => typeof status[key] === 'string' && status[key].trim());
  if (status.status !== 'ok' || !available.length) throw new Error('No Atlas playlists found at this address.');
  const entries = available.map(([, path, label]) => ({
    type: 'm3u',
    atlasBase: base,
    multiUser: !!status.multi_user,
    name: new URL(base).host + ' · ' + label,
    url: base + '/' + path,
  }));
  const preferred = available.findIndex((feed) => status[feed[3]] > 0);
  return { entries, multiUser: !!status.multi_user, preferred: Math.max(0, preferred) };
}

export async function discoverServer(address) {
  const base = serverAddress(address);
  let timer;
  try {
    // Include body parsing in the timeout, also on TVs without AbortController.
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Connection timed out. Check the address and try again.')), 12000);
    });
    return await Promise.race([readStatus(base), timeout]);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError)
      throw new Error('Cannot read Atlas status. Check the server address and network.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function importServer(existing, { entries, preferred }) {
  const playlists = existing.slice();
  for (const item of entries) {
    const index = playlists.findIndex((p) => p.type !== 'xtream' && p.url === item.url);
    if (index >= 0) playlists[index] = { ...playlists[index], atlasBase: item.atlasBase, multiUser: item.multiUser };
    else {
      playlists.push({ ...item, addedAt: new Date().toISOString(), lastPlayedAt: null });
    }
  }
  const activePlaylistIndex = playlists.findIndex((p) => p.type !== 'xtream' && p.url === entries[preferred].url);
  return { playlists, activePlaylistIndex };
}

// Probe in sequence to avoid parsing multiple large catalogs on a TV at once.
// Keep empty but valid libraries as a last resort for new servers.
export async function loadServerFeed(server, load, current) {
  const { entries, preferred } = server;
  // Protected M3U routes lack Authorization preflight support. Sign in at
  // the hub before loading account data via the JSON API instead.
  if (server.multiUser) return { preferred, channels: [] };
  let empty = null;
  for (let offset = 0; offset < entries.length; offset++) {
    if (!current()) return null;
    const index = (preferred + offset) % entries.length;
    try {
      const channels = await load(entries[index]);
      if (channels.length) return { preferred: index, channels };
      if (!empty) empty = { preferred: index, channels };
    } catch {
      // An unavailable feed must not block access to the others.
    }
  }
  if (empty) return empty;
  throw new Error('Atlas responded, but no playlists could be loaded. Check server access and retry.');
}
