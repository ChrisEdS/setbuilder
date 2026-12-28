# SETBUILDER

**Deutsch** · [English](README.md)

SETBUILDER plant ein DJ-Set aus einem rekordbox-USB-Stick, prüft Übergänge und schreibt das fertige Set als Playlist auf denselben Stick.

[![Quality](https://github.com/ChrisEdS/setbuilder/actions/workflows/ci.yml/badge.svg)](https://github.com/ChrisEdS/setbuilder/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-5.13.0-blue.svg)](https://github.com/ChrisEdS/setbuilder/releases)

**Version 5.13.0**

Für DJs, die schon mit rekordbox auf den Stick exportieren und vor dem Gig einen Slot planen wollen.

## Features

- **Stick oder Collection als Bibliothek** — Playlists, Key und BPM kommen vom rekordbox-Export. Ohne Stick lädst du die Collection als XML.
- **Set im Slot planen** — Spielzeit gegen die Slot-Dauer, Rollen (Anchor, Bridge, Groove), Alternativen und Energie-Bogen (Open, Lift, Rise, Peak, Release).
- **Übergänge vorhören** — Player mit Wellenform, Hot Cues und Join-Ansicht für die geplante Überlappung.
- **Sicher auf den Stick schreiben** — Playlist speichern, vorher `export.pdb` und die Player-Bibliothek sichern, nach fehlgeschlagener Prüfung zurückrollen.
- **Deutsch und Englisch** — Oberfläche und Anleitung in beiden Sprachen. Spotify und Tidal sind optional.

## Voraussetzungen

| Was | Beleg |
| --- | --- |
| Node.js **22** | CI (`.github/workflows/ci.yml`) und bestehende Startanleitung |
| npm | `package-lock.json` liegt im Repo; `npm ci` in CI |
| rekordbox-USB-Stick **oder** Collection-XML | Anleitung in `docs/GUIDE.de.md` |
| Desktop-App für den normalen Stick-Workflow | Port **4317**; Vorhören und Dateikopie brauchen die Desktop-App |

Builds gibt es für Mac, Windows und Linux. Die Screenshots der Anleitung stammen aus Chrome. Eine offizielle Browser-Matrix steht nicht im Repo: [TODO].

`package.json` enthält kein `engines`-Feld. Node 22 ist die Version, die CI und die bisherige README nennen.

## Installation

### Desktop-App (empfohlen)

1. Lade den Build für dein System von [GitHub Releases](https://github.com/ChrisEdS/setbuilder/releases).
2. Installiere die App. Die Desktop-App startet den lokalen Server und öffnet ihn unter Port **4317**.
3. Unter macOS kann ein unsignierter Download einmalig die Quarantäne brauchen:

```bash
xattr -dr com.apple.quarantine /Applications/SETBUILDER.app
```

Alternativ:

```bash
sh scripts/unquarantine.sh /Applications/SETBUILDER.app
```

### Aus dem Repo (Entwicklung)

1. Node 22 und npm bereitstellen.
2. Abhängigkeiten installieren und den Dev-Server starten:

```bash
npm install
npm run dev
```

3. Öffne [http://127.0.0.1:4327](http://127.0.0.1:4327).

### Desktop-Hülle aus dem Repo

```bash
npm install
cd desktop
npm install
npm start
```

Paketieren: siehe [`desktop/README.md`](desktop/README.md).

```bash
cd desktop
npm run dist
```

Ergebnis unter `desktop/dist/`: macOS `.dmg`/`.zip`, Windows NSIS-Installer, Linux AppImage und `.deb`.

## Konfiguration

Spotify und Tidal sind optional. rekordbox allein braucht keine Zugangsdaten.

Vorlage: [`.env.example`](.env.example). Lokal als `.env.local` speichern (nicht committen). Die App kann die Werte auch unter **Verbindungen & Setups** speichern.

| Variable | Zweck |
| --- | --- |
| `SPOTIFY_CLIENT_ID` | Spotify-App, [Developer Dashboard](https://developer.spotify.com/dashboard) |
| `SPOTIFY_CLIENT_SECRET` | Spotify-Secret |
| `SPOTIFY_REDIRECT_URI` | Desktop: `http://127.0.0.1:4317/api/auth/callback`. Dev-Server: `http://127.0.0.1:4327/api/auth/callback` |
| `TIDAL_CLIENT_ID` | Tidal-App, [developer.tidal.com](https://developer.tidal.com) |
| `TIDAL_CLIENT_SECRET` | Tidal-Secret |
| `TIDAL_REDIRECT_URI` | Desktop: `http://127.0.0.1:4317/api/auth/tidal/callback`. Dev-Server: Port **4327** |

Tidal-Scopes laut gespeicherter Konfiguration: `user.read` und `playlists.read`. Die Redirect-URI muss exakt mit der Developer-App übereinstimmen.

Weitere Umgebungsvariablen, die der Code liest:

| Variable | Zweck |
| --- | --- |
| `SETBUILDER_PORT` / `SETFORM_PORT` | Desktop-Port, Standard **4317** |
| `SETBUILDER_DATA_DIR` / `SETFORM_DATA_DIR` | Datenverzeichnis; sonst `.data/` im Arbeitsverzeichnis |
| `SETBUILDER_DESKTOP` | Von der Electron-Hülle auf `1` gesetzt |
| `SETBUILDER_STANDALONE` / `SETFORM_STANDALONE` | Next-Standalone-Build für das Desktop-Paket |

Beispiel `.env.local` für den Dev-Server:

```bash
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
SPOTIFY_REDIRECT_URI=http://127.0.0.1:4327/api/auth/callback

TIDAL_CLIENT_ID=
TIDAL_CLIENT_SECRET=
TIDAL_REDIRECT_URI=http://127.0.0.1:4327/api/auth/tidal/callback
```

## Nutzung

Schritt-für-Schritt mit Screenshots: [docs/GUIDE.de.md](docs/GUIDE.de.md). Schnellstart: [docs/QUICKSTART.de.md](docs/QUICKSTART.de.md).

### Minimales Beispiel

1. App starten (Desktop **4317** oder Dev-Server **4327**).
2. rekordbox-USB-Stick anschließen und **Stick laden & vorbereiten** öffnen.
3. Unter **Set bauen** eine Playlist wählen und **Als Set laden**.
4. Slot-Dauer setzen, Reihenfolge prüfen.
5. Unter **Exportieren** **Auf Stick schreiben**, danach den Stick in SETBUILDER auswerfen.

Ohne Stick: in rekordbox **File → Export Collection in XML…**, dann in SETBUILDER **Collection laden**.

### Anwendungsfall: Set aus der Collection-XML auf den Stick bringen

1. Collection-XML laden und das Set bauen.
2. Stick mit vorhandenem rekordbox-Export anschließen.
3. **Auf Stick syncen** kopiert fehlende Audiodateien, Analyse und Cover, trägt neue Titel ein und schreibt die Playlist. Die rekordbox-Bibliothek auf dem Rechner (`master.db`) bleibt unangetastet. Titel ohne lokale Datei werden aufgelistet und ausgelassen.

### Anwendungsfall: Übergang vor dem Gig hören

1. In einer Set-Zeile **Play** tippen.
2. **Vorher** / **Jetzt** / **Danach** spielen den Anschluss mit der Überlappungslänge der Zeile.
3. **Player** / **Übergang** schaltet die Join-Ansicht. Übergangsnotizen bleiben im Set, nicht in der Audiodatei.

Vor dem Gig: Stick in SETBUILDER auswerfen, am CDJ/XDJ prüfen, Backup des Sticks behalten.

## Architektur / Aufbau

```text
src/app/          Next.js App Router, UI und API-Routen
src/components/   Oberfläche (Set-Builder, Stick, Player)
src/lib/          Domänenlogik (Stick, PDB, Set, Energie, i18n)
desktop/          Electron-Hülle, Paketierung, Signierung
docs/             Anleitung und Screenshots
scripts/          Essentia-Assets und Test-Register
```

Die Web-App läuft lokal. Die Desktop-Hülle startet denselben Server und spricht USB-Volumes über `/api/desktop/*` an. Energie 1–10 misst [essentia.js](THIRD_PARTY.md) im Browser.

Es gibt kein Dockerfile und kein Helm-Chart. SETBUILDER ist eine lokale Desktop-/Dev-App, kein Cluster-Dienst.

## Troubleshooting

**macOS: „SETBUILDER.app is damaged and can’t be opened“**  
Die App ist nicht beschädigt. macOS setzt bei Browser-Downloads `com.apple.quarantine`. Quarantäne entfernen (siehe Installation) und die App erneut öffnen.

**Dev-Server und Desktop nutzen verschiedene Ports**  
`npm run dev` hört auf [http://127.0.0.1:4327](http://127.0.0.1:4327). Die Desktop-App nutzt Port **4317**. OAuth-Redirects müssen zum jeweiligen Port passen.

**Stick lädt nicht**  
Den rekordbox-Export wählen, nicht einen Ordner nur mit Musikdateien. Liegt ein Stand auf dem Stick, **Auf letzten spielbaren Stand** an der Stick-Karte nutzen, danach auswerfen und am Player prüfen. Details: [docs/GUIDE.de.md](docs/GUIDE.de.md).

**Spotify oder Tidal: Zugangsdaten fehlen**  
Unter **Verbindungen & Setups** Client ID und Secret eintragen oder `.env.local` anlegen. Für rekordbox allein ist das nicht nötig.

**Windows SmartScreen oder unsignierte Pakete**  
Ohne Zertifikat sind die Builds unsigniert. Unter Windows setzt „Trotzdem ausführen“ die Installation fort. Linux startet die AppImage direkt. Signierung: [`desktop/README.md`](desktop/README.md).

## Beitragen

Siehe [CONTRIBUTING.md](CONTRIBUTING.md). Kurz: Issue anlegen, Branch `feat/#n-slug` oder `fix/#n-slug`, PR mit `Fixes #n`, Quality-CI grün abwarten.

Tests:

```bash
npm test
```

Typen und Lint:

```bash
npx tsc --noEmit
npm run lint
```

## Lizenz

MIT, siehe [LICENSE](LICENSE). Die Energiemessung nutzt essentia.js (AGPL-3.0); siehe [THIRD_PARTY.md](THIRD_PARTY.md).

Unterstützung: [GitHub Sponsors @ChrisEdS](https://github.com/sponsors/ChrisEdS).
