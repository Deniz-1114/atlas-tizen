# Atlas Tizen widget

Run from the repository root with Node.js 22 and Python 3 (`python`). The default signed packaging mode also requires OpenSSL on PATH:

```sh
npm ci
npm run build
npm run tizen
```

The packaging script copies `config.xml`, uses the player version, and writes `Atlas-Tizen-v<version>_<commit>.wgt` under `stable/` on main or `beta/` on working branches. The app ID is `AtlasTizen.Atlas`. Keep generated keys private.

To deliberately package an **unsigned** WGT without reading or generating a certificate, use:

```sh
npm run tizen -- --unsigned
```

An unsigned widget may need to be signed with a developer certificate before a TV will install it.

The default local packaging mode uses a self-signed certificate, not a Samsung distributor certificate. If the TV requires Samsung signing, extract the widget into a clean folder, remove `signature.xml`, then package the folder with your Samsung TV certificate profile in Tizen Studio. Use the same author certificate for future in-place updates. With the TV connected in Developer Mode, install the signed widget using `tizen install -n <widget.wgt> -t <target>`.
