import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchPlaylist, parseM3u } from './utils.js';
import { initPlayer, loadChannel, stop, seekMovie, togglePlay, onBuffering, onPlayback } from './player.js';
import * as avplay from './avplay.js';

const load = vi.hoisted(() => vi.fn());
vi.mock('shaka-player', () => ({
  default: {
    polyfill: { installAll() {} },
    Player: class {
      static isBrowserSupported() {
        return true;
      }
      getNetworkingEngine() {
        return null;
      }
      configure() {}
      addEventListener() {}
      async attach() {}
      async unload() {}
      async destroy() {}
      load = load;
    },
  },
}));
vi.mock('./avplay.js', () => ({
  isAvailable: () => true,
  stop: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  position: vi.fn(),
  seek: vi.fn(() => true),
  onBuffering: vi.fn(),
  onError: vi.fn(),
  play: vi.fn(async () => true),
}));

const server = 'http://atlas.local:8085';
const url =
  server + '/stream/resolve?type=movie&tmdb_id=123&title=A+%7C+B&year=2025&provider=auto&audio=auto&quality=auto';
const playlist = `#EXTM3U
#EXTINF:-1 tvg-id="123" group-title="Filmler",A | B (2025)
#EXTVLCOPT:sub-file=${server}/sub/resolve?type=movie&tmdb_id=123&lang=tr&format=vtt
${url}`;
const [movie] = parseM3u(playlist);
let videoElement;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { getElementById: () => null });
  videoElement = {
    addEventListener() {},
    removeEventListener() {},
    load() {},
    pause() {},
    classList: { add() {}, remove() {} },
  };
  await initPlayer(videoElement);
});
afterEach(() => {
  onPlayback(null);
  onBuffering(null);
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('waits for slow Atlas provider discovery and gives Shaka the HLS type', async () => {
  expect(movie.url).toBe(url);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 18000));
      return new Response(null, { headers: { 'content-type': 'application/vnd.apple.mpegurl; charset=utf-8' } });
    }),
  );
  const playing = loadChannel(movie);
  await vi.advanceTimersByTimeAsync(18000);
  expect(await playing).toBe(true);
  expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({ method: 'HEAD' }));
  expect(load).toHaveBeenCalledWith(url, undefined, 'application/vnd.apple.mpegurl');
});

it('routes progressive movies to AVPlay rather than an HLS parser', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { headers: { 'content-type': 'video/mp4' } })),
  );
  expect(await loadChannel({ ...movie, url: url + '&edition=2' })).toBe(true);
  expect(avplay.play).toHaveBeenCalledWith(url + '&edition=2', expect.objectContaining({ timeoutMs: 35000 }));
  expect(load).not.toHaveBeenCalled();
});

it('detects an extensionless HLS episode when HEAD is unavailable', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 405 }))
      .mockResolvedValueOnce(new Response('#EXTM3U\n#EXT-X-VERSION:3\n')),
  );
  const episode = url.replace('movie', 'series') + '&season=1&episode=2';
  expect(await loadChannel({ ...movie, url: episode })).toBe(true);
  expect(load).toHaveBeenCalledWith(episode, undefined, 'application/vnd.apple.mpegurl');
});

it('repairs same-server HTTP links when Atlas serves a playlist over HTTPS', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(playlist)),
  );
  const [entry] = await fetchPlaylist('https://atlas.local:8085/playlist.m3u');
  expect(entry.url).toBe(url.replace('http:', 'https:'));
  expect(parseM3u(playlist, 'https://other.example/playlist.m3u')[0].url).toBe(url);
});

it('tries the exact Atlas live source in Samsung AVPlay before switching on Shaka 4032', async () => {
  const live = server + '/live/stream?id=tv%3Anews&source=TV%20HD&token=abc';
  const tryNextSource = vi.fn(() => true);
  load.mockRejectedValueOnce({ code: 4032 });
  expect(await loadChannel({ url: live, tryNextSource })).toBe(true);
  expect(avplay.play).toHaveBeenCalledWith(live, expect.any(Object));
  expect(tryNextSource).not.toHaveBeenCalled();
  expect(await loadChannel({ url: live })).toBe(true);
  expect(load).toHaveBeenCalledTimes(1);
  expect(avplay.play).toHaveBeenCalledTimes(2);
});

it('continues automatic selection when native playback also rejects the format', async () => {
  const live = server + '/live/stream?id=music&source=HD';
  const tryNextSource = vi.fn(() => true);
  load.mockRejectedValueOnce({ code: 4032 });
  avplay.play.mockResolvedValueOnce(false);
  expect(await loadChannel({ url: live, tryNextSource })).toBe(false);
  expect(tryNextSource).toHaveBeenCalledTimes(1);
  expect(avplay.play).toHaveBeenCalledTimes(1);
});

it('falls back to AVPlay when Shaka rejects a YouTube HLS source', async () => {
  const youtube = {
    name: 'YouTube video',
    url: server + '/proxy/media?u=abc&h=def',
    youtube: true,
    youtubeFormat: 'hls',
  };
  load.mockRejectedValueOnce({ code: 4032 });

  expect(await loadChannel(youtube)).toBe(true);
  expect(avplay.play).toHaveBeenCalledWith(youtube.url, expect.objectContaining({ timeoutMs: 35000 }));
});

