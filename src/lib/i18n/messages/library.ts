// Area "library": keys start with "library.". Declare `de` first, then type `en` against it.
const de = {
  // Shared
  "library.loading": "Lade…",

  // Library panel: header and status
  "library.panel.aria": "Stick laden und vorbereiten",
  "library.panel.title": "Stick laden & vorbereiten",
  "library.coverage.aria": "Key-Abdeckung",
  "library.status.noSet": "Noch kein Set — Stick-Playlist laden oder Set bauen",
  "library.status.noKeys": "Keys fehlen noch",
  "library.status.partial": "{keyed} von {total} Tracks mit Key",
  "library.status.complete": "Alle Performance-Tracks haben Keys",

  // Library panel: key sources
  "library.sources.aria": "Key-Quelle",
  "library.sources.rekordboxNote":
    "Der Stick lädt ein fertiges Set. Die Collection-XML lädt Playlists und Bibliothek lokal; Key und BPM werden auch aufs bestehende Set gematcht.",
  "library.sources.tidalNote": "Tidal schreibt Key und BPM an die Tracks, zuerst über die ISRC.",
  "library.sources.csvNote":
    "Tabelle einfügen, zum Beispiel aus Mixed In Key oder Serato. Camelot, Open Key oder Am/C.",

  // Library panel: rekordbox collection
  "library.collection.title": "rekordbox Collection",
  "library.collection.indexed": "Index {count}",
  "library.collection.body":
    "Ohne Stick: Collection als XML exportieren. Playlists und die Bibliothek erscheinen wie vom Stick. Danach das Set lokal bauen und auf den Stick syncen. Unverschlüsselte master.db und CSV matchen nur Key und BPM.",
  "library.collection.path": "rekordbox → File → {item}",
  "library.collection.index": "· Index {count}",
  "library.collection.load": "Collection laden",
  "library.collection.loaded": "Collection: {tracks} Titel · {playlists} Playlists",

  // Library panel: Tidal
  "library.tidal.title": "Tidal Catalog",
  "library.tidal.body":
    "Tidal liefert Key, Scale und BPM. Matching zuerst per {isrc} (über Spotify-Track-Metadaten), sonst Artist/Title — Ergebnis als Camelot + BPM im Set.",
  "library.tidal.configured": "Zugangsdaten vorhanden.",
  "library.tidal.missing": "Zugangsdaten fehlen. Unter „Verbindungen & Setups“ eintragen.",
  "library.tidal.fetch": "Keys von Tidal holen",
  "library.tidal.needSet": "Zuerst ein Set extrahieren.",
  "library.tidal.unavailable":
    "Tidal-Keys nicht verfügbar — Zugangsdaten unter „Verbindungen & Setups“ eintragen oder rekordbox nutzen.",
  "library.tidal.applied": "Tidal: {count} Keys übernommen",
  "library.tidal.failed": "Tidal Enrichment fehlgeschlagen.",

  // Library panel: CSV
  "library.csv.title": "CSV / Paste",
  "library.csv.body":
    "Mixed In Key, Serato oder manuell — Camelot ({camelot}), Open Key oder {minor}/{major}.",
  "library.csv.example": "Beispiel",
  "library.csv.match": "Keys matchen",
  "library.csv.aria": "Key CSV Paste",

  // Library panel: import results
  "library.import.noKeys":
    "Kein Key-Import erkannt — rekordbox XML/DB, CSV oder eingefügte Tabelle nutzen.",
  "library.import.matched": "{matched}/{rows} Keys gematcht",
  "library.import.unmatched": "{count} ohne Treffer",
  "library.import.sample": "z. B. {track} → {key}",
  "library.import.rekordbox": "rekordbox {source}: {tracks} · {matched} aufs Set gematcht",
  "library.import.rekordboxFailed": "rekordbox Import fehlgeschlagen.",
  "library.rewrite.done": "Key und BPM neu geschrieben: {matched} von {total} gefunden.",

  // Library panel: browser
  "library.browser.title": "Bibliothek",
  "library.browser.searchPlaceholder": "Artist, Titel, Key oder Playlist…",
  "library.browser.searchAria": "rekordbox nach Artist, Titel, Key oder Playlist suchen",
  "library.browser.searchTip":
    "Frei tippen. Playlist-Vorschläge öffnen unter dem Feld.",
  "library.browser.playlistPick": "Playlist",
  "library.browser.playlistPickAll": "Alle Playlists",
  "library.browser.playlistPickAria": "Nach Playlist filtern",
  "library.browser.playlistPickTip":
    "Playlist vom Stick wählen — zeigt nur Tracks aus dieser Playlist. „Alle Playlists“ setzt die Suche zurück.",
  "library.filter.key": "Key-Nachbarschaft",
  "library.filter.keyAny": "Jeder Key",
  "library.filter.bpmFrom": "BPM von",
  "library.filter.bpmTo": "BPM bis",
  "library.filter.energyFrom": "Energie von",
  "library.filter.energyTo": "Energie bis",
  "library.filter.energyAny": "—",
  "library.filter.stars": "Sterne",
  "library.filter.starsAny": "Alle",
  "library.filter.color": "Farbe",
  "library.filter.colorAny": "Alle",
  "library.filter.colorNone": "Keine",
  "library.filter.color.pink": "Rosa",
  "library.filter.color.red": "Rot",
  "library.filter.color.orange": "Orange",
  "library.filter.color.yellow": "Gelb",
  "library.filter.color.green": "Grün",
  "library.filter.color.aqua": "Aqua",
  "library.filter.color.blue": "Blau",
  "library.filter.color.purple": "Lila",
  "library.filter.genre": "Genre",
  "library.filter.genreAny": "Alle",
  "library.filter.comment": "Kommentar",
  "library.browser.rewrite": "Keys & BPM neu schreiben",
  "library.browser.rewriteTip":
    "Schreibt Key und BPM aus dieser Liste in die Tracks deiner Setliste. Gefunden wird über Artist und Titel. Vorhandene Werte werden überschrieben. Tracks ohne Treffer und leere Felder in der Liste lassen den alten Wert stehen.",
  "library.add.title": "Beim Hinzufügen",
  "library.add.phase": "Phase",
  "library.add.role": "Rolle",
  "library.add.fits": "Passt zu",
  "library.add.fitsTip":
    "Öffnet die Match-Leiste mit Titeln, die hinter diesen Song passen.",
  "library.match.title": "Match",
  "library.match.empty": "Keine passenden Titel.",
  "library.match.reference": "{name} · {bpm} · {key}",
  "library.match.unsupported": "Ohne Stick-Datei kein Match.",
  "library.row.preview": "Vorschau",
  "library.row.time": "Zeit",
  "library.row.bpm": "BPM",
  "library.row.key": "Key",
  "library.add.place": "Hinzufügen",
  "library.add.before": "Davor",
  "library.add.after": "Danach",
  "library.add.afterSong": "Hinzufügen danach",
  "library.add.auto": "Automatisch",
  "library.add.atEnd": "Ende des Sets",
  "library.add.where": "Stelle",
  "library.add.whereTip":
    "Automatisch nach Key und BPM, nach einem Track im Set, auf eine Position, oder ans Ende.",
  "library.add.afterTrack": "Nach einem Track",
  "library.add.atPosition": "Auf Position",
  "library.add.position": "Position",
  "library.add.positionAria": "Position im Set, 1 bis {max}",
  "library.add.searchTrack": "Track im Set suchen",
  "library.add.needTrack": "Zuerst einen Track im Set wählen",
  "library.add.needPosition": "Zuerst eine Position wählen",
  "library.add.atDisabledAlt": "Alternativen zählen nicht als Performance-Position.",
  "library.add.afterOnly": "Nach {name}",
  "library.add.slotStart": "Anfang · vor {name}",
  "library.add.slotEnd": "Ende · nach {name}",
  "library.add.slotBetween": "Nach {before} · vor {after}",
  "library.add.placeTip":
    "Davor oder danach am gewählten Track, sonst am Track der spielt. Ohne beides ans Ende des Sets.",
  "library.add.allTracks": "Alle Tracks",
  "library.add.moreMatches": "5 andere",
  "library.add.moreMatchesTip":
    "Nächste 5 passende Tracks — Key und BPM passen hinter den gewählten Track. Nochmal tippen zeigt die nächsten.",
  "library.add.moreMatchesAria":
    "Fünf andere passende Tracks anzeigen ({page} von {pages})",
  "library.add.matchCount": "{shown} von {total} passenden Tracks",
  "library.row.play": "Abspielen",
  "library.row.playAria": "{title} abspielen",
  "library.row.playDisabled": "Nur mit gewähltem Stick-Ordner abspielbar",
  "library.row.add": "+ Ins Set",
  "library.row.inSet": "Im Set",
  "library.row.stars": "{n} Sterne",

  // Rekordbox stick
  "library.stick.title": "Rekordbox-Stick",
  "library.stick.intro":
    "Playlists und gespielte History direkt vom Export-Stick. Reihenfolge, Key, BPM und Kommentar bleiben erhalten.",
  "library.stick.path":
    "Im Dialog den ganzen Stick wählen, nicht einen Unterordner. Die Datenbank liegt im Ordner {pioneer} oder {dotPioneer} (mit Punkt, je nach rekordbox-Version). Der Ordner ist versteckt und wird von selbst gefunden.",
  "library.stick.found": "Gefunden: {label}",
  "library.stick.fold": "Zuklappen",
  "library.stick.unfold": "Aufklappen",
  "library.stick.choose": "Stick wählen",
  "library.stick.reconnect": "Stick wieder verbinden",
  "library.stick.notMounted.text": "Der Stick ist gerade nicht eingelegt.",
  "library.stick.notMounted.hint": "Stick wieder anschließen, dann „Stick wieder verbinden“.",
  "library.stick.change": "Anderer Stick",
  "library.stick.volumesAria": "Welcher Stick",
  "library.stick.volumeFree": "{free} frei",
  "library.stick.volumePdb": "export.pdb {size}",
  "library.stick.volumePlaylists": "{playlists} Playlists",
  "library.stick.volumeTracks": "{tracks} Tracks",
  "library.stick.volumeCounts": "{playlists} Playlists · {tracks} Tracks",
  "library.stick.volumeCurrent": "Gerade geladen",
  "library.stick.volumeConnect": "Verbinden",
  "library.stick.volumeReading": "Wird gelesen…",
  "library.stick.volumeConnectHint": "„Verbinden“ antippen. Danach siehst du den Stick-Status.",
  "library.stick.volumeLoad": "{name} verwenden",
  "library.stick.volumeTooLarge":
    "export.pdb ist größer als 32 MB. Playlist- und Track-Zahlen bleiben unbekannt. „Verbinden“ antippen, dann liest SETBUILDER die Datei hier.",
  "library.stick.pdbTooLarge.read":
    "Die Bibliothek ist größer als 32 MB und ließ sich hier nicht lesen.",
  "library.stick.pdbTooLarge.hint":
    "„export.pdb“ wählen, oder den Ordner PIONEER/rekordbox.",
  "library.stick.chooseFolder": "Ordner wählen",
  "library.stick.choosePdb": "export.pdb",
  "library.stick.cancel": "Abbrechen",
  "library.stick.picking": "Ordner-Dialog ist offen…",
  "library.stick.pickingHint":
    "Falls das System-Fenster nicht aufgeht: „Ordner wählen“ (am schnellsten direkt PIONEER) oder die Datei export.pdb wählen.",
  "library.stick.listing": "Lese die Dateien…",
  "library.stick.listingHint":
    "Der Ordner wird durchsucht. Bei vielen Musikdateien dauert der Browser-Upload länger — schneller geht es direkt mit dem Ordner PIONEER oder export.pdb.",
  "library.stick.reading": "Lese den Stick…",
  "library.stick.readingHint":
    "Die Datenbank wird gelesen. Bei einem großen Stick kann das einen Moment dauern.",
  "library.stickHealth.checking": "Prüfe den Stick… Noch kein Urteil.",
  "library.stick.blocked.text": "Der Ordner-Dialog ging in diesem Fenster nicht auf.",
  "library.stick.blocked.hint":
    "Bitte „Ordner wählen“ (am schnellsten direkt PIONEER) oder die Datei export.pdb benutzen.",
  "library.stick.emptyPick.text": "Kein Stick erkannt.",
  "library.stick.emptyPick.hint":
    "Den ganzen Stick wählen, nicht einen leeren Ordner. Oder die Datei export.pdb.",
  "library.stick.setsCount": "{shown} von {total}",
  "library.stick.filterPlaceholder": "Name oder Ordner filtern…",
  "library.stick.filterAria": "Sets vom Stick filtern",
  "library.stick.filterEmpty": "Kein Set passt auf „{query}“.",
  "library.stick.filterNone": "Keine Sets in dieser Auswahl.",
  "library.stick.kindAll": "Alle",
  "library.stick.kindPlaylist": "Playlists",
  "library.stick.kindHistory": "History",
  "library.stick.loadSet": "Als Set laden",
  "library.stick.magic": "Cues",
  "library.stick.magicAria": "Cues für „{name}“",
  "library.stick.magicTip":
    "Cues vom Stick lesen. Mix fürs Reinmischen, Out fürs Rausmischen.",
  "library.stick.magicLoading":
    "Cues werden noch vom Stick gelesen. Mix und Out gehen danach.",
  "library.stick.magicLoadingProgress":
    "Cues {done}/{total}. Mix und Out gehen danach.",
  "library.stick.magicProgressAria": "Cues {done} von {total}",
  "library.stick.magicRead": "Vom Stick lesen",
  "library.stick.magicReadHint":
    "{count} Titel. Liest die Hot Cues vom Stick. Danach siehst du, was schon da ist.",
  "library.stick.magicMissingMix": "Fehlende mit Mix",
  "library.stick.magicMissingMixHint":
    "Mix nur auf {count} Titel ohne Cues. Du steigst früh ein und triffst die Abschnitte am Anfang.",
  "library.stick.magicMissingOut": "Fehlende mit Out",
  "library.stick.magicMissingOutHint":
    "Out nur auf {count} Titel ohne Cues. Du steigst später ein und gehst an den Abschnittsenden raus.",
  "library.stick.magicAllMix": "Alle auf Mix",
  "library.stick.magicAllMixHint":
    "Mix auf {count} Titel legen. Vorhandene A–H werden ersetzt.",
  "library.stick.magicAllOut": "Alle auf Out",
  "library.stick.magicAllOutHint":
    "Out auf {count} Titel legen. Vorhandene A–H werden ersetzt.",
  "library.stick.magicMix": "Mix",
  "library.stick.magicOut": "Out",
  "library.stick.magicCoverageAria": "Cues {known} von {total} Titeln",
  "library.stick.magicBusy": "Cues werden gesetzt.",
  "library.stick.magicBusyNamed": "Cues für „{name}“…",
  "library.stick.magicQueueWaiting": "Wartet · Position {position}",
  "library.stick.magicNoStick":
    "Kein Stick verbunden. Unter „Stick laden & vorbereiten“ den Stick wählen.",
  "library.stick.magicNoFile": "Keine Dateien in dieser Playlist.",
  "library.stick.magicReadDone": "Cues auf {known} von {total} Titeln.",
  "library.stick.magicDone": "{pass} auf {written} Titel gelegt.",
  "library.stick.magicDoneSkip":
    "{pass} auf {written} Titel gelegt. {skipped} mit vorhandenen Cues behalten.",
  "library.stick.magicNone": "Keine Phrasen auf den Titeln, deshalb keine Cues.",
  "library.stick.magicNoneMissing": "Alle Titel haben schon Cues.",
  "library.stick.magicFailed": "{failed} Titel ließen sich nicht setzen.",
  "library.stick.delete": "Löschen",
  "library.stick.deleteAria": "„{name}“ aus der Stick-Datenbank löschen",
  "library.stick.deleteTitle": "„{name}“ aus der Stick-Datenbank löschen?",
  "library.stick.deleteStatus": "„{name}“ steht in der Stick-Datenbank.",
  "library.stick.deleteNext": "„Löschen“ entfernt nur diesen Eintrag. Die Audiodateien bleiben auf dem Stick.",
  "library.stick.deleteInfo":
    "Vorher Sicherung in SETBUILDER-Backup. Die Player-Bibliothek auf dem Stick und die rekordbox-Bibliothek auf diesem Rechner bleiben unangetastet.",
  "library.stick.deleteBusy": "Lösche die Playlist… Bei einem großen Stick dauert das.",
  "library.stick.deleteBusyWrite": "Schreibe die Stick-Datenbank…",
  "library.stick.deleteBusyRead": "Lese den Stick neu…",
  "library.stick.deleteDone":
    "„{name}“ ist aus der Stick-Datenbank gelöscht. Sicherung unter SETBUILDER-Backup/{backup}. Die Audiodateien bleiben.",
  "library.stick.deleteDoneTitle": "Playlist gelöscht",
  "library.stick.deleteClose": "Schließen",
  "library.stick.deleteNoStick": "Kein beschreibbarer Stick. Den Stick-Ordner wählen. Es wurde nichts gelöscht.",
  "library.stick.deleteCancel": "Abbrechen",
  "library.stick.deleteConfirm": "Löschen",
  "library.stick.deleteRestore": "Stick-Sicherung zurück",
  "library.stick.deleteRestoring": "Lege die Sicherung zurück…",
  "library.stick.deleteRestoreTip":
    "Die zuletzt geprüfte export.pdb aus SETBUILDER-Backup wieder als Stick-Datenbank legen. Lesen geht danach weiter; Schreiben braucht freien Stick-Zugriff.",
  "library.stick.deleteRestoreDone":
    "Sicherung SETBUILDER-Backup/{backup} liegt wieder als export.pdb. Stick erneut gelesen.",
  "library.stick.historySnippet": "History · {track}",
  "library.stick.history": "History",
  "library.stick.playlist": "Playlist",
  "library.stick.noSets.text": "Die Datenbank hat Tracks, aber keine Playlist und keine History.",
  "library.stick.noSets.hint":
    "In rekordbox eine Playlist auf den Stick exportieren oder die History behalten, dann den Ordner erneut wählen.",
  "library.stick.readFailed.text": "Rekordbox-Stick konnte nicht gelesen werden.",
  "library.stick.readFailed.hint":
    "Den Ordner PIONEER/rekordbox wählen, oder nur die Datei export.pdb.",
  "library.stick.healthFailed.text": "Stick-Status nicht geprüft.",
  "library.stick.healthFailed.hint":
    "Die Playlists bleiben. „Erneut prüfen“.",
  "library.stick.healthFailed.hintChoose":
    "„Stick wählen“ und den Ordner PIONEER erneut öffnen.",
  "library.stick.applied": "{kind} „{name}“ · {tracks}",
  "library.stick.withKey": "{count} mit Key",
  "library.stick.unmatched": "{count} ohne Treffer",

  // Connections: Spotify and Tidal credentials
  "library.connection.spotifyReady": "Spotify bereit",
  "library.connection.spotifyMissing": "Spotify fehlt",
  "library.connection.readFailed.text": "Verbindungen konnten nicht gelesen werden.",
  "library.connection.readFailed.hint":
    "Seite neu laden. SETBUILDER muss auf diesem Rechner laufen, nicht auf einem fremden Server.",
  "library.connection.copyFailed.text": "Kopieren hat nicht geklappt.",
  "library.connection.copyFailed.hint": "Die Adresse im Feld markieren und selbst kopieren.",
  "library.connection.copied": "Adresse kopiert. Die gehört genau so in die Developer-App.",
  "library.connection.saveFailed.text": "Speichern fehlgeschlagen.",
  "library.connection.saveFailed.hint":
    "Client ID und Secret ohne Leerzeile einfügen und erneut speichern.",
  "library.connection.saved":
    "Gespeichert. „{spotify}“ und „{tidal}“ nutzen jetzt diese Zugangsdaten.",
  "library.connection.note":
    "Zugangsdaten bleiben nur auf diesem Rechner. Beatport und SoundCloud brauchen keinen Login.",
  "library.connection.spotifyTitleReady": "Spotify",
  "library.connection.spotifyTitleMissing": "Spotify",
  "library.connection.tidalTitleReady": "Tidal",
  "library.connection.tidalTitleOptional": "Tidal",
  "library.connection.badgeReady": "Bereit",
  "library.connection.badgeOptional": "Optional",
  "library.connection.spotifyOpen": "Developer Dashboard",
  "library.connection.spotifyHelp":
    "App anlegen, Redirect URI exakt eintragen, dann ID und Secret hier speichern.",
  "library.connection.tidalOpen": "Tidal Developer",
  "library.connection.tidalHelp":
    "Scopes {read} und {playlists} einschalten, dieselbe Redirect URI eintragen, dann ID und Secret speichern.",
  "library.connection.redirectLabel": "Redirect URI",
  "library.connection.stored": "Gespeichert",
  "library.connection.saving": "Speichere…",
  "library.connection.save": "Zugangsdaten speichern",
  "library.connection.saveTip":
    "Client ID und Secret lokal speichern — nur auf diesem Rechner, nicht in der Cloud.",
  "library.connection.copyUriTip":
    "Redirect-URI kopieren und exakt so in die Developer-App eintragen.",
  "library.connection.connectSpotify": "Mit Spotify verbinden",
  "library.connection.connectTidal": "Mit Tidal verbinden",

  // Set toolbar: "Set bearbeiten" group and menus
  "library.tools.label": "Set bearbeiten",
  "library.tools.matchTip":
    "Zum Vorhören: sucht bei Spotify zu jedem Track ohne Link einen Treffer und hängt ihn an, damit du ihn im Set anspielen kannst. Titel und Artist müssen passen. Dein rekordbox-Export ändert sich dadurch nicht. Braucht die Spotify-Zugangsdaten in .env.local.",
  "library.tools.searching": "Suche…",
  "library.tools.matchLinks": "Spotify-Links suchen",
  "library.menu.take": "Exportieren",
  "library.menu.groupHere": "Im Setbuilder",
  "library.menu.saveSet": "Set speichern",
  "library.menu.saveSetHint": "Speichert dieses Set im Setbuilder.",
  "library.menu.groupPlayer": "Für den Player",
  "library.menu.groupBooth": "Für die Kabine",
  "library.menu.groupDesk": "Für den Rechner",
  "library.menu.pdf": "PDF",
  "library.menu.pdfHint": "Ausdruck mit Brief, Reihenfolge, Key und BPM. Im Dialog „Als PDF speichern“.",
  "library.menu.rekordbox": "XML für rekordbox",
  "library.menu.rekordboxHint": "Datei speichern und in rekordbox importieren — nicht der Stick.",
  "library.menu.m3u": "M3U",
  "library.menu.m3uHint": "Playlist-Datei für Geräte, die M3U lesen.",
  "library.menu.copyText": "Text kopieren",
  "library.menu.copyTextHint": "Set mit Brief und Kommentaren in die Zwischenablage.",
  "library.menu.stick": "Auf Stick schreiben",
  "library.menu.stickHint": "Playlist direkt auf den Stick — danach in den Player. Mit Sicherung.",
  "library.menu.sync": "Auf Stick syncen",
  "library.menu.syncHint": "Fehlende Titel und Analyse von der lokalen Collection-XML auf den Stick kopieren, dann die Playlist schreiben.",
  "library.stickSync.intro": "Fehlende Dateien werden auf den Stick kopiert, dann die Playlist geschrieben. Die rekordbox-Bibliothek auf dem Rechner bleibt unangetastet.",
  "library.stickSync.write": "Auf Stick syncen",
  "library.stickSync.title": "Set auf den Stick syncen",
  "library.stickSync.copying": "Kopiere {copied} von {total}…",
  "library.stickSync.willCopy": "{count} Titel werden auf den Stick kopiert.",
  "library.stickSync.alreadyOnStick": "{count} Titel liegen schon auf dem Stick.",
  "library.stickSync.missingTitle": "Diese Titel fehlen lokal und werden ausgelassen:",
  "library.stickSync.nonePlayable": "Kein Titel ist lokal oder auf dem Stick spielbar. Es wird nichts geschrieben.",
  "library.stickWrite.title": "Set auf den Stick",
  "library.stickWrite.titleAlready": "Set ist schon auf dem Stick",
  "library.stickWrite.titleUpdate": "Playlist auf dem Stick aktualisieren",
  "library.stickWrite.restoreTitle": "Sicherung zurücklegen",
  "library.stickWrite.restoreLibraryTitle": "Player-Bibliothek zurücklegen",
  "library.stickWrite.intro": "Das Set wird als Playlist auf den Stick geschrieben.",
  "library.stickWrite.introNext": "Nächster Schritt: Stick wählen, schreiben, auswerfen, in den Player.",
  "library.stickWrite.introInfo": "Die rekordbox-Bibliothek auf diesem Rechner bleibt unangetastet.",
  "library.stickWrite.safety": "Vorher Sicherung in SETBUILDER-Backup, danach Prüfung — bei Fehler wird zurückgesetzt.",
  "library.stickWrite.safetyDetails": "SETBUILDER kopiert die Stick-Datenbank nach SETBUILDER-Backup und prüft die Kopie. Nach dem Schreiben wird die Datenbank erneut gelesen. Besteht die Prüfung nicht, kommt der alte Stand zurück.",
  "library.stickWrite.safetyMore": "Wie die Sicherung funktioniert",
  "library.stickWrite.choose": "Stick wählen",
  "library.stickWrite.chooseHint": "Den ganzen Stick wählen (nicht einen Unterordner). Der Browser fragt um Erlaubnis.",
  "library.stickWrite.unsupported": "Dieser Browser darf nicht auf Laufwerke schreiben. Chrome, Edge oder die Desktop-App nutzen — oder XML für rekordbox exportieren.",
  "library.stickWrite.busy.reading": "Lese den Stick…",
  "library.stickWrite.busy.writing": "Schreibe und prüfe…",
  "library.stickWrite.busy.copying": "Kopiere Dateien auf den Stick…",
  "library.stickWrite.busy.restoring": "Spiele die Sicherung zurück…",
  "library.stickWrite.found": "{found} von {total} Titeln sind eindeutig und kommen in die Playlist.",
  "library.stickWrite.allFound": "Alle {total} Titel des Sets liegen auf dem Stick.",
  "library.stickWrite.missingTitle": "Diese Titel des Sets liegen nicht auf dem Stick und werden ausgelassen:",
  "library.stickWrite.altsLeftOut":
    "Alternativen ohne eindeutige Datei: {count}. Sie bleiben draußen.",
  "library.stickWrite.missingMore": "… und {count} weitere",
  "library.stickWrite.noneFound": "Keiner der Titel ist eindeutig auf diesem Stick. Es wird nichts geschrieben.",
  "library.stickWrite.willWrite": "Wird geschrieben: Playlist „{name}“ mit {count} Titeln.",
  "library.stickWrite.willWriteAlts": "Alternativen als „{name}“.",
  "library.stickWrite.willAddAltsOnly": "Das Set liegt schon als „{name}“ auf dem Stick. Alternativen werden als „{alts}“ ergänzt.",
  "library.stickWrite.alreadyThere": "„{name}“ liegt schon auf diesem Stick.",
  "library.stickWrite.nextReady":
    "Nächster Schritt: auswerfen — oder zuerst Playlist aktualisieren.",
  "library.stickWrite.willUpdate": "{count} statt {existing} Titel.",
  "library.stickWrite.willUpdateSameCount": "Die Titel auf dem Stick werden durch das aktuelle Set ersetzt.",
  "library.stickWrite.rewrite": "Aktualisieren",
  "library.stickWrite.rewritePrimary": "Playlist aktualisieren",
  "library.stickWrite.rewriteHint": "Aktualisieren ersetzt die Playlist auf dem Stick (mit Sicherung). Die rekordbox-Bibliothek auf dem Rechner bleibt unangetastet.",
  "library.stickWrite.rewriteConfirm": "Die Playlist auf dem Stick wird ersetzt. Vorher wird eine Sicherung angelegt.",
  "library.stickWrite.back": "Zurück",
  "library.stickWrite.ifSomethingWentWrong": "Falls etwas schiefging",
  "library.stickWrite.eject": "Auswerfen",
  "library.stickWrite.ejecting": "Werfe aus…",
  "library.stickWrite.ejected": "Ausgeworfen. Stick abziehen und in den Player stecken.",
  "library.stickWrite.ejectFailed":
    "Auswerfen fehlgeschlagen — nicht abziehen. „Stick reparieren“ oder im Finder auswerfen.",
  "library.stickWrite.suggestTitle":
    "Diese Titel liegen mehrfach auf dem Stick. Wähle die Datei, dann kommen sie in die Playlist.",
  "library.stickWrite.suggestUse": "Diesen nehmen",
  "library.stickWrite.doneAlts": "Alternativen: „{name}“ mit {count} Titeln.",
  "library.stickWrite.sidecar": "Zusätzlich im Ordner SETBUILDER: {files} — nützlich, falls neuere Player die Stick-Playlist nicht zeigen.",
  "library.stickWrite.sidecarFailed":
    "Die Playlist liegt auf dem Stick. M3U/XML im Ordner SETBUILDER fehlen. Schreibrecht prüfen und noch einmal schreiben, oder die Dateien später nachziehen.",
  "library.stickWrite.oneLibrary": "Neuere Player lesen manchmal eine andere Bibliothek und zeigen die Playlist dann nicht. SETBUILDER legt deshalb auch XML und M3U in den Ordner SETBUILDER.",
  "library.stickWrite.refused": "Dieser Stick kann nicht sicher beschrieben werden. {reason}",
  "library.stickWrite.blockedRunning":
    "rekordbox ist offen. Dort auswerfen oder rekordbox schließen, dann hier schreiben.",
  "library.stickWrite.blockedBusy":
    "Die Player-Bibliothek auf dem Stick ist noch offen. rekordbox schließen oder den Stick dort auswerfen.",
  "library.stickWrite.blockedLocked":
    "Der Stick wird gerade beschrieben. Warten, bis Magic Cue oder das andere Fenster fertig ist.",
  "library.stickWrite.blockedHealth":
    "Dieser Stick ist noch nicht schreibbereit. Zuerst den nächsten Schritt oben, dann schreiben.",
  "library.stickWrite.write": "Auf Stick schreiben",
  "library.stickWrite.done": "Fertig: „{name}“ mit {count} Titeln. Auswerfen, abziehen, in den Player.",
  "library.stickWrite.where.written": "Steht in export.pdb und in der Player-Bibliothek ({library} Titel).",
  "library.stickWrite.where.missing": "Steht in export.pdb. Auf dem Stick liegt keine Player-Bibliothek.",
  "library.stickWrite.where.untouched": "Steht in export.pdb. Die Player-Bibliothek blieb unverändert.",
  "library.stickWrite.doneLibraryBackup": "Sicherung der Player-Bibliothek unter SETBUILDER-Backup/{backup}.",
  "library.stickWrite.doneTitle": "Set steht auf dem Stick",
  "library.stickWrite.doneNext": "Nächster Schritt: auswerfen, abziehen, in den Player.",
  "library.stickWrite.doneBackup": "Sicherung unter SETBUILDER-Backup/{backup}.",
  "library.stickWrite.restore": "Sicherung zurück",
  "library.stickWrite.restoreConfirm": "Die letzte Sicherung kommt zurück auf den Stick. Alles, was SETBUILDER danach geschrieben hat, verschwindet.",
  "library.stickWrite.restoreLibraryConfirm": "Die Player-Bibliothek aus der Sicherung kommt zurück auf den Stick.",
  "library.stickWrite.restoreLibraryAction": "Player-Bibliothek zurücklegen",
  "library.stickWrite.restoreDone": "Zurückgespielt: {backup}.",
  "library.stickWrite.restoreNext": "Nächster Schritt: Dialog schließen — oder den Stick erneut prüfen.",
  "library.stickSnapshot.restore": "Auf letzten spielbaren Stand",
  "library.stickSnapshot.restoreThis": "Diesen Stand zurück",
  "library.stickSnapshot.working": "Lege den spielbaren Stand zurück…",
  "library.stickSnapshot.done":
    "Spielbarer Stand liegt wieder auf dem Stick. Auswerfen und am Player prüfen.",
  "library.stickSnapshot.failed": "Der Stand konnte nicht zurückgelegt werden.",
  "library.stickSnapshot.tip":
    "Legt Datenbank und Player-Bibliothek aus demselben Moment zurück. Audiodateien bleiben.",
  "library.stickSnapshot.title": "Spielbare Stände",
  "library.stickSnapshot.lead.recommended":
    "Der grüne Stand ist der letzte spielbare. „Auf letzten spielbaren Stand“ legt ihn zurück.",
  "library.stickSnapshot.lead.this": "„Diesen Stand zurück“ legt die gewählte Zeile zurück.",
  "library.stickSnapshot.confirm":
    "Stand vom {when} zurücklegen ({playlists} Playlists, {tracks} Titel). SETBUILDER-Playlists, die danach geschrieben wurden, verschwinden. Audiodateien bleiben.",
  "library.stickSnapshot.kind.playerReady": "Im Player geladen",
  "library.stickSnapshot.kind.beforeWrite": "Vor dem Schreiben",
  "library.stickSnapshot.kind.afterWrite": "Nach dem Schreiben",
  "library.stickSnapshot.kind.untested": "Noch nicht im Player geprüft",
  "library.stickSnapshot.kind.damaged": "Beschädigt — nicht spielbar",
  "library.stickSnapshot.library.yes": "Mit Player-Bibliothek",
  "library.stickSnapshot.library.no": "Ohne Player-Bibliothek",
  "library.stickHealth.verdict.gig.ready": "Bereit.",
  "library.stickHealth.verdict.gig.notSafe": "Nicht spielbar.",
  "library.stickHealth.verdict.gig.empty": "Leer.",
  "library.stickHealth.verdict.gig.rekordboxHasStick": "rekordbox hat den Stick.",
  "library.stickHealth.verdict.gig.needsRekordbox": "Player-Bibliothek älter.",
  "library.stickHealth.verdict.gig.ejected": "Ausgeworfen.",
  "library.stickHealth.meaning.gig.rekordboxHasStick":
    "In rekordbox auswerfen oder rekordbox schließen, dann hier „Erneut prüfen“.",
  "library.stickSnapshot.counts": "{playlists} Playlists · {tracks} Titel",
  "library.stickWrite.close": "Schließen",
  "library.stickWrite.cancel": "Abbrechen",
  // Stick health strip: one verdict, one action, facts folded away
  "library.stickHealth.title": "Stick im Player",
  "library.stickHealth.verdict.ready": "Bereit für CDJ-3000, XDJ-XZ und ältere Player.",
  "library.stickHealth.verdict.readySynced": "Bereit für alle Player — rekordbox hat die Bibliothek erneuert.",
  "library.stickHealth.verdict.readyAside": "Bereit für den Player. Die Player-Bibliothek liegt auf dem Stick.",
  "library.stickHealth.verdict.needsRekordbox": "Playlists bereit für CDJ-3000 und XDJ-XZ. Gelb: 3000X, AZ und OPUS-QUAD können noch eine ältere Bibliothek zeigen.",
  "library.stickHealth.verdict.needsRekordboxFiles": "Noch nicht bereit: Stick braucht rekordbox, bevor der Player ihn liest.",
  "library.stickHealth.verdict.hiddenFolder": "Ordner heißt .PIONEER (versteckt) — viele Player finden ihn trotzdem.",
  "library.stickHealth.verdict.empty": "Noch nicht bereit: Auf dem Stick liegen noch keine Playlists.",
  "library.stickHealth.verdict.needsRestore": "Nicht spielbar: Playlists auf dem Stick sind beschädigt. Letzten sauberen Stand zurücklegen.",
  "library.stickHealth.verdict.broken": "Keine lesbare rekordbox-Datenbank auf diesem Stick.",
  "library.stickHealth.verdict.incomplete": "Nur eine Datei gewählt — für den Player-Check den ganzen Stick wählen.",
  "library.stickHealth.verdict.ejected": "Ausgeworfen — Stick abziehen und in den Player stecken.",
  "library.stickHealth.verdict.ejectFailed":
    "Auswerfen fehlgeschlagen — nicht abziehen. Zuerst reparieren oder im Finder auswerfen.",
  "library.stickHealth.verdict.writeDone":
    "Geschrieben — jetzt auswerfen, dann Stick in den Player.",
  "library.stickHealth.meaning.ejected":
    "Der Stick ist vom Mac getrennt. Abziehen und in den Player. Wenn du ihn wieder hier brauchst: „Stick wählen“ und „Erneut prüfen“.",
  "library.stickHealth.meaning.writeDone":
    "Das Set liegt auf dem Stick. Ohne Auswerfen riskierst du „Disk not ejected properly“, kaputte Dateien und Players die den Stick nur lesend zeigen.",
  "library.stickHealth.meaning.ejectFailed":
    "Der Stick ist noch gemountet. Nicht abziehen — sonst setzen CDJs ihn oft auf Nur-Lesen. Tippe „Stick reparieren“, dann erneut „Auswerfen“. Alternativ im Finder auswerfen und warten bis das Symbol verschwindet.",
  "library.stickHealth.next.eject": "Grün geschafft. Nächster Schritt: Auswerfen, dann Stick in den Player.",
  "library.stickHealth.next.ejectUnsafe": "Nächster Schritt: „Auswerfen“.",
  "library.stickHealth.next.prepare": "„Für Player vorbereiten“ lässt die Player-Bibliothek auf dem Stick. Fehlt sie und liegt eine Sicherung in SETBUILDER-Backup, kommt sie zurück. Nichts wird gelöscht.",
  "library.stickHealth.next.openRekordbox":
    "„rekordbox öffnen“, Stick dort auswerfen, dann hier „Erneut prüfen“.",
  "library.stickHealth.next.restoreSnapshot":
    "Nächster Schritt: den letzten sauberen Stand zurücklegen. Danach nicht in rekordbox synchronisieren.",
  "library.stickHealth.next.empty":
    "Nächster Schritt: ein Set auf den Stick schreiben, dann „Erneut prüfen“.",
  "library.stickHealth.meaning.ready":
    "Die Stick-Datenbank ist lesbar. CDJ-3000, XDJ-XZ und ältere Player zeigen deine Playlists. Vor dem Abziehen immer auswerfen.",
  "library.stickHealth.meaning.readySynced":
    "rekordbox hat die Player-Bibliothek geschrieben. Auch neuere Player (CDJ-3000X, XDJ-AZ, OPUS-QUAD) sollten den Stick finden.",
  "library.stickHealth.meaning.readyAside":
    "Die Player-Bibliothek liegt auf dem Stick. Playlists stehen in export.pdb und in der Bibliothek. Vor dem Abziehen auswerfen.",
  "library.stickHealth.meaning.readyAsideHidden":
    "Die Player-Bibliothek liegt auf dem Stick. Der Ordner heißt .PIONEER (versteckt) — auf vielen Sticks normal. Auswerfen und in den Player; wenn nichts erscheint, Stick in rekordbox öffnen.",
  "library.stickHealth.meaning.needsRekordbox":
    "Die Playlists auf dem Stick sind aktuell. CDJ-3000 und XDJ-XZ spielen sie so. CDJ-3000X, XDJ-AZ und OPUS-QUAD lesen eine zweite Fassung, und die ist älter. „rekordbox öffnen“, Stick dort auswerfen, danach hier „Erneut prüfen“. SETBUILDER darf offen bleiben: Lesen und Messen brauchen kein Schließen.",
  "library.stickHealth.explain.playlists": "Playlists",
  "library.stickHealth.explain.playlistsBody": "Aktuell auf dem Stick. CDJ-3000 und XDJ-XZ spielen sie so.",
  "library.stickHealth.explain.players": "Neuere Player",
  "library.stickHealth.explain.playersBody": "CDJ-3000X, XDJ-AZ und OPUS-QUAD lesen eine zweite Fassung. Die ist älter, deshalb kann die Bibliothek veraltet wirken.",
  "library.stickHealth.explain.next": "Als Nächstes",
  "library.stickHealth.explain.nextBody":
    "„rekordbox öffnen“, Stick dort auswerfen. Danach hier „Erneut prüfen“. Nichts wird gelöscht.",
  "library.stickHealth.meaning.needsRekordboxFiles":
    "Dieser Stick braucht rekordbox, bevor ein Player die Bibliothek findet. So wird’s grün: Stick in rekordbox öffnen, dort auswerfen und die Device Library schreiben lassen — danach hier „Erneut prüfen“. SETBUILDER kann derweil Playlists lesen und Energie messen.",
  "library.stickHealth.meaning.hiddenFolder":
    "Pioneer speichert die Bibliothek oft als versteckten Ordner .PIONEER. Viele CDJs finden ihn. Wenn der Player leer bleibt: Stick in rekordbox öffnen — rekordbox legt oft PIONEER ohne Punkt an.",
  "library.stickHealth.meaning.empty":
    "export.pdb ist da, enthält aber noch keine Playlists. Nächster Schritt: ein Set auf den Stick schreiben, dann „Erneut prüfen“.",
  "library.stickHealth.meaning.needsRestore":
    "Die Playlists auf dem Stick sind beschädigt (leere Namen, nummerierte Listen, kaputte Zeichen). Nicht in rekordbox synchronisieren — das macht es schlimmer. „Auf letzten spielbaren Stand“ legt den letzten sauberen Stand zurück. Audiodateien bleiben.",
  "library.stickHealth.meaning.needsRestoreLooking":
    "Die Playlists auf dem Stick sind beschädigt. Suche den letzten sauberen Stand zum Zurücklegen… Nicht in rekordbox synchronisieren.",
  "library.stickHealth.meaning.needsRestoreNoSnapshot":
    "Die Playlists auf dem Stick sind beschädigt. Es liegt kein sauberer Stand zum Zurücklegen. „Erneut prüfen“ — nicht in rekordbox synchronisieren.",
  "library.stickHealth.meaning.broken":
    "Keine lesbare export.pdb gefunden. „Anderer Stick“ und den ganzen Stick wählen.",
  "library.stickHealth.meaning.incomplete":
    "Mit einer einzelnen Datei können wir den Stick nicht vollständig prüfen. „Anderer Stick“ und den ganzen USB-Stick nehmen.",
  "library.stickHealth.details": "Details",
  "library.stickHealth.detailsTip": "Erklärung und Fakten zur Stick-Datenbank einblenden.",
  "library.stickHealth.less": "Weniger",
  "library.stickHealth.lessTip": "Detailzeile wieder einklappen.",
  "library.stickHealth.recheck": "Erneut prüfen",
  "library.stickHealth.recheckTip": "Stick erneut lesen — geht auch wenn rekordbox offen ist.",
  "library.stickHealth.tip.prepare":
    "Holt eine fehlende Player-Bibliothek aus der Sicherung zurück. Eine vorhandene Bibliothek bleibt unangetastet.",
  "library.stickHealth.tip.eject":
    "Stick sicher auswerfen, bevor du ihn abziehst und in den Player steckst. SETBUILDER wartet auf diskutil und prüft, dass der Stick wirklich weg ist.",
  "library.stickHealth.tip.repair":
    "Behebt einen „schmutzigen“ FAT-Zustand (häufige Ursache für Nur-Lesen am CDJ). Stick bleibt eingesteckt; danach erneut auswerfen.",
  "library.stickHealth.tip.openRekordbox":
    "Startet rekordbox. SETBUILDER schreibt den Stick nicht. Dort auswerfen, damit die Player-Bibliothek neu geschrieben wird — dann hier Erneut prüfen. Lesen und Messen gehen weiter; schließen nur für Vorbereiten, Schreiben oder Auswerfen.",
  "library.stickHealth.tip.restore":
    "OneLibrary aus dem SETBUILDER-Backup zurück auf den Stick legen.",
  "library.stickHealth.fact.folder": "Ordner",
  "library.stickHealth.fact.folderNone": "kein PIONEER-Ordner",
  "library.stickHealth.fact.folderBoth": "PIONEER und .PIONEER",
  "library.stickHealth.fact.folderPlain": "PIONEER — so wie Player ihn erwarten",
  "library.stickHealth.fact.folderHidden": ".PIONEER (versteckt — oft normal)",
  "library.stickHealth.fact.db": "Datenbank",
  "library.stickHealth.fact.dbOk": "export.pdb · {tracks} Tracks · {playlists} Playlists",
  "library.stickHealth.fact.dbEmpty": "export.pdb · {tracks} Tracks · keine Playlists",
  "library.stickHealth.fact.dbFail": "export.pdb fehlt oder ist unlesbar",
  "library.stickHealth.fact.tree": "Playlists",
  "library.stickHealth.fact.treeFail": "beschädigt — letzten sauberen Stand zurücklegen",
  "library.stickHealth.fact.library": "Player-Bibliothek",
  "library.stickHealth.fact.libraryNone": "keine Player-Bibliothek auf dem Stick",
  "library.stickHealth.fact.librarySynced": "Player-Bibliothek aktuell",
  "library.stickHealth.fact.libraryStale": "älter als die Playlist-Datei",
  "library.stickHealth.fact.libraryAside": "Player-Bibliothek fehlt, eine Sicherung liegt in SETBUILDER-Backup",
  "library.stickHealth.fact.setform": "SETBUILDER-Playlists",
  "library.stickHealth.fact.setformNone": "noch keine auf dem Stick",
  "library.stickHealth.fact.setformMore": "+ {count} weitere",
  "library.stickHealth.fact.tech": "Technik",
  "library.stickHealth.fact.techLine": "USBANLZ {analysis} · Ordner SETBUILDER {sidecar}",
  "library.stickHealth.present": "da",
  "library.stickHealth.missing": "fehlt",
  "library.stickHealth.why": "CDJ-3000, XDJ-XZ und ältere lesen export.pdb. CDJ-3000X, XDJ-AZ und OPUS-QUAD brauchen eine Player-Bibliothek aus rekordbox. Vor dem Player immer auswerfen.",
  "library.stickHealth.whyShort":
    "CDJ-3000 und XDJ-XZ lesen die Playlists — auch wenn rekordbox offen ist. Neuere Player brauchen die zweite Fassung aus rekordbox.",
  "library.stickHealth.fix.prepare": "Für Player vorbereiten",
  "library.stickHealth.fix.preparing": "Bereite vor…",
  "library.stickHealth.fix.preparingLocate": "Suche die alte Player-Bibliothek…",
  "library.stickHealth.fix.preparingCopy": "Lege die Player-Bibliothek zurück… {percent}%",
  "library.stickHealth.fix.preparingVerify": "Prüfe die Sicherung…",
  "library.stickHealth.fix.preparingRemove": "Prüfe, ob die Player-Bibliothek zurück muss…",
  "library.stickHealth.fix.preparingRefresh": "Prüfe den Stick-Status…",
  "library.stickHealth.fix.done": "Die Player-Bibliothek liegt auf dem Stick. Es wurde nichts gelöscht. Jetzt auswerfen, dann in den Player.",
  "library.stickHealth.fix.restored": "Player-Bibliothek liegt wieder auf dem Stick.",
  "library.stickHealth.fix.confirm": "Die Player-Bibliothek bleibt auf dem Stick. Fehlt sie und liegt nur noch in SETBUILDER-Backup, wird sie zurückgelegt. Es wird nichts gelöscht. Fortfahren?",
  "library.stickHealth.fix.eject": "Auswerfen",
  "library.stickHealth.fix.ejecting": "Werfe aus…",
  "library.stickHealth.fix.ejected": "Ausgeworfen. Stick abziehen und in den Player.",
  "library.stickHealth.fix.ejectFailed":
    "Auswerfen hat nicht geklappt. Nicht abziehen — „Stick reparieren“, dann erneut auswerfen (oder im Finder).",
  "library.stickHealth.fix.repair": "Stick reparieren",
  "library.stickHealth.fix.repairing": "Repariere Stick…",
  "library.stickHealth.fix.repaired":
    "Reparatur fertig. Nächster Schritt: Auswerfen — erst dann abziehen und in den Player.",
  "library.stickHealth.fix.repairedUnsafe":
    "Reparatur fertig. Der Stick ist noch nicht spielbar. Nicht in den Player — zuerst den Schritt unten.",
  "library.stickHealth.fix.repairFailed":
    "Reparatur fehlgeschlagen. In der Festplattendienstprogramm Erste Hilfe versuchen, dann hier erneut auswerfen.",
  "library.stickHealth.fix.restore": "OneLibrary zurücklegen",
  "library.stickHealth.fix.failed": "Hat nicht geklappt. Stick noch eingesteckt und Zugriff erlaubt?",
  "library.stickHealth.fix.busy":
    "rekordbox hält die Player-Library. In rekordbox auswerfen oder rekordbox schließen, dann erneut vorbereiten.",
  "library.stickHealth.fix.timeout":
    "Vorbereiten hing. In rekordbox auswerfen oder rekordbox schließen, dann erneut versuchen.",
  "library.stickHealth.prepare.open": "rekordbox öffnen",
  "library.stickHealth.prepare.opening": "Öffne rekordbox…",
  "library.stickHealth.prepare.opened":
    "rekordbox läuft. SETBUILDER hat nur die App gestartet. Dort den Stick auswerfen (Player-Bibliothek), dann hier „Erneut prüfen“. Lesen und Messen gehen weiter.",
  "library.stickHealth.prepare.failed": "rekordbox ließ sich nicht öffnen.",
  "library.stickHealth.usb.missing":
    "{count} Playlist-Titel ohne spielbare Datei auf dem Stick.",
  "library.stickHealth.usb.next.sync": "Nächster Schritt: „Auf Stick syncen“.",
  "library.stickHealth.usb.next.load": "Nächster Schritt: „Collection laden“.",
  "library.stickHealth.usb.sync": "Auf Stick syncen",
  "library.stickHealth.usb.load": "Collection laden",
  "library.stickHealth.usb.reason.missing": "{count} Datei fehlt",
  "library.stickHealth.usb.reason.noAccess": "{count} ohne Lesezugriff",
  "library.stickHealth.usb.reason.streaming": "{count} Streaming ohne Datei",
  "library.stickHealth.usb.reason.notOnStick": "{count} nicht auf dem Stick",
  "library.stickHealth.usb.reason.moved": "{count} Datei verschoben",
  "library.stickHealth.usb.reason.noAnalysis": "{count} ohne Analyse",
  "library.stickHealth.usb.reason.emptyAnalysis": "{count} Analyse leer",
  "library.stickHealth.usb.reason.noGrid": "{count} ohne Beatgrid",
  "library.stickHealth.usb.moved":
    "{count} Playlist-Titel liegen woanders auf dem Stick. Der Player findet den Pfad in der Datenbank nicht.",
  "library.stickHealth.usb.next.rekordbox": "Nächster Schritt: „rekordbox öffnen“.",
  "library.stickHealth.usb.next.recheckMoved":
    "Datei an den Pfad zurücklegen, dann „Erneut prüfen“.",
  "library.stickHealth.usb.analysis":
    "{count} Playlist-Titel ohne Analyse oder Beatgrid.",
  "library.stickHealth.usb.gap.noGrid": "{track} ({playlist}) hat kein Beatgrid.",
  "library.stickHealth.usb.gap.noAnalysis": "{track} ({playlist}) hat keine Analyse.",
  "library.stickHealth.usb.gap.emptyAnalysis": "{track} ({playlist}) hat eine leere Analyse.",
  "library.stickHealth.usb.analysisMore": "{tracks} Und {count} weitere ohne Analyse oder Beatgrid.",
  "library.stickHealth.usb.next.recheckAnalysis":
    "In rekordbox analysieren, dann „Erneut prüfen“.",
  "library.stickHealth.usb.next.analysisRekordbox":
    "„rekordbox öffnen“, den Titel dort analysieren, dann hier „Erneut prüfen“.",
  "library.stickHealth.usb.unlisted": "{count} Datei unter Contents ohne Stick-Eintrag.",
  "library.stickHealth.usb.fs.exfat":
    "Dieser Stick ist exFAT. Neuere Player lesen das.",
  "library.stickHealth.usb.fs.other":
    "Dieser Stick ist {fs}. Player lesen FAT32 oder HFS+.",
  "library.stickHealth.usb.next.details": "Nächster Schritt: „Details“.",
  "library.stickHealth.usb.playlist": "{count} Titel",
  "library.stickHealth.fact.audio": "Playlist-Dateien",
  "library.stickHealth.fact.analysis": "Analyse",
  "library.stickHealth.fact.unlisted": "Contents",
  "library.stickHealth.fact.filesystem": "Dateisystem",
  "library.menu.reset": "Zurücksetzen",
  "library.menu.resetHint":
    "Set leeren und zum Beispiel-Brief zurück. Gespeicherte Setups bleiben.",
} as const;

