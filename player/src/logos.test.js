import { expect, it } from 'vitest';
import { logoSources, logoUrl } from './logos.js';
import { parseM3u } from './utils.js';
import { liveEntries } from './catalog.js';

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
