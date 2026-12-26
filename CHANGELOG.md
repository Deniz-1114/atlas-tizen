# Atlas Tizen changelog

## [3.2.11] - 2026-12-26

### Added
- Launch playback directly from the launcher app via a Tizen app-control handoff: movies, series, anime and live channels are opened from a minimal payload (`atlasBase` + `item`/`channel_id`) — no URL or credentials needed.
- Only the newest pending intent is consumed; pre-connection intents queue until a matching Atlas server is active.
- Invalid or unsupported payloads are rejected with a clear message instead of attempting playback.

## [3.2.9] - 2026-12-18

### Fixed
- YouTube HLS auto-quality now starts conservatively and upgrades as bandwidth allows.
- YouTube decoder and quota errors now use a bounded Samsung AVPlay fallback while preserving TV-local resume.

## [3.2.8] - 2026-12-18

### Added
- YouTube playback now supports movie-like play/pause, seeking and skipping, TV-local resume, and improved automatic or manual HLS quality.

### Fixed
- YouTube retries and Shaka-to-AVPlay fallback continue from the current playback position.
- YouTube thumbnails no longer cover the navigation on older Tizen browsers.

## [3.2.7] - 2026-12-18

### Fixed
- YouTube videos that stay paused or stop advancing after loading now fall back to Samsung AVPlay instead of waiting forever.
- Native playback clears the loading/title overlays, and shutting down a stuck Shaka player can no longer block the fallback.

## [3.2.6] - 2026-12-18

### Fixed
- YouTube videos that leave Shaka loading indefinitely now fall back to Samsung AVPlay instead of remaining on the loading screen.

## [3.2.5] - 2026-12-18

### Fixed
- YouTube HLS and MP4 sources now use the server-reported format instead of relying on format detection for extension-less proxy URLs.
- YouTube playback falls back to Samsung AVPlay when Shaka attach stalls or rejects the source with error 4032.
- A delayed boot-time player attach no longer destroys the active channel's player.

## [3.2.4] - 2026-12-17

### Fixed
- Resume-progress on poster cards is now a thin track with a coral fill sized to the watched fraction, instead of a full-height block.
- Category buttons regain their fill — the global button rule no longer swallows the active-category highlight.
- The searchbar itself is borderless again, like the rest of the page.
- The search textbox no longer shows a focus ring.
- Poster cards have padding, so the focus ring no longer clips the year and type line.

## [3.2.3] - 2026-12-17

### Changed
- Search is now its own page in the nav bar: movies/TV shows and YouTube videos in one page, with the Live TV/Radio channel filter kept as before. The YouTube page no longer carries a search bar.
- Live TV is now a split view: the left half lists All channels + every group with channel counts and the right half shows the channels in the selected category, each pane scrolling independently.
- Side margins (64px) on every page; the hero keeps its full bleed.

## [3.2.2] - 2026-12-17

### Changed
- Implemented the exact Netflix-style UI from Stitch screens: pill-shaped top navigation with blurred backdrop, full-width hero banner with backdrop image and gradient overlay, large poster-focused cards that scale down on focus (0.95x), red accent borders on focused items, glowing white focus rings, horizontal content rows with section labels, category pill buttons for Live TV/Radio filtering, large rounded pill search input with search icon, and recent searches as pill chips.
- Brand now uses the actual atlas.png logo instead of a letter placeholder.

### Fixed
- Movie posters and backdrops now load from TMDB relative paths instead of showing blank cards.
- YouTube video thumbnails and channel avatars load correctly (no longer misrouted through TMDB resolver).

## [3.2.2] - 2026-12-17

### Changed
- Implemented the exact Netflix-style UI from Stitch screens: pill-shaped top navigation with blurred backdrop, full-width hero banner with backdrop image and gradient overlay, large poster-focused cards that scale down on focus (0.95x), red accent borders on focused items, glowing white focus rings, horizontal content rows with section labels, category pill buttons for Live TV/Radio filtering, large rounded pill search input with search icon, and recent searches as pill chips.
- Brand now uses the actual atlas.png logo instead of a letter placeholder.

