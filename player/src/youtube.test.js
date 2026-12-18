import { describe, it, expect } from 'vitest';
import {
  YOUTUBE_KINDS,
  youtubeStreamUrl,
  youtubeFormatMime,
  normalizeVideo,
  normalizeVideos,
  parseChannel,
  parseChannelBody,
  parseSubscriptions,
  videoMeta,
  publishedLabel,
  cardMeta,
  sortVideos,
  filterVideos,
  agoText,
} from './youtube.js';

const CHANNEL_URL = 'UC' + 'a'.repeat(22);

describe('YOUTUBE_KINDS', () => {
  it('offers the five library views the server supports', () => {
    expect(YOUTUBE_KINDS.map((k) => k.id)).toEqual([
      'home',
      'subscriptions',
      'recommendations',
      'history',
      'watch-later',
    ]);
  });
});

describe('youtubeStreamUrl', () => {
  it('prefixes a relative proxy URL onto the server base', () => {
    expect(youtubeStreamUrl('https://atlas.example.com', { url: '/proxy/media?u=abc&h=def' })).toBe(
      'https://atlas.example.com/proxy/media?u=abc&h=def',
    );
  });

  it('keeps an absolute URL as-is', () => {
    expect(youtubeStreamUrl('https://atlas.example.com', { url: 'https://cdn.example.com/m.m3u8' })).toBe(
      'https://cdn.example.com/m.m3u8',
    );
  });

  it('returns null for a missing URL', () => {
    expect(youtubeStreamUrl('https://atlas.example.com', null)).toBeNull();
    expect(youtubeStreamUrl('https://atlas.example.com', {})).toBeNull();
  });
});

describe('youtubeFormatMime', () => {
  it('maps hls to the Shaka HLS MIME hint', () => {
    expect(youtubeFormatMime('hls')).toBe('application/vnd.apple.mpegurl');
    expect(youtubeFormatMime('m3u8')).toBe('application/vnd.apple.mpegurl');
    expect(youtubeFormatMime('HLS')).toBe('application/vnd.apple.mpegurl');
  });

  it('maps mp4 to video/mp4', () => {
    expect(youtubeFormatMime('mp4')).toBe('video/mp4');
    expect(youtubeFormatMime('video/mp4')).toBe('video/mp4');
  });

  it('returns null for unknown or missing formats', () => {
    expect(youtubeFormatMime('')).toBeNull();
    expect(youtubeFormatMime(undefined)).toBeNull();
    expect(youtubeFormatMime('dash')).toBeNull();
    expect(youtubeFormatMime('ts')).toBeNull();
  });
});

describe('normalizeVideo', () => {
  it('maps a server record to a renderable shape', () => {
    const v = normalizeVideo({
      id: 'dQw4w9WgXcQ',
      title: '  Never Gonna Give You Up  ',
      channel: 'Rick Astley',
      channel_id: CHANNEL_URL,
      channel_thumbnail: 'https://yt3.googleusercontent.com/abc',
      thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      duration: '3:33',
      published_at: '2026-01-02T00:00:00Z',
      published_text: '4 years ago',
      watched_at: '2026-12-01T00:00:00Z',
    });
    expect(v).toMatchObject({
      id: 'dQw4w9WgXcQ',
      title: 'Never Gonna Give You Up',
      channel: 'Rick Astley',
      channel_id: CHANNEL_URL,
      thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      duration: '3:33',
      published_text: '4 years ago',
      watched_at: '2026-12-01T00:00:00Z',
    });
  });

  it('falls back to the standard thumbnail and default title', () => {
    const v = normalizeVideo({ id: 'dQw4w9WgXcQ' });
    expect(v.thumbnail).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    expect(v.title).toBe('YouTube video');
  });

  it('rejects records without a usable id', () => {
    expect(normalizeVideo(null)).toBeNull();
    expect(normalizeVideo({})).toBeNull();
    expect(normalizeVideo({ id: ' ' })).toBeNull();
    expect(normalizeVideo({ id: 'x'.repeat(65) })).toBeNull();
  });
});

describe('normalizeVideos', () => {
  it('drops invalid entries and keeps valid ones', () => {
    const videos = normalizeVideos([{ id: 'dQw4w9WgXcQ', title: 'A' }, { id: '', title: 'B' }, null, { id: 'abc' }]);
    expect(videos.map((v) => v.id)).toEqual(['dQw4w9WgXcQ', 'abc']);
  });

  it('returns an empty list for non-arrays', () => {
    expect(normalizeVideos(undefined)).toEqual([]);
    expect(normalizeVideos({})).toEqual([]);
  });
});

describe('parseChannel', () => {
  it('accepts a valid 24-character UC id', () => {
    expect(
      parseChannel({ id: CHANNEL_URL, name: '  Example Channel ', thumbnail: 'https://yt3.googleusercontent.com/a' }),
    ).toEqual({ id: CHANNEL_URL, name: 'Example Channel', thumbnail: 'https://yt3.googleusercontent.com/a' });
  });

  it('rejects invalid channel ids', () => {
    expect(parseChannel({ id: 'UC' })).toBeNull();
    expect(parseChannel({ id: CHANNEL_URL + 'X' })).toBeNull();
    expect(parseChannel({ id: 'XX' + 'a'.repeat(22) })).toBeNull();
    expect(parseChannel(null)).toBeNull();
  });
});