const en: Record<keyof typeof de, string> = {
  // Shared
  "library.loading": "Loading…",

  // Library panel: header and status
  "library.panel.aria": "Load stick and prepare",
  "library.panel.title": "Load stick & prepare",
  "library.coverage.aria": "Key coverage",
  "library.status.noSet": "No set yet — load a stick playlist or build a set",
  "library.status.noKeys": "Keys still missing",
  "library.status.partial": "{keyed} of {total} tracks with key",
  "library.status.complete": "All performance tracks have keys",

  // Library panel: key sources
  "library.sources.aria": "Key source",
  "library.sources.rekordboxNote":
    "The stick loads a finished set. Collection XML loads playlists and the library locally; key and BPM are also matched onto the existing set.",
  "library.sources.tidalNote": "Tidal writes key and BPM onto the tracks, matching by ISRC first.",
  "library.sources.csvNote":
    "Paste a table, for example from Mixed In Key or Serato. Camelot, Open Key or Am/C.",

  // Library panel: rekordbox collection
  "library.collection.title": "rekordbox Collection",
  "library.collection.indexed": "Index {count}",
  "library.collection.body":
    "Without a stick: export the collection as XML. Playlists and the library show up like a stick. Build the set locally, then sync it to the stick. An unencrypted master.db and CSV only match key and BPM.",
  "library.collection.path": "rekordbox → File → {item}",
  "library.collection.index": "· Index {count}",
  "library.collection.load": "Load collection",
  "library.collection.loaded": "Collection: {tracks} tracks · {playlists} playlists",

  // Library panel: Tidal
  "library.tidal.title": "Tidal Catalog",
  "library.tidal.body":
    "Tidal provides key, scale and BPM. Matching goes by {isrc} first (via Spotify track metadata), then artist/title — the result lands in the set as Camelot + BPM.",
  "library.tidal.configured": "Credentials are in place.",
  "library.tidal.missing": "Credentials are missing. Enter them under “Connections & setups”.",
  "library.tidal.fetch": "Fetch keys from Tidal",
  "library.tidal.needSet": "Extract a set first.",
  "library.tidal.unavailable":
    "Tidal keys not available — enter credentials under “Connections & setups” or use rekordbox.",
  "library.tidal.applied": "Tidal: {count} keys applied",
  "library.tidal.failed": "Tidal enrichment failed.",

  // Library panel: CSV
  "library.csv.title": "CSV / Paste",
  "library.csv.body":
    "Mixed In Key, Serato or by hand — Camelot ({camelot}), Open Key or {minor}/{major}.",
  "library.csv.example": "Example",
  "library.csv.match": "Match keys",
  "library.csv.aria": "Key CSV paste",

  // Library panel: import results
  "library.import.noKeys":
    "No key import recognised — use rekordbox XML/DB, CSV or a pasted table.",
  "library.import.matched": "{matched}/{rows} keys matched",
  "library.import.unmatched": "{count} unmatched",
  "library.import.sample": "e.g. {track} → {key}",
  "library.import.rekordbox": "rekordbox {source}: {tracks} · {matched} matched to the set",
  "library.import.rekordboxFailed": "rekordbox import failed.",
  "library.rewrite.done": "Key and BPM rewritten: {matched} of {total} found.",

  // Library panel: browser
  "library.browser.title": "Library",
  "library.browser.searchPlaceholder": "Artist, title, key or playlist…",
  "library.browser.searchAria": "Search rekordbox by artist, title, key or playlist",
  "library.browser.searchTip":
    "Type freely. Playlist suggestions open under this field.",
  "library.browser.playlistPick": "Playlist",
  "library.browser.playlistPickAll": "All playlists",
  "library.browser.playlistPickAria": "Filter by playlist",
  "library.browser.playlistPickTip":
    "Pick a stick playlist — shows only tracks from that playlist. “All playlists” resets the search.",
  "library.filter.key": "Key neighborhood",
  "library.filter.keyAny": "Any key",
  "library.filter.bpmFrom": "BPM from",
  "library.filter.bpmTo": "BPM to",
  "library.filter.energyFrom": "Energy from",
  "library.filter.energyTo": "Energy to",
  "library.filter.energyAny": "—",
  "library.filter.stars": "Stars",
  "library.filter.starsAny": "Any",
  "library.filter.color": "Color",
  "library.filter.colorAny": "Any",
  "library.filter.colorNone": "None",
  "library.filter.color.pink": "Pink",
  "library.filter.color.red": "Red",
  "library.filter.color.orange": "Orange",
  "library.filter.color.yellow": "Yellow",
  "library.filter.color.green": "Green",
  "library.filter.color.aqua": "Aqua",
  "library.filter.color.blue": "Blue",
  "library.filter.color.purple": "Purple",
  "library.filter.genre": "Genre",
  "library.filter.genreAny": "Any",
  "library.filter.comment": "Comment",
  "library.browser.rewrite": "Rewrite keys & BPM",
  "library.browser.rewriteTip":
    "Writes key and BPM from this list into the tracks of your setlist. Tracks are found by artist and title. Existing values are overwritten. Tracks without a match and empty fields in the list keep their old value.",
  "library.add.title": "When adding",
  "library.add.phase": "Phase",
  "library.add.role": "Role",
  "library.add.fits": "Fits after",
  "library.add.fitsTip":
    "Opens the Match rail with titles that fit after this song.",
  "library.match.title": "Match",
  "library.match.empty": "No matching titles.",
  "library.match.reference": "{name} · {bpm} · {key}",
  "library.match.unsupported": "No stick file, so no match.",
  "library.row.preview": "Preview",
  "library.row.time": "Time",
  "library.row.bpm": "BPM",
  "library.row.key": "Key",
  "library.add.place": "Add",
  "library.add.before": "Before",
  "library.add.after": "After",
  "library.add.afterSong": "Add after",
  "library.add.auto": "Auto",
  "library.add.atEnd": "End of the set",
  "library.add.where": "Place",
  "library.add.whereTip":
    "Auto uses key and BPM, or place it after a set track, at a position, or at the end.",
  "library.add.afterTrack": "After a track",
  "library.add.atPosition": "At a position",
  "library.add.position": "Position",
  "library.add.positionAria": "Position in the set, 1 to {max}",
  "library.add.searchTrack": "Search a track in the set",
  "library.add.needTrack": "Choose a set track first",
  "library.add.needPosition": "Choose a position first",
  "library.add.atDisabledAlt": "Alternatives do not take a performance slot.",
  "library.add.afterOnly": "After {name}",
  "library.add.slotStart": "Start · before {name}",
  "library.add.slotEnd": "End · after {name}",
  "library.add.slotBetween": "After {before} · before {after}",
  "library.add.placeTip":
    "Before or after the selected track, or the one that is playing. With neither, at the end of the set.",
  "library.add.allTracks": "All tracks",
  "library.add.moreMatches": "5 others",
  "library.add.moreMatchesTip":
    "Next 5 matching tracks — key and BPM fit after the chosen track. Tap again for the next batch.",
  "library.add.moreMatchesAria":
    "Show five other matching tracks (page {page} of {pages})",
  "library.add.matchCount": "{shown} of {total} matching tracks",
  "library.row.play": "Play",
  "library.row.playAria": "Play {title}",
  "library.row.playDisabled": "Only playable with a chosen stick folder",
  "library.row.add": "+ Add to set",
  "library.row.inSet": "In set",
  "library.row.stars": "{n} stars",

  // Rekordbox stick
  "library.stick.title": "Rekordbox stick",
  "library.stick.intro":
    "Playlists and played history straight from the export stick. Order, key, BPM and comment are kept.",
  "library.stick.path":
    "In the dialog, choose the whole stick, not a subfolder. The database lives in the {pioneer} or {dotPioneer} folder (with a dot, depending on the rekordbox version). The folder is hidden and found automatically.",
  "library.stick.found": "Found: {label}",
  "library.stick.fold": "Collapse",
  "library.stick.unfold": "Expand",
  "library.stick.choose": "Choose stick",
  "library.stick.reconnect": "Reconnect stick",
  "library.stick.notMounted.text": "The stick is not mounted right now.",
  "library.stick.notMounted.hint": "Plug the stick back in, then “Reconnect stick”.",
  "library.stick.change": "Change stick",
  "library.stick.volumesAria": "Which stick",
  "library.stick.volumeFree": "{free} free",
  "library.stick.volumePdb": "export.pdb {size}",
  "library.stick.volumePlaylists": "{playlists} playlists",
  "library.stick.volumeTracks": "{tracks} tracks",
  "library.stick.volumeCounts": "{playlists} playlists · {tracks} tracks",
  "library.stick.volumeCurrent": "Loaded now",
  "library.stick.volumeConnect": "Connect",
  "library.stick.volumeReading": "Reading…",
  "library.stick.volumeConnectHint": "Tap Connect. Then you see the stick status.",
  "library.stick.volumeLoad": "Use {name}",
  "library.stick.volumeTooLarge":
    "export.pdb is over 32 MB. Playlist and track counts stay unknown. Tap “Connect” so SETBUILDER reads the file here.",
  "library.stick.pdbTooLarge.read":
    "The library is over 32 MB and could not be read here.",
  "library.stick.pdbTooLarge.hint":
    "Choose “export.pdb”, or the PIONEER/rekordbox folder.",
  "library.stick.chooseFolder": "Choose folder",
  "library.stick.choosePdb": "export.pdb",
  "library.stick.cancel": "Cancel",
  "library.stick.picking": "Folder dialog is open…",
  "library.stick.pickingHint":
    "If the system dialog does not appear, use “Choose folder” (picking PIONEER directly is fastest) or choose the export.pdb file.",
  "library.stick.listing": "Reading the files…",
  "library.stick.listingHint":
    "The folder is being scanned. With many music files the browser upload takes longer — picking the PIONEER folder or export.pdb is faster.",
  "library.stick.reading": "Reading the stick…",
  "library.stick.readingHint":
    "The database is being read. A large stick can take a moment.",
  "library.stickHealth.checking": "Checking the stick… No verdict yet.",
  "library.stick.blocked.text": "The folder dialog could not open in this window.",
  "library.stick.blocked.hint":
    "Please use “Choose folder” (picking PIONEER directly is fastest) or the export.pdb file.",
  "library.stick.emptyPick.text": "No stick found.",
  "library.stick.emptyPick.hint":
    "Choose the whole stick, not an empty folder. Or the export.pdb file.",
  "library.stick.setsCount": "{shown} of {total}",
  "library.stick.filterPlaceholder": "Filter by name or folder…",
  "library.stick.filterAria": "Filter sets on the stick",
  "library.stick.filterEmpty": "No set matches “{query}”.",
  "library.stick.filterNone": "No sets in this view.",
  "library.stick.kindAll": "All",
  "library.stick.kindPlaylist": "Playlists",
  "library.stick.kindHistory": "History",
  "library.stick.loadSet": "Load as set",
  "library.stick.magic": "Cues",
  "library.stick.magicAria": "Cues for “{name}”",
  "library.stick.magicTip":
    "Read cues from the stick. Mix for mixing in, Out for mixing out.",
  "library.stick.magicLoading":
    "Cues are still being read from the stick. Mix and Out come after that.",
  "library.stick.magicLoadingProgress":
    "Cues {done}/{total}. Mix and Out come after that.",
  "library.stick.magicProgressAria": "Cues {done} of {total}",
  "library.stick.magicRead": "Read from stick",
  "library.stick.magicReadHint":
    "{count} tracks. Reads hot cues from the stick. After that you see what is already there.",
  "library.stick.magicMissingMix": "Missing with Mix",
  "library.stick.magicMissingMixHint":
    "Mix only on {count} tracks without cues. You enter early and hit the sections at the start.",
  "library.stick.magicMissingOut": "Missing with Out",
  "library.stick.magicMissingOutHint":
    "Out only on {count} tracks without cues. You enter later and leave at the section ends.",
  "library.stick.magicAllMix": "All onto Mix",
  "library.stick.magicAllMixHint":
    "Lay Mix on {count} tracks. Existing A–H are replaced.",
  "library.stick.magicAllOut": "All onto Out",
  "library.stick.magicAllOutHint":
    "Lay Out on {count} tracks. Existing A–H are replaced.",
  "library.stick.magicMix": "Mix",
  "library.stick.magicOut": "Out",
  "library.stick.magicCoverageAria": "Cues on {known} of {total} tracks",
  "library.stick.magicBusy": "Setting cues.",
  "library.stick.magicBusyNamed": "Cues for “{name}”…",
  "library.stick.magicQueueWaiting": "Waiting · position {position}",
  "library.stick.magicNoStick":
    "No stick connected. Choose the stick under “Load stick & prepare”.",
  "library.stick.magicNoFile": "No files in this playlist.",
  "library.stick.magicReadDone": "Cues on {known} of {total} tracks.",
  "library.stick.magicDone": "Put {pass} on {written} tracks.",
  "library.stick.magicDoneSkip":
    "Put {pass} on {written} tracks. Kept {skipped} that already had cues.",
  "library.stick.magicNone": "No phrases on the tracks, so no cues.",
  "library.stick.magicNoneMissing": "Every track already has cues.",
  "library.stick.magicFailed": "Could not set {failed} tracks.",
  "library.stick.delete": "Delete",
  "library.stick.deleteAria": "Delete “{name}” from the stick database",
  "library.stick.deleteTitle": "Delete “{name}” from the stick database?",
  "library.stick.deleteStatus": "“{name}” is in the stick database.",
  "library.stick.deleteNext": "Delete removes only this entry. The audio files stay on the stick.",
  "library.stick.deleteInfo":
    "A backup is written to SETBUILDER-Backup first. The player library on the stick and the rekordbox library on this computer are left alone.",
  "library.stick.deleteBusy": "Deleting the playlist… A large stick can take a while.",
  "library.stick.deleteBusyWrite": "Writing the stick database…",
  "library.stick.deleteBusyRead": "Reading the stick again…",
  "library.stick.deleteDone":
    "“{name}” was deleted from the stick database. Backup under SETBUILDER-Backup/{backup}. The audio files stay.",
  "library.stick.deleteDoneTitle": "Playlist deleted",
  "library.stick.deleteClose": "Close",
  "library.stick.deleteNoStick": "No writable stick. Choose the stick folder. Nothing was deleted.",
  "library.stick.deleteCancel": "Cancel",
  "library.stick.deleteConfirm": "Delete",
  "library.stick.deleteRestore": "Restore stick backup",
  "library.stick.deleteRestoring": "Restoring the backup…",
  "library.stick.deleteRestoreTip":
    "Put the last verified export.pdb from SETBUILDER-Backup back as the stick database. Reading works afterwards; writing needs free stick access.",
  "library.stick.deleteRestoreDone":
    "Backup SETBUILDER-Backup/{backup} is export.pdb again. Stick re-read.",
  "library.stick.historySnippet": "History · {track}",
  "library.stick.history": "History",
  "library.stick.playlist": "Playlist",
  "library.stick.noSets.text": "The database has tracks, but no playlist and no history.",
  "library.stick.noSets.hint":
    "In rekordbox, export a playlist to the stick or keep the history, then choose the folder again.",
  "library.stick.readFailed.text": "The rekordbox stick could not be read.",
  "library.stick.readFailed.hint":
    "Choose the PIONEER/rekordbox folder, or just the export.pdb file.",
  "library.stick.healthFailed.text": "Stick status was not checked.",
  "library.stick.healthFailed.hint":
    "The playlists stay. “Check again”.",
  "library.stick.healthFailed.hintChoose":
    "Tap “Choose stick” and open the PIONEER folder again.",
  "library.stick.applied": "{kind} “{name}” · {tracks}",
  "library.stick.withKey": "{count} with key",
  "library.stick.unmatched": "{count} unmatched",

  // Connections: Spotify and Tidal credentials
  "library.connection.spotifyReady": "Spotify ready",
  "library.connection.spotifyMissing": "Spotify missing",
  "library.connection.readFailed.text": "Connections could not be read.",
  "library.connection.readFailed.hint":
    "Reload the page. SETBUILDER has to run on this computer, not on a remote server.",
  "library.connection.copyFailed.text": "Copying did not work.",
  "library.connection.copyFailed.hint": "Select the address in the field and copy it yourself.",
  "library.connection.copied": "Address copied. It goes into the developer app exactly like this.",
  "library.connection.saveFailed.text": "Saving failed.",
  "library.connection.saveFailed.hint":
    "Paste client ID and secret without a blank line and save again.",
  "library.connection.saved":
    "Saved. “{spotify}” and “{tidal}” now use these credentials.",
  "library.connection.note":
    "Credentials stay on this computer only. Beatport and SoundCloud need no login.",
  "library.connection.spotifyTitleReady": "Spotify",
  "library.connection.spotifyTitleMissing": "Spotify",
  "library.connection.tidalTitleReady": "Tidal",
  "library.connection.tidalTitleOptional": "Tidal",
  "library.connection.badgeReady": "Ready",
  "library.connection.badgeOptional": "Optional",
  "library.connection.spotifyOpen": "Developer Dashboard",
  "library.connection.spotifyHelp":
    "Create an app, enter the redirect URI exactly, then save ID and secret here.",
  "library.connection.tidalOpen": "Tidal Developer",
  "library.connection.tidalHelp":
    "Enable scopes {read} and {playlists}, enter the same redirect URI, then save ID and secret.",
  "library.connection.redirectLabel": "Redirect URI",
  "library.connection.stored": "Saved",
  "library.connection.saving": "Saving…",
  "library.connection.save": "Save credentials",
  "library.connection.saveTip":
    "Save client ID and secret locally — on this computer only, not in the cloud.",
  "library.connection.copyUriTip":
    "Copy the redirect URI and paste it exactly into the developer app.",
  "library.connection.connectSpotify": "Connect with Spotify",
  "library.connection.connectTidal": "Connect with Tidal",

  // Set toolbar: "Edit set" group and menus
  "library.tools.label": "Edit set",
  "library.tools.matchTip":
    "For previewing: looks up each track without a link on Spotify and attaches the match, so you can play it in the set. Title and artist have to match. Your rekordbox export doesn't change. Needs the Spotify credentials in .env.local.",
  "library.tools.searching": "Searching…",
  "library.tools.matchLinks": "Find Spotify links",
  "library.menu.take": "Export",
  "library.menu.groupHere": "In SETBUILDER",
  "library.menu.saveSet": "Save set",
  "library.menu.saveSetHint": "Saves this set in SETBUILDER.",
  "library.menu.groupPlayer": "For the player",
  "library.menu.groupBooth": "For the booth",
  "library.menu.groupDesk": "For the computer",
  "library.menu.pdf": "PDF",
  "library.menu.pdfHint": "Printout with brief, order, key and BPM. Choose “Save as PDF” in the dialog.",
  "library.menu.rekordbox": "XML for rekordbox",
  "library.menu.rekordboxHint": "Save a file and import it in rekordbox — not the stick.",
  "library.menu.m3u": "M3U",
  "library.menu.m3uHint": "Playlist file for devices that read M3U.",
  "library.menu.copyText": "Copy text",
  "library.menu.copyTextHint": "Set with brief and comments to the clipboard.",
  "library.menu.stick": "Write to stick",
  "library.menu.stickHint": "Playlist straight onto the stick — then into the player. With backup.",
  "library.menu.sync": "Sync to stick",
  "library.menu.syncHint": "Copy missing tracks and analysis from the local collection XML onto the stick, then write the playlist.",
  "library.stickSync.intro": "Missing files are copied onto the stick, then the playlist is written. The rekordbox library on this computer is left untouched.",
  "library.stickSync.write": "Sync to stick",
  "library.stickSync.title": "Sync the set to the stick",
  "library.stickSync.copying": "Copying {copied} of {total}…",
  "library.stickSync.willCopy": "{count} tracks will be copied onto the stick.",
  "library.stickSync.alreadyOnStick": "{count} tracks are already on the stick.",
  "library.stickSync.missingTitle": "These tracks are missing locally and are left out:",
  "library.stickSync.nonePlayable": "No track is playable locally or on the stick. Nothing will be written.",
  "library.stickWrite.title": "Set onto the stick",
  "library.stickWrite.titleAlready": "Set is already on the stick",
  "library.stickWrite.titleUpdate": "Update the playlist on the stick",
  "library.stickWrite.restoreTitle": "Restore the backup",
  "library.stickWrite.restoreLibraryTitle": "Put the player library back",
  "library.stickWrite.intro": "The set is written as a playlist onto the stick.",
  "library.stickWrite.introNext": "Next: choose the stick, write, eject, put it in the player.",
  "library.stickWrite.introInfo": "The rekordbox library on this computer is left alone.",
  "library.stickWrite.safety": "Backup to SETBUILDER-Backup first, then a check — on failure the old state is restored.",
  "library.stickWrite.safetyDetails": "SETBUILDER copies the stick database into SETBUILDER-Backup and checks the copy. After writing, the database is read again. If the check fails, the previous state is put back.",
  "library.stickWrite.safetyMore": "How the backup works",
  "library.stickWrite.choose": "Choose stick",
  "library.stickWrite.chooseHint": "Choose the whole stick (not a subfolder). Your browser asks for permission.",
  "library.stickWrite.unsupported": "This browser can't write to drives. Use Chrome, Edge or the desktop app — or export XML for rekordbox.",
  "library.stickWrite.busy.reading": "Reading the stick…",
  "library.stickWrite.busy.writing": "Writing and checking…",
  "library.stickWrite.busy.copying": "Copying files onto the stick…",
  "library.stickWrite.busy.restoring": "Restoring the backup…",
  "library.stickWrite.found": "{found} of {total} tracks match one file and go into the playlist.",
  "library.stickWrite.allFound": "All {total} tracks in the set are on the stick.",
  "library.stickWrite.missingTitle": "These tracks from the set are not on the stick and are left out:",
  "library.stickWrite.altsLeftOut":
    "Alternatives with no single file: {count}. They stay out.",
  "library.stickWrite.missingMore": "… and {count} more",
  "library.stickWrite.noneFound": "None of the tracks match one file on this stick. Nothing will be written.",
  "library.stickWrite.willWrite": "Will be written: playlist “{name}” with {count} tracks.",
  "library.stickWrite.willWriteAlts": "Alternatives as “{name}”.",
  "library.stickWrite.willAddAltsOnly": "The set is already on the stick as “{name}”. Alternatives will be added as “{alts}”.",
  "library.stickWrite.alreadyThere": "“{name}” is already on this stick.",
  "library.stickWrite.nextReady":
    "Next: eject — or update the playlist first if you changed the set.",
  "library.stickWrite.willUpdate": "{count} tracks instead of {existing}.",
  "library.stickWrite.willUpdateSameCount": "The tracks on the stick will be replaced by the current set.",
  "library.stickWrite.rewrite": "Update",
  "library.stickWrite.rewritePrimary": "Update playlist",
  "library.stickWrite.rewriteHint": "Update replaces the playlist on the stick (with a backup). The rekordbox library on this computer is left alone.",
  "library.stickWrite.rewriteConfirm": "The playlist on the stick will be replaced. A backup is written first.",
  "library.stickWrite.back": "Back",
  "library.stickWrite.ifSomethingWentWrong": "If something went wrong",
  "library.stickWrite.eject": "Eject",
  "library.stickWrite.ejecting": "Ejecting…",
  "library.stickWrite.ejected": "Ejected. Unplug the stick and put it in the player.",
  "library.stickWrite.ejectFailed":
    "Eject failed — do not unplug. Tap “Repair stick”, or eject in Finder.",
  "library.stickWrite.suggestTitle":
    "These titles are on the stick more than once. Pick the file and they go into the playlist.",
  "library.stickWrite.suggestUse": "Use this",
  "library.stickWrite.doneAlts": "Alternatives: “{name}” with {count} tracks.",
  "library.stickWrite.sidecar": "Also in the SETBUILDER folder: {files} — useful if newer players don’t show the stick playlist.",
  "library.stickWrite.sidecarFailed":
    "The playlist is on the stick. M3U/XML in the SETBUILDER folder are missing. Check write permission and write again, or add those files later.",
  "library.stickWrite.oneLibrary": "Newer players sometimes read a different library and then won’t show the playlist. SETBUILDER therefore also puts XML and M3U in the SETBUILDER folder.",
  "library.stickWrite.refused": "This stick can't be written to safely. {reason}",
  "library.stickWrite.blockedRunning":
    "rekordbox is open. Eject the stick there or quit rekordbox, then write here.",
  "library.stickWrite.blockedBusy":
    "The player library on the stick is still open. Close rekordbox or eject the stick there.",
  "library.stickWrite.blockedLocked":
    "The stick is being written. Wait until Magic Cue or the other window finishes.",
  "library.stickWrite.blockedHealth":
    "This stick is not ready to write. Do the next step above first, then write.",
  "library.stickWrite.write": "Write to stick",
  "library.stickWrite.done": "Done: “{name}” with {count} tracks. Eject, unplug, put it in the player.",
  "library.stickWrite.where.written": "It is in export.pdb and in the player library ({library} tracks).",
  "library.stickWrite.where.missing": "It is in export.pdb. This stick has no player library.",
  "library.stickWrite.where.untouched": "It is in export.pdb. The player library was left unchanged.",
  "library.stickWrite.doneLibraryBackup": "Player library backup under SETBUILDER-Backup/{backup}.",
  "library.stickWrite.doneTitle": "Set is on the stick",
  "library.stickWrite.doneNext": "Next: eject, unplug, put it in the player.",
  "library.stickWrite.doneBackup": "Backup under SETBUILDER-Backup/{backup}.",
  "library.stickWrite.restore": "Restore backup",
  "library.stickWrite.restoreConfirm": "The last backup will be put back on the stick. Anything SETBUILDER wrote after it will disappear.",
  "library.stickWrite.restoreLibraryConfirm": "The player library from the backup will be put back on the stick.",
  "library.stickWrite.restoreLibraryAction": "Put player library back",
  "library.stickWrite.restoreDone": "Restored: {backup}.",
  "library.stickWrite.restoreNext": "Next: close this dialog — or check the stick again.",
  "library.stickSnapshot.restore": "Back to the last playable snapshot",
  "library.stickSnapshot.restoreThis": "Restore this snapshot",
  "library.stickSnapshot.working": "Putting the playable snapshot back…",
  "library.stickSnapshot.done":
    "The playable snapshot is back on the stick. Eject it and check it on a player.",
  "library.stickSnapshot.failed": "That snapshot could not be put back.",
  "library.stickSnapshot.tip":
    "Puts the database and the player library from the same moment back. Audio files stay.",
  "library.stickSnapshot.title": "Playable snapshots",
  "library.stickSnapshot.lead.recommended":
    "The green row is the last playable snapshot. “Back to the last playable snapshot” puts it back.",
  "library.stickSnapshot.lead.this": "“Restore this snapshot” puts that row back.",
  "library.stickSnapshot.confirm":
    "Put back the snapshot from {when} ({playlists} playlists, {tracks} tracks). SETBUILDER playlists written after it disappear. Audio files stay.",
  "library.stickSnapshot.kind.playerReady": "Loaded on a player",
  "library.stickSnapshot.kind.beforeWrite": "Before a write",
  "library.stickSnapshot.kind.afterWrite": "After a write",
  "library.stickSnapshot.kind.untested": "Not yet checked on a player",
  "library.stickSnapshot.kind.damaged": "Damaged — not playable",
  "library.stickSnapshot.library.yes": "With player library",
  "library.stickSnapshot.library.no": "Without player library",
  "library.stickHealth.verdict.gig.ready": "Ready.",
  "library.stickHealth.verdict.gig.notSafe": "Not safe.",
  "library.stickHealth.verdict.gig.empty": "Empty.",
  "library.stickHealth.verdict.gig.rekordboxHasStick": "rekordbox has the stick.",
  "library.stickHealth.verdict.gig.needsRekordbox": "Player library older.",
  "library.stickHealth.verdict.gig.ejected": "Ejected.",
  "library.stickHealth.meaning.gig.rekordboxHasStick":
    "Eject the stick in rekordbox or quit rekordbox, then “Check again” here.",
  "library.stickSnapshot.counts": "{playlists} playlists · {tracks} tracks",
  "library.stickWrite.close": "Close",
  "library.stickWrite.cancel": "Cancel",
  // Stick health strip: one verdict, one action, facts folded away
  "library.stickHealth.title": "Stick in the player",
  "library.stickHealth.verdict.ready": "Ready for CDJ-3000, XDJ-XZ and older players.",
  "library.stickHealth.verdict.readySynced": "Ready for all players — rekordbox refreshed the library.",
  "library.stickHealth.verdict.readyAside": "Ready for the player. The player library is on the stick.",
  "library.stickHealth.verdict.needsRekordbox": "Playlists ready for CDJ-3000 and XDJ-XZ. Amber: 3000X, AZ and OPUS-QUAD may still show an older library.",
  "library.stickHealth.verdict.needsRekordboxFiles": "Not ready yet: this stick needs rekordbox before a player can read it.",
  "library.stickHealth.verdict.hiddenFolder": "Folder is named .PIONEER (hidden) — many players still find it.",
  "library.stickHealth.verdict.empty": "Not ready yet: there are no playlists on the stick.",
  "library.stickHealth.verdict.needsRestore": "Not safe for a player: playlists on this stick are damaged. Put back the last clean snapshot.",
  "library.stickHealth.verdict.broken": "No readable rekordbox database on this stick.",
  "library.stickHealth.verdict.incomplete": "Only one file picked — choose the whole stick for the player check.",
  "library.stickHealth.verdict.ejected": "Ejected — unplug the stick and put it in the player.",
  "library.stickHealth.verdict.ejectFailed":
    "Eject failed — do not unplug. Repair first, or eject in Finder.",
  "library.stickHealth.verdict.writeDone":
    "Written — eject now, then put the stick in the player.",
  "library.stickHealth.meaning.ejected":
    "The stick is disconnected from the Mac. Unplug it and put it in the player. When you need it here again: “Choose stick” and “Check again”.",
  "library.stickHealth.meaning.writeDone":
    "The set is on the stick. Skipping eject risks “Disk not ejected properly”, damaged files, and players that show the stick read-only.",
  "library.stickHealth.meaning.ejectFailed":
    "The stick is still mounted. Do not unplug — CDJs often remount it read-only. Tap “Repair stick”, then “Eject” again. Or eject in Finder and wait until the icon disappears.",
  "library.stickHealth.next.eject": "You’re green. Next: eject, then put the stick in the player.",
  "library.stickHealth.next.ejectUnsafe": "Next: “Eject”.",
  "library.stickHealth.next.prepare": "“Prepare for player” leaves the player library on the stick. If it is missing and a backup is in SETBUILDER-Backup, it is put back. Nothing is deleted.",
  "library.stickHealth.next.openRekordbox":
    "“Open rekordbox”, eject the stick there, then “Check again” here.",
  "library.stickHealth.next.restoreSnapshot":
    "Next: put back the last clean snapshot. Do not sync in rekordbox after that.",
  "library.stickHealth.next.empty":
    "Next: write a set to the stick, then “Check again”.",
  "library.stickHealth.meaning.ready":
    "The stick database is readable. CDJ-3000, XDJ-XZ and older players will show your playlists. Always eject before you unplug.",
  "library.stickHealth.meaning.readySynced":
    "rekordbox has written the player library. Newer players (CDJ-3000X, XDJ-AZ, OPUS-QUAD) should find the stick too.",
  "library.stickHealth.meaning.readyAside":
    "The player library is on the stick. Playlists are in export.pdb and in that library. Eject before you unplug.",
  "library.stickHealth.meaning.readyAsideHidden":
    "The player library is on the stick. The folder is named .PIONEER (hidden) — normal on many sticks. Eject and try the player; if it stays empty, open the stick in rekordbox.",
  "library.stickHealth.meaning.needsRekordbox":
    "Playlists on the stick are current. CDJ-3000 and XDJ-XZ play them as they are. CDJ-3000X, XDJ-AZ and OPUS-QUAD read a second copy, and that copy is older. “Open rekordbox”, eject the stick there, then “Check again” here. SETBUILDER can stay open: reading and measuring do not need you to quit.",
  "library.stickHealth.explain.playlists": "Playlists",
  "library.stickHealth.explain.playlistsBody": "Current on the stick. CDJ-3000 and XDJ-XZ play them as they are.",
  "library.stickHealth.explain.players": "Newer players",
  "library.stickHealth.explain.playersBody": "CDJ-3000X, XDJ-AZ and OPUS-QUAD read a second copy. That copy is older, so the library can look out of date.",
  "library.stickHealth.explain.next": "Next",
  "library.stickHealth.explain.nextBody":
    "“Open rekordbox”, eject the stick there. Then “Check again” here. Nothing is deleted.",
  "library.stickHealth.meaning.needsRekordboxFiles":
    "This stick needs rekordbox before a player finds the library. To go green: open the stick in rekordbox, eject there, let it write the device library — then tap “Check again” here. SETBUILDER can keep reading playlists and measuring energy in the meantime.",
  "library.stickHealth.meaning.hiddenFolder":
    "Pioneer often stores the library as a hidden .PIONEER folder. Many CDJs find it. If the player stays empty: open the stick in rekordbox — it often creates PIONEER without the dot.",
  "library.stickHealth.meaning.empty":
    "export.pdb is there but has no playlists yet. Next: write a set to the stick, then “Check again”.",
  "library.stickHealth.meaning.needsRestore":
    "Playlists on this stick are damaged (empty names, numbered lists, broken characters). Do not sync in rekordbox — that makes it worse. “Back to the last playable snapshot” puts the last clean pair back. Audio files stay.",
  "library.stickHealth.meaning.needsRestoreLooking":
    "Playlists on this stick are damaged. Looking for the last clean snapshot to put back… Do not sync in rekordbox.",
  "library.stickHealth.meaning.needsRestoreNoSnapshot":
    "Playlists on this stick are damaged. No clean snapshot is listed. Tap “Check again” — do not sync in rekordbox.",
  "library.stickHealth.meaning.broken":
    "No readable export.pdb found. “Change stick” and pick the whole stick.",
  "library.stickHealth.meaning.incomplete":
    "A single file is not enough for a full stick check. Use “Change stick” and pick the whole USB stick.",
  "library.stickHealth.details": "Details",
  "library.stickHealth.detailsTip": "Show explanation and facts about the stick database.",
  "library.stickHealth.less": "Less",
  "library.stickHealth.lessTip": "Collapse the detail row again.",
  "library.stickHealth.recheck": "Check again",
  "library.stickHealth.recheckTip": "Re-read the stick — this works while rekordbox is open.",
  "library.stickHealth.tip.prepare":
    "Puts a missing player library back from the backup. A library that is already there is left untouched.",
  "library.stickHealth.tip.eject":
    "Eject the stick safely before you unplug it and put it in the player. SETBUILDER waits for diskutil and checks the stick is really gone.",
  "library.stickHealth.tip.repair":
    "Fixes a dirty FAT state (common cause of CDJ read-only). Stick stays plugged in; eject again afterwards.",
  "library.stickHealth.tip.openRekordbox":
    "Launches rekordbox. SETBUILDER does not write the stick. Eject there so the player library is rewritten — then Check again here. Reading and measuring keep working; quit only for prepare, write, or eject.",
  "library.stickHealth.tip.restore":
    "Put OneLibrary from the SETBUILDER backup back onto the stick.",
  "library.stickHealth.fact.folder": "Folder",
  "library.stickHealth.fact.folderNone": "no PIONEER folder",
  "library.stickHealth.fact.folderBoth": "PIONEER and .PIONEER",
  "library.stickHealth.fact.folderPlain": "PIONEER — as players expect",
  "library.stickHealth.fact.folderHidden": ".PIONEER (hidden — often normal)",
  "library.stickHealth.fact.db": "Database",
  "library.stickHealth.fact.dbOk": "export.pdb · {tracks} tracks · {playlists} playlists",
  "library.stickHealth.fact.dbEmpty": "export.pdb · {tracks} tracks · no playlists",
  "library.stickHealth.fact.dbFail": "export.pdb missing or unreadable",
  "library.stickHealth.fact.tree": "Playlists",
  "library.stickHealth.fact.treeFail": "damaged — put back the last clean snapshot",
  "library.stickHealth.fact.library": "Player library",
  "library.stickHealth.fact.libraryNone": "no player library on the stick",
  "library.stickHealth.fact.librarySynced": "player library is current",
  "library.stickHealth.fact.libraryStale": "older than the playlist file",
  "library.stickHealth.fact.libraryAside": "player library is missing, a backup is in SETBUILDER-Backup",
  "library.stickHealth.fact.setform": "SETBUILDER playlists",
  "library.stickHealth.fact.setformNone": "none on the stick yet",
  "library.stickHealth.fact.setformMore": "+ {count} more",
  "library.stickHealth.fact.tech": "Technical",
  "library.stickHealth.fact.techLine": "USBANLZ {analysis} · SETBUILDER folder {sidecar}",
  "library.stickHealth.present": "present",
  "library.stickHealth.missing": "missing",
  "library.stickHealth.why": "CDJ-3000, XDJ-XZ and older read export.pdb. CDJ-3000X, XDJ-AZ and OPUS-QUAD need a player library from rekordbox. Always eject before the player.",
  "library.stickHealth.whyShort":
    "CDJ-3000 and XDJ-XZ read the playlists — even while rekordbox is open. Newer players need the second copy from rekordbox.",
  "library.stickHealth.fix.prepare": "Prepare for player",
  "library.stickHealth.fix.preparing": "Preparing…",
  "library.stickHealth.fix.preparingLocate": "Finding the old player library…",
  "library.stickHealth.fix.preparingCopy": "Putting the player library back… {percent}%",
  "library.stickHealth.fix.preparingVerify": "Checking the backup…",
  "library.stickHealth.fix.preparingRemove": "Checking whether the player library needs to come back…",
  "library.stickHealth.fix.preparingRefresh": "Checking stick status…",
  "library.stickHealth.fix.done": "The player library is on the stick. Nothing was deleted. Now eject, then put it in the player.",
  "library.stickHealth.fix.restored": "Player library is back on the stick.",
  "library.stickHealth.fix.confirm": "The player library stays on the stick. If it is missing and only the backup remains, it is put back. Nothing is deleted. Continue?",
  "library.stickHealth.fix.eject": "Eject",
  "library.stickHealth.fix.ejecting": "Ejecting…",
  "library.stickHealth.fix.ejected": "Ejected. Unplug the stick and put it in the player.",
  "library.stickHealth.fix.ejectFailed":
    "Eject failed. Do not unplug — tap “Repair stick”, then eject again (or use Finder).",
  "library.stickHealth.fix.repair": "Repair stick",
  "library.stickHealth.fix.repairing": "Repairing stick…",
  "library.stickHealth.fix.repaired":
    "Repair done. Next: Eject — only then unplug and put it in the player.",
  "library.stickHealth.fix.repairedUnsafe":
    "Repair done. The stick is still not safe. Do not put it in the player — do the step below.",
  "library.stickHealth.fix.repairFailed":
    "Repair failed. Try Disk Utility First Aid, then eject here again.",
  "library.stickHealth.fix.restore": "Put OneLibrary back",
  "library.stickHealth.fix.failed": "That did not work. Is the stick still plugged in and access allowed?",
  "library.stickHealth.fix.busy":
    "rekordbox still has the player library. Eject it in rekordbox or quit rekordbox, then prepare again.",
  "library.stickHealth.fix.timeout":
    "Preparing hung. Eject the stick in rekordbox or quit rekordbox, then try again.",
  "library.stickHealth.prepare.open": "Open rekordbox",
  "library.stickHealth.prepare.opening": "Opening rekordbox…",
  "library.stickHealth.prepare.opened":
    "rekordbox is running. SETBUILDER only launched the app. Eject the stick there (player library), then “Check again” here. Reading and measuring keep working.",
  "library.stickHealth.prepare.failed": "rekordbox could not be opened.",
  "library.stickHealth.usb.missing":
    "{count} playlist titles have no playable file on the stick.",
  "library.stickHealth.usb.next.sync": "Next: “Sync to stick”.",
  "library.stickHealth.usb.next.load": "Next: “Load collection”.",
  "library.stickHealth.usb.sync": "Sync to stick",
  "library.stickHealth.usb.load": "Load collection",
  "library.stickHealth.usb.reason.missing": "{count} file missing",
  "library.stickHealth.usb.reason.noAccess": "{count} no read access",
  "library.stickHealth.usb.reason.streaming": "{count} streaming with no file",
  "library.stickHealth.usb.reason.notOnStick": "{count} not on the stick",
  "library.stickHealth.usb.reason.moved": "{count} file moved",
  "library.stickHealth.usb.reason.noAnalysis": "{count} without analysis",
  "library.stickHealth.usb.reason.emptyAnalysis": "{count} empty analysis",
  "library.stickHealth.usb.reason.noGrid": "{count} without a beat grid",
  "library.stickHealth.usb.moved":
    "{count} playlist titles sit in another folder. The player looks up the database path.",
  "library.stickHealth.usb.next.rekordbox": "Next: “Open rekordbox”.",
  "library.stickHealth.usb.next.recheckMoved":
    "Put the file back on that path, then “Check again”.",
  "library.stickHealth.usb.analysis":
    "{count} playlist titles have no analysis or beat grid.",
  "library.stickHealth.usb.gap.noGrid": "{track} ({playlist}) has no beat grid.",
  "library.stickHealth.usb.gap.noAnalysis": "{track} ({playlist}) has no analysis.",
  "library.stickHealth.usb.gap.emptyAnalysis": "{track} ({playlist}) has empty analysis.",
  "library.stickHealth.usb.analysisMore": "{tracks} And {count} more without analysis or a beat grid.",
  "library.stickHealth.usb.next.recheckAnalysis":
    "Analyze in rekordbox, then “Check again”.",
  "library.stickHealth.usb.next.analysisRekordbox":
    "“Open rekordbox”, analyze the title there, then “Check again” here.",
  "library.stickHealth.usb.unlisted": "{count} Contents file is not in the stick library.",
  "library.stickHealth.usb.fs.exfat":
    "This stick is exFAT. Newer players read that.",
  "library.stickHealth.usb.fs.other":
    "This stick is {fs}. Players read FAT32 or HFS+.",
  "library.stickHealth.usb.next.details": "Next: “Details”.",
  "library.stickHealth.usb.playlist": "{count} titles",
  "library.stickHealth.fact.audio": "Playlist files",
  "library.stickHealth.fact.analysis": "Analysis",
  "library.stickHealth.fact.unlisted": "Contents",
  "library.stickHealth.fact.filesystem": "Filesystem",
  "library.menu.reset": "Reset",
  "library.menu.resetHint":
    "Clear the set and return to the sample brief. Saved setups stay.",
};

export const library = { de, en };
