import { afterEach, expect, it, vi } from 'vitest';
import { logoSources, logoUrl } from './logos.js';
import { fetchPlaylist, parseM3u } from './utils.js';
import { liveEntries, withLiveLogos } from './catalog.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const base = 'https://tv.local/atlas';
const url = base + '/live/stream?id=tv%3AA%2BB&source=HD&token=private';
const proxy = base + '/api/live/logo?id=tv%3AA%2BB';

it('uses the Atlas API logo route with the full channel ID but no playback parameters', () => {
  const logo = base + '/live/logo?id=tv%3AA%2BB';
  expect(logoSources({ url, logo })).toEqual([proxy, logo]);
  expect(logoSources({ url })).toEqual([proxy]);
  expect(logoSources({ url, logo: proxy })).toEqual([proxy]);
});

it('keeps direct and relative playlist artwork and does not rewrite playback URLs', () => {
  const [ch] = parseM3u(
    `#EXTM3U
#EXTINF:-1 tvg-logo="icons/Test One.png?a=1&amp;b=2",Test
${url}`,
    base + '/live.m3u',
  );
  expect(logoSources(ch)).toEqual([base + '/icons/Test%20One.png?a=1&b=2', proxy]);
  expect(ch.url).toBe(url);
  expect(logoUrl('//cdn.example/logo.png', base)).toBe('https://cdn.example/logo.png');
});

it('supports authenticated channel metadata and ordinary channels without artwork', () => {
  const [ch] = liveEntries(base, { channels: [{ id: 'tv:A+B', name: 'News', logo: '/news.png' }] });
  expect(logoSources(ch)).toEqual(['https://tv.local/news.png', proxy]);
  expect(logoSources({ url: 'https://example.com/stream' })).toEqual([]);
});

it('does not load non-web URLs or URLs with embedded credentials', () => {
  for (const logo of ['javascript:alert(1)', 'file:///tmp/logo.png', 'https://me:password@example.com/icon', '']) {
    expect(logoUrl(logo, base)).toBeNull();
  }
});

it('matches Android artwork by stream ID without losing playlist groups or pinned sources', async () => {
  const direct = 'https://raw.githubusercontent.com/falsisdev/anthology/main/assets/canli/trt1.png';
  const m3u = `#EXTM3U
#EXTINF:-1 tvg-id="A+B" tvg-logo="${base}/live/logo?id=tv%3AA%2BB" group-title="Favorites",Custom
${url}
#EXTINF:-1 tvg-logo="https://cdn.example/other.png",Other
${base}/live/stream?id=other`;
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response(m3u))
    .mockResolvedValueOnce(
      Response.json({
        channels: [
          { id: 'other', logo: '' },
          { id: 'tv:A+B', name: 'TRT 1', logo: direct },
        ],
      }),
    );
  vi.stubGlobal('fetch', request);
  const [first, other] = await fetchPlaylist(base + '/live.m3u?token=private');
  expect(request.mock.calls[1][0]).toBe(base + '/api/live/channels');
  expect(first).toMatchObject({ name: 'Custom', group: 'Favorites', url, logo: direct });
  expect(logoSources(first)).toEqual([direct, proxy]);
  expect(other.logo).toBe('https://cdn.example/other.png');
});

it('keeps playback available on timeout without AbortController and skips unrelated playlists', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('AbortController', undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => {})),
  );
  const channels = [{ url, logo: proxy }];
  expect(await withLiveLogos(channels, base + '/radio.m3u')).toBe(channels);
  await withLiveLogos([{ url: 'https://example.org/a.ts' }], base + '/live.m3u');
  expect(fetch).not.toHaveBeenCalled();
  const result = withLiveLogos(channels, base + '/live.m3u');
  await vi.advanceTimersByTimeAsync(3000);
  expect(await result).toBe(channels);
});