describe('parseChannelBody', () => {
  it('parses a full server response including videos', () => {
    const body = {
      id: CHANNEL_URL,
      name: 'Example',
      thumbnail: 'https://yt3.googleusercontent.com/a',
      videos: [
        { id: 'dQw4w9WgXcQ', title: 'One' },
        { id: '', title: 'bad' },
        { id: 'abc', title: 'Three' },
      ],
    };
    const channel = parseChannelBody(body);
    expect(channel.id).toBe(CHANNEL_URL);
    expect(channel.name).toBe('Example');
    expect(channel.videos.map((v) => v.title)).toEqual(['One', 'Three']);
  });

  it('returns null for a non-channel response', () => {
    expect(parseChannelBody({ id: 'nope' })).toBeNull();
    expect(parseChannelBody(null)).toBeNull();
  });
});

describe('parseSubscriptions', () => {
  it('drops invalid entries and keeps channels with valid ids', () => {
    const channels = parseSubscriptions([
      { id: CHANNEL_URL, name: 'Good', thumbnail: 'https://yt3.googleusercontent.com/a' },
      { id: 'nope', name: 'Bad' },
      null,
    ]);
    expect(channels).toEqual([{ id: CHANNEL_URL, name: 'Good', thumbnail: 'https://yt3.googleusercontent.com/a' }]);
  });
});

describe('videoMeta', () => {
  it('joins channel and duration with a separator', () => {
    expect(videoMeta({ channel: 'Rick', duration: '3:33' })).toBe('Rick · 3:33');
  });

  it('omits missing parts', () => {
    expect(videoMeta({ channel: 'Rick' })).toBe('Rick');
    expect(videoMeta({})).toBe('');
  });
});

describe('sortVideos', () => {
  const older = { id: 'a', title: 'B', published_at: '2026-01-10T00:00:00Z' };
  const newer = { id: 'b', title: 'A', published_at: '2026-06-10T00:00:00Z' };

  it('defaults to newest first', () => {
    expect(sortVideos([older, newer]).map((v) => v.id)).toEqual(['b', 'a']);
  });

  it('sorts by title when requested', () => {
    expect(sortVideos([older, newer], 'title').map((v) => v.id)).toEqual(['b', 'a']);
  });

  it('sorts oldest first when requested', () => {
    expect(sortVideos([older, newer], 'oldest').map((v) => v.id)).toEqual(['a', 'b']);
  });

  it('does not mutate the input array', () => {
    const list = [older, newer];
    sortVideos(list);
    expect(list.map((v) => v.id)).toEqual(['a', 'b']);
  });
});

describe('filterVideos', () => {
  it('returns all videos for an unknown or empty range', () => {
    expect(filterVideos([{ published_at: '2026-01-01T00:00:00Z' }], 'nope')).toHaveLength(1);
    expect(filterVideos([{ published_at: '2026-01-01T00:00:00Z' }], '')).toHaveLength(1);
  });

  it('keeps only recent videos for month/year', () => {
    const now = Date.now();
    const recent = { published_at: new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString() };
    const old = { published_at: new Date(now - 350 * 24 * 60 * 60 * 1000).toISOString() };
    expect(filterVideos([recent, old], 'month')).toHaveLength(1);
    expect(filterVideos([recent, old], 'year')).toHaveLength(2);
  });
});

describe('agoText', () => {
  it('returns Just now for recent timestamps', () => {
    expect(agoText(new Date(Date.now() - 5000).toISOString())).toBe('Just now');
  });

  it('returns minutes and hours', () => {
    expect(agoText(new Date(Date.now() - 5 * 60 * 1000).toISOString())).toMatch(/^5m ago$/);
    expect(agoText(new Date(Date.now() - 3 * 3600 * 1000).toISOString())).toMatch(/^3h ago$/);
  });

  it('returns an empty string for invalid timestamps', () => {
    expect(agoText('not-a-date')).toBe('');
    expect(agoText('')).toBe('');
  });
});

describe('publishedLabel', () => {
  it('prefers a valid published_at over the server-provided text', () => {
    const recent = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    expect(publishedLabel({ published_at: recent, published_text: '2 minutes ago' })).toBe('2m ago');
  });

  it('falls back to published_text when there is no usable timestamp', () => {
    expect(publishedLabel({ published_at: '', published_text: '4 years ago' })).toBe('4 years ago');
    expect(publishedLabel({ published_at: 'not-a-date', published_text: '4 years ago' })).toBe('4 years ago');
  });

  it('returns an empty string when neither source is usable', () => {
    expect(publishedLabel({ published_text: '' })).toBe('');
    expect(publishedLabel(null)).toBe('');
  });
});

describe('cardMeta', () => {
  it('joins the channel and the published label', () => {
    const recent = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    expect(cardMeta({ channel: 'Rick Astley', published_at: recent })).toBe('Rick Astley · 2m ago');
    expect(cardMeta({ channel: 'Rick Astley', published_at: '', published_text: '4 years ago' })).toBe(
      'Rick Astley · 4 years ago',
    );
  });

  it('returns empty string when neither part exists', () => {
    expect(cardMeta({ channel: '' })).toBe('');
    expect(cardMeta(null)).toBe('');
  });
});
