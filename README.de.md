# SETBUILDER

**Deutsch** · [English](README.md)

**Version 5.11.1**

SETBUILDER hilft dir, aus einem rekordbox-USB-Stick ein DJ-Set zu planen, die Titel im Zusammenspiel zu prüfen, die Übergänge vorzuhören und das fertige Set als Playlist wieder auf denselben Stick zu schreiben. Die App spricht Deutsch und Englisch.

**Für wen:** DJs, die schon mit rekordbox auf den Stick exportieren und vor dem Gig einen Slot planen wollen — nicht nur eine Playlist.

## In vier Schritten

1. **Stick laden** — Playlists und Bibliothek vom rekordbox-Stick einlesen. **Reading…** endet, sobald Playlists und die Titelliste nutzbar sind; Cover und Analyse kommen danach. Ohne Stick: Collection als XML laden und das Set lokal bauen.
2. **Set bauen** — mit einer Playlist starten, den Slot (die Zeit, die du hast) setzen und die Performance-Titel ordnen.
3. **Abend formen** — Rollen (Anchor, Bridge, Groove), Bogen-Phasen (Open, Lift, Rise, Peak, Release), Übergänge und Alternativen.
4. **Auf Stick schreiben** — Set als Playlist auf den Stick speichern, auswerfen, am Player testen. Lädt der Stick nicht, den letzten spielbaren Stand zurücklegen. **Auf Stick syncen** kopiert fehlende Titel und Analyse von der lokalen Collection-XML auf den Stick.

## Das bekommst du

- **Playlist wird zum Set** — Dein rekordbox-Stick ist die Bibliothek: Eine Playlist laden, und ihre Reihenfolge wird deine Setliste — Key und BPM wie exportiert. Die Collection-XML lädt dieselbe Bibliothek ohne Stick. Du planst in einem **Slot** (der Zeit, die du hast), nicht nur nach Playlist-Länge.
- **Spielzeit gegen Slot** — Pro Zeile zieht die geplante Überlappung von der Titellänge ab. Die Statuszeile summiert die **Spielzeit** gegen den Slot und sagt dir, wenn das Set zu lang wird.
- **Rollen und Alternativen** — Performance-Titel als **Anchor**, **Bridge** oder **Groove** markieren, damit du ihre Aufgabe im Abend siehst. **Alternativen** halten Reserve-Titel neben der Liste; sie zählen nicht zur Spielzeit, bis du einen reinziehst.
- **Energie 1–10 (openkey)** — Jeder Titel bekommt Mixed-In-Key-Energie (1–10). Der Blitz links neben **Als Set laden** liest Tags oder misst **diese Playlist**, ohne sie zu laden. **In MP3 schreiben** legt das Level in die Datei (Key, BPM und Audio bleiben). Grün heißt: jede Datei hat ein Level; Amber plus `40/55` heißt, es fehlen noch welche. Leere Playlists haben keinen Blitz. Die Setliste zeigt ein Zehn-Strich-Meter pro Titel.
- **Energie-Bogen** — In der Bogen-Ansicht sitzen Titel über **Open**, **Lift**, **Rise**, **Peak** und **Release** auf deinem Slot. So siehst du vor dem Gig, ob Aufbau und Höhepunkt dort landen, wo du sie willst.
- **Vorhören** — **Vorher**, **Jetzt** und **Danach** spielen den Übergang in den nächsten Titel mit der Überlappungs-Länge aus der Zeile. **Player** / **Übergang** oben im Player ist ein Ansichtswechsel (**Light** ist der kompakte Player, kein Tor). **Übergang** legt die nächste Stick-Datei über diese Länge: **Sync**, **Cue** (playt zurück zum Mix-Start; pausiert abseits setzt ihn), ein Crossfader der stehen bleibt, rote Taktlinien, Incoming-Grid **±1 ms** (Shift **10 ms**). Übergangs-Marke beim Hören anpassen — sie bleibt im Set, nicht in der Datei auf dem Stick.
- **Beatgrid in der Wellenform** — Das rekordbox-Beatgrid im Player schieben (**−5**, **+5**, **1**). Hot Cues **A–H** liegen auf der Wellenform; **Q** rastet neue Cues am Grid ein, und beim Export kannst du Cues zurück auf den Stick schreiben.
- **Tempo im großen Player** — Ist **Light** aus, sitzt ein Pitch-Fader neben der Wellenform. Oben ist schneller. Der Bereich startet bei **±10 %**; ein Klick schaltet auf **±25 %**, die Faderstellung bleibt. **MT** hält die Tonart und ändert nur das Tempo. **Tempo** neben **Q** blendet den Fader aus; das Tempo bleibt, und der Schalter zeigt den Prozentwert, wenn er nicht null ist. Doppelklick auf den Prozentwert setzt auf 0.
- **Sicher auf den Stick schreiben** — **Auf Stick schreiben** legt Performance-Titel und Alternativen als Playlist auf denselben USB-Stick. **Auf Stick syncen** kopiert fehlende Dateien und Analyse von der Collection-XML, trägt neue Titel in die Stick-Datenbank ein und schreibt danach die Playlist. SETBUILDER hält vorher einen Stand aus `export.pdb` und der Player-Bibliothek fest, liest die Datenbank danach zum Prüfen wieder ein und rollt bei fehlgeschlagener Prüfung zurück. Lädt der Stick später nicht, legt **Auf letzten spielbaren Stand** dieses Paar zurück. Audiodateien bleiben. SETBUILDER-Playlists, die nach dem Stand geschrieben wurden, verschwinden. Die rekordbox-Bibliothek auf dem Rechner bleibt unangetastet.
- **Deutsch und Englisch** — **DE** / **EN** jederzeit umschalten; dieselben Bildschirme und die Anleitung gibt es in beiden Sprachen.

Anleitung mit Screenshots: [docs/GUIDE.de.md](docs/GUIDE.de.md)

## Starten

Builds für Mac, Windows und Linux liegen unter [GitHub Releases](https://github.com/ChrisEdS/setbuilder/releases). Die Desktop-App öffnet sich im Browser unter Port **4317**.

Ein unsignierter Mac-Download braucht manchmal einmal das hier:

```bash
xattr -dr com.apple.quarantine /Applications/SETBUILDER.app
```

Aus dem Repo, mit Node 22:

```bash
npm install
npm run dev
```

Der Dev-Server ist [http://127.0.0.1:4327](http://127.0.0.1:4327). Tests: `npm test`.

Desktop-Hülle aus dem Repo:

```bash
npm install
cd desktop
npm install
npm start
```

Hinweise zum Paketieren: [`desktop/README.md`](desktop/README.md).

## Lizenz

MIT, siehe [LICENSE](LICENSE). Die Energiemessung nutzt essentia.js (AGPL-3.0); siehe [THIRD_PARTY.md](THIRD_PARTY.md).

Unterstützung: [GitHub Sponsors @ChrisEdS](https://github.com/sponsors/ChrisEdS).
