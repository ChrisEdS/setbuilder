# SETBUILDER

[Deutsch](README.de.md) · **English**

**Version 5.11.2**

SETBUILDER helps you plan a DJ set from a rekordbox USB stick, check how the titles flow together, hear the joins at home, and write the finished set back as a playlist on the same stick. The app speaks German and English.

**Who it is for:** DJs who already export music with rekordbox and want to shape a slot—not just a playlist—before the gig.

## In four steps

1. **Load the stick** — read the playlists and library from your rekordbox stick. **Reading…** ends once playlists and the track list are usable; covers and analysis catch up after. Without a stick: load the collection as XML and build the set locally.
2. **Build the set** — start from a playlist, set the slot (the time you have), and order your performance titles.
3. **Shape the night** — roles (Anchor, Bridge, Groove), arc phases (Open, Lift, Rise, Peak, Release), transitions, and alternatives.
4. **Write to the stick** — save the set as a playlist on the stick, eject, and test on your player. If the stick will not load, put back the last playable snapshot. **Sync to stick** copies missing titles and analysis from the local collection XML onto the stick.

## What you get

- **Playlist becomes the set** — Your rekordbox stick is the library: load a playlist and its order becomes your set list, with key and BPM as exported. Collection XML loads that same library without a stick. You plan inside a **slot** (the time you have), not just playlist length.
- **Playing time vs slot** — On each row, the overlap you plan is taken off that title's length. The status line adds up **playing time** against the slot and tells you when the set runs too long.
- **Roles and alternatives** — Mark each performance title **Anchor**, **Bridge**, or **Groove** so you see its job in the night. **Alternatives** hold reserve titles beside the list; they stay out of playing time until you drag one in.
- **Energy 1–10 (openkey)** — Each title gets Mixed In Key-style energy (1–10). The lightning left of **Load as set** reads tags or measures **that playlist** without loading it. **Write to MP3** stores the level in the file (key, BPM, and audio stay). Green means every file has a level; amber plus `40/55` means some still lack one. Empty playlists have no lightning. The setlist shows a ten-tick meter per title.
- **Energy arc** — In the arc view, place titles across **Open**, **Lift**, **Rise**, **Peak**, and **Release** over your slot. You see whether the build and peak land where you want before you play.
- **Rehearsal** — **Before**, **Now**, and **After** play the handoff into the next title using the overlap length from that row. **Player** / **Join** at the top of the player is a view switch (Light is the compact player, not a gate). **Join** overlays the next stick file for that overlap: **Sync**, **Cue** (playing returns to the mix start; paused off-start sets it), a crossfader that stays where you drag it, red downbeat lines, and incoming grid **±1 ms** (Shift **10 ms**). Tweak the transition mark while you listen; it lives in the set, not in the file on the stick.
- **Beatgrid on the waveform** — Nudge the rekordbox beatgrid in the player (**−5**, **+5**, **1**). Hot cues **A–H** sit on the waveform; **Q** snaps new cues to the grid, and you can write cues back to the stick when you export.
- **Tempo in the full player** — With **Light** off, a pitch fader sits beside the waveform. Up is faster. The range starts at **±10%**; one click switches to **±25%** and the fader position stays. **MT** keeps the key and changes only the tempo. **Tempo** next to **Q** hides the fader; the tempo stays, and the button shows the percent when it is not zero. Double-click the percent to return to 0.
- **Safe write to stick** — **Write to stick** saves performance titles and alternatives as a playlist on the same USB stick. **Sync to stick** copies missing files and analysis from collection XML, adds new titles to the stick database, then writes the playlist. SETBUILDER keeps a snapshot of `export.pdb` and the player library first, re-reads the database to verify the write, and rolls back if the check fails. If the stick later will not load, **Back to the last playable snapshot** puts that pair back. Audio files stay. SETBUILDER playlists written after the snapshot disappear. The rekordbox library on this computer is left untouched.
- **German and English** — Toggle **DE** / **EN** anytime; the same screens and manual exist in both languages.

Step-by-step manual with screenshots: [docs/GUIDE.md](docs/GUIDE.md)

## Run it

Mac, Windows, and Linux builds are on [GitHub Releases](https://github.com/ChrisEdS/setbuilder/releases). The desktop app opens in your browser at port **4317**.

An unsigned Mac download sometimes needs this once:

```bash
xattr -dr com.apple.quarantine /Applications/SETBUILDER.app
```

From the repo, with Node 22:

```bash
npm install
npm run dev
```

The dev server is [http://127.0.0.1:4327](http://127.0.0.1:4327). Tests: `npm test`.

Desktop shell from the repo:

```bash
npm install
cd desktop
npm install
npm start
```

Packaging notes: [`desktop/README.md`](desktop/README.md).

## License

MIT, see [LICENSE](LICENSE). Energy measurement uses essentia.js (AGPL-3.0); see [THIRD_PARTY.md](THIRD_PARTY.md).

Support: [GitHub Sponsors @ChrisEdS](https://github.com/sponsors/ChrisEdS).
