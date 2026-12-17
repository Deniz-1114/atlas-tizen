# Atlas Server integration — v3 alpha

Reference revisions: [Android repository client](https://github.com/Deniz-1114/atlas-android/blob/9f5c8a9ea7ebad79ad86cb76caa4d704d8e1d6aa/app/src/main/java/app/atlas/tv/data/AtlasRepository.kt) and [Go web handler](https://github.com/Deniz-1114/atlas-server/blob/main/web/handler.go). The Go handler lived at core/web/handler.go in the old atlas-server-android repo; atlas-server carries it at web/handler.go on main. These are source-level findings, not a hardware compatibility claim.

## Implemented

`player/src/server.js` reads `GET /api/status`. The reported LAN interface can be different from the one the TV reached. Use the entered origin and base path with the known route for each advertised field. Never forward credentials or follow a server-supplied playlist host during discovery.

| Field | Route | Count hint |
|---|---|---|
| live_playlist_url | /live.m3u | live_channels_count |
| playlist_url | /playlist.m3u | library_count |
| radio_playlist_url | /radio.m3u | radio_stations_count |
| media_playlist_url | /media.m3u | local_media_count |

Keep the existing M3U storage model. Prefer a populated playlist; check alternatives sequentially on empty results or errors. Do not commit a failed or cancelled connection. Reconnecting keeps custom names and avoids duplicate URLs. Switching and refreshing use the existing playlist system. Imported feeds carry an `atlasBase` marker. A selected marked feed opens the discovery hub at boot. Standalone playlists without it keep the original player.

## Discovery and playback contracts

- Home: `GET /api/tmdb/home`; browse `/api/tmdb/discover` with `category`, `type`, `genre_id`, `page`. Treat server recommendations as editorial/discovery content, not personalized history.
- Search: `/api/search?q=…` searches TMDB, not just the library. Search channel and radio names separately. Details: `/api/tmdb/details?id=…&type=…`; episodes: `/api/tmdb/season?id=…&season=…`.
- Movie sources: `/api/sources` takes `type`, `tmdb_id`, `title`, `original_title`, `year`, `season`, `episode`. Android builds `/stream/resolve` with the same identity plus optional `provider`, `audio`, `quality`. Validate playback of a non-library title and provider switching on a real server before claiming support. Library writes are separate (`/api/library/add`, `/api/library/remove`), never required as a discovery step.
- Subtitles: Android builds `/sub/resolve` with title identity and `lang`. Check available tracks and engine support before showing options.
- Authentication: when status advertises `multi_user`, save the feed descriptors without probing protected M3Us. POST JSON to `/api/auth/login`, verify the numeric user ID with `/api/auth/me`, and send a memory-only bearer token to fixed API routes on that server. The client omits cookies and rejects redirects for these requests. `/api/live/channels` and `/api/library` replace the protected live and library M3Us because the latter lack Authorization preflight support. Radio, local media, live source discovery and playback URLs do not receive the token.
- Keep `/api/live/sources?id=…` separate from movie discovery. Preserve the existing 4032 fallback and manual selection.


## Alpha implementation and boundaries

`hub.js` owns the navigation stack, focus, catalog and station grids. Requests are guarded by a view generation; late responses cannot replace the current screen. Home metadata is cached for five minutes. Entering playback releases the poster DOM. `catalog.js` owns provider requests, resolver URLs and local collections, scoped to the server base. The application does not save provider streams in viewing history. The server can still log requests.

Automatic playback asks the server to resolve first. After startup failure the client tries up to three distinct providers from discovery. A manually selected provider does not trigger that queue. Source changes stop the current stream, then load the new one at the saved time where possible. Back from source selection returns to browsing. Progress is sampled every ten seconds and on pause, hide and return. At 95% a title leaves Continue Watching. The next-episode countdown requires a confirmed next episode in the same season.

Audio and subtitle tracks depend on the selected stream and engine. For catalog titles the browser can request an external VTT when a preferred language is absent. Native AVPlay uses its own tracks. Radio tries native playback on TV. Devices and providers vary; validate against the actual server and hardware. Playback preferences include browser cue size, foreground, background and Shaka subtitle delay (±0.5, 1 or 2 seconds). These apply at the next VOD load; not all embedded tracks honor cue styling or timing. Native AVPlay and burned-in text are unaffected.

### Account and sync boundaries

Use HTTPS with a trusted certificate. Plain HTTP exposes login and session data on the network. LAN Basic and admin-token protection are separate and unsupported. Sign-out discards the local session; the server's logout endpoint only revokes cookies, not bearer sessions. A cold start requires signing in again. A 401 in the active catalog prompts reauthentication; after one minute the next page load rechecks identity. Local collections use the server base and user ID, not a password. They persist after sign-out and are not encrypted. This does not restrict playback of public URLs.

**Cross-device progress is not implemented.** The reviewed server exposes a library, not a watch-position API. Before enabling sync, the backend and Android client need an agreed account-scoped contract: advertise support in status, authenticate reads and writes, key by media type/TMDB ID/season/episode, store position and duration in seconds plus completion, and return server revisions for conflict handling. Deletions need tombstones so offline clients cannot undo Clear History. Do not repurpose library membership or send stream URLs. Keep local-only operation on older servers.

## Manual verification

1. Connect with a bare IP, then restart. Verify Home rather than playlist autoplay. Try a saved standalone M3U entry and check normal channel controls instead.
2. Navigate the rail with arrows, search for a title not in Library, choose a provider and seek forward. Switch via Down → Sources and verify the position on a seekable stream. Back should return to details with Resume.
3. Save and remove a title and a station. Reopen History. Play a non-first episode and confirm OK/Back during the countdown. Test native language tracks and external subtitles independently.
4. Disconnect the server during a request. Switch screens, reconnect and retry. Verify that stale responses do not change selections and no watch progress crosses server addresses.


### Additional hardware checks for alpha.2

- Connect over HTTPS; verify the Samsung IME, incorrect password, sign-out, second account, expired login and a cold launch. Confirm account libraries differ and local collections are isolated.
- Check large library paging, Home image loading and remote focus on a low-memory TV. Test caption timing and contrast on a known VTT track, then switch to live TV.
- Compare provider switching and audio-only radio streams on browser and AVPlay paths, including a codec rejected by the browser. Record TV model, firmware and provider; redact credentials and playback URLs.
