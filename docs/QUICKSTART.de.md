# Schnellstart

**Deutsch** · [English](QUICKSTART.md) · [README](../README.de.md) · [Anleitung](GUIDE.de.md)

SETBUILDER in wenigen Minuten starten und ein Set vom Stick laden.

## Desktop-App

1. Build von [GitHub Releases](https://github.com/ChrisEdS/setbuilder/releases) laden und installieren.
2. App öffnen. Sie läuft lokal auf Port **4317**.
3. Unter macOS bei der Meldung „damaged“ einmalig:

```bash
xattr -dr com.apple.quarantine /Applications/SETBUILDER.app
```

## Aus dem Repo

Node 22:

```bash
npm install
npm run dev
```

Dann [http://127.0.0.1:4327](http://127.0.0.1:4327) öffnen.

Desktop-Hülle:

```bash
npm install
cd desktop
npm install
npm start
```

## Erstes Set

1. rekordbox-USB-Stick anschließen.
2. **Stick laden & vorbereiten** öffnen und warten, bis Playlists da sind.
3. Unter **Set bauen** eine Playlist wählen und **Als Set laden**.
4. Slot-Dauer setzen.
5. **Exportieren** → **Auf Stick schreiben**.
6. Stick in SETBUILDER auswerfen und am Player prüfen.

Ohne Stick: in rekordbox die Collection als XML exportieren, in SETBUILDER **Collection laden**. Vorhören und Dateikopie brauchen die Desktop-App.

Spotify und Tidal sind optional. rekordbox allein braucht keine `.env.local`.

Ausführlich: [GUIDE.de.md](GUIDE.de.md).
