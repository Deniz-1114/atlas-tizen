# Atlas Server integration — first milestone

Reference revisions: [Android repository client](https://github.com/Deniz-1114/atlas-android/blob/9f5c8a9ea7ebad79ad86cb76caa4d704d8e1d6aa/app/src/main/java/app/atlas/tv/data/AtlasRepository.kt) and [Go web handler](https://github.com/Deniz-1114/atlas-server-android/blob/268f00e5d01bcf2a72a9552848d2dbd5594054bb/core/web/handler.go). These are source-level findings, not a hardware compatibility claim.

## Implemented

`player/src/server.js` reads `GET /api/status`. The reported LAN interface can be different from the one the TV reached. Use the entered origin and base path with the known route for each advertised field. Never forward credentials or follow a server-supplied playlist host during discovery.

| Field | Route | Count hint |
|---|---|---|
| live_playlist_url | /live.m3u | live_channels_count |
| playlist_url | /playlist.m3u | library_count |
| radio_playlist_url | /radio.m3u | radio_stations_count |
| media_playlist_url | /media.m3u | local_media_count |

Keep the existing M3U storage model. Prefer a populated playlist; check alternatives sequentially on empty results or errors. Do not commit a failed or cancelled connection. Reconnecting keeps custom names and avoids duplicate URLs. Switching and refreshing use the existing playlist system. These are saved feeds, not yet a synchronized server profile.

## Next integrations (not implemented by setup)

- Home: `GET /api/tmdb/home`; browse `/api/tmdb/discover` with `category`, `type`, `genre_id`, `page`. Treat server recommendations as editorial/discovery content, not personalized history.
- Search: `/api/search?q=…` searches TMDB, not just the library. Search channel and radio names separately. Details: `/api/tmdb/details?id=…&type=…`; episodes: `/api/tmdb/season?id=…&season=…`.
- Movie sources: `/api/sources` takes `type`, `tmdb_id`, `title`, `original_title`, `year`, `season`, `episode`. Android builds `/stream/resolve` with the same identity plus optional `provider`, `audio`, `quality`. Validate playback of a non-library title and provider switching on a real server before claiming support. Library writes are separate (`/api/library/add`, `/api/library/remove`), never required as a discovery step.
- Subtitles: Android builds `/sub/resolve` with title identity and `lang`. Check available tracks and engine support before showing options.
- Authentication: `/api/auth/login` establishes a web session. Verify cookies, cross-origin access and native AVPlay requests independently before enabling multi-user setup. Never put passwords in saved playlist URLs.
- Keep `/api/live/sources?id=…` separate from movie discovery. Preserve the existing 4032 fallback and manual selection.
