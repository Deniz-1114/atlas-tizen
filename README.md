# Atlas for Samsung Tizen

<img src="tizen/icon.png" width="240" alt="Atlas sunset and wordmark">

**Current version: v2.1.0** · [Download Atlas](https://github.com/Deniz-1114/atlas-tizen/releases/latest) · [Changelog](CHANGELOG.md)

Atlas plays live TV and movies on Samsung TVs running Tizen 5.0 or later. It uses the sunset artwork and dark coral theme from [Atlas for Android](https://github.com/Deniz-1114/atlas-android). Bring your own M3U/M3U8 playlists or Xtream login, or connect to [Atlas Server](https://github.com/Deniz-1114/atlas-server-android).

## Install and connect

1. Download the `.wgt` linked in the latest release. Sideload it using a Samsung TV installer or [Tizen Studio](tizen/README.md). Your TV may require signing with a Samsung TV certificate profile.
2. Choose **Atlas Server** at first launch or **Settings → Channel Source → Add Playlist → Atlas Server**. Enter the Android device’s LAN address (for example, `192.168.1.105`) and choose **Connect**. Bare addresses use port 8085. Explicit ports and complete HTTP(S) base URLs are accepted.
3. The TV checks `/api/status` and saves the advertised **Live TV**, **Movies & Series**, **Radio** and **Local Media** playlists. Choose a saved entry in **Channel Source** and press OK to switch. Only one catalog loads at a time. This first setup flow supports single-user servers without authentication.

Manual **M3U Playlist** and **Xtream Login** remain available. There is no fixed playlist count; storage depends on the TV.

**Upgrading from v2.0.0:** Atlas uses a separate application ID (`AtlasTizen.Atlas`). Keep the older player installed until you have re-entered your playlists. Saved settings do not move between applications. Updates are manual.

## Remote controls

- **Left / OK** opens the channel list. Use **Up / Down** to navigate and **OK** to play.
- **Right** opens playback options. On Atlas live channels, choose **Sources** to check available streams, quality and latency. Choose a source or **Automatic** to let the server decide. No `?sources=all` is needed.
- **Back** closes a menu. **CH+ / CH−** switches channels.

## Development

Use Node.js 22 and run `npm ci`, then `npm run dev`. Run `npm test` and `npm run lint` before packaging. See [Tizen packaging](tizen/README.md) for build instructions.

Based on [EN TV Player](https://github.com/Nur-allhi/en-tvplayer) by Nur-allhi. Original copyright and [MIT license](LICENSE) retained.
