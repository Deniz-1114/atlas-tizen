import { afterEach, expect, it, vi } from 'vitest';
import { serverAddress, discoverServer, importServer, loadServerFeed } from './server.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('defaults bare addresses to 8085 and preserves explicit ports and proxy paths', () => {
  expect(serverAddress(' 192.168.1.105 ')).toBe('http://192.168.1.105:8085');
  expect(serverAddress('tv.local:8090/')).toBe('http://tv.local:8090');
  expect(serverAddress('https://tv.local/atlas/')).toBe('https://tv.local/atlas');
  expect(serverAddress('[::1]')).toBe('http://[::1]:8085');
  for (const bad of ['', 'ftp://host', 'http://user:pass@host', 'host?token=secret', 'host:99999', 'bad host']) {
    expect(() => serverAddress(bad)).toThrow();
  }
});

it('discovers all advertised feeds without following the server LAN address or duplicating saved sources', async () => {
  const data = {
    status: 'ok',
    live_playlist_url: 'http://wrong/live.m3u',
    playlist_url: '/playlist.m3u',
    media_playlist_url: '/media.m3u',
    radio_playlist_url: '/radio.m3u',
    live_channels_count: 0,
    library_count: 4,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => data })),
  );
  const result = await discoverServer('https://tv.local/atlas/');
  expect(fetch).toHaveBeenCalledWith('https://tv.local/atlas/api/status');
  const existing = [
    { type: 'xtream', url: 'http://provider' },
    { name: 'Custom', url: 'https://tv.local/atlas/playlist.m3u' },
  ];
  const saved = importServer(existing, result);
  expect(saved.activePlaylistIndex).toBe(1);
  expect(saved.playlists.slice(0, 2)).toEqual([
    existing[0],
    { ...existing[1], atlasBase: 'https://tv.local/atlas', multiUser: false },
  ]);
  expect(saved.playlists.slice(2).map((p) => p.url)).toEqual(
    ['live', 'radio', 'media'].map((name) => `https://tv.local/atlas/${name}.m3u`),
  );
  expect(importServer(saved.playlists, result)).toEqual(saved);
});

it('accepts partial catalogs, defers multi-user feeds and rejects unrelated or HTTP-protected servers', async () => {
  const mock = vi.fn();
  vi.stubGlobal('fetch', mock);
  const status = (data) => mock.mockResolvedValueOnce({ ok: true, json: async () => data });
  status({ status: 'ok', radio_playlist_url: '/radio.m3u' });
  expect((await discoverServer('tv')).entries.map((p) => p.url)).toEqual(['http://tv:8085/radio.m3u']);
  status({ status: 'ok' });
  await expect(discoverServer('tv')).rejects.toThrow('No Atlas');
  status({ status: 'ok', multi_user: true, playlist_url: '/playlist.m3u' });
  const protectedServer = await discoverServer('tv');
  const load = vi.fn();
  expect(protectedServer.entries[0].multiUser).toBe(true);
  expect(await loadServerFeed(protectedServer, load, () => true)).toEqual({ channels: [], preferred: 0 });
  expect(load).not.toHaveBeenCalled();
  mock.mockResolvedValueOnce({ status: 401 });
  await expect(discoverServer('tv')).rejects.toThrow('authentication');
});

it('times out a stalled response body without AbortController', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('AbortController', undefined);
  vi.stubGlobal('fetch', async () => ({ ok: true, json: () => new Promise(() => {}) }));
  const check = expect(discoverServer('tv')).rejects.toThrow('timed out');
  await vi.advanceTimersByTimeAsync(12000);
  await check;
});

it('skips failed and empty feeds, and respects cancellation and total failure', async () => {
  const server = { entries: ['tv', 'movies', 'radio'], preferred: 0 };
  const load = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce([]).mockResolvedValueOnce(['Music']);
  expect(await loadServerFeed(server, load, () => true)).toEqual({ preferred: 2, channels: ['Music'] });
  expect(await loadServerFeed(server, load, () => false)).toBeNull();
  expect(load).toHaveBeenCalledTimes(3);
  await expect(loadServerFeed(server, vi.fn().mockRejectedValue(new Error()), () => true)).rejects.toThrow(
    'no playlists',
  );
  expect(
    await loadServerFeed(
      server,
      async () => [],
      () => true,
    ),
  ).toEqual({ preferred: 0, channels: [] });
});
