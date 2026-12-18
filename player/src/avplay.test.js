import { it, afterEach, vi, expect } from 'vitest';
import * as native from './avplay.js';

afterEach(() => {
  native.stop();
  vi.unstubAllGlobals();
});
function fakeTV() {
  const listeners = [];
  const api = {
    open: vi.fn(),
    setListener: (l) => listeners.push(l),
    setDisplayRect: vi.fn(),
    prepareAsync: (ready) => ready(),
    play: vi.fn(),
    stop: vi.fn(),
    close: vi.fn(),
    getCurrentStreamInfo: () => [{ type: 'AUDIO', index: 2 }],
    getTotalTrackInfo: () => [
      { type: 'AUDIO', index: 2, extra_info: '{"language":"eng"}' },
      { type: 'TEXT', index: 4, extra_info: '{"track_lang":"bul"}' },
    ],
    setSelectTrack: vi.fn(),
    setSilentSubtitle: vi.fn(),
  };
  vi.stubGlobal('window', { webapis: { avplay: api } });
  vi.stubGlobal('document', { getElementById: () => ({ classList: { add() {}, remove() {} } }) });
  return { api, listeners };
}
it('ignores callbacks after a source switch and only advances the current episode', async () => {
  const { listeners } = fakeTV();
  const firstEnd = vi.fn(),
    secondEnd = vi.fn();
  const old = native.play('first', { onEnded: firstEnd });
  const current = native.play('second', { onEnded: secondEnd });
  expect(await old).toBe(false);
  listeners[0].onstreamcompleted();
  expect(firstEnd).not.toHaveBeenCalled();
  listeners[1].oncurrentplaytime();
  expect(await current).toBe(true);
  listeners[1].onstreamcompleted();
  expect(secondEnd).toHaveBeenCalledOnce();
});
it('reads native track languages and changes or silences subtitles', async () => {
  const { listeners, api } = fakeTV();
  const result = native.play('video');
  listeners[0].oncurrentplaytime();
  await result;
  expect(native.tracks('AUDIO')).toEqual([{ id: 2, language: 'eng', active: true }]);
  expect(native.tracks('TEXT')[0].language).toBe('bul');
  expect(native.selectTrack('TEXT', 4)).toBe(true);
  expect(api.setSelectTrack).toHaveBeenCalledWith('TEXT', 4);
  native.selectTrack('TEXT', null);
  expect(api.setSilentSubtitle).toHaveBeenLastCalledWith(true);
});

it('uses a positive native seek position when rewinding to the start', async () => {
  const { listeners, api } = fakeTV();
  api.seekTo = vi.fn();
  const result = native.play('video');
  listeners[0].oncurrentplaytime();
  await result;
  expect(native.seek(0)).toBe(true);
  expect(api.seekTo).toHaveBeenCalledWith(1, expect.any(Function), expect.any(Function));
});
