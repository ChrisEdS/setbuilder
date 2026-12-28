# Quick start

[Deutsch](QUICKSTART.de.md) · **English** · [README](../README.md) · [Manual](GUIDE.md)

Start SETBUILDER in a few minutes and load a set from the stick.

## Desktop app

1. Download a build from [GitHub Releases](https://github.com/ChrisEdS/setbuilder/releases) and install it.
2. Open the app. It runs locally on port **4317**.
3. On macOS, if you see “damaged”, run once:

```bash
xattr -dr com.apple.quarantine /Applications/SETBUILDER.app
```

## From the repo

Node 22:

```bash
npm install
npm run dev
```

Then open [http://127.0.0.1:4327](http://127.0.0.1:4327).

Desktop shell:

```bash
npm install
cd desktop
npm install
npm start
```

## First set

1. Plug in the rekordbox USB stick.
2. Open **Load stick & prepare** and wait until playlists appear.
3. Under **Build set**, pick a playlist and tap **Load as set**.
4. Set the slot duration.
5. **Export** → **Write to stick**.
6. Eject the stick in SETBUILDER and check it on the player.

Without a stick: export the collection as XML in rekordbox, then **Load collection** in SETBUILDER. Preview and file copy need the desktop app.

Spotify and Tidal are optional. rekordbox alone needs no `.env.local`.

Full steps: [GUIDE.md](GUIDE.md).
