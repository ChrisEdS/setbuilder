# SETBUILDER

[Deutsch](README.de.md) · **English**

SETBUILDER plans a DJ set from a rekordbox USB stick, checks transitions, and writes the finished set back as a playlist on the same stick.

[![Quality](https://github.com/ChrisEdS/setbuilder/actions/workflows/ci.yml/badge.svg)](https://github.com/ChrisEdS/setbuilder/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-5.12.3-blue.svg)](https://github.com/ChrisEdS/setbuilder/releases)

**Version 5.12.3**

For DJs who already export with rekordbox and want to plan a slot before the gig.

## Features

- **Stick or collection as the library** — Playlists, key, and BPM come from the rekordbox export. Without a stick, load the collection as XML.
- **Plan the set in a slot** — Playing time against slot duration, roles (Anchor, Bridge, Groove), alternatives, and an energy arc (Open, Lift, Rise, Peak, Release).
- **Hear transitions** — Player with waveform, hot cues, and a join view for the planned overlap.
- **Safe write to the stick** — Save the playlist, snapshot `export.pdb` and the player library first, roll back if the check fails.
- **German and English** — UI and manual in both languages. Spotify and Tidal are optional.

## Requirements

| What | Evidence |
| --- | --- |
| Node.js **22** | CI (`.github/workflows/ci.yml`) and the existing start notes |
| npm | `package-lock.json` is in the repo; CI uses `npm ci` |
| rekordbox USB stick **or** collection XML | Manual in `docs/GUIDE.md` |
| Desktop app for the normal stick workflow | Port **4317**; preview and file copy need the desktop app |

Builds exist for Mac, Windows, and Linux. Manual screenshots come from Chrome. The repo does not define an official browser matrix: [TODO].

`package.json` has no `engines` field. Node 22 is the version named by CI and the previous README.

## Installation

### Desktop app (recommended)

1. Download the build for your system from [GitHub Releases](https://github.com/ChrisEdS/setbuilder/releases).
2. Install the app. The desktop app starts the local server and opens it on port **4317**.
3. On macOS, an unsigned download may need quarantine removed once:

```bash
xattr -dr com.apple.quarantine /Applications/SETBUILDER.app
```

Alternatively:

```bash
sh scripts/unquarantine.sh /Applications/SETBUILDER.app
```

### From the repo (development)

1. Install Node 22 and npm.
2. Install dependencies and start the dev server:

```bash
npm install
npm run dev
```

3. Open [http://127.0.0.1:4327](http://127.0.0.1:4327).

### Desktop shell from the repo

```bash
npm install
cd desktop
npm install
npm start
```

Packaging: see [`desktop/README.md`](desktop/README.md).

```bash
cd desktop
npm run dist
```

Output under `desktop/dist/`: macOS `.dmg`/`.zip`, Windows NSIS installer, Linux AppImage and `.deb`.

## Configuration

Spotify and Tidal are optional. rekordbox alone needs no credentials.

Template: [`.env.example`](.env.example). Save locally as `.env.local` (do not commit). The app can also store the values under **Connections & setups**.

| Variable | Purpose |
| --- | --- |
| `SPOTIFY_CLIENT_ID` | Spotify app, [Developer Dashboard](https://developer.spotify.com/dashboard) |
| `SPOTIFY_CLIENT_SECRET` | Spotify secret |
| `SPOTIFY_REDIRECT_URI` | Desktop: `http://127.0.0.1:4317/api/auth/callback`. Dev server: `http://127.0.0.1:4327/api/auth/callback` |
| `TIDAL_CLIENT_ID` | Tidal app, [developer.tidal.com](https://developer.tidal.com) |
| `TIDAL_CLIENT_SECRET` | Tidal secret |
| `TIDAL_REDIRECT_URI` | Desktop: `http://127.0.0.1:4317/api/auth/tidal/callback`. Dev server: port **4327** |

Tidal scopes from the stored config: `user.read` and `playlists.read`. The redirect URI must match the developer app exactly.

Other environment variables the code reads:

| Variable | Purpose |
| --- | --- |
| `SETBUILDER_PORT` / `SETFORM_PORT` | Desktop port, default **4317** |
| `SETBUILDER_DATA_DIR` / `SETFORM_DATA_DIR` | Data directory; otherwise `.data/` in the working directory |
| `SETBUILDER_DESKTOP` | Set to `1` by the Electron shell |
| `SETBUILDER_STANDALONE` / `SETFORM_STANDALONE` | Next standalone build for the desktop package |

Example `.env.local` for the dev server:

```bash
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
SPOTIFY_REDIRECT_URI=http://127.0.0.1:4327/api/auth/callback

TIDAL_CLIENT_ID=
TIDAL_CLIENT_SECRET=
TIDAL_REDIRECT_URI=http://127.0.0.1:4327/api/auth/tidal/callback
```

## Usage

Step-by-step with screenshots: [docs/GUIDE.md](docs/GUIDE.md). Quick start: [docs/QUICKSTART.md](docs/QUICKSTART.md).

### Minimal example

1. Start the app (desktop **4317** or dev server **4327**).
2. Plug in the rekordbox USB stick and open **Load stick & prepare**.
3. Under **Build set**, pick a playlist and tap **Load as set**.
4. Set the slot duration and check the order.
5. Under **Export**, use **Write to stick**, then eject the stick in SETBUILDER.

Without a stick: in rekordbox choose **File → Export Collection in XML…**, then **Load collection** in SETBUILDER.

### Use case: put a collection-XML set onto the stick

1. Load the collection XML and build the set.
2. Plug in a stick that already has a rekordbox export.
3. **Sync to stick** copies missing audio, analysis, and artwork, adds new titles, and writes the playlist. The rekordbox library on this computer (`master.db`) stays untouched. Titles without a local file are listed and left out.

### Use case: hear a transition before the gig

1. Tap **Play** on a set row.
2. **Before** / **Now** / **After** play the handoff with that row’s overlap length.
3. **Player** / **Join** switches the join view. Transition notes stay in the set, not in the audio file.

Before the gig: eject the stick in SETBUILDER, check it on the CDJ/XDJ, and keep a backup of the stick.

## Architecture

```text
src/app/          Next.js App Router, UI and API routes
src/components/   UI (set builder, stick, player)
src/lib/          Domain logic (stick, PDB, set, energy, i18n)
desktop/          Electron shell, packaging, signing
docs/             Manual and screenshots
scripts/          Essentia assets and test register
```

The web app runs locally. The desktop shell starts the same server and talks to USB volumes through `/api/desktop/*`. Energy 1–10 is measured with [essentia.js](THIRD_PARTY.md) in the browser.

There is no Dockerfile and no Helm chart. SETBUILDER is a local desktop/dev app, not a cluster service.

## Troubleshooting

**macOS: “SETBUILDER.app is damaged and can’t be opened”**  
The app is not damaged. macOS sets `com.apple.quarantine` on browser downloads. Remove quarantine (see Installation) and open the app again.

**Dev server and desktop use different ports**  
`npm run dev` listens on [http://127.0.0.1:4327](http://127.0.0.1:4327). The desktop app uses port **4317**. OAuth redirects must match the port in use.

**Stick will not load**  
Choose the rekordbox export, not a folder that only holds music files. If a snapshot is on the stick, use **Back to the last playable snapshot** on the stick card, then eject and test on the player. Details: [docs/GUIDE.md](docs/GUIDE.md).

**Spotify or Tidal: credentials missing**  
Enter Client ID and Secret under **Connections & setups**, or create `.env.local`. rekordbox alone does not need this.

**Windows SmartScreen or unsigned packages**  
Without a certificate the builds are unsigned. On Windows, “Run anyway” continues the install. Linux starts the AppImage directly. Signing: [`desktop/README.md`](desktop/README.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Short form: open an issue, branch as `feat/#n-slug` or `fix/#n-slug`, open a PR with `Fixes #n`, wait for Quality CI to go green.

Tests:

```bash
npm test
```

Types and lint:

```bash
npx tsc --noEmit
npm run lint
```

## License

MIT, see [LICENSE](LICENSE). Energy measurement uses essentia.js (AGPL-3.0); see [THIRD_PARTY.md](THIRD_PARTY.md).

Support: [GitHub Sponsors @ChrisEdS](https://github.com/sponsors/ChrisEdS).
