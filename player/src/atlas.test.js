import { afterEach, describe, expect, it, vi } from 'vitest';
import { atlasParam, requestSources, atlasStream, sourcePlaybackUrl, discoverSources, sourceDetails } from './atlas.js';
import { parseM3u } from './utils.js';

const base = 'http://atlas.local:8085/prefix';
const url = `${base}/live/stream?id=tv%3Anews%2B1&token=abc`;
const stream = atlasStream(url);

afterEach(() => vi.unstubAllGlobals());

describe('Atlas live sources', () => {
  it('only enables discovery for live stream URLs with a channel id', () => {
    for (const other of ['broken', `${base}/live/stream`, `${base}/channel.m3u8?id=1`, `${base}/live.m3u`]) {
      expect(atlasStream(other)).toBeNull();
    }
  });

  it('discovers by the full stream id from a normal single-entry M3U', async () => {
    const [channel] = parseM3u(`#EXTM3U\n#EXTINF:-1 tvg-id="news",News\n${url}\n`);
    const source = { name: 'News + HD', quality: '1080p', alive: true, latency_ms: 120 };
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ sources: [null, {}, source] }) });
    vi.stubGlobal('fetch', fetcher);
    const { signal } = new AbortController();
    expect(await discoverSources(atlasStream(channel.url), signal)).toEqual([source]);
    expect(fetcher).toHaveBeenCalledWith(`${base}/api/live/sources?id=tv%3Anews%2B1&token=abc`, { signal });
    expect(sourceDetails(source)).toBe('1080p · Online · 120 ms');
  });

  it('switches by exact name, preserving unrelated parameters and original playlist identity', () => {
    const original = atlasStream(url + '&src=1&source=Old');
    const name = 'Çanlı A+B & 2';
    const selected = atlasStream(sourcePlaybackUrl(original, name));
    expect(selected.searchParams.getAll('source')).toEqual([name]);
    expect(selected.searchParams.has('src')).toBe(false);
    expect(sourcePlaybackUrl(selected, '')).toBe(url);
    expect(original.searchParams.get('source')).toBe('Old');
  });

  it('handles empty results and HTTP errors differently', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({ ok: true, json: async () => ({ sources: null }) })
        .mockResolvedValueOnce({ ok: false }),
    );
    expect(await discoverSources(stream)).toEqual([]);
    await expect(discoverSources(stream)).rejects.toThrow();
  });
});

describe('older Samsung browsers', () => {
  it('discovers and switches without URL.searchParams or AbortController', async () => {
    vi.stubGlobal(
      'URL',
      class extends URL {
        get searchParams() {
          throw new Error('not supported');
        }
      },
    );
    vi.stubGlobal('AbortController', undefined);
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ sources: [{ name: 'A + B' }] }) }));
    vi.stubGlobal('fetch', fetcher);
    const original = atlasStream(url + '&source=First+HD&src=1');
    expect(atlasParam(original, 'source')).toBe('First HD');
    expect(await requestSources(original).result).toEqual([{ name: 'A + B' }]);
    expect(fetcher).toHaveBeenCalledWith(`${base}/api/live/sources?id=tv%3Anews%2B1&token=abc`, {});
    const selected = atlasStream(sourcePlaybackUrl(original, 'A + B'));
    expect(atlasParam(selected, 'source')).toBe('A + B');
    expect(sourcePlaybackUrl(selected, '')).toBe(url);
  });

  it('allows dismissal and timeout even when fetch cannot abort', async () => {
    vi.stubGlobal('AbortController', undefined);
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    vi.useFakeTimers();
    try {
      const first = requestSources(stream);
      first.abort();
      await expect(first.result).rejects.toThrow('cancelled');
      const second = requestSources(stream);
      vi.advanceTimersByTime(20000);
      await expect(second.result).rejects.toThrow('cancelled');
    } finally {
      vi.useRealTimers();
    }
  });
});
