import { afterEach, describe, expect, it, vi } from 'vitest';
import { createYoutubeProgress, progressFromState } from './youtube-progress.js';

const video = { id: 'video-id', title: 'A video', url: 'https://signed.example/private' };

function fakeStorage() {
  const data = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => data.get(key),
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  });
  return data;
}

afterEach(() => vi.unstubAllGlobals());

describe('YouTube TV-local progress', () => {
  it('saves a safe resume record without retaining playback URLs', () => {
    const data = fakeStorage();
    const progress = createYoutubeProgress('https://atlas.example');
    expect(progress.save(video, { time: 65.9, duration: 120 })).toBe(true);
    expect(progress.get(video)).toMatchObject({ id: video.id, type: 'youtube', position: 65, duration: 120 });
    expect(JSON.stringify([...data.values()])).not.toContain('signed.example');
  });

  it('isolates servers and clears finished or invalid positions', () => {
    fakeStorage();
    const first = createYoutubeProgress('https://one.example');
    const second = createYoutubeProgress('https://two.example');
    first.save(video, { time: 30, duration: 120 });
    expect(second.get(video)).toBeUndefined();
    expect(first.save(video, { time: 119, duration: 120 })).toBe(true);
    expect(first.get(video)).toBeUndefined();
    expect(first.save(video, { time: -1, duration: 120 })).toBe(false);
    expect(first.save(video, { time: 10, duration: 0 })).toBe(false);
  });

  it('normalizes invalid and near-end playback states', () => {
    expect(progressFromState({ time: 10, duration: 100 })).toEqual({ position: 10, duration: 100 });
    expect(progressFromState({ time: 95, duration: 100 })).toEqual({ position: 0, duration: 100 });
    expect(progressFromState({ time: Number.NaN, duration: 100 })).toBeNull();
    expect(progressFromState({ time: 10, duration: Number.POSITIVE_INFINITY })).toBeNull();
  });
});
