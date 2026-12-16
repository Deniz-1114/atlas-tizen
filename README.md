# Atlas for Samsung Tizen

<img src="tizen/icon.png" width="240" alt="Atlas sunset and wordmark">

**Development build: v3.0.0-alpha.7** · [Download Atlas](https://github.com/Deniz-1114/atlas-tizen/releases/latest) · [Changelog](CHANGELOG.md)

Atlas plays live TV and movies on Samsung TVs running Tizen 5.0 or later. It uses the sunset artwork and dark coral theme from [Atlas for Android](https://github.com/Deniz-1114/atlas-android). Bring your own M3U/M3U8 playlists or Xtream login, or connect to [Atlas Server](https://github.com/Deniz-1114/atlas-server-android).

## Install and connect

1. For the new server interface, build the alpha from this checkout. The stable release has the earlier playlist interface. Sideload it using a Samsung TV installer or [Tizen Studio](tizen/README.md). Your TV may require signing with a Samsung TV certificate profile.
2. Choose **Atlas Server** at first launch or **Settings → Channel Source → Add Playlist → Atlas Server**. Enter the Android device’s LAN address (for example, `192.168.1.105`) and choose **Connect**. Bare addresses use port 8085. Explicit ports and complete HTTP(S) base URLs are accepted.
3. The TV checks `/api/status` and saves the advertised **Live TV**, **Movies & Series**, **Radio** and **Local Media** playlists. Atlas opens Home. Press Left from the first item in any row to access the navigation rail. Existing manual entries are not converted automatically; connect once via Atlas Server to enable Home. For multi-user Atlas servers, sign in with your server account. The TV remembers the address, not your password or login token. Use HTTPS: plain HTTP exposes credentials on the network. Use **Sign out** in the navigation rail to change users. Reconnect through Atlas Server if the server changes authentication mode.

Manual **M3U Playlist** and **Xtream Login** remain available. There is no fixed playlist count; storage depends on the TV.

**Upgrading from v2.0.0:** Atlas uses a separate application ID (`AtlasTizen.Atlas`). Keep the older player installed until you have re-entered your playlists. Saved settings do not move between applications. Updates are manual.

## Atlas Server mode (alpha)

- **YouTube** (rail tab): browse Home, For You, Subscriptions, History and Watch Later, search YouTube, open channel pages and videos, follow/unfollow channels and add videos to Watch Later. Playback uses the server-resolved, proxied stream URL. Watch history is recorded on the server.

- **Home** displays featured, trending, popular and top-rated titles from the server. **Search** uses the TV keyboard and searches the server catalog, TV and radio. Press OK on the search field to edit it, then Enter to search.
- **Movies / Series** → title → **Play** or **Choose source**. Direct playback does not add the title to the server library. **Library** opens the saved movie/series and local media feeds.
- **OK** pauses or resumes a movie. **Left / Right** seek 10 seconds. **Down** opens playback options including provider selection and available tracks. **Back** returns to the previous screen. Selecting a different provider restarts the stream at the prior time where supported.
- **Settings → Playback** includes movie quality, preferred audio and subtitle language, and an optional 10-second same-season next episode countdown. **Back** cancels the countdown.
- **My List**, **History**, recent searches and viewing progress are local to this TV, server address and Atlas account. Select My List on a title or use the live TV/radio playback menu to save a station. No cross-device synchronization.
- See [server integration](docs/ATLAS_SERVER.md) for dependencies and limitations.

## Live TV remote controls

- **Left / OK** opens the channel list. Use **Up / Down** to navigate and **OK** to play.
- **Right** opens playback options. On Atlas live channels, choose **Sources** to check available streams, quality and latency. Choose a source or **Automatic** to let the server decide. No `?sources=all` is needed.
- **Back** closes a menu. **CH+ / CH−** switches channels.

## Development

Use Node.js 22 and run `npm ci`, then `npm run dev`. Run `npm test` and `npm run lint` before packaging. See [Tizen packaging](tizen/README.md) for build instructions.

Based on [EN TV Player](https://github.com/Nur-allhi/en-tvplayer) by Nur-allhi. Original copyright and [MIT license](LICENSE) retained.
