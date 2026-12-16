import { channelLogo } from './logos.js';
import { scrollChildIntoView } from './utils.js';
import {
  libraryChannel,
  liveEntries,
  liveSections,
  libraryTitles,
  catalogRequest,
  collection,
  displayTitle,
  identity,
  movieChannel,
  sourceOptions,
  stationItem,
} from './catalog.js';
import { fetchPlaylistEntry, escapeHtml } from './utils.js';
import { ICONS } from './icons.js';
import { getSettings, getHiddenGroups } from './config.js';
import {
  YOUTUBE_KINDS,
  YOUTUBE_PAGE_SIZE,
  videoMeta,
  agoText,
  cardMeta,
  normalizeVideos,
  parseChannelBody,
  parseSubscriptions,
} from './youtube.js';
import './hub.css';

const icons = {
  Home: 'M3 10L12 3L21 10V21H15V14H9V21H3Z',
  YouTube: 'M4 5H20V19H4ZM9 8.6L16 12L9 15.4Z',
  'Live TV': 'M2 7H22V21H2ZM7 2L12 7L17 2M9 11L15 14L9 17Z',
  Radio: 'M3 8L20 2M3 8H21V21H3ZM6 12H11M6 16H10M19 15A3 3 0 1 1 13 15A3 3 0 1 1 19 15',
  Settings: 'M3 6H8M12 6H21M3 18H13M17 18H21M8 4H12V8H8ZM13 16H17V20H13Z',
};
// Rail order: Home (with the search bar), YouTube, Live TV, Radio, Settings.
const sections = ['Home', 'YouTube', 'Live TV', 'Radio', 'Settings'];
const feeds = {
  'Live TV': 'live.m3u',
  Radio: 'radio.m3u',
  'Movies & Series': 'playlist.m3u',
  'Local Media': 'media.m3u',
};
function node(parent, tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text != null) el.textContent = text;
  parent.appendChild(el);
  return el;
}
function stamp(t) {
  return Math.floor(t / 60) + ':' + ('0' + Math.floor(t % 60)).slice(-2);
}
// Collapsible rail: persisted so the toggle survives page navigations.
const RAIL_COLLAPSED_KEY = 'atlas:hub-rail-collapsed';
const CHEVRON_LEFT = '<svg viewBox="0 0 24 24"><path d="M15 6L9 12L15 18"/></svg>';
const CHEVRON_RIGHT = '<svg viewBox="0 0 24 24"><path d="M9 6L15 12L9 18"/></svg>';
const POWER_ICON =
  '<svg class="hub-signout-icon" viewBox="0 0 24 24"><path d="M12 3v7M6.7 5.9a7 7 0 1 0 10.6 0"/></svg>';
