import { channelLogo } from './logos.js';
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
import { fetchPlaylistEntry } from './utils.js';
import { getSettings, getHiddenGroups } from './config.js';
import './hub.css';

const icons = {
  Home: 'M3 10L12 3L21 10V21H15V14H9V21H3Z',
  Search: 'M16 16L22 22M18 10A8 8 0 1 1 2 10A8 8 0 1 1 18 10',
  Movies: 'M3 5H21V20H3ZM3 10H21M7 5L10 10M14 5L17 10',
  Series: 'M2 6H22V19H2ZM8 22H16M9 10L15 13L9 16Z',
  'Live TV': 'M2 7H22V21H2ZM7 2L12 7L17 2M9 11L15 14L9 17Z',
  Radio: 'M3 8L20 2M3 8H21V21H3ZM6 12H11M6 16H10M19 15A3 3 0 1 1 13 15A3 3 0 1 1 19 15',
  Library: 'M3 3V21M8 3V21M13 5L19 21',
  'My List': 'M5 3H19V21L12 16L5 21Z',
  History: 'M3 12A9 9 0 1 0 6 5L3 8M3 3V8H8M12 7V12L16 14',
  Settings: 'M3 6H8M12 6H21M3 18H13M17 18H21M8 4H12V8H8ZM13 16H17V20H13Z',
};
const sections = [
  'Home',
  'Search',
  'Live TV',
  'Movies',
  'Series',
  'Radio',
  'Library',
  'My List',
  'History',
  'Settings',
];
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
  const available = Object.keys(feeds).filter((k) => entries.some((e) => e.url === base + '/' + feeds[k]));
  const nav = sections.filter((k) => !feeds[k] || available.includes(k));
  async function api(route, params) {
    const ticket = epoch;
    try {
      return session ? await session.request(route, params) : await catalogRequest(base, route, params);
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
    image.onerror = () => image.remove();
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
    if (document.activeElement !== selected && root.contains(document.activeElement)) document.activeElement.blur();
    if (r >= 0) {
      const row = selected.parentElement;
      if (selected.offsetLeft < row.scrollLeft) row.scrollLeft = selected.offsetLeft;
      else if (selected.offsetLeft + selected.offsetWidth > row.scrollLeft + row.clientWidth)
        row.scrollLeft = selected.offsetLeft + selected.offsetWidth - row.clientWidth;
      const top = selected.getBoundingClientRect().top,
        bottom = selected.getBoundingClientRect().bottom;
      if (r === 0) body.scrollTop = 0;
      else if (bottom > innerHeight * 0.94 || top < innerHeight * 0.08) body.scrollTop += top - innerHeight * 0.18;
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
    } else if (page.name !== 'Home') go({ name: 'Home' }, true);
    else if (page.r !== -1) focus(-1, 0);
    else actions.exit();
  }
  function line(label, cls = '') {
    if (label) node(body, 'h2', '', label);
    const tray = node(body, 'div', 'hub-line ' + cls),
      r = rows.length;
    const cells = [];
    rows.push(cells);
    return (label, action, kind = 'hub-action') => {
      const c = cells.length;
      const b = node(tray, 'button', kind, label);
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
    node(
      info,
      'div',
      'hub-kicker',
      [
        item.episode ? 'Episode' : item.type || 'Featured',
        item.year,
        item.rating > 0 ? '★ ' + Number(item.rating).toFixed(1) : '',
        item.runtime ? item.runtime + ' min' : '',
        ...(item.genres || []).slice(0, 2),
      ]
        .filter(Boolean)
        .join('   ·   '),
    );
    node(info, 'h1', '', displayTitle(item));
    node(info, 'p', '', item.overview || '');
    if (cta) line('', 'hub-hero-actions')('View details  ›', () => details(item));
  }
  function details(item) {
    go({ name: 'Details', item });
  }
  function posters(title, items) {
    if (!items || !items.length) return;
    const add = line(title, 'hub-posters');
    for (const item of items.slice(0, 100)) {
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
    if (at) add('Resume  ' + stamp(at), () => launch(item, {}, at));
    add(at ? 'Start over' : '▶  Play', () => launch(item, {}, 0));
    add('Choose source', () => go({ name: 'Sources', item, at }));
    return add;
  }
  function bookmark(add, item) {
    const label = () => (saved.find(item) ? '✓  In My List' : '+  My List');
    add(label(), (b) => {
      b.textContent = saved.update(item, !!saved.find(item)) ? label() : 'Storage full';
    });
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
    const row = node(body, 'div', 'hub-line');
    const input = node(row, 'input', 'hub-query');
    input.id = 'hub-search';
    input.placeholder = 'Search movies, series, channels and radio';
    input.value = page.q || '';
    const submit = () => {
      const q = input.value.trim();
      if (q) {
        searches.update({ type: 'search', id: q.toLowerCase(), title: q });
        go({ name: 'Search', q, r: 1, c: 0 }, true);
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
  async function content(ticket) {
    const { name, item } = page;
    const stale = () => ticket !== epoch;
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
          `${ep.episode_number}   ${ep.name || 'Episode'}${progress ? (progress.position ? '  ·  ' + stamp(progress.position) : '  ✓') : ''}`,
          () => details(episode),
          'hub-choice',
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
    const brand = node(rail, 'div', 'hub-brand', 'ATLAS');
    const logo = node(brand, 'img', '');
    logo.src = 'atlas.png';
    logo.alt = '';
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
      const signout = node(rail, 'button', 'hub-signout', 'Sign out · ' + session.username);
      signout.onclick = () => actions.confirm('Sign out on this TV?', () => actions.signOut());
      menu.push(signout);
    }
    node(rail, 'small', 'hub-server', new URL(base).host);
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
