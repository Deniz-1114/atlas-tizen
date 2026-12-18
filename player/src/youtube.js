// YouTube feature: pure helpers used by the hub (rendering) and main.js
// (playback). DOM-free so they can be unit-tested without a browser.

export const YOUTUBE_KINDS = [
  { id: 'home', label: 'Home' },
  { id: 'subscriptions', label: 'Subscriptions' },
  { id: 'recommendations', label: 'For you' },
  { id: 'history', label: 'History' },
  { id: 'watch-later', label: 'Watch Later' },
];

export const YOUTUBE_PAGE_SIZE = 18;

// Map the server-reported YouTube format onto the Shaka MIME hint. The
// /api/youtube/stream route reports "hls" or "mp4" for the chosen source;
// trusting it means the app does not depend on probing an extension-less
// proxied URL, which fails on old TVs (no body reader / no AbortController)
// and leaves Shaka to fail auto-detection — the stream never starts.
export function youtubeFormatMime(format) {
  const f = String(format || '').toLowerCase().trim();
  if (f === 'hls' || f === 'm3u8') return 'application/vnd.apple.mpegurl';
  if (f === 'mp4' || f === 'video/mp4') return 'video/mp4';
  return null;
}

export function youtubeStreamUrl(base, stream) {
  if (!stream || !stream.url) return null;
  if (/^https?:\/\//i.test(stream.url)) return stream.url;
  return base.replace(/\/+$/, '') + stream.url;
}

// The global player starts pessimistically for live IPTV. YouTube HLS has
// several useful rungs, so give its ABR a less restrictive starting estimate
// while retaining the existing TV decoder cap and the user's auto-quality
// preference. Manual variant selection remains available in the quality menu.
export function youtubeAbrConfig(autoQuality = true) {
  return {
    enabled: autoQuality !== false,
    defaultBandwidthEstimate: 2000000,
    switchInterval: 4,
    bandwidthUpgradeTarget: 0.8,
    bandwidthDowngradeTarget: 0.95,
    restrictions: { maxHeight: 1080 },
  };
}

function text(value) {
  return typeof value === 'string' ? value.trim() : String(value || '');
}

// Normalize a server video record (any view kind) into the shape the hub
// renders and the tuner consumes. Returns null for unusable records.
export function normalizeVideo(item) {
  if (!item || typeof item !== 'object') return null;
  const id = text(item.id);
  if (!id || id.length > 64) return null;
  const thumbnail = text(item.thumbnail) || 'https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/hqdefault.jpg';
  return {
    id,
    title: text(item.title) || 'YouTube video',
    channel: text(item.channel),
    channel_id: text(item.channel_id),
    channel_thumbnail: text(item.channel_thumbnail),
    thumbnail,
    duration: text(item.duration),
    published_at: text(item.published_at),
    published_text: text(item.published_text),
    watched_at: text(item.watched_at),
  };
}

export function parseChannel(item) {
  if (!item || typeof item !== 'object') return null;
  const id = text(item.id);
  if (!/^UC[A-Za-z0-9_-]{22}$/.test(id)) return null;
  return {
    id,
    name: text(item.name) || id,
    thumbnail: text(item.thumbnail),
  };
}

export function parseChannelBody(body) {
  if (!body || typeof body !== 'object') return null;
  const channel = parseChannel(body);
  if (!channel) return null;
  const videos = (Array.isArray(body.videos) ? body.videos : []).map(normalizeVideo).filter(Boolean);
  return { ...channel, videos };
}

// Subscriptions come back as a plain channel array rather than a wrapped
// object.
export function parseSubscriptions(body) {
  if (!Array.isArray(body)) return [];
  return body.map(parseChannel).filter(Boolean);
}

export function normalizeVideos(body) {
  if (!Array.isArray(body)) return [];
  return body.map(normalizeVideo).filter(Boolean);
}

export function videoMeta(video) {
  if (!video) return '';
  return [video.channel, video.duration].filter(Boolean).join(' · ');
}

// Published-date label for cards: prefer a valid published_at (same rule as
// the server — web renders the relative time, not the raw timestamp) and
// fall back to the server-provided label.
export function publishedLabel(video) {
  if (!video) return '';
  const at = text(video.published_at);
  if (at) {
    const t = new Date(at).getTime();
    if (Number.isFinite(t) && new Date(t).getUTCFullYear() >= 1970) return agoText(at);
  }
  return text(video.published_text);
}

// Card meta line: channel and published/relative label, like the server's
// YouTube cards (channel + published label; channel link on web).
export function cardMeta(video) {
  if (!video) return '';
  return [text(video.channel), publishedLabel(video)].filter(Boolean).join(' · ');
}

export function sortVideos(videos, by) {
  const list = videos.slice();
  if (by === 'oldest') {
    list.sort((a, b) => new Date(a.published_at || 0) - new Date(b.published_at || 0));
  } else if (by === 'title') {
    list.sort((a, b) => a.title.localeCompare(b.title));
  } else {
    list.sort((a, b) => new Date(b.published_at || 0) - new Date(a.published_at || 0));
  }
  return list;
}

export function filterVideos(videos, range) {
  if (!range || range === 'all') return videos;
  const now = Date.now();
  const span = range === 'month' ? 30 * 24 * 60 * 60 * 1000 : range === 'year' ? 365 * 24 * 60 * 60 * 1000 : 0;
  if (!span) return videos;
  return videos.filter((v) => {
    const t = new Date(v.published_at || 0).getTime();
    return t && now - t <= span;
  });
}

// Relative time label for source timestamps (watched_at, published).
export function agoText(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (seconds < 10) return 'Just now';
  if (seconds < 60) return seconds + 's ago';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + 'm ago';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + 'h ago';
  return new Date(t).toLocaleDateString();
}
