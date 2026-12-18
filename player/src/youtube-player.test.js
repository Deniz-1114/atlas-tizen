import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  configure: vi.fn(),
  selectVariantTrack: vi.fn(),
  tracks: vi.fn(() => []),
  native: false,
}));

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
      configure(value) {
        mocks.configure(value);
      }
      addEventListener() {}
      async attach() {}
      async unload() {}
      async destroy() {}
      load(...args) {
        return mocks.load(...args);
      }
      getVariantTracks() {
        return mocks.tracks();
      }
      selectVariantTrack(...args) {
        return mocks.selectVariantTrack(...args);
      }
    },
  },
}));

vi.mock('./avplay.js', () => ({
  isAvailable: () => mocks.native,
  stop: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  position: vi.fn(() => ({ time: 0, duration: 120 })),
  seek: vi.fn(() => true),
  onBuffering: vi.fn(),
  onError: vi.fn(),
  play: vi.fn(async () => true),
}));

import * as avplay from './avplay.js';
import { getResolutions, initPlayer, loadChannel, selectResolution, stop } from './player.js';

const channel = {
  name: 'YouTube video',
  url: 'https://atlas.example/proxy/media?u=abc&h=def',
  youtube: true,
  youtubeFormat: 'hls',
  resume: 74,
};
let videoElement;

beforeEach(async () => {
  vi.useFakeTimers();
  mocks.native = false;
  delete channel.resumeApplied;
  mocks.load.mockReset().mockResolvedValue(undefined);
  mocks.configure.mockClear();
  mocks.selectVariantTrack.mockClear();
  mocks.tracks.mockReset().mockReturnValue([]);
  avplay.play.mockClear();
  avplay.seek.mockClear();
  vi.stubGlobal('document', { getElementById: () => null });
  videoElement = {
    addEventListener() {},
    removeEventListener() {},
    load() {},
    pause() {},
    play: vi.fn(() => Promise.resolve()),
    classList: { add() {}, remove() {} },
    paused: false,
    ended: false,
    currentTime: 0,
    readyState: 4,
  };
  await initPlayer(videoElement);
});

afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('starts Shaka YouTube playback at the saved position with better HLS auto quality', async () => {
  expect(await loadChannel(channel)).toBe(true);
  expect(mocks.load).toHaveBeenCalledWith(channel.url, 74, 'application/vnd.apple.mpegurl');
  expect(mocks.configure).toHaveBeenCalledWith(
    expect.objectContaining({
      abr: expect.objectContaining({ defaultBandwidthEstimate: 2000000, switchInterval: 4 }),
    }),
  );
});

it('seeks native YouTube playback to the saved position after its first frame', async () => {
  mocks.native = true;
  const nativeChannel = { ...channel, youtubeFormat: 'mp4' };
  expect(await loadChannel(nativeChannel)).toBe(true);
  expect(avplay.play).toHaveBeenCalledWith(nativeChannel.url, expect.any(Object));
  expect(avplay.seek).toHaveBeenCalledWith(74, expect.any(Function));
});

it('exposes HLS heights and selects a fixed variant or automatic quality', async () => {
  mocks.tracks.mockReturnValue([
    { id: '360', height: 360 },
    { id: '720', height: 720 },
    { id: '720-alt', height: 720 },
    { id: 'audio', height: 0 },
  ]);
  expect(await loadChannel(channel)).toBe(true);
  expect(getResolutions()).toEqual([360, 720]);
  expect(selectResolution(720)).toBe(true);
  expect(mocks.selectVariantTrack).toHaveBeenCalledWith(expect.objectContaining({ height: 720 }), true);
  expect(mocks.configure).toHaveBeenCalledWith({ abr: { enabled: false } });
  expect(selectResolution(2160)).toBe(false);
  expect(selectResolution(null)).toBe(true);
  expect(mocks.configure).toHaveBeenCalledWith({ abr: { enabled: true } });
});

it('does not reapply the original resume point on a reload', async () => {
  const reload = { ...channel };
  expect(await loadChannel(reload)).toBe(true);
  mocks.load.mockClear();
  expect(await loadChannel(reload)).toBe(true);
  expect(mocks.load).toHaveBeenLastCalledWith(reload.url, undefined, 'application/vnd.apple.mpegurl');
});

it('reloads the same YouTube stream at its current position', async () => {
  const reload = { ...channel, url: channel.url + '&reload=current' };
  videoElement.currentTime = 100;
  expect(await loadChannel(reload)).toBe(true);
  mocks.load.mockClear();
  expect(await loadChannel(reload)).toBe(true);
  expect(mocks.load).toHaveBeenLastCalledWith(reload.url, 100, 'application/vnd.apple.mpegurl');
});

it('seeks to the current position when a resumed Shaka stream falls back to AVPlay', async () => {
  mocks.native = true;
  videoElement.currentTime = 100;
  videoElement.requestVideoFrameCallback = vi.fn();
  const fallback = { ...channel, url: channel.url + '&fallback=1' };
  expect(await loadChannel(fallback)).toBe(true);
  await vi.advanceTimersByTimeAsync(12000);
  expect(avplay.play).toHaveBeenCalled();
  expect(avplay.seek).toHaveBeenCalledWith(100, expect.any(Function));
});
