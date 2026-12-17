# Download Stats

GitHub counts every `.wgt` download per release asset — direct installs and
Apps2Samsung bundle installs share one counter, so per-source numbers are not
available. Second-hand WGT sharing is invisible.

Refresh after each release:

```bash
gh api repos/Nur-allhi/en-tvplayer/releases --jq \
  "[.[] | {tag: .tag_name, downloads: ([.assets[] | .download_count] | add)}]"
```

## Downloads by release (2026-12-17)

| Release | Downloads |
|---------|-----------|
| v3.2.2 | 0 |
| v3.2.1 | 1 |
| v3.2.0 | 1 |
| v3.1.1 | null |
| v3.1.0 | null |
| v3.0.0 | null |
| v3.0.0-beta.1 | null |
| v3.0.0-alpha.7 | null |
| v3.0.0-alpha.6 | null |
| v3.0.0-alpha.5 | null |
| v3.0.0-alpha.4 | null |
| v3.0.0-alpha.3 | null |
| v3.0.0-alpha.2 | null |
| v2.2.0-beta.1 | null |
| v2.1.1 | null |
| v2.1.1-beta.3 | null |
| v2.1.1-beta.2 | null |
| v2.1.1-beta.1 | null |
| v2.1.0 | null |
| v2.0.0 | null |
| v1.1.0 | null |
| v1.0.0 | null |

## Active users

The app does not report usage statistics.
