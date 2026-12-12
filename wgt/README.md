# Atlas Client — Tizen TV Widget (WGT)

A TV-first client for the **Atlas Server** / **anthology-dav** engine
(Android app, embedded Go server). It connects to a running Atlas server
and surfaces every feature the server exposes:

- **Home** — server health (status chip), hero, continue-watching rail (resume), genre chips + genre discovery, sectioned carousels (library/trending/popular movies/series/anime/top-rated) with See All → catalog, quick actions
- **Search** — dedicated Ara screen: query input, type filters (Tümü/Filmler/Diziler/Animeler), "Sadece oynanabilir" source-availability check, recent searches, trending preview
- **Catalog** — paginated discovery grid with See All navigation, type chips (Tümü/Filmler/Diziler), pagination button + auto-load near the end, person credits (Filmografi)
- **Live TV** — full channel catalog, groups, favorites, hidden channels, per-channel health, EPG now/next, schedule, stream sources, bulk actions, per-channel prefs, live fallback/retry with banner + reliable provider switch
- **Player** — resume position (saved every ~10s + on stop/end), continue-watching, auto-next episode with 5s countdown, source reliability feedback, sources panel
- **Media** — local audio/video files (Range seeking), upload, delete, playlists (`media.m3u`)
- **Radio** — Radio Browser directory (search, country), import/click-report, saved custom stations, playlist (`radio.m3u`)
- **Music** — YouTube audio search + playback via `/api/music/*` (search/resolve/stream)
- **Library** — saved VOD titles (movies/series/anime), live-title search (`/api/search`), provider preference, playlist (`playlist.m3u`), add/remove, copy VOD playlist URL
- **Admin** — extra sources (built-in presets, remote URL lists, M3U file upload), EPG status + manual refresh, scheduler status, auto-refresh settings, UI preferences, VOD provider list, backup export / restore, multi-user session (sign in / create account / sign out)

All screens work with both **single-user** (HTTP Basic + optional `X-Atlas-Token` for mutating calls) and **multi-user** (session token) servers. Playback URLs (`/stream/resolve`, `/live/stream`, `/media/file`, `/guide.xml.gz`, playlists) automatically receive `?token=<sessionToken>` in multi-user mode.

## Layout

```
wgt/
├── index.html          # app shell (topbar / tabbar / view / player / modal / toasts / overlay)
├── config.xml          # Tizen TV widget manifest (profile: tv, allow.mixedcontent, nativeInput)
├── icon.png            # 1254×1254 app icon
├── assets/
│   └── hls.min.js      # hls.js 1.7.5 (HLS playback on Chromium kiosks)
├── css/
│   └── app.css         # dark cinematic design system
├── js/
│   ├── icons.js        # ~55 inline SVG icons (Fraunces-free, self-contained)
│   ├── util.js         # escapeHtml/fmtBytes/fmtDuration/copyText/debounce/...
│   ├── store.js        # localStorage resume positions, continue-watching, source reliability, recent searches
│   ├── state.js        # localStorage settings (serverUrl, credentials, session, theme)
│   ├── ui-helpers.js   # shared card/rail/stat/empty-state templates
│   ├── api.js          # every /api/* route the server exposes (auth, status, live, media, radio, music, tmdb, library, backup, ui-prefs)
│   ├── focus.js        # TV D-pad navigation engine (arrows/Enter/Back)
│   ├── player.js       # video/audio player: native HLS → hls.js fallback, OSD, seek, volume, subtitles, resume + auto-next countdown
│   ├── vod-modal.js    # shared VOD details modal (used by Home and Library)
│   ├── screens/
│   │   ├── home.js     # stats + hero + continue watching + genre chips/discovery + See All rails + quick actions
│   │   ├── catalog.js  # paginated See All grid (discover + person credits) with type chips
│   │   ├── search.js   # dedicated search screen (filters, playable check, recents, trending preview)
│   │   ├── live.js     # catalog, favorites, groups, health, EPG, schedule, sources, live fallback/retry
│   │   ├── media.js    # local files, upload/delete, playlists
│   │   ├── radio.js    # directory search, custom stations, playlists
│   │   ├── music.js    # YouTube search + playback
│   │   ├── library.js  # saved titles, title search, provider preference
│   │   └── admin.js    # sources, EPG/scheduler, providers, backup/restore, UI prefs, session auth
│   └── app.js          # bootstrap, router, toasts, modal stack, connection modal
└── README.md           # this file
```

