import { parseM3u } from './utils.js';
import { afterEach, expect, it, vi } from 'vitest';
import {
  backupMovies,
  catalogRequest,
  collection,
  identity,
  libraryChannel,
  liveEntries,
  liveSections,
  mediaKey,
  movieChannel,
  sourceOptions,
  matchingTrack,
  subtitleUrl,
} from './catalog.js';

const base = 'https://tv.local/atlas';
const episode = {
  title: 'A | B + Ç',
  id: 42,
  original_title: 'Name & More',
  type: 'series',
  year: 2024,
  season: 2,
  episode: 4,
};
const source = { provider_id: 'TV + HD', audio_type: 'dub', quality: '1080p', available_qualities: ['1080p', '720p'] };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('uses the Android title identity and provider parameters without a library write', () => {
  const ch = movieChannel(base, episode, source, 130);
  const url = new URL(ch.url);
  expect(url.pathname).toBe('/atlas/stream/resolve');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    type: 'series',
    title: episode.title,
    original_title: episode.original_title,
    tmdb_id: '42',
    year: '2024',
    season: '2',
    episode: '4',
    provider: 'TV + HD',
    audio: 'dub',
    quality: '1080p',
  });
  expect(ch.resume).toBe(130);
  expect(ch.automaticMovie).toBe(false);
  expect(libraryChannel({ name: 'Episode', url: ch.url }).catalogItem).toEqual({ ...episode, year: '2024' });
  expect(libraryChannel({ url: base + '/live/stream?id=tv' }).catalogItem).toBeUndefined();
});

it('searches by encoded title and discovers sources using the same identity as playback', async () => {
  const request = vi.fn(async () => ({ ok: true, json: async () => ({ sources: [source] }) }));
  vi.stubGlobal('fetch', request);
  await catalogRequest(base, 'search', { q: episode.title });
  await catalogRequest(base, 'sources', identity(episode));
  expect(request.mock.calls[0][0]).toBe(base + '/api/search?q=A%20%7C%20B%20%2B%20%C3%87');
  const sources = new URL(request.mock.calls[1][0]);
  expect(sources.pathname).toBe('/atlas/api/sources');
  const stream = new URL(movieChannel(base, episode).url);
  for (const [key, value] of sources.searchParams) expect(stream.searchParams.get(key)).toBe(value);
});

it('keeps alternative audio and quality choices while bounding failover to three different providers', () => {
  const choices = sourceOptions([{}, null, source, source, { ...source, audio_type: 'original' }]);
  expect(choices.map((s) => s.quality)).toEqual(['1080p', '720p', '1080p', '720p']);
  const queue = backupMovies(base, movieChannel(base, episode, {}, 23), [
    ...choices,
    ...['tv2', 'tv3', 'tv4'].map((provider_id) => ({ provider_id })),
  ]);
  expect(queue.map((ch) => ch.provider)).toEqual(['TV + HD', 'tv2', 'tv3']);
  expect(queue.every((ch) => ch.resume === 23 && !ch.automaticMovie)).toBe(true);
});

it('keeps history server-specific, separates episodes, and never stores provider URLs', () => {
  const data = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k) => data.get(k),
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  });
  const history = collection(base, 'history');
  const other = { ...episode, episode: 5 };
  expect(mediaKey(episode)).not.toBe(mediaKey(other));
  history.update({ ...episode, position: 12, url: 'private', recommendations: ['private'] });
  history.update(other);
  history.update({ ...episode, position: 19 });
  expect(history.read()).toHaveLength(2);
  expect(history.find(episode).position).toBe(19);
  expect(JSON.stringify(history.read())).not.toContain('private');
  expect(collection('other', 'history').read()).toEqual([]);
  history.update(other, true);
  expect(history.read()).toHaveLength(1);
  history.clear();
  expect(history.read()).toEqual([]);
});

it('bounds discovery on legacy TVs without AbortController', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('AbortController', undefined);
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  const result = expect(catalogRequest(base, 'tmdb/home')).rejects.toThrow('timed out');
  await vi.advanceTimersByTimeAsync(12000);
  await result;
});

it('matches locale variants and requests subtitles with the selected provider and episode', () => {
  const tracks = [{ language: 'en-US' }, { language: 'tur' }, { language: 'bul' }];
  expect(matchingTrack(tracks, 'bg')).toBe(tracks[2]);
  expect(matchingTrack(tracks, 'tr')).toBe(tracks[1]);
  expect(matchingTrack(tracks, 'en')).toBe(tracks[0]);
  expect(matchingTrack(tracks, 'auto')).toBeNull();
  const url = new URL(subtitleUrl(base, movieChannel(base, episode, source), 'bg'));
  expect(url.pathname).toBe('/atlas/sub/resolve');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    provider: 'TV + HD',
    episode: '4',
    season: '2',
    lang: 'bg',
    format: 'vtt',
  });
});

it('groups interleaved live M3U channels without changing station order, URLs or source preferences', () => {
  const list = parseM3u(`#EXTM3U
#EXTINF:-1 group-title="ULUSAL KANALLAR",TRT 1
https://tv.local/live/stream?id=1
#EXTINF:-1 group-title="SPOR KANALLAR",TRT Spor
https://tv.local/live/stream?id=2&source=HD
#EXTINF:-1 group-title="ULUSAL KANALLAR ",ATV
https://tv.local/live/stream?id=3
#EXTINF:-1,Other
https://tv.local/live/stream?id=4`);
  const sections = liveSections(list);
  expect(sections.map((s) => s.label)).toEqual(['ULUSAL KANALLAR', 'SPOR KANALLAR', 'Ungrouped']);
  expect(sections[0].stations.map((ch) => ch.name)).toEqual(['TRT 1', 'ATV']);
  expect(sections[1].stations[0]).toBe(list[1]);
  expect(list[1].url).toContain('&source=HD');
});

it('uses the server’s clean group for authenticated channels and falls back to raw group', () => {
  const list = liveEntries(base, {
    channels: [
      { id: '1', name: 'A', clean_group: 'SPOR KANALLAR', group: 'Raw' },
      { id: '2', name: 'B', group: 'SPOR KANALLAR' },
    ],
  });
  expect(liveSections(list)).toEqual([{ label: 'SPOR KANALLAR', stations: list }]);
  expect(liveSections([])).toEqual([]);
});
