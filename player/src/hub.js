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
import { fetchPlaylistEntry, escapeHtml, imageUrl } from './utils.js';
import { createYoutubeProgress } from './youtube-progress.js';
import { atlasStream, atlasParam } from './atlas.js';
import { ICONS } from './icons.js';
import { hubFocusMove } from './logic.js';

import { getSettings, getHiddenGroups } from './config.js';
import {
  YOUTUBE_KINDS,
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
// Rail order: Home, YouTube, Live TV, Radio, Search, Settings.

const sections = ['Home', 'YouTube', 'Live TV', 'Radio', 'Search', 'Settings'];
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

// A page stack stores focus and lightweight route data, not detached DOM trees.
export function createHub(base, entries, actions, session = null) {
  const scope = session ? JSON.stringify([base, session.id]) : base;
  const root = document.getElementById('atlas-hub');
  const saved = collection(scope, 'saved'),
    history = collection(scope, 'history');
  const favorites = collection(scope, 'stations');
  const recent = collection(scope, 'recent');
  const searches = collection(scope, 'searches');
  const youtubeProgress = createYoutubeProgress(scope);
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
  // Details/season data is fetched on every page render — keep a small
  // in-memory cache so season switches don't re-request or re-fetch.
  const detailsCache = new Map();
  const seasonCache = new Map();
  let skipIntro = false;

  function art(parent, src, cls, tmdb) {
    const url = imageUrl(src, cls === 'hub-bg' ? 'w1280' : 'w500', tmdb);
    if (!url) return;

    const image = node(parent, 'img', cls);
    image.alt = '';
    image.decoding = 'async';
    // Eager-load everything: lazy observers raced lazy TVs and painted blank
    // frames. Small posters are cheap; a missed paint is not.
    image.loading = 'eager';
    image.src = url;
    image.onerror = () => {
      image.remove();
    };
  }
  function visible() {
    return !root.classList.contains('hidden');
  }
  function hide() {
    epoch++;
    root.classList.add('hidden');
    if (root.contains(document.activeElement)) document.activeElement.blur();
    // Release poster images while the TV decodes a stream.

    root.textContent = '';
    rows = [];
    menu = [];
    selected = null;
    body = null;
    rail = null;
  }
  function nearestScrollable(el) {
    let nodeEl = el.parentElement;
    while (nodeEl && nodeEl !== root) {
      if (nodeEl === body) return nodeEl;
      let overflow = '';
      try {
        overflow = getComputedStyle(nodeEl).overflowY;
      } catch {
        overflow = '';
      }
      if (/(auto|scroll)/.test(overflow) && nodeEl.scrollHeight > nodeEl.clientHeight + 4) return nodeEl;
      nodeEl = nodeEl.parentElement;
    }
    return body;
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
    // No auto-focus of INPUT elements: arrowing/hovering over the search pad
    // must not drop the caret or start typing — text entry begins only on an
    // explicit click/tap or Enter (select), and exits via back/Escape.
    if (document.activeElement !== selected && root.contains(document.activeElement)) document.activeElement.blur();
    if (r >= 0) {
      const row = selected.parentElement;
      if (row && row.parentElement && row.scrollWidth > row.clientWidth + 4) {
        let target = null;
        if (selected.offsetLeft < row.scrollLeft) target = selected.offsetLeft;
        else if (selected.offsetLeft + selected.offsetWidth > row.scrollLeft + row.clientWidth)
          target = selected.offsetLeft + selected.offsetWidth - row.clientWidth;
        if (target !== null) {
          if (typeof row.scrollTo === 'function') row.scrollTo({ left: target, behavior: 'smooth' });
          else row.scrollLeft = target;
        }
      }
      const container = nearestScrollable(selected);
      if (r === 0) {
        if (typeof body.scrollTo === 'function') {
          body.scrollTo({ top: 0, behavior: 'smooth' });
          container.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          body.scrollTop = 0;
          container.scrollTop = 0;
        }
      } else {
        scrollChildIntoView(container, selected);
      }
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
  function line(label, cls = '', parent = body) {
    const isPosters = cls.includes('hub-posters');
    let content;
    let wrap;
    if (isPosters) {
      wrap = node(parent, 'div', 'hub-posters');
      if (label) node(wrap, 'h2', 'hub-section-title', label);
      content = node(wrap, 'div', 'hub-line hub-line-posters');
    } else if (cls.includes('hub-hero-actions')) {
      content = node(parent, 'div', 'hub-hero-actions');
    } else {
      if (label) node(parent, 'h2', 'hub-section-title', label);
      content = node(parent, 'div', 'hub-line ' + cls);
    }
    const tray = content;
    const r = rows.length;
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
    art(cover, item.backdrop_url || item.poster_url, 'hub-bg', true);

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
      const actionsRow = node(info, 'div', 'hub-hero-actions');
      const cells = [];
      const r = rows.length;
      rows.push(cells);
      const add = (label, action, kind, html) => {
        const c = cells.length;
        const b = node(actionsRow, 'button', kind);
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
  function posterCard(b, item) {
    const frame = node(b, 'div', 'hub-frame');
    art(frame, item.poster_url, 'hub-poster', true);

    if (item.position > 0 && item.duration) {
      // Thin resume-progress bar at the bottom of the poster: translucent
      // track + coral fill sized to the watched fraction.
      const meter = node(frame, 'div', 'hub-meter');
      const fill = node(meter, 'i', '');
      fill.style.width = Math.min(100, (item.position / item.duration) * 100) + '%';
    }
    node(b, 'strong', '', displayTitle(item));
    node(b, 'small', '', [item.year, item.type].filter(Boolean).join(' · '));
  }
  function posters(title, items, more = false) {
    if (!items || !items.length) return;
    if (more) {
      // Home page: a single line of items; the full list lives behind the
      // More button on its own page.
      const wrap = node(body, 'div', 'hub-posters');
      if (title) node(wrap, 'h2', 'hub-section-title', title);
      const content = node(wrap, 'div', 'hub-line hub-line-posters');
      const row = [];
      rows.push(row);
      const r = rows.length - 1;
      for (const item of items.slice(0, 6)) {
        const c = row.length;
        const b = node(content, 'button', 'hub-card');
        b.type = 'button';
        row.push(b);
        b.onclick = () => {
          focus(r, c);
          details(item);
        };
        posterCard(b, item);
      }
      if (items.length > 6) {
        const moreContent = node(wrap, 'div', 'hub-line hub-line-more');
        const moreRow = [];
        rows.push(moreRow);
        const moreR = rows.length - 1;
        const moreBtn = node(moreContent, 'button', 'hub-action', 'More');
        moreBtn.type = 'button';
        moreBtn.onclick = () => {
          focus(moreR, 0);
          go({ name: 'Category', title, items });
        };
        moreRow.push(moreBtn);
      }
      return;
    }
    const add = gridLine(title, 'hub-line-posters', 6);
    for (const item of items) {
      const b = add('', () => details(item), 'hub-card');
      posterCard(b, item);
    }
  }
  async function seasonFor(id, season) {
    const key = id + ':' + season;
    if (seasonCache.has(key)) return seasonCache.get(key);
    const result = await api('tmdb/season', { id, season }).catch(() => null);
    if (result) seasonCache.set(key, result);
    return result;
  }

  // Season pills + 4-column episode grid (Stitch tv-show-detail layout).
  function renderSeasonBrowser(item, seasons, selectedSeason, seasonResult) {
    const episodes = (seasonResult && seasonResult.episodes) || [];
    const watched = history
      .read()
      .filter((h) => h.type === item.type && h.id === item.id && h.season === selectedSeason);
    const byEpisode = new Map(watched.map((h) => [h.episode, h]));
    let upNext = null;
    for (const ep of episodes) {
      if (!byEpisode.get(ep.episode_number)) {
        upNext = ep.episode_number;
        break;
      }
    }

    // Pills line: season pills on the left, mono episode count on the right.
    const lineEl = node(body, 'div', 'hub-seasons-line');
    const pillsBox = node(lineEl, 'div', 'hub-season-pills');
    const pillRow = [];
    rows.push(pillRow);
    const pillRowIndex = rows.length - 1;
    for (const season of seasons) {
      const n = season.season_number;
      const pill = node(
        pillsBox,
        'button',
        'hub-season-pill' + (n === selectedSeason ? ' hub-season-active' : ''),
        season.name || 'Season ' + n,
      );
      pill.type = 'button';
      pillRow.push(pill);
      pill.onclick = () => {
        if (n === selectedSeason) {
          focus(pillRowIndex, pillRow.indexOf(pill));
          return;
        }
        skipIntro = true;
        go({ name: 'Details', item, season: n, r: pillRowIndex, c: pillRow.indexOf(pill) }, true);
      };
    }
    node(lineEl, 'span', 'hub-seasons-count', episodes.length + (episodes.length === 1 ? ' EPISODE' : ' EPISODES'));

    // Episode grid — rows are tracked per 4-column chunk so D-pad
    // navigation follows the visual rows.
    const add = gridLine('', 'hub-episode-grid', 4);
    for (const ep of episodes) {
      const watchedEntry = byEpisode.get(ep.episode_number);
      const episode = {
        ...item,
        season: selectedSeason,
        episode: ep.episode_number,
        overview: [ep.name, ep.overview].filter(Boolean).join(' — '),
      };
      const b = add('', () => details(episode), 'hub-episode');
      b.setAttribute(
        'aria-label',
        'Season ' + selectedSeason + ', episode ' + ep.episode_number + ': ' + (ep.name || 'Episode'),
      );
      const frame = node(b, 'div', 'hub-episode-frame');
      art(frame, ep.still_path, 'hub-episode-still', true);
      if (upNext === ep.episode_number) node(frame, 'span', 'hub-episode-badge', 'Up Next');
      if (watchedEntry && watchedEntry.position && watchedEntry.duration) {
        const meter = node(frame, 'i', 'hub-episode-meter');
        const fill = node(meter, 'i');
        fill.style.width = Math.min(100, (watchedEntry.position / watchedEntry.duration) * 100) + '%';
      }
      const meta = node(b, 'div', 'hub-episode-meta');
      node(meta, 'span', 'hub-episode-num', 'S' + selectedSeason + ' · E' + ep.episode_number);
      if (ep.runtime) node(meta, 'span', '', ep.runtime + 'm');
      node(b, 'strong', '', ep.name || 'Episode ' + ep.episode_number);
      if (ep.overview) node(b, 'small', '', ep.overview);
    }
  }

  // Grid with CSS columns/rows — tracks rows[] per chunk so up/down
  // navigation follows the visual grid. Returns the button-adder.
  function gridLine(title, cls, cols, parent = body) {
    let content;
    if (title) {
      const wrap = node(parent, 'div', 'hub-posters');
      node(wrap, 'h2', 'hub-section-title', title);
      content = node(wrap, 'div', 'hub-line ' + cls);
    } else {
      content = node(parent, 'div', 'hub-line ' + cls);
    }
    let current = null;
    const add = (label2, action, kind = 'hub-action', html = false) => {
      if (!current || current.length === cols) {
        current = [];
        rows.push(current);
      }
      const cells = current;
      const c = cells.length;
      const r = rows.length - 1;
      const b = node(content, 'button', kind);
      if (html) b.innerHTML = label2;
      else b.textContent = label2;
      b.type = 'button';
      cells.push(b);
      b.onclick = () => {
        focus(r, c);
        action(b);
      };
      return b;
    };
    return add;
  }

  function launch(item, source, resume) {
    if (page && page.name === 'Sources') stack.pop();
    hide();
    const prefs = getSettings();
    if (!source.provider_id)
      source = { quality: prefs.movieQuality || 'auto', audio_type: prefs.movieAudio === 'tr' ? 'dub' : 'auto' };
    actions.play([movieChannel(base, item, source, resume)], 0);
  }
  function playButtons(item) {
    const add = line('', 'hub-hero-actions');
    const previous = history.find(item);
    const at = (previous && previous.position) || 0;
    if (at) add(ICONS.play + ' Resume  ' + stamp(at), () => launch(item, {}, at), 'hub-action hub-play-btn', true);
    add(ICONS.play + (at ? ' Start over' : ' Play'), () => launch(item, {}, 0), 'hub-action hub-play-btn', true);
    add('Choose source', () => go({ name: 'Sources', item, at }), 'hub-action hub-play-btn', true);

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
    for (let i = 0; i < items.length; i += 6) posters('', items.slice(i, i + 6));
  }
  // Live TV split view: the left half is the categories (All channels +
  // every group), the right half lists every channel in the selected
  // category — one continuous scroll, no pagination.
  // Live TV/Radio rows: logo + name + EPG (current program) under the name,
  // one channel per line. EPG is filled in asynchronously from the server.
  function channelEpgKey(ch) {
    const stream = atlasStream(ch && ch.url);
    return stream ? atlasParam(stream, 'id') : null;
  }
  function applyEpg(entries) {
    if (!entries.length) return;
    const ids = new Set(entries.map((e) => channelEpgKey(e.ch)).filter(Boolean));
    if (!ids.size) return;
    const pageRef = page;
    (async () => {
      let data;
      try {
        data = await api('live/epg');
      } catch {
        return;
      }
      if (page !== pageRef || !visible()) return;
      const items = new Map();
      for (const it of (data && data.items) || []) {
        if (it && it.channel_id) items.set(it.channel_id, it);
      }
      for (const e of entries) {
        const id = channelEpgKey(e.ch);
        if (!id) continue;
        const now = (items.get(id) || {}).now;
        if (now && now.title) {
          e.epg.textContent = now.title;
          e.epg.classList.add('station-epg-live');
        }
      }
    })();
  }
  function stationRow(add, ch, groupLabel, action) {
    const b = add('', () => action(), 'hub-station');
    if (ch.station) b.appendChild(channelLogo(ch));
    else art(b, ch.logo, 'hub-logo');
    const text = node(b, 'span', 'station-text');
    node(text, 'strong', '', ch.name);
    const epg = node(text, 'small', 'station-epg', groupLabel || ch.group || '');
    return { b, epg };
  }
  function liveTVSplit(list) {
    const sections = liveSections(list);
    const categories = [{ label: 'All channels', stations: list }, ...sections];
    let catIndex = page.cat ? categories.findIndex((c) => c.label === page.cat) : -1;
    if (catIndex < 0) catIndex = 0;

    node(body, 'h1', '', 'Live TV');
    const split = node(body, 'div', 'hub-tv');

    // Left pane: the categories
    const left = node(split, 'div', 'hub-tv-cats');
    // Right pane: every channel in the selected category
    const right = node(split, 'div', 'hub-tv-channels');
    const catCount = categories.length;

    // (Re)render the right pane in place — no page reload — and re-register
    // the channel rows in place of the previous category's rows.
    function renderChannels(category) {
      rows.length = catCount;
      right.textContent = '';
      const add = gridLine('', 'hub-line-stations', 1, right);
      const epgEntries = [];
      category.stations.forEach((ch, j) => {
        const { epg } = stationRow(add, ch, ch.group || category.label, () => {
          hide();
          actions.play(category.stations, j);
        });
        epgEntries.push({ ch, epg });
      });
      if (!category.stations.length) node(right, 'p', 'hub-note', 'No channels in this category.');
      applyEpg(epgEntries);
    }

    categories.forEach((category, i) => {
      const b = node(left, 'button', 'hub-tv-cat' + (i === catIndex ? ' hub-tv-cat-active' : ''));
      b.type = 'button';
      b.setAttribute('aria-label', category.label + ', ' + category.stations.length + ' channels');
      node(b, 'strong', '', category.label);
      node(b, 'small', '', category.stations.length + (category.stations.length === 1 ? ' channel' : ' channels'));
      const rowIndex = rows.length;
      rows.push([b]);
      b.onclick = () => {
        focus(rowIndex, 0);
        if (i === catIndex) return;
        catIndex = i;
        page.cat = category.label;
        page.tvCat = i;
        left.querySelectorAll('.hub-tv-cat').forEach((el, idx) => el.classList.toggle('hub-tv-cat-active', idx === i));
        renderChannels(category);
      };
    });

    renderChannels(categories[catIndex]);

    page.tvSplit = true;
    page.tvCatCount = catCount;
    page.tvCat = catIndex;
  }
  function channelRows(name, list) {
    if (!list.length) return;
    const add = gridLine(name, 'hub-line-stations', 1);
    const epgEntries = [];
    list.forEach((ch, j) => {
      const { epg } = stationRow(add, ch, ch.group || name, () => {
        hide();
        actions.play(list, j);
      });
      epgEntries.push({ ch, epg });
    });
    applyEpg(epgEntries);
  }
  function searchBox() {
    const row = node(body, 'div', 'hub-line hub-search-bar');
    const input = node(row, 'input', 'hub-query hub-query-pill');
    input.id = 'hub-search';
    input.placeholder = 'Search movies, TV shows, YouTube videos and channels';

    input.value = page.q || '';
    const submit = () => {
      const q = input.value.trim();
      if (q) {
        searches.update({ type: 'search', id: q.toLowerCase(), title: q });
        // Re-searches replace the stale page row.

        const replace = stack[stack.length - 1].name === 'Search';
        go({ name: 'Search', q, r: 1, c: 0 }, replace);
      }
    };
    input.onclick = () => {
      focus(0, 0);
      input.focus();
    };
    // Text entry mode: Enter submits, back/Escape exits to the Search button,
    // arrows/Enter stay in the pad — the hub cursor never fights the caret.
    input.onkeydown = (e) => {
      const key = e.key;
      if (key === 'Enter' || e.keyCode === 13) {
        e.preventDefault();
        input.blur();
        submit();
        return;
      }
      if (key === 'Escape' || key === 'GoBack' || e.keyCode === 27 || e.keyCode === 10009) {
        e.preventDefault();
        input.blur();
        focus(0, 1);
        return;
      }
      if (key === 'ArrowDown' || e.keyCode === 40) {
        e.preventDefault();
        input.blur();
        focus(0, 1);
        return;
      }
      if (key === 'ArrowUp' || e.keyCode === 38) {
        e.preventDefault();
        input.blur();
        focus(-1, Math.max(0, nav.indexOf(stack[0].name)));
        return;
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

  function ytSubNav(view) {
    const add = line('', 'hub-sub-nav');
    for (const kind of YOUTUBE_KINDS) {
      const button = add(kind.label, () => {
        if (view !== kind.id) go({ name: 'YouTube', view: kind.id, r: 1, c: 0 }, true);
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
      av.loading = 'eager';
      av.src = avatar;
    }
    node(metaEl, 'span', '', meta || videoMeta(video));
  }

  function ytGrid(videos, meta, channelFollowed, title) {
    const add = gridLine(title, 'hub-yt-grid', 4);
    for (const video of videos) ytCard(add, video, meta ? meta(video) : null, channelFollowed);
  }

  function ytChannelCard(add, channel, following) {
    const b = add(
      '',
      () => go({ name: 'YouTube', view: 'channel', channel, following: !!following, r: 0, c: 0 }),
      'hub-card hub-yt-card',
    );
    const frame = node(b, 'div', 'hub-frame hub-yt-frame hub-yt-avatar');
    art(frame, channel.thumbnail, 'hub-poster hub-yt-avatar');
    const info = node(b, 'div', 'hub-yt-info');
    node(info, 'strong', '', channel.name);
    node(info, 'small', '', following ? 'Following' : 'Channel');
  }

  function ytChannelGrid(channels, following) {
    const add = gridLine('', 'hub-yt-grid', 4);
    for (const channel of channels) ytChannelCard(add, channel, following);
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
    // YouTube search moved to the Search page — a stale 'search' entry falls
    // back to the default YouTube home.
    const view = page.view === 'search' ? 'home' : page.view || 'home';
    if (view === 'channel') return contentYouTubeChannel(ticket);
    if (view === 'video') return contentYouTubeVideo();
    ytSubNav(view);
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
    const add = line('', 'hub-hero-actions');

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
    const saved = youtubeProgress.get(video);
    const savedAt = Number(saved && saved.position);
    const at = Number.isFinite(savedAt) && savedAt > 0 ? savedAt : 0;
    if (at) {
      add(
        ICONS.play + ' Resume  ' + stamp(at),
        () => {
          hide();
          actions.playYouTube(video, at);
        },
        'hub-action',
        true,
      );
    }
    add(
      ICONS.play + (at ? ' Start over' : ' Play'),
      () => {
        hide();
        actions.playYouTube(video, 0);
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
      posters('Trending now', home.trending, true);
      posters('Popular movies', home.popular_movies, true);
      posters('Popular series', home.popular_series, true);
      posters('Top rated movies', home.top_rated_movies, true);
      posters('Top rated series', home.top_rated_series, true);
      posters('Popular anime', home.popular_anime, true);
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
        const type = item.type || 'movie';
        const cacheKey = type + ':' + item.id;
        let info = detailsCache.get(cacheKey);
        if (!info) {
          info = await api('tmdb/details', { id: item.id, type }).catch(() => null);
          if (info) detailsCache.set(cacheKey, info);
        }
        if (stale()) return;
        if (info) data = { ...item, ...info, id: item.id, type };
      }
      hero(data, false);
      const series = ['series', 'tv', 'anime'].includes(data.type) && !item.episode;
      const add = series ? line('') : playButtons(data);
      if (series) {
        const last = history.read().find((i) => i.id === item.id && i.type === item.type && i.position && i.episode);
        if (last) add('Continue S' + last.season + ' E' + last.episode, () => launch(last, {}, last.position));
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
      if (series) {
        const seasons = (data.seasons || []).filter((s) => s.season_number > 0);
        if (seasons.length) {
          const selectedSeason = page.season || seasons[0].season_number;
          const seasonResult = await seasonFor(item.id, selectedSeason).catch(() => null);
          if (stale()) return;
          renderSeasonBrowser(item, seasons, selectedSeason, seasonResult);
        }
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
      const [results, videos, ...lists] = await Promise.all([
        api('search', { q }).catch(() => null),
        ytSearch(q, ticket).catch(() => null),
        ...channels.map((k) => feed(k).catch(() => [])),
      ]);
      if (stale()) return;
      if (results) posters('Movies & series', results);
      if (videos && videos.length) ytGrid(videos, cardMeta, undefined, 'YouTube videos');
      if (!results && !videos) node(body, 'p', 'hub-note', 'Movie and YouTube search are unavailable.');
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
    } else if (name === 'Category') {
      const items = page.items || [];
      node(body, 'h1', '', page.title);
      if (!items.length) node(body, 'p', 'hub-note', 'No titles in this category.');
      else grid(items);
    } else if (session && name === 'Movies & Series') {
      const items = page.library || libraryTitles(await api('library'));
      if (stale()) return;
      page.library = items;
      node(body, 'h1', '', name);
      grid(items);
    } else if (name === 'Live TV') {
      // Keep a consistent lineup across the split page, playback and Back.
      // Selecting Live TV from the rail starts a fresh server request.
      const list = page.lineup || (await feed(name));
      if (stale()) return;
      page.lineup = list;
      if (!list.length) {
        node(body, 'p', 'hub-note', 'No channels in this playlist.');
        return;
      }
      liveTVSplit(list);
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
  async function show() {
    const ticket = ++epoch;
    root.classList.remove('hidden');
    root.textContent = '';
    page = stack[stack.length - 1];
    rows = [];
    menu = [];
    selected = null;
    rail = node(root, 'nav', 'hub-top-nav');
    const pill = node(rail, 'div', 'hub-pill');

    const brand = node(pill, 'div', 'hub-brand');
    const logo = node(brand, 'img', '');
    logo.src = 'atlas.png';
    logo.alt = '';
    node(brand, 'span', 'hub-brand-text', 'ATLAS');
    const navWrap = node(pill, 'div', 'hub-nav');
    nav.forEach((name) => {
      const b = node(navWrap, 'button', 'hub-tab' + (stack[0].name === name ? ' hub-active' : ''));
      b.title = name;
      b.setAttribute('aria-label', name);
      if (stack[0].name === name) b.setAttribute('aria-current', 'page');
      const tabIcon = { Home: 'home', 'Live TV': 'liveTv', Radio: 'radio', Search: 'search', Settings: 'settings' }[
        name
      ];
      b.innerHTML = tabIcon ? ICONS[tabIcon] : '<svg viewBox="0 0 24 24"><path d="' + icons[name] + '"/></svg>';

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
      const signout = node(pill, 'button', 'hub-signout');
      signout.title = 'Sign out';
      signout.setAttribute('aria-label', 'Sign out');
      signout.innerHTML = ICONS.logout;
      menu.push(signout);
      signout.onclick = () => actions.confirm('Sign out on this TV?', () => actions.signOut());
    }

    body = node(root, 'div', 'hub-body' + (page.name === 'Home' ? '' : ' hub-body-padded'));
    if (skipIntro) {
      body.classList.add('hub-no-intro');
      skipIntro = false;
    }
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
    if (!['left', 'right', 'up', 'down'].includes(action)) return;
    if (page.tvSplit) {
      const catCount = page.tvCatCount || 0;
      const gridStart = catCount;
      const catIndex = page.tvCat == null ? 0 : page.tvCat;
      const row = page.r == null ? 0 : page.r;
      const column = page.c || 0;
      const inCategories = row >= 0 && row < gridStart;
      const menuIndex = Math.max(0, nav.indexOf(stack[0].name));
      let move = { row, column };
      if (action === 'up') {
        if (row < 0) move = { row: -1, column };
        else if (inCategories) {
          if (row === 0) move = { row: -1, column: menuIndex };
          else move = { row: row - 1, column: 0 };
        } else if (row === gridStart && gridStart < rows.length) {
          move = { row: catIndex, column: 0 };
        } else {
          move = { row: row - 1, column };
        }
      } else if (action === 'down') {
        if (row < 0) move = { row: 0, column: 0 };
        else if (inCategories) {
          if (row === gridStart - 1 && gridStart < rows.length) move = { row: gridStart, column: 0 };
          else if (row < gridStart - 1) move = { row: row + 1, column: 0 };
        } else {
          move = { row: Math.min(row + 1, rows.length - 1), column };
        }
      } else if (action === 'right') {
        if (row < 0) move = { row: -1, column: Math.min(column + 1, menu.length - 1) };
        else if (inCategories && gridStart < rows.length) move = { row: gridStart, column: 0 };
        else move = { row, column: Math.min(column + 1, rows[row].length - 1) };
      } else if (action === 'left') {
        if (row < 0) move = { row: -1, column: Math.max(0, column - 1) };
        else if (inCategories) move = { row, column: 0 };
        else move = { row: catIndex, column: 0 };
      }
      focus(move.row, move.column);
      return;
    }
    const move = hubFocusMove({
      row: page.r == null ? 0 : page.r,
      column: page.c || 0,
      action,
      rowCount: rows.length,
      menuCount: menu.length,
      activeMenuIndex: Math.max(0, nav.indexOf(stack[0].name)),
    });
    focus(move.row, move.column);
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
    youtubeProgress,
    nextEpisode,
    sources: (item, at) => go({ name: 'Sources', item, at }),
    // Safe external playback entry (e.g. inbound app-control handoff). It
    // routes through the same internal launch path so movie/series playback
    // is never duplicated. Callers must only invoke it when the hub is wired
    // up for the server; it is not safe before the hub is created.
    playItem: (item, source = {}, resume = 0) => launch(item, source, resume),
  };
}