it.each([3016, 3017])('falls back to AVPlay for YouTube client error %s', async (code) => {
  const youtube = {
    name: 'YouTube video with client error ' + code,
    url: server + '/proxy/media?u=client-' + code + '&h=def',
    youtube: true,
    youtubeFormat: 'hls',
  };
  load.mockRejectedValueOnce({ code });

  expect(await loadChannel(youtube)).toBe(true);
  expect(avplay.play).toHaveBeenCalledWith(youtube.url, expect.objectContaining({ timeoutMs: 35000 }));
});

it('does not apply the YouTube-only client-error fallback to other channels', async () => {
  load.mockRejectedValueOnce({ code: 3017 });

  expect(await loadChannel({ name: 'Ordinary channel', url: server + '/ordinary' })).toBe(false);
  expect(avplay.play).not.toHaveBeenCalled();
});

it('settles a stalled YouTube load and falls back to AVPlay', async () => {
  const youtube = {
    name: 'Stalled YouTube video',
    url: server + '/proxy/media?u=stall&h=def',
    youtube: true,
    youtubeFormat: 'hls',
  };
  load.mockImplementationOnce(() => new Promise(() => {}));
  let result;
  const playing = loadChannel(youtube).then((value) => {
    result = value;
  });

  await vi.advanceTimersByTimeAsync(60000);

  expect(result).toBe(true);
  expect(avplay.play).toHaveBeenCalledWith(youtube.url, expect.objectContaining({ timeoutMs: 35000 }));
  await playing;
});

it('falls back to AVPlay when a loaded YouTube video never starts', async () => {
  const youtube = {
    name: 'YouTube video that stays paused',
    url: server + '/proxy/media?u=paused&h=def',
    youtube: true,
    youtubeFormat: 'hls',
  };
  videoElement.paused = true;
  videoElement.ended = false;
  videoElement.currentTime = 0;
  videoElement.readyState = 4;
  videoElement.play = vi.fn(() => Promise.reject(new Error('NotAllowedError')));
  const playbackStarted = vi.fn();
  const buffering = vi.fn();
  onPlayback(playbackStarted);
  onBuffering(buffering);

  const playing = loadChannel(youtube);
  await vi.advanceTimersByTimeAsync(16000);

  expect(avplay.play).toHaveBeenCalledWith(youtube.url, expect.objectContaining({ timeoutMs: 35000 }));
  expect(playbackStarted).toHaveBeenCalledOnce();
  expect(buffering).toHaveBeenLastCalledWith(false);
  expect(await playing).toBe(true);
});

it('falls back to AVPlay when a YouTube video clock never advances', async () => {
  const youtube = {
    name: 'YouTube video with a frozen clock',
    url: server + '/proxy/media?u=frozen&h=def',
    youtube: true,
    youtubeFormat: 'hls',
  };
  videoElement.paused = false;
  videoElement.ended = false;
  videoElement.currentTime = 0;
  videoElement.readyState = 4;
  videoElement.play = vi.fn(() => Promise.resolve());

  const playing = loadChannel(youtube);
  await vi.advanceTimersByTimeAsync(16000);

  expect(avplay.play).toHaveBeenCalledWith(youtube.url, expect.objectContaining({ timeoutMs: 35000 }));
  expect(await playing).toBe(true);
});

it('uses native movie controls, clamps seeks and respects distinct play and pause keys', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { headers: { 'content-type': 'video/mp4' } })),
  );
  expect(await loadChannel({ ...movie, url: url + '&edition=controls' })).toBe(true);
  avplay.position.mockReturnValue({ time: 5, duration: 120 });
  togglePlay('pause');
  togglePlay('pause');
  expect(avplay.pause).toHaveBeenCalledTimes(1);
  expect(seekMovie(-10)).toBe(true);
  expect(avplay.seek).toHaveBeenLastCalledWith(0, undefined);
  expect(seekMovie(10)).toBe(true);
  expect(avplay.seek).toHaveBeenLastCalledWith(15, undefined);
  avplay.position.mockReturnValue({ time: 119, duration: 120 });
  seekMovie(10);
  expect(avplay.seek).toHaveBeenLastCalledWith(119, undefined);
  togglePlay('play');
  togglePlay('play');
  expect(avplay.resume).toHaveBeenCalledTimes(1);
  avplay.position.mockReturnValue({ time: 1, duration: 0 });
  expect(seekMovie(10)).toBe(false);
});

it('passes the resume point to Shaka before the video element exposes a duration', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { headers: { 'content-type': 'application/vnd.apple.mpegurl' } })),
  );
  const channel = { ...movie, url: url + '&edition=resume', catalogItem: { id: 123 }, resume: 74 };
  expect(await loadChannel(channel)).toBe(true);
  expect(load).toHaveBeenCalledWith(channel.url, 74, 'application/vnd.apple.mpegurl');
});