function readRailCollapsed() {
  try {
    return localStorage.getItem(RAIL_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}
function writeRailCollapsed(value) {
  try {
    localStorage.setItem(RAIL_COLLAPSED_KEY, value ? '1' : '0');
  } catch {
    // Storage is optional — keep the in-memory toggle working without it.
  }
}

// A page stack stores focus and lightweight route data, not detached DOM trees.
export function createHub(base, entries, actions, session = null) {
  const scope = session ? JSON.stringify([base, session.id]) : base;
  const root = document.getElementById('atlas-hub');
  const saved = collection(scope, 'saved'),
    history = collection(scope, 'history');
  const favorites = collection(scope, 'stations');
  const recent = collection(scope, 'recent');
  const searches = collection(scope, 'searches');
  const available = Object.keys(feeds).filter((k) => entries.some((e) => e.url === base + '/' + feeds[k]));
  const nav = sections.filter((k) => !feeds[k] || available.includes(k));
  async function api(route, params, options, timeoutMs) {
    const ticket = epoch;
    try {
      return session
        ? await session.request(route, params, options, timeoutMs)
        : await catalogRequest(base, route, params, options || {}, timeoutMs);
    } catch (error) {
      if (session && error.status === 401 && visible() && ticket === epoch) actions.signOut(true);
      throw error;
    }
  }
  const stack = [{ name: 'Home' }];
  let page,
    rail,
    body,
    rows,
    menu,
    selected,
    epoch = 0,
    home,
    homeTime = 0,
    verifiedAt = Date.now();
  // Some Tizen versions lack native lazy loading. Observe posters inside
  // the scrolling rows and disconnect before replacing the page.
  const observer =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting && !(entry.intersectionRatio > 0)) continue;
              const image = entry.target;
              observer.unobserve(image);
              if (root.contains(image)) image.src = image.dataset.src;
            }
          },
          { rootMargin: '180px' },
        )
      : null;
  function art(parent, src, cls) {
    if (!/^https?:\/\//i.test(src)) return;
    const image = node(parent, 'img', cls);
    image.alt = '';
    image.decoding = 'async';
    image.onerror = () => {
      image.remove();
      parent.classList.remove('has-poster');
    };
    parent.classList.add('has-poster');
    if (observer && cls !== 'hub-bg') {
      image.dataset.src = src;
      observer.observe(image);
    } else {
      image.loading = cls === 'hub-bg' ? 'eager' : 'lazy';
      image.src = src;
    }
  }
  function visible() {
    return !root.classList.contains('hidden');
  }
  function hide() {
    epoch++;
    root.classList.add('hidden');
    if (root.contains(document.activeElement)) document.activeElement.blur();
    // Release poster images while the TV decodes a stream.
    if (observer) observer.disconnect();
    root.textContent = '';
    rows = [];
    menu = [];
    selected = null;
    body = null;
    rail = null;
  }
  function focus(r, c) {
    if (selected) selected.classList.remove('hub-focus');
    const line = r < 0 ? menu : rows[r];
    if (!line || !line.length) {
      if (selected) selected.classList.add('hub-focus');
      return;
    }
    page.r = r;
    page.c = Math.min(Math.max(0, c), line.length - 1);
    selected = line[page.c];
    selected.classList.add('hub-focus');
    if (selected.tagName === 'INPUT' && document.activeElement !== selected) selected.focus();
    if (document.activeElement !== selected && root.contains(document.activeElement)) document.activeElement.blur();
    if (r >= 0) {
      const row = selected.parentElement;
      if (selected.offsetLeft < row.scrollLeft) row.scrollLeft = selected.offsetLeft;
      else if (selected.offsetLeft + selected.offsetWidth > row.scrollLeft + row.clientWidth)
        row.scrollLeft = selected.offsetLeft + selected.offsetWidth - row.clientWidth;
      if (r === 0) body.scrollTop = 0;
      else scrollChildIntoView(body, selected);
    }
  }
  function go(next, replace = false) {
    if (replace) stack.pop();
    stack.push(next);
    show();
  }
  function back() {
    if (stack.length > 1) {
      stack.pop();
      show();
    } else if (page.name === 'YouTube' || page.name === 'Home') {
      if (page.r !== -1) focus(-1, Math.max(0, nav.indexOf(stack[0].name)));
      else actions.exit();
    } else go({ name: 'Home' }, true);
  }
  function line(label, cls = '') {
    if (label) node(body, 'h2', '', label);
    const tray = node(body, 'div', 'hub-line ' + cls),
      r = rows.length;
    const cells = [];
    rows.push(cells);
    // `html` marks a label that embeds static inline SVG markup (icons) —
    // server-provided text must stay on the textContent path.
    return (label, action, kind = 'hub-action', html = false) => {
      const c = cells.length;
      const b = node(tray, 'button', kind);
      if (html) b.innerHTML = label;
      else b.textContent = label;
      b.type = 'button';
      cells.push(b);
      b.onclick = () => {
        focus(r, c);
        action(b);
      };
      return b;
    };
  }
  function hero(item, cta) {
    const cover = node(body, 'div', 'hub-hero');
    art(cover, item.backdrop_url || item.poster_url, 'hub-bg');
    const info = node(cover, 'div', 'hub-info');
    const kicker = node(info, 'div', 'hub-kicker');
    kicker.innerHTML = [
      escapeHtml(String(item.episode ? 'Episode' : item.type || 'Featured')),
      item.year ? escapeHtml(String(item.year)) : '',
      item.rating > 0 ? ICONS.star + ' ' + escapeHtml(Number(item.rating).toFixed(1)) : '',
      item.runtime ? escapeHtml(String(item.runtime)) + ' min' : '',
      ...(item.genres || []).slice(0, 2).map((g) => escapeHtml(String(g))),
    ]
      .filter(Boolean)
      .join('   ·   ');
    node(info, 'h1', '', displayTitle(item));
    node(info, 'p', '', item.overview || '');
    if (cta) {
      const add = line('', 'hub-hero-actions');
      const previous = history.find(item);
      const at = (previous && previous.position) || 0;
      if (at) add(ICONS.play + ' Resume  ' + stamp(at), () => launch(item, {}, at), 'hub-action hub-play-btn', true);
      add(ICONS.play + ' Play', () => launch(item, {}, 0), 'hub-action hub-play-btn', true);
      add('More info ' + ICONS.chevronRight, () => details(item), 'hub-action hub-info-btn', true);
    }
  }
  function details(item) {
    go({ name: 'Details', item });
  }
  function posters(title, items) {
    if (!items || !items.length) return;
    const add = line(title, 'hub-posters');
    for (const item of items.slice(0, 18)) {
      const b = add('', () => details(item), 'hub-card');
      const frame = node(b, 'div', 'hub-frame');
      node(frame, 'span', '', displayTitle(item));
      art(frame, item.poster_url, 'hub-poster');
      if (item.position > 0 && item.duration)
        node(frame, 'i', 'hub-meter').style.width = Math.min(100, (item.position / item.duration) * 100) + '%';
      node(b, 'strong', '', displayTitle(item));
      node(b, 'small', '', [item.year, item.type].filter(Boolean).join(' · '));
    }
  }
  function launch(item, source, resume) {
    if (page.name === 'Sources') stack.pop();
    hide();
    const prefs = getSettings();
    if (!source.provider_id)
      source = { quality: prefs.movieQuality || 'auto', audio_type: prefs.movieAudio === 'tr' ? 'dub' : 'auto' };
    actions.play([movieChannel(base, item, source, resume)], 0);
  }
  function playButtons(item) {
    const add = line('');
    const previous = history.find(item);
    const at = (previous && previous.position) || 0;
    if (at) add(ICONS.play + ' Resume  ' + stamp(at), () => launch(item, {}, at), 'hub-action', true);
    add(ICONS.play + (at ? ' Start over' : ' Play'), () => launch(item, {}, 0), 'hub-action', true);
    add('Choose source', () => go({ name: 'Sources', item, at }));
    return add;
  }
  function bookmark(add, item) {
    const label = () => (saved.find(item) ? ICONS.check + ' In My List' : '+  My List');
    add(
      label(),
      (b) => {
        b.innerHTML = saved.update(item, !!saved.find(item)) ? label() : 'Storage full';
      },
      'hub-action',
      true,
    );
  }
  function grid(items) {
    // Older TV engines ignore loading=lazy. Limit the number of images and
    // detached event handlers even for very large server libraries.
    const offset = page.offset || 0;
    const limit = Math.min(items.length, offset + 24);
    for (let i = offset; i < limit; i += 6) posters('', items.slice(i, i + 6));
    if (items.length <= 24) return;
    const add = line(`${offset + 1}–${limit} of ${items.length}`);
    const move = (offset) => go({ ...page, offset, r: 0, c: 0 }, true);
    if (offset) add('Previous', () => move(offset - 24));
    if (limit < items.length) add('Next', () => move(limit));
  }
  function liveDirectory(list) {
    const sections = liveSections(list);
    if (sections.length < 2) {
      channelRows(list.length && list[0].group ? sections[0].label : 'Live TV', list);
      return;
    }
    node(body, 'h1', '', 'Live TV');
    const open = (label, stations) => go({ name: 'Live TV', label, stations });
    line('')('All Channels  ·  ' + list.length, () => open('All Channels', list));
    for (let i = 0; i < sections.length; i += 3) {
      const add = line(i === 0 ? 'Channel sections' : '');
      for (const { label, stations } of sections.slice(i, i + 3)) {
        const button = add('', () => open(label, stations), 'hub-section');
        node(button, 'strong', '', label);
        node(button, 'small', '', stations.length + (stations.length === 1 ? ' channel' : ' channels'));
      }
    }
  }
  function channelRows(name, list) {
    if (!list.length) return;
    const offset = feeds[page.name] ? page.offset || 0 : 0;
    for (let i = offset; i < Math.min(list.length, offset + 36); i += 4) {
      const add = line(i === offset ? name : '');
      list.slice(i, i + 4).forEach((ch, j) => {
        const b = add(
          '',
          () => {
            hide();
            actions.play(list, i + j);
          },
          'hub-station',
        );
        if (ch.station) b.appendChild(channelLogo(ch, observer));
        else art(b, ch.logo, 'hub-logo');
        node(b, 'strong', '', ch.name);
        node(b, 'small', '', ch.group || name);
      });
    }
    if (list.length > 36) {
      const add = line('');
      if (offset) add('Previous', () => go({ ...page, offset: offset - 36, r: 0, c: 0 }, true));
      if (offset + 36 < list.length) add('Next', () => go({ ...page, offset: offset + 36, r: 0, c: 0 }, true));
    }
  }
  function searchBox() {
    const row = node(body, 'div', 'hub-line hub-search-bar');
    const input = node(row, 'input', 'hub-query hub-query-pill');
    input.id = 'hub-search';
    input.placeholder = 'Search movies, series, channels and radio';
    input.value = page.q || '';
    const submit = () => {
      const q = input.value.trim();
      if (q) {
        searches.update({ type: 'search', id: q.toLowerCase(), title: q });
        // Keep Home as the base of the stack: search is a Home action, so
        // Back returns to the Home menu. Re-searches replace the stale page.
        const replace = stack[stack.length - 1].name === 'Search';
        go({ name: 'Search', q, r: 1, c: 0 }, replace);
      }
    };
    input.onclick = () => {
      focus(0, 0);
      input.focus();
    };
    input.onkeydown = (e) => {
      if (e.keyCode === 13 || e.key === 'Enter') {
        e.preventDefault();
        input.blur();
        submit();
      } else if (e.keyCode === 10009 || e.key === 'Escape' || e.key === 'GoBack') {
        e.preventDefault();
        input.blur();
      } else if (e.key === 'ArrowDown' || e.keyCode === 40) {
        e.preventDefault();
        input.blur();
        focus(0, 1);
      }
    };
    const button = node(row, 'button', 'hub-action', 'Search');
    button.onclick = submit;
    rows.push([input, button]);
  }
  // Local helper: POST a JSON body through the session-aware request path.
  function ytPost(route, body) {
    return api(
      route,
      {},
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
  }

  function ytDelete(route, params) {
    return api(route, params, { method: 'DELETE' });
  }

  function videoCardJson(video) {
    return {
      id: video.id,
      title: video.title,
      channel: video.channel,
      channel_id: video.channel_id,
      channel_thumbnail: video.channel_thumbnail,
      thumbnail: video.thumbnail,
      duration: video.duration,
      published_at: video.published_at,
      published_text: video.published_text,
    };
  }

  function ytKindLabel(kind) {
    const found = YOUTUBE_KINDS.find((k) => k.id === kind);
    return found ? found.label : 'YouTube';
  }

  function ytSearchBar() {
    const row = node(body, 'div', 'hub-line hub-yt-search');
    const input = node(row, 'input', 'hub-query hub-query-pill');
    input.id = 'hub-yt-search';
    input.placeholder = 'Search videos, channels and topics';
    input.value = page.q || '';
    const submit = () => {
      const query = input.value.trim();
      if (query) {
        input.blur();
        go({ name: 'YouTube', view: 'search', q: query, r: 1, c: 0 }, true);
      }
    };
    input.onclick = () => {
      focus(0, 0);
      input.focus();
    };
    input.onkeydown = (e) => {
      if (e.keyCode === 13 || e.key === 'Enter') {
        e.preventDefault();
        input.blur();
        submit();
      } else if (e.keyCode === 10009 || e.key === 'Escape' || e.key === 'GoBack') {
        e.preventDefault();
        input.blur();
      } else if (e.key === 'ArrowDown' || e.keyCode === 40) {
        e.preventDefault();
        input.blur();
        focus(0, 1);
      }
    };
    const button = node(row, 'button', 'hub-action', 'Search');
    button.onclick = submit;
    rows.push([input, button]);
  }

  function ytSubNav(view) {
    const add = line('', 'hub-sub-nav');
    for (const kind of YOUTUBE_KINDS) {
      const button = add(kind.label, () => {
        if (view !== kind.id) go({ name: 'YouTube', view: kind.id, r: 2, c: 0 }, true);
      });
      if (view === kind.id) button.classList.add('hub-active');
    }
  }

  function ytCard(add, video, meta, channelFollowed) {
    const b = add(
      '',
      () => go({ name: 'YouTube', view: 'video', video, r: 0, c: 0, channelFollowed: !!channelFollowed }),
      'hub-card hub-yt-card',
    );
    const frame = node(b, 'div', 'hub-frame hub-yt-frame');
    node(frame, 'span', '', video.title);
    art(frame, video.thumbnail, 'hub-poster');
    if (video.duration) node(frame, 'i', 'hub-duration', video.duration);
    const info = node(b, 'div', 'hub-yt-info');
    node(info, 'strong', '', video.title);
    const metaEl = node(info, 'span', 'hub-yt-meta');
    const avatar = String(video.channel_thumbnail || '').trim();
    if (/^https?:\/\//i.test(avatar)) {
      const av = node(metaEl, 'img', 'hub-yt-avatar');
      av.alt = '';
      av.decoding = 'async';
      av.loading = 'lazy';
      av.src = avatar;
    }
    node(metaEl, 'span', '', meta || videoMeta(video));
  }

  function ytGrid(videos, meta, channelFollowed) {
    const offset = page.offset || 0;
    const limit = Math.min(videos.length, offset + YOUTUBE_PAGE_SIZE);
    for (let i = offset; i < limit; i += 6) {
      const add = line('');
      for (const video of videos.slice(i, i + 6)) ytCard(add, video, meta ? meta(video) : null, channelFollowed);
    }
    if (videos.length > YOUTUBE_PAGE_SIZE) {
      const add = line('');
      if (offset) add('Previous', () => go({ ...page, offset: offset - YOUTUBE_PAGE_SIZE, r: 0, c: 0 }, true));
      if (limit < videos.length) add('Next', () => go({ ...page, offset: limit, r: 0, c: 0 }, true));
    }
  }

  function ytChannelCard(add, channel, following) {
    const b = add(
      '',
      () => go({ name: 'YouTube', view: 'channel', channel, following: !!following, r: 0, c: 0 }),
      'hub-card hub-yt-card',
    );
    const frame = node(b, 'div', 'hub-frame hub-yt-frame hub-yt-avatar');
    node(frame, 'span', '', channel.name);
    art(frame, channel.thumbnail, 'hub-poster hub-yt-avatar');
    const info = node(b, 'div', 'hub-yt-info');
    node(info, 'strong', '', channel.name);
    node(info, 'small', '', following ? 'Following' : 'Channel');
  }

  function ytChannelGrid(channels, following) {
    const offset = page.offset || 0;
    const limit = Math.min(channels.length, offset + YOUTUBE_PAGE_SIZE);
    for (let i = offset; i < limit; i += 6) {
      const add = line('');
      for (const channel of channels.slice(i, i + 6)) ytChannelCard(add, channel, following);
    }
    if (channels.length > YOUTUBE_PAGE_SIZE) {
      const add = line('');
      if (offset) add('Previous', () => go({ ...page, offset: offset - YOUTUBE_PAGE_SIZE, r: 0, c: 0 }, true));
      if (limit < channels.length) add('Next', () => go({ ...page, offset: limit, r: 0, c: 0 }, true));
    }
  }

  async function ytVideos(view, ticket) {
    const body = await api('youtube/library', { kind: view });
    if (ticket !== epoch) return null;
    if (view === 'subscriptions') return { kind: 'channels', items: parseSubscriptions(body) };
    return { kind: 'videos', items: normalizeVideos(body) };
  }

  async function ytSearch(q, ticket) {
    // YouTube search can take up to ~18s server-side — allow it to finish.
    const body = await api('youtube/search', { q }, null, 20000);
    if (ticket !== epoch) return null;
    return normalizeVideos(body);
  }

  function ytEmptyText(view) {
    switch (view) {
      case 'subscriptions':
        return 'No subscriptions yet — open a video from search, open its channel page, then tap Follow.';
      case 'history':
        return 'Nothing watched yet — play any video and it appears here.';
      case 'watch-later':
        return 'Nothing in Watch Later yet — open a video page and tap Watch Later.';
      case 'recommendations':
        return 'Nothing to recommend yet — follow channels and watch a video.';
      default:
        return 'No videos yet — follow channels so your feed starts filling up.';
    }
  }

  async function contentYouTube(ticket) {
    const view = page.view || 'home';
    if (view === 'channel') return contentYouTubeChannel(ticket);
    if (view === 'video') return contentYouTubeVideo();
    ytSearchBar();
    if (view !== 'search') ytSubNav(view);
    if (view === 'search') return contentYouTubeSearch(ticket);
    let loaded;
    try {
      loaded = await ytVideos(view, ticket);
    } catch {
      loaded = null;
    }
    if (ticket !== epoch) return;
    if (!loaded) {
      node(
        body,
        'p',
        'hub-note',
        'Could not load ' +
          (view === 'subscriptions' ? 'subscriptions' : ytKindLabel(view)) +
          '. Check the server or try again.',
      );
      line('')('Retry', () => show());
      return;
    }
    if (!loaded.items.length) {
      node(body, 'p', 'hub-note', ytEmptyText(view));
      return;
    }
    if (loaded.kind === 'channels') ytChannelGrid(loaded.items, view === 'subscriptions');
    else
      ytGrid(
        loaded.items,
        view === 'history'
          ? (video) => (video.watched_at ? 'Watched ' + agoText(video.watched_at) : videoMeta(video))
          : cardMeta,
      );
  }

  async function contentYouTubeSearch(ticket) {
    const q = page.q || '';
    if (!q) {
      node(
        body,
        'p',
        'hub-note',
        'Type a query to search YouTube. Results open in video detail — videos from channels you follow get a channel page.',
      );
      return;
    }
    let results;
    try {
      results = await ytSearch(q, ticket);
    } catch {
      results = null;
    }
    if (ticket !== epoch) return;
    if (!results) {
      node(body, 'p', 'hub-note', 'Could not load search results for "' + q + '". Check the server or try again.');
      line('')('Retry', show);
      return;
    }
    if (!results.length) {
      node(body, 'p', 'hub-note', 'No results for "' + q + '".');
      return;
    }
    ytGrid(results, cardMeta);
  }

  async function contentYouTubeChannel(ticket) {
    const channel = page.channel || { id: '', name: '', thumbnail: '' };
    node(body, 'h1', '', channel.name || channel.id);
    const valid = /^UC[A-Za-z0-9_-]{22}$/.test(channel.id || '');
    const add = line('');
    if (valid) {
      const following = !!page.following;
      add(
        following ? ICONS.check + ' Following channel' : '+  Follow channel',
        async (b) => {
          b.innerHTML = 'Working…';
          try {
            if (following) {
              await ytDelete('youtube/subscriptions/' + encodeURIComponent(channel.id), { profile: 'default' });
              page.following = false;
            } else {
              await ytPost('youtube/subscriptions', {
                profile_id: 'default',
                channel_id: channel.id,
                channel_name: channel.name || channel.id,
                channel_thumbnail: channel.thumbnail || '',
              });
              page.following = true;
            }
            b.innerHTML = page.following ? ICONS.check + ' Following channel' : '+  Follow channel';
          } catch {
            b.innerHTML = 'Could not update — try again';
          }
        },
        'hub-action',
        true,
      );
    }
    let parsed;
    try {
      parsed = await (async () => {
        const data = await api('youtube/channel', { id: channel.id });
        return parseChannelBody(data);
      })();
    } catch {
      parsed = null;
    }
    if (ticket !== epoch) return;
    if (!parsed) {
      node(body, 'p', 'hub-note', 'Could not load this channel. Check the server or the channel ID.');
      return;
    }
    page.channel = { id: parsed.id, name: parsed.name, thumbnail: parsed.thumbnail };
    if (!parsed.videos.length) {
      node(body, 'p', 'hub-note', 'No recent videos in this channel.');
      return;
    }
    ytGrid(parsed.videos, null, !!page.following);
  }

  async function contentYouTubeVideo() {
    const video = page.video || {};
    const cover = node(body, 'div', 'hub-hero');
    art(cover, video.thumbnail, 'hub-bg');
    const info = node(cover, 'div', 'hub-info');
    node(info, 'div', 'hub-kicker', ['YouTube', video.channel, video.duration].filter(Boolean).join('   ·   '));
    node(info, 'h1', '', video.title);
    node(info, 'p', '', video.published_text || (video.channel ? video.channel : ''));
    const add = line('');
    const wl = page.wlNow === undefined ? false : page.wlNow;
    add(
      wl ? ICONS.check + ' In Watch Later' : '+  Watch Later',
      async (b) => {
        b.innerHTML = 'Working…';
        try {
          if (wl) {
            await ytDelete('youtube/watch-later/' + encodeURIComponent(video.id), { profile: 'default' });
            page.wlNow = false;
          } else {
            await ytPost('youtube/watch-later', { profile_id: 'default', video: videoCardJson(video) });
            page.wlNow = true;
          }
          b.innerHTML = page.wlNow ? ICONS.check + ' In Watch Later' : '+  Watch Later';
        } catch {
          b.innerHTML = 'Could not update — try again';
        }
      },
      'hub-action',
      true,
    );
    add(
      ICONS.play + ' Play',
      () => {
        hide();
        actions.playYouTube(video);
      },
      'hub-action',
      true,
    );
    if (video.channel_id && /^UC[A-Za-z0-9_-]{22}$/.test(video.channel_id)) {
      add('Channel page', () =>
        go({
          name: 'YouTube',
          view: 'channel',
          channel: { id: video.channel_id, name: video.channel, thumbnail: video.channel_thumbnail },
          following: !!page.channelFollowed,
        }),
      );
    }
  }

  async function content(ticket) {
    const { name, item } = page;
    const stale = () => ticket !== epoch;
    if (name === 'YouTube') {
      await contentYouTube(ticket);
      return;
    }
    if (name === 'Home') {
      // The search bar lives in the Home menu — same top-bar pattern as the
      // YouTube page. Typing a query opens the Search page (Home stays as
      // the base of the stack, so Back returns here).
      searchBox();
      if (!home || Date.now() - homeTime > 300000) {
        const data = await api('tmdb/home');
        if (stale()) return;
        home = data;
        homeTime = Date.now();
      }
      const feature = home.hero || (home.trending || [])[0];
      if (feature) hero(feature, true);
      posters(
        'Continue Watching',
        history.read().filter((i) => i.position),
      );
      posters('Trending now', home.trending);
      posters('Popular movies', home.popular_movies);
      posters('Popular series', home.popular_series);
      posters('Top rated movies', home.top_rated_movies);
      posters('Top rated series', home.top_rated_series);
      posters('Popular anime', home.popular_anime);
      posters('My List', saved.read());
      const last = history.read()[0];
      if (last)
        api('tmdb/details', { id: last.id, type: last.type })
          .then((info) => {
            if (!stale()) posters('Because you watched ' + last.title, info.recommendations);
          })
          .catch(() => {});
    } else if (name === 'Details') {
      let data = item;
      if (!item.episode) {
        const info = await api('tmdb/details', { id: item.id, type: item.type || 'movie' }).catch(() => null);
        if (stale()) return;
        if (info) data = { ...item, ...info, id: item.id, type: item.type || 'movie' };
      }
      hero(data, false);
      const series = ['series', 'tv', 'anime'].includes(data.type) && !item.episode;
      const add = series ? line('') : playButtons(data);
      if (series) {
        const seasons = (data.seasons || []).filter((s) => s.season_number > 0);
        const open = (n) => go({ name: 'Episodes', item, season: n });
        const last = history.read().find((i) => i.id === item.id && i.type === item.type && i.position && i.episode);
        if (last) add('Continue S' + last.season + ' E' + last.episode, () => launch(last, {}, last.position));
        add('Browse episodes', () => open(seasons.length ? seasons[0].season_number : 1));
        if (seasons.length) {
          const choose = line('Seasons');
          for (const s of seasons) choose(s.name || 'Season ' + s.season_number, () => open(s.season_number));
        }
      }
      bookmark(add, item);
      if (data.director) node(body, 'p', 'hub-note', 'Directed by ' + data.director);
      if (data.cast && data.cast.length)
        node(
          body,
          'p',
          'hub-note',
          data.cast
            .slice(0, 6)
            .map((c) => c.name)
            .join('   ·   '),
        );
      posters('More like this', data.recommendations);
    } else if (name === 'Episodes') {
      const season = page.season;
      const result = await api('tmdb/season', { id: item.id, season });
      if (stale()) return;
      node(body, 'h1', '', item.title + ' · Season ' + season);
      const watched = history.read().filter((h) => h.type === item.type && h.id === item.id && h.season === season);
      for (const ep of result.episodes || []) {
        const episode = {
          ...item,
          season,
          episode: ep.episode_number,
          overview: [ep.name, ep.overview].filter(Boolean).join(' — '),
        };
        const progress = watched.find((h) => h.episode === episode.episode);
        line('')(
          escapeHtml(String(ep.episode_number)) +
            '   ' +
            escapeHtml(ep.name || 'Episode') +
            (progress ? (progress.position ? '  ·  ' + escapeHtml(stamp(progress.position)) : '  ' + ICONS.check) : ''),
          () => details(episode),
          'hub-choice',
          true,
        );
      }
    } else if (name === 'Sources') {
      const { at } = page;
      node(body, 'h1', '', displayTitle(item));
      line('')('Automatic', () => launch(item, {}, at));
      const result = await api('sources', identity(item));
      if (stale()) return;
      const sources = sourceOptions(result.sources);
      for (const source of sources) {
        const label = [
          source.provider_name || source.provider_id,
          source.quality,
          source.audio_label || source.audio_type,
          source.format,
          source.has_subtitles ? 'CC' : '',
        ]
          .filter(Boolean)
          .join('   ·   ');
        line('')(label, () => launch(item, source, at), 'hub-choice');
      }
      if (!sources.length) node(body, 'p', 'hub-note', 'No named sources available. Try Automatic.');
      line('')('Refresh sources', show);
    } else if (name === 'Search') {
      const q = page.q;
      searchBox();
      if (!q) {
        const previous = searches.read().slice(0, 8);
        if (previous.length) {
          const add = line('Recent searches');
          previous.forEach((s) => add(s.title, () => go({ name: 'Search', q: s.title, r: 1, c: 0 }, true)));
          line('')('Clear searches', () => {
            searches.clear();
            show();
          });
        }
        return;
      }
      const channels = available.filter((k) => k === 'Live TV' || k === 'Radio');
      const [results, ...lists] = await Promise.all([
        api('search', { q }).catch(() => null),
        ...channels.map((k) => feed(k).catch(() => [])),
      ]);
      if (stale()) return;
      if (!results) node(body, 'p', 'hub-note', 'Movie search is unavailable.');
      posters('Movies & series', results);
      lists.forEach((list, i) =>
        channelRows(channels[i], list.filter((ch) => ch.name.toLowerCase().includes(q.toLowerCase())).slice(0, 36)),
      );
      if (rows.length === 1) node(body, 'p', 'hub-note', 'No matches. Try another title.');
    } else if (name === 'Movies' || name === 'Series') {
      const type = name === 'Movies' ? 'movie' : 'series';
      const number = page.number || 1;
      const category = page.category || 'popular';
      const result = await api('tmdb/discover', {
        type,
        page: number,
        genre_id: page.genre,
        category: category === 'trending' ? category : category + '_' + name.toLowerCase(),
      });
      if (stale()) return;
      node(body, 'h1', '', name + ' · ' + number);
      const add = line('');
      for (const [label, category] of [
        ['Popular', 'popular'],
        ['Top rated', 'top_rated'],
        ['Trending', 'trending'],
      ])
        add(label, () => go({ name, category }, true));
      const genres = line('');
      for (const [label, id] of [
        ['Action', 28],
        ['Comedy', 35],
        ['Drama', 18],
        ['Science fiction', 878],
        ['Animation', 16],
        ['Documentary', 99],
      ])
        genres(label, () => go({ name, genre: id, r: 1 }, true));
      const items = (result.items || []).filter((i) => (type === 'movie' ? i.type === 'movie' : i.type !== 'movie'));
      for (let i = 0; i < items.length; i += 6) posters('', items.slice(i, i + 6));
      if (!items.length) node(body, 'p', 'hub-note', 'No more titles.');
      const pages = line('');
      if (number > 1)
        pages('Previous', () => go({ name, number: number - 1, category: page.category, genre: page.genre }, true));
      if (items.length)
        pages('Next page', () => go({ name, number: number + 1, category: page.category, genre: page.genre }, true));
      if (!rows[rows.length - 1].length) rows.pop();
    } else if (name === 'History' || name === 'My List') {
      node(body, 'h1', '', name);
      const list = name === 'History' ? history : saved;
      const stations = name === 'History' ? recent : favorites;
      const refs = stations.read();
      const items = list.read();
      grid(items);
      for (const k of ['Live TV', 'Radio']) {
        const matches = refs.filter((ref) => ref.type === (k === 'Radio' ? 'radio' : 'live'));
        if (!matches.length || !available.includes(k)) continue;
        const channels = await feed(k).catch(() => []);
        if (stale()) return;
        const lookup = new Map(channels.map((ch) => [stationItem(ch).id, ch]));
        channelRows(
          k,
          matches
            .map((ref) => lookup.get(ref.id))
            .filter(Boolean)
            .slice(0, 36),
        );
      }
      if (name === 'History' && (items.length || refs.length))
        line('')('Clear history', () =>
          actions.confirm('Clear viewing history?', () => {
            list.clear();
            recent.clear();
            show();
          }),
        );
    } else if (name === 'Library') {
      node(body, 'h1', '', 'Server library');
      const options = available.filter((k) => k === 'Movies & Series' || k === 'Local Media');
      if (options.length) {
        const choose = line('');
        for (const k of options) choose(k, () => go({ name: k }));
      }
    } else if (session && name === 'Movies & Series') {
      const items = page.library || libraryTitles(await api('library'));
      if (stale()) return;
      page.library = items;
      node(body, 'h1', '', name);
      grid(items);
    } else if (name === 'Live TV') {
      // Keep a consistent lineup across section pages, playback and Back.
      // Selecting Live TV from the rail starts a fresh server request.
      if (page.stations) return channelRows(page.label, page.stations);
      const list = page.lineup || (await feed(name));
      if (stale()) return;
      page.lineup = list;
      liveDirectory(list);
    } else if (feeds[name]) {
      const list = await feed(name);
      if (stale()) return;
      channelRows(name, list);
    }
  }
  async function feed(k) {
    const hidden = getHiddenGroups();
    if (session && k === 'Live TV')
      return liveEntries(base, await api('live/channels')).filter((ch) => !hidden.includes(ch.group || 'Ungrouped'));
    const list = (await fetchPlaylistEntry({ url: base + '/' + feeds[k] })).filter(
      (ch) => !hidden.includes(ch.group || 'Ungrouped'),
    );
    if (k === 'Radio' || k === 'Live TV') return list.map((ch) => ({ ...ch, radio: k === 'Radio', station: true }));
    if (k === 'Movies & Series') return list.map(libraryChannel);
    return list;
  }
  function setRailCollapsed(value) {
    root.classList.toggle('rail-collapsed', !!value);
    writeRailCollapsed(!!value);
    const toggle = rail && rail.querySelector('.hub-rail-toggle');
    if (toggle) toggle.innerHTML = value ? CHEVRON_RIGHT : CHEVRON_LEFT;
  }
  async function show() {
    const ticket = ++epoch;
    root.classList.remove('hidden');
    if (observer) observer.disconnect();
    root.textContent = '';
    page = stack[stack.length - 1];
    rows = [];
    menu = [];
    selected = null;
    rail = node(root, 'nav', 'hub-rail');
    const brand = node(rail, 'div', 'hub-brand');
    const logo = node(brand, 'img', '');
    logo.src = 'atlas.png';
    logo.alt = '';
    node(brand, 'span', 'hub-brand-text', 'ATLAS');
    nav.forEach((name) => {
      const b = node(rail, 'button', 'hub-tab' + (stack[0].name === name ? ' hub-active' : ''));
      b.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + icons[name] + '"/></svg>';
      node(b, 'span', '', name);
      menu.push(b);
      b.onclick = () => {
        if (name === 'Settings') {
          actions.settings();
          return;
        }
        stack.length = 0;
        go({ name });
      };
    });
    if (session) {
      const signout = node(rail, 'button', 'hub-signout');
      signout.innerHTML = POWER_ICON;
      node(signout, 'span', 'hub-signout-label', 'Sign out · ' + session.username);
      menu.push(signout);
      signout.onclick = () => actions.confirm('Sign out on this TV?', () => actions.signOut());
    }
    node(rail, 'small', 'hub-server', new URL(base).host);
    const toggle = node(rail, 'button', 'hub-rail-toggle');
    toggle.setAttribute('aria-label', 'Toggle sidebar');
    toggle.innerHTML = CHEVRON_LEFT;
    menu.push(toggle);
    toggle.onclick = () => setRailCollapsed(!root.classList.contains('rail-collapsed'));
    setRailCollapsed(readRailCollapsed());
    body = node(root, 'div', 'hub-body');
    const wait = node(body, 'p', 'hub-note', 'Loading ' + page.name + '…');
    try {
      if (session && Date.now() - verifiedAt > 60000) {
        const info = await api('auth/me');
        if (ticket !== epoch) return;
        if (!info.user || info.user.id !== session.id) return actions.signOut(true);
        verifiedAt = Date.now();
      }
      await content(ticket);
    } catch {
      if (ticket !== epoch) return;
      node(body, 'p', 'hub-note', 'Could not load ' + page.name + '. Check Atlas Server or choose another section.');
      line('')('Retry', show);
    }
    if (ticket !== epoch) return;
    wait.remove();
    if (!rows.length) {
      node(body, 'p', 'hub-note', 'Nothing here yet.');
      line('')(
        page.name === 'Home' ? 'Refresh' : 'Back',
        page.name === 'Home'
          ? () => {
              home = null;
              show();
            }
          : back,
      );
    }
    focus(Math.min(page.r || 0, rows.length - 1), page.c || 0);
  }
  function key(action) {
    if (action === 'back') {
      back();
      return;
    }
    if (action === 'blue') {
      actions.settings();
      return;
    }
    if (action === 'select') {
      if (selected) selected.click();
      else if (rows.length) focus(0, 0);
      return;
    }
    if (!selected && !rows.length) {
      focus(-1, Math.max(0, nav.indexOf(stack[0].name)));
      return;
    }
    const r = page.r || 0,
      c = page.c || 0;
    if (r < 0) {
      if (action === 'right' && rows.length) focus(0, 0);
      if (action === 'up' || action === 'down') focus(-1, c + (action === 'up' ? -1 : 1));
    } else if (action === 'left' && !c) focus(-1, Math.max(0, nav.indexOf(stack[0].name)));
    else if (action === 'left' || action === 'right') focus(r, c + (action === 'left' ? -1 : 1));
    else if (action === 'up' || action === 'down') focus(Math.max(0, r + (action === 'up' ? -1 : 1)), c);
  }
  function nextEpisode(item) {
    if (page.name === 'Details') stack.pop();
    stack.push({ name: 'Details', item });
    launch(item, {}, 0);
  }
  return {
    show,
    hide,
    visible,
    key,
    base,
    request: api,
    history,
    recent,
    favorites,
    nextEpisode,
    sources: (item, at) => go({ name: 'Sources', item, at }),
  };
}