## Install / pack

The widget is a static WGT — the same layout works for:

- **Tizen TV app** — package `config.xml` + `index.html` + `js/` + `css/` + `assets/` + `icon.png` with the Tizen CLI (`tizen package`), then install with `tizen install`. Tizen CLI is **not** required for development.
- **Plain browser / Chromebox dev** — open `index.html` directly (or `npx serve .`).
- **Tizen app (sideload)** — copy the folder to a TV box running Tizen WebView / TizenTV-Apps and serve over LAN.

### Configuration

On first launch the app asks for:

- **Server URL** (e.g. `http://192.168.1.50:8085`) — a running Atlas server.
- **Basic auth user/password** (optional) — for protected single-user servers.
- **Admin API token** (optional) — for mutating requests in single-user mode.
- **Session login** (Admin → Session) — multi-user mode; the app stores the session token locally.

All settings are stored in `localStorage` (`atlas_client_settings_v2`) and never leave the device.

## Development

- Focus engine: D-pad (Arrow keys) moves between focusable elements, Enter/Space activates, Escape/Backspace goes back. The top bar and tab bar are focusable.
- Layout is TV-first: everything is 16:9, surfaces are large, focus rings are 3px, inputs are hidden until needed.
- Videos play through the `<video>` element with HLS via hls.js when the device lacks native HLS support (Chromium-based kiosks), falling back to native on WebKit TVs.
- hls.js is bundled at `assets/hls.min.js` (hls.js 1.7.5, MIT) — no CDN dependency.

## API coverage

The client consumes every route the embedded `anthology-dav` engine exposes:

| Route | Screen |
|---|---|
| `/api/auth/register\|login\|logout\|me` | Admin → Session (sign in / create account / sign out) |
| `/api/status` | Home (health + counts), top-bar status chip |
| `/api/search` | Library (title search; also surfaces results to VOD modal) |
| `/api/library` (GET / add / remove / provider) | Library, Home |
| `/api/providers` | Admin (provider list) |
| `/api/music/search` `/resolve` `/stream/*` | Music |
| `/api/live/channels` `/health` `/health/check` `/logo` `/sources` `/prefs` `/prefs/bulk` `/epg` `/epg/status` `/epg/refresh` `/scheduler` `/extra-sources` (GET/PUT/POST upload/DELETE) `/reload` | Live TV, Admin |
| `/api/tmdb/home` `/details` `/season` `/discover` `/person` | Home, VOD modal (`/discover` and `/person` are client-supported; not surfaced in the UI) |
| `/api/backup` (GET) + `/api/backup/restore` (POST) | Admin |
| `/api/ui-prefs` (GET/PUT) | Admin |
| `/api/media` (GET/POST upload) `/media/{id}` DELETE | Media |
| `/api/radio` (GET/POST) `/browse` `/country` (GET/PUT) `/import/{uuid}` `/click/{uuid}` `/catalog/refresh` `/{id}` PUT/DELETE | Radio |
| `/api/backup` | Admin |
| `/guide.xml.gz`, `/live.m3u`, `/media.m3u`, `/radio.m3u`, `/playlist.m3u` | Quick actions, Playlists |
| `/dav/*` (WebDAV) | Quick actions (copy URL) |
| `/stream/resolve` `/sub/resolve` | VOD / Live playback |

## Testing

The screens and modals are guarded by a headless jsdom smoke-test harness (not shipped) covering: boot, navigation, Home stats, VOD details modal, Live TV grid + channel modal + favorite toggle, Media list + player, Radio catalog + add station, Admin sources save + EPG refresh + presets, Backup modal, session sign-in/out, title search, provider list.