### Fixed
- Movie posters and backdrops now load from TMDB relative paths instead of showing blank cards.
- YouTube video thumbnails and channel avatars load correctly (no longer misrouted through TMDB resolver).

## [3.2.1] - 2026-12-17

### Fixed
- Movie posters and backdrops now load from TMDB relative paths instead of showing blank cards.
- YouTube video thumbnails and channel avatars load correctly (no longer misrouted through TMDB resolver).
- Implemented Netflix-style UI from Stitch project: pill-shaped top nav, full-width hero banner, large poster cards that scale on focus, translucent top navigation, and glowing focus states.

## [3.2.0] - 2026-12-17

### Changed
- Redesigned the hub home screen with a Netflix-inspired theme: deep black background, red accent color, full-width hero banner with backdrop image, large poster-focused cards that scale on focus, translucent top navigation, and glowing focus states.

### Changed
- Refreshed the color palette across the player: black/charcoal surfaces (#0a0a0a, #141414) with Netflix red (#e50914) accents, white text, and cleaner focus rings.

### Fixed
- Movie posters and backdrops now load from TMDB relative paths (e.g. "/abc123.jpg") by expanding them to https://image.tmdb.org/t/p/{size}{path}. Previously relative URLs were silently dropped, leaving blank cards.
- YouTube video thumbnails and channel avatars no longer get misrouted through the TMDB image resolver. Relative non-TMDB URLs are no longer expanded, so YouTube covers load correctly.

## [3.1.1] - 2026-12-16

### Added
- Add persistent top navigation for the hub, with D-pad movement between tabs and content rows.

### Changed
- Refresh the hub hero, cards and glass surfaces with softer corners, clearer focus states and subtle motion.

## [3.0.0] - 2026-12-16

### Added
- Add YouTube to the hub: Home, Subscriptions, For you, History and Watch Later feeds, YouTube search, channel pages with follow/unfollow, and video detail pages with Watch Later — with Shaka/HLS playback over the server-resolved stream URL and per-play history recorded on the server.
- Cinematic streaming interface: deeper navy surfaces with a soft coral glow, frosted-glass sidebars and now-playing bar, rounded lifted cards with soft shadows, pill buttons and chips, glowing focus rings, and subtle entrance motion.

### Fixed
- YouTube streams now play through the server-resolved, proxied stream URL (`youtubeStreamUrl`) — plays resolved from `/api/youtube/stream` no longer mangle the scheme.
- Search results and the For you / Subscriptions / History feeds now render like the server's web cards (channel · published label, 16:9 frames with a duration chip and a two-line title, channel avatars centered on a quiet backdrop) instead of channel · duration on cover-cropped frames.
- YouTube search replaces the page instead of stacking duplicate screens, shows a Retry line when it fails, and focuses the results row correctly.
- YouTube channels in the generic channel list display `YOUTUBE` instead of a blob of raw artwork.

## [3.0.0-alpha.7]

- Fix page scroll on older TVs: the hub, sidebars, Settings and lists now shrink correctly inside flex containers (`min-height: 0`), the missing piece behind the stuck page.

## [3.0.0-alpha.6]

- Scroll the page to the D-pad focus in the hub, Home, Settings, sidebars and channel lists, so long pages no longer stop at the top as you navigate.

## [3.0.0-alpha.5]

- Use direct logo URLs from `/api/live/channels` for Atlas live playlists, matching Android. Keep the playlist lineup and playback URLs even if metadata is unavailable.

## [3.0.0-alpha.4]

- Show channel logos in Live TV, the sidebar, search, My List, History and the brief now-playing bar.
- Support Atlas Server, M3U and Xtream artwork, using channel initials for missing or broken images.

## [3.0.0-alpha.3]

- Browse Live TV by server-defined channel sections with counts, All Channels and focus restoration on Back.

## [3.0.0-alpha.2]

- Support multi-user Atlas sign-in and account-specific server libraries, favorites, history and recent searches.
- Add browser movie subtitle styling and timing preferences, with a preview under Playback.
- Load artwork near the viewport, page large account libraries and fix pointer confirmation.

- Add single-address Atlas Server setup, TV home, discovery, catalog search, movies, series, radio and library navigation.
- Stream catalog entries without saving them first, select providers and try alternate providers on automatic startup failure.
- Add per-server favorites, search history, Continue Watching, playback language preferences and same-season episode advancement.
- Auto-hide the playback title after autoplay and session restore.

## [2.1.0] - 2026-12-13

- Adopt the Atlas Android sunset artwork, TV launcher banner, navy surfaces and coral controls.
- Install separately as `AtlasTizen.Atlas`. Playlists from v2.0.0 must be added again.
- Allow more than three saved playlists and wrap cards into scrollable rows.
- Improve movie and episode format detection and allow more time for Atlas Server to resolve streams.
- Remove automatic app update checks and telemetry. Playlist refresh is still available.

## [2.0.0] - 2026-12-13

- Add dynamic Atlas live source switching to the EN TV Player base.

# Upstream EN TV Player history

## [3.2.0] - 2026-10-14

### Fixed
- Raw TS-style stream links now play via the TV's built-in player instead of looping the browser player (fixes Shaka 3016 hang loop on direct-media URLs).
- Channels blocked by CORS-restricted relays fall back to native playback once the browser attempts are exhausted.
- A live segment that expired (404) re-syncs to the live edge instead of killing playback with "link may have changed".
- Undecodable (3016) and over-quality (3017) failures now show plain-language messages instead of raw error codes.
- An expired mid-playback token (403) refetches the playlist for a fresh link instead of retrying the dead URL forever; 403 retries back off instead of hammering.
- A channel that never recovers stops retrying after 3 hard reloads with a clear message instead of buffering forever until the TV kills the app; a dead tune's retries no longer spill into the next channel.
- Smoother auto quality on slow relays: quality is re-picked every 8s (was 3s) with a smaller startup buffer, so playback stops flapping between qualities shortly after tuning.
- Fast channel zapping tunes only the final channel instead of stacking overlapping loads that left nothing playing.
- Recover when a channel loads but never starts: unexpected pauses are resumed automatically instead of sitting stuck on the channel name.
- Channels start playing sooner on slow relays (smaller resume buffer); tune logs now show destroy/init/load timings to chase startup delays.
- Fewer false "reloading channel" restarts on slow relays: the stall watchdog waits while stream data is still flowing instead of interrupting a recovery already in flight.
- Cleaner tune sequence: one status line (Connecting… → Buffering N% → playing) instead of competing connection/reloading messages; silent retries show only a light "try N" counter.
- Switching channels cuts the previous picture and sound instantly and resets the screen before connecting the new one.
- A frozen picture with a chatty-but-starved stream restarts after ~60s instead of sitting stuck forever; resume failures are now logged.
- DRM channel teardown unloads before destroying, so fast switching leaks fewer decoder key sessions (fixes intermittent "sometimes plays, sometimes not" on protected channels).
- Player setup gives up after 8s with a clear message instead of sitting stuck on the channel name when the video element is still busy from the previous tune.

## [3.1.0] - 2026-09-26

### Added
- Remembers the last group and channel: relaunching the app replays what was playing instead of always starting on channel 1.

### Fixed
- Channel/group list focus stays visible while scrolling with Up/Down held: stepwise instant scrolling replaces the jumpy re-centering, so the highlight never runs out of frame.
- Reload no longer strands you on the brand screen when cached stream links went stale: the resumed channel is re-tuned with fresh links once the background playlist refresh lands.

## [3.0.4] - 2026-09-25

### Fixed
- ClearKey license loading no longer breaks on cookie-authenticated channels: query-token auth is only attached to HTTP(S) URLs, never to the embedded `data:` license URI.

## [3.0.3] - 2026-09-25

### Added
- Audio track selection in the right sidebar for multi-audio channels.

### Fixed
- Cookie-authenticated channels (e.g. JioTV+ Business, Devotional) now play: edge-auth tokens from the playlist's Cookie header are sent as URL query params, since browsers refuse to send Cookie headers and native players don't.

---

## [3.0.2] - 2026-09-25

### Added
- Channel name under the center logo while a tune keeps buffering after load.

### Changed
- Single center logo: faint backdrop with a status line; the big brand block is gone, so stacked logos are impossible.

### Fixed
- Slow connects show the tune veil immediately with elapsed-seconds liveness instead of a frozen bare logo (BUG-022).

---

## [3.0.1] - 2026-09-25

### Fixed
- Buffering status messages ("Slow server…") now show as a separate line above the buffering pill, larger and centered, instead of cramped inside it.

---

## [3.0.0] - 2026-09-25

### Added
- Xtream Codes login as a first-class source: host + username + password with Test Login, provider categories as channel groups, provider channel order preserved. Live TV only.
- First-run source picker: new installs choose M3U playlist or Xtream login right after the splash, landing directly in the matching add form.
- Samsung remote Channel Up/Down buttons zap to the next/previous channel while watching, move the highlight in channel/group lists, and close the Menu to zap — with hardware keyCode support (427/428).
- Per-channel proxy toggle in the Menu (desktop testing relay, off by default behind Settings → Playback → Proxy menu).

### Changed
- Source add/edit forms start with the M3U/Xtream type selector, ask the playlist name last, and share one Test/Save/Cancel row with proper spacing.

### Fixed
- TV keyboard in Settings fields opens only after OK on the field, no longer while merely passing through inputs.
- Fresh-boot race where the source picker could pop over an already-open Settings page.

---

## [2.3.0] - 2026-09-25

### Added
- Provider-order channel listing by default (playlist file order preserved); A–Z sorting stays as an opt-in Settings toggle.
- Hide groups: per-group Show/Hide manager in Settings → Playback → Groups (global list, applies to lists, number-jump and search).
- Cross-group channel search: 🔍 Search row at the top of the group list with live results across all visible groups.

---

## [2.2.0] - 2026-09-11

### Added
- Channel Source revamp: max 3 saved playlists, compact side-by-side cards with added date and last-played time, full-width inputs with TV keyboard support, OK on a card loads it immediately, Left/Right card traversal, fetch button relabeled Active.
- Display toggles in Settings → Playback: App logo (top-left) and Quality badge (top-right) can be shown or hidden.

### Fixed
- Settings side-nav icon/title spacing, header moved to top, bigger white Settings title, card buttons pinned bottom-center.

---

## [3.2.0] - 2026-12-17

### Changed
- Redesigned the hub home screen with a Netflix-inspired theme: deep black background, red accent color, full-width hero banner with backdrop image, large poster-focused cards that scale on focus, translucent top navigation, and glowing focus states.

### Changed
- Refreshed the color palette across the player: black/charcoal surfaces (#0a0a0a, #141414) with Netflix red (#e50914) accents, white text, and cleaner focus rings.

## [3.0.0-alpha.3]

- Browse Live TV by server-defined channel sections with counts, All Channels and focus restoration on Back.

## [3.0.0-alpha.2]

- Support multi-user Atlas sign-in and account-specific server libraries, favorites, history and recent searches.
- Add browser movie subtitle styling and timing preferences, with a preview under Playback.
- Load artwork near the viewport, page large account libraries and fix pointer confirmation.

- Add single-address Atlas Server setup, TV home, discovery, catalog search, movies, series, radio and library navigation.
- Stream catalog entries without saving them first, select providers and try alternate providers on automatic startup failure.
- Add per-server favorites, search history, Continue Watching, playback language preferences and same-season episode advancement.
- Auto-hide the playback title after autoplay and session restore.

## [2.1.0] - 2026-09-10

### Added
- Kodi-style `#KODIPROP:inputstream.adaptive.stream_headers` support — per-channel custom headers (User-Agent, Referer, Authorization, X-*) sent with every stream request.
- Multi-key ClearKey DRM via `#KODIPROP:inputstream.adaptive.license_key` dict (`{KID:KEY}` unquoted and `{"KID":"KEY"}` JSON); single `KID:KEY` still works.

### Fixed
- Update checker never ran (defined but never invoked at boot) — now asks once and checks in background when opted in.

---

## [2.0.0] - 2026-09-08

### Added
- Slide-in player watermark (logo + EN IPTV) that docks once the sidebar hides.
- Stream type in the resolution badge (e.g. FHD • 6.2 Mbps • M3U8).
- Brand watermark backdrop — no blank screen on tune, errors, or empty states.

### Changed
- Tune sequence reworked: loading veil with spinner + centered channel name, name holds through buffering, status and errors share the bottom pill.
- Unified rounded card rows, white radius-following focus rings, and smooth focus scrolling across channel list, right menu, and Settings.
- Settings streamlined: Connection section removed, page title removed, About restructured into rows.
- Splash staged: icon, typed EN IPTV title, tagline, spinner; holds past the tagline when idle.

### Removed
- Proxy system removed (app, Settings, dev server) — the TV plays streams direct.

### Fixed
- Playing row stays marked across sidebar reopen, group changes, and refresh.
- Deep channel lists no longer jump to top (virtual scroll spacers).
- Transient upstream blips no longer restart healthy playback.
- Missing proxy destination no longer bypasses silently (legacy, pre-removal).
- Tizen fixes: flex-gap spacing, paint-before-teardown veil, video-plane layering, LAN-IP DRM guidance.

---

## [1.10.1] - 2026-09-07

### Fixed
- BUG-018: Fresh install with no playlist — backing out of Settings landed on a dead page. The player shell now initializes with zero channels and a "No channels" empty state, so sidebars and Settings stay reachable.
- BUG-019: Resolution badge lied (froze on the optimistic first pick). It now follows live ABR switches; Auto mode opens low for a fast first frame and climbs correctly (inverted upgrade/downgrade targets fixed).
- BUG-020: Interlaced (576i/1080i) channels played black with no error. Zero-frame watchdog migrates those to native AVPlay with the same proxy/headers.
- BUG-021: Relay rate-limit storms (403/401, "nothing plays"). Polite retries with cool-downs, fresh-token recovery for mid-playback 401, auto-advance on dead links, activity-aware load timeout.

### Changed
- Channel loading is staged: spinner, then first frame, then buffering percent — one indicator at a time.
- Buffering shows a stacked channel-name toast plus an enlarged pill with time-aware hints.
- Boot intro: logo holds, then flies toward the viewer before revealing the player.

---

## [1.10.0] - 2026-09-05

### Added
- Opt-in update checker — first-launch consent (default off), background check for new releases, gentle notice via Settings badge and What's New banner. Toggle in Settings → Playback.
- Download stats (`docs/STATS.md`) and Telegram contact (@nureallhiii) in README.

---

## [1.9.0] - 2026-09-05

### Fixed
- BUG-017: Tokenized live playlists (e.g. kliv) now play — channels no longer die after the first frame with "Connection lost" / Shaka 4032.
  - Stale-segment transmux failures and disabled-variant states are retried with a fresh playlist fetch (new token).
  - Access-denied (403/401) at load is retried twice with a fresh token before showing an error.
  - Accurate messages for stream-breakup errors; removed invalid Shaka config keys; fixed format-probe lookup on retry.

---

## [1.8.0] - 2026-09-05

### Fixed
- BUG-011: Remote OK on Settings now saves — playlist renames persist and quality toggles no longer revert.
- BUG-012: Enter inside Settings text fields now works on TV — Proxy URL saves, playlist name/URL forms submit and advance correctly.
- BUG-013: Channels that crashed inside Shaka on HLS date-time sync are retried once in compatibility mode instead of showing a cryptic engine error.
- BUG-014: Channels Shaka could not identify (extension-less/tokenized links) are now probed from their first bytes and retried with the correct format; error codes corrected to Shaka 5.x (including real 403 detection).
- BUG-015: "Try enabling Proxy" hint now shows bottom-center under the error message.
- BUG-016: Settings back button no longer sticks to the "Settings" title.

---

## [1.7.0] - 2026-09-03

### Fixed
- BUG-010: Some IPTV channels show black screen with no error (critical).
  - Added MIME type detection for direct TS/MP4 stream URLs — Shaka Player now correctly identifies raw IPTV stream formats.
  - Changed `ignoreManifestProgramDateTime` from `true` to `false` — fixes HLS streams that need date-time sync.
  - Enabled `forceTransmuxTS` — raw TS streams are now properly converted for browser playback.
  - Added `segmentFormat: 'mpegts'` for HLS — fixes IPTV servers that serve MPEG-TS segments.
  - Added video element `error`, `stalled`, and `waiting` event listeners — browser-level playback failures are now caught and shown to the user.
  - Reduced load timeout from 30s to 15s with visible error message instead of silent retry.
  - Added reconnect limit (3 attempts) — shows clear error after exhausting retries instead of looping forever.

### Changed
- All error messages rewritten in plain non-technical English — users can now understand and report issues clearly.
  - Removed HTTP codes (403, 404), codec names, DRM terms, and manifest references from user-facing messages.
  - Added actionable hints (e.g., "Try turning on Proxy", "Check your internet connection").
- Improved Shaka player config for Samsung Tizen IPTV compatibility (buffering, prefetch, bufferBehind).

---

## [1.6.0] - 2026-08-31

### Added
- Boot splash loading animation with logo entrance, typewriter tagline, and spinner.
- App version displayed on boot splash screen.
- What's New modal — shows once after update with all recent changes.
- Auto-refresh playlist on app launch (toggle in Settings → Playback).

### Fixed
- BUG-009: Fetch Active intermittent error during stream playback.
- Relay fallback now shows meaningful error messages.
- Fetch Active button disables during loading to prevent double-click.

---

## [1.5.0] - 2026-08-30

### Changed
- Updated app logo with new design.
- Updated Tizen community JSON for auto-release detection.

---

## [1.4.0] - 2026-08-28

### Added
- Channel name marquee scroll — long channel names auto-scroll horizontally in the sidebar.

### Fixed
- Sequential channel numbers in sidebar, channels sorted alphabetically within groups.
- Sidebar scroll not showing focused item at bottom of list.
- Instant channel switch on Up/Down, toast auto-hides after 0.5s.
- Consistent Left/Right sidebar navigation.

---

## [1.3.0] - 2026-08-28

### Added
- Responsive TV scaling — UI components scale proportionally based on screen size.
- Minimum 1.35x scale for comfortable couch viewing on 1080p TVs.

---

## [1.2.0] - 2026-08-28

### Fixed
- BUG-001: Debug console.log statements removed from production code.
- BUG-004: Favorite TODO comment removed.
- BUG-006: Tizen key registration warning added.
- BUG-007: Event listener cleanup added.
- BUG-008: Fresh install playlist fetch fixed.

---

## [1.1.0] - 2026-08-28

### Fixed
- BUG-001: Debug console.log statements removed from production code.
- App version display updated (was showing 1.0.0).
- Playlist fetch fails on first add after fresh install (BUG-008).

### Changed
- Updated README with tested installation methods.
- Added AI agent documentation (AGENTS.md, docs/*).
- Community package contribution.

---

## [1.0.0] - 2026-08-24

### Added
- Initial release — M3U/M3U8 playlist support, DRM channel playback, virtualized channel list, per-channel proxy toggle, Samsung Tizen remote control support, auto quality adjustment.
