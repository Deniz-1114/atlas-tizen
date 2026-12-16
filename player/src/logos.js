import { atlasParam, atlasStream } from './atlas.js';

export function logoUrl(value, base) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = base ? new URL(value.trim(), base) : new URL(value.trim());
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    // Invalid artwork must not prevent a channel from playing.
  }
  return null;
}

export function logoSources(channel) {
  const supplied = logoUrl(channel.logo);
  const stream = atlasStream(channel.url);
  if (!stream || stream.username || stream.password) return supplied ? [supplied] : [];
  // Some Atlas M3Us advertise /live/logo, but HandleAPI serves /api/live/logo.
  // Keep reverse proxy prefixes and only send the ID, never playback tokens.
  const id = atlasParam(stream, 'id');
  stream.pathname = stream.pathname.replace(/\/live\/stream$/, '/api/live/logo');
  stream.search = '?id=' + encodeURIComponent(id);
  stream.hash = '';
  if (!supplied || supplied === stream.href) return [stream.href];
  return /\/live\/logo$/.test(new URL(supplied).pathname) ? [stream.href, supplied] : [supplied, stream.href];
}

export function channelLogo(channel, observer) {
  const badge = document.createElement('span');
  badge.className = 'station-logo';
  badge.setAttribute('aria-hidden', 'true');
  const words = String(channel.name || 'TV')
    .trim()
    .split(/\s+/);
  badge.textContent = (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
  const sources = logoSources(channel);
  if (!sources.length) return badge;
  const image = document.createElement('img');
  image.alt = '';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  image.onerror = () => {
    if (sources.length) image.src = sources.shift();
    else image.remove();
  };
  image.onload = () => {
    // Atlas returns a transparent 1x1 PNG when a station has no artwork.
    if (image.naturalWidth <= 1 || image.naturalHeight <= 1) return image.onerror();
    badge.classList.add('has-art');
  };
  badge.appendChild(image);
  if (observer) {
    image.dataset.src = sources.shift();
    observer.observe(image);
  } else {
    image.loading = 'lazy';
    image.src = sources.shift();
  }
  return badge;
}
