// Area "exports": keys start with "exports.". Declare `de` first, then type `en` against it.
// Covers the export builders (PDF, text, rekordbox XML) and the client-side importers/parsers.
const de = {
  // Locale used for dates in generated documents; its language part is the <html lang>.
  "exports.locale": "de-DE",

  // PDF / print view
  "exports.pdf.title": "{title} — Ausdruck",
  "exports.pdf.untitled": "Ohne Titel",
  "exports.pdf.brand": "SETBUILDER · Ausdruck",
  "exports.pdf.toolbarHint": "Ausdruck für die Kabine. Im Druckdialog „Als PDF speichern“ wählen.",
  "exports.pdf.print": "Drucken / PDF",
  "exports.pdf.close": "Schließen",
  "exports.pdf.backupNote": "Ersatz-Notiz: {text}",
  "exports.pdf.durationOpen": "Dauer einzelner Tracks offen: Startzeiten ab dort ungenau.",
  "exports.pdf.alternatives": "Alternativen",
  "exports.pdf.alternativesWhere":
    "Auf dem Stick: Playlist „{name}“, direkt neben dem Set.",
  "exports.pdf.colStart": "Start",
  "exports.pdf.colTrack": "Track",
  "exports.pdf.colKey": "Key",
  "exports.pdf.colBpm": "BPM",
  "exports.pdf.colEnergy": "Energie",
  "exports.pdf.colFromPrevious": "Von davor",
  "exports.pdf.briefOverBrief": " · über dem Brief",
  "exports.pdf.briefTrackCounts": "{performance} Performance · {alternatives} Alternativen",
  "exports.pdf.popupBlocked": "Popup blockiert — bitte Popups für SETBUILDER erlauben und erneut exportieren.",

  // Text export
  "exports.text.target": "Ziel: {target} min · Ist: {actual}",

  // rekordbox booth export
  "exports.booth.pathMissing": "Pfad fehlt — in rekordbox der Datei zuordnen",
  "exports.booth.alternativesPlaylist": "{title} Alternativen",
  "exports.xml.badLocation": "Ungültige Location-URI: {location}",
  "exports.xml.missingLocation": "Track {track} hat keine Datei-Location. Jedem Titel einen lokalen Dateipfad geben und XML für rekordbox erneut wählen.",
  "exports.xml.httpLocation": "Track {track} hat eine Stream-URL statt eines Dateipfads. Die lokale Datei zuordnen und XML für rekordbox erneut wählen.",
  "exports.xml.emptySet": "Das Set ist leer. Titel ins Set legen und XML für rekordbox erneut wählen.",
  "exports.xml.controlChar": "Track {track} enthält ein ungültiges Steuerzeichen. Den Namen bereinigen und XML für rekordbox erneut wählen.",
  "exports.xml.invalid": "Ungültiges rekordbox-XML. Die Collection in rekordbox erneut als XML exportieren und laden.",
  "exports.xml.collectionEntries": "COLLECTION Entries={entries} passt nicht zu {count} TRACK-Knoten. Die Collection in rekordbox erneut als XML exportieren und laden.",
  "exports.xml.playlistEntries": "Playlist „{playlist}“: Entries={entries} passt nicht zu {count} TRACK-Referenzen. Die Collection in rekordbox erneut als XML exportieren und laden.",
  "exports.xml.unresolvedKey": "Playlist „{playlist}“: Key {key} zeigt auf keinen Track. Die Collection in rekordbox erneut als XML exportieren und laden.",
  "exports.xml.badKeyType": "Playlist „{playlist}“ hat KeyType {keyType}. Erlaubt sind 0 (TrackID) und 1 (Location).",
  "exports.xml.duplicateTrackId": "TrackID {id} kommt in der COLLECTION mehrfach vor. Die Collection in rekordbox erneut als XML exportieren und laden.",
  "exports.xml.selfCheck": "Die geschriebene XML stimmt nicht mit dem Set überein. XML für rekordbox erneut wählen.",

  // rekordbox collection / master.db / CSV import
  "exports.rekordbox.invalidXml": "Ungültiges XML — rekordbox Export Collection (.xml) erwartet.",
  "exports.rekordbox.noKeyTracks": "Keine Tracks mit Key/BPM im XML gefunden. In rekordbox: Analysis → Key analysieren, dann Collection als XML exportieren.",
  "exports.rekordbox.dbEncrypted": "rekordbox master.db ist verschlüsselt (SQLCipher ab v6). Bitte in rekordbox: File → Export Collection in XML… und die .xml hier laden.",
  "exports.rekordbox.noContentTable": "Keine Content-Tabelle gefunden ({tables}). Nutze XML-Export.",
  "exports.rekordbox.noContentTableEmpty": "Keine Content-Tabelle gefunden (leer). Nutze XML-Export.",
  "exports.rekordbox.noTitleColumn": "Title-Spalte in der DB nicht gefunden — bitte XML exportieren.",
  "exports.rekordbox.dbNoRows": "DB gelesen, aber keine Key/BPM-Zeilen. In rekordbox Keys analysieren oder XML exportieren.",
  "exports.rekordbox.dbWarning": "Unverschlüsselte DB gelesen. Für rekordbox 6+ ist XML-Export zuverlässiger (Artist + Key).",
  "exports.rekordbox.csvNoColumns": "CSV ohne erkennbare Artist/Title/Key/BPM-Spalten.",
  "exports.rekordbox.unsupportedFile": "Bitte rekordbox Collection-XML (.xml), CSV oder master.db hochladen.",

  // rekordbox stick
  "exports.stick.noPlaylists": "Die XML enthält keine Playlists. Für Keys ohne Set-Reihenfolge die Collection laden.",
  "exports.stick.notFound": "Kein Rekordbox-Stick erkannt. Den Stick-Ordner wählen oder PIONEER/rekordbox/export.pdb.",
  "exports.stick.denied":
    "Kein Lesezugriff auf diesen Ordner. Im Dialog erlauben oder die Datei export.pdb wählen.",
  "exports.stick.readBusy":
    "Der Stick ist kurz belegt. Noch einmal versuchen — zum Lesen und Messen muss rekordbox nicht zu sein.",
  "exports.stick.invalidXml": "Ungültiges XML.",
  "exports.stick.whyLibrary": "Aus der Stick-Bibliothek ins Set gelegt",
  "exports.stick.whyHistory": "Gespielte Reihenfolge aus der Rekordbox-History",
  "exports.stick.whyPlaylist": "Reihenfolge der Rekordbox-Playlist",

  // export.pdb
  "exports.pdb.tooSmall": "Die Datei ist zu klein für eine rekordbox export.pdb.",
  "exports.pdb.notPdb": "Das ist keine rekordbox export.pdb. Auf dem Stick liegt sie unter PIONEER/rekordbox/export.pdb.",
  "exports.pdb.empty": "export.pdb gelesen, aber ohne Tracks oder Playlists.",
  "exports.pdbWrite.unsupported":
    "Diese Stick-Datenbank lässt sich gerade nicht sicher beschreiben — nichts wurde verändert{detail}.",
  "exports.pdbWrite.noRoom": "In der Stick-Datenbank ist kein Platz mehr für eine weitere Playlist. Es wurde nichts verändert.",
  "exports.pdbWrite.unknownTracks": "Ein Titel des Sets liegt nicht in dieser Stick-Datenbank.",
  "exports.pdbWrite.verifyFailed": "Die Prüfung der neuen Stick-Datenbank ist fehlgeschlagen ({detail}).",
  "exports.stickWrite.notFound": "Auf diesem Laufwerk wurde keine PIONEER/rekordbox/export.pdb gefunden. Den ganzen Stick wählen.",
  "exports.stickWrite.noneOnStick": "Keiner der Titel liegt auf diesem Stick. Es wurde nichts verändert.",
  "exports.stickWrite.alreadyThere": "Das Set liegt schon auf diesem Stick. Es wurde nichts verändert.",
  "exports.stickWrite.backupFailed": "Die Sicherung konnte nicht geschrieben werden. Es wurde nichts verändert.",
  "exports.stickWrite.snapshotFailed":
    "Der spielbare Stand konnte nicht gesichert werden. Es wurde nichts verändert.",
  "exports.stickWrite.snapshotRestoreFailed":
    "Der Stick konnte nicht auf diesen Stand zurückgelegt werden. Der vorherige Inhalt liegt wieder auf dem Stick.",
  "exports.stickWrite.noPlayableSnapshot":
    "Auf diesem Stick liegt kein vollständiger Stand, der auf einem Player läuft.",
  "exports.stickWrite.readBack": "Die geschriebene Datei weicht von der geplanten ab.",
  "exports.stickWrite.rolledBack":
    "Die Stick-Datenbank hat die Prüfung nach dem Schreiben nicht bestanden. Der vorherige Stand ist wiederhergestellt. ({detail})",
  "exports.stickWrite.restoreFailed":
    "Die Stick-Datenbank konnte nicht zurückgesetzt werden. Tippe „Sicherung zurück“ (SETBUILDER-Backup), oder exportiere den Stick in rekordbox neu.",
  "exports.stickWrite.noBackup": "Auf diesem Stick gibt es noch keine SETBUILDER-Sicherung.",
  "exports.stickWrite.removeDenied": "Dieser Stick darf die Player-Library nicht beiseitelegen. Chrome, Edge oder die Desktop-App verwenden.",
  "exports.stickWrite.asideFailed": "exportLibrary.db konnte nicht beiseitegelegt werden. Die Sicherung liegt in SETBUILDER-Backup.",
  "exports.stickWrite.noAside": "Auf diesem Stick liegt keine beiseitegelegte Player-Library.",
  "exports.stickWrite.libraryBusy":
    "rekordbox hält die Player-Library noch offen. In rekordbox den Stick auswerfen oder rekordbox schließen, dann erneut vorbereiten.",
  "exports.stickWrite.prepareTimeout":
    "Vorbereiten hat zu lange gedauert. Stick stecken lassen. In rekordbox auswerfen oder rekordbox schließen, dann erneut versuchen.",
  "exports.stickWrite.playlistMissing":
    "Dieser Eintrag steht nicht in der Stick-Datenbank. Es wurde nichts verändert.",
  "exports.stickWrite.playlistAmbiguous":
    "Dieser Eintrag ist in der Stick-Datenbank nicht eindeutig. Es wurde nichts verändert.",
  "exports.stickWrite.libraryUnwritable":
    "Die Player-Bibliothek auf dem Stick lässt sich nicht mit derselben Playlist schreiben. Es wurde nichts verändert.",
  "exports.stickWrite.treeDamaged":
    "Die Playlist-Struktur auf diesem Stick ist beschädigt. Es wurde nichts verändert. Tippe „Auf letzten spielbaren Stand“.",
  "exports.stickSync.fileMissing":
    "Die Datei {path} wurde lokal nicht gefunden. Es wurde nichts in die Stick-Datenbank geschrieben.",
  "exports.stickSync.noSpace":
    "Auf dem Stick ist nicht genug freier Speicher für die fehlenden Dateien. Es wurde nichts verändert.",
} as const;

const en: Record<keyof typeof de, string> = {
  "exports.locale": "en-GB",

  "exports.pdf.title": "{title} — Printout",
  "exports.pdf.untitled": "Untitled",
  "exports.pdf.brand": "SETBUILDER · Printout",
  "exports.pdf.toolbarHint": "Printout for the booth. Choose “Save as PDF” in the print dialog.",
  "exports.pdf.print": "Print / PDF",
  "exports.pdf.close": "Close",
  "exports.pdf.backupNote": "Backup note: {text}",
  "exports.pdf.durationOpen": "Some track lengths unknown: start times after them are approximate.",
  "exports.pdf.alternatives": "Alternatives",
  "exports.pdf.alternativesWhere":
    "On the stick: playlist “{name}”, next to the set.",
  "exports.pdf.colStart": "Start",
  "exports.pdf.colTrack": "Track",
  "exports.pdf.colKey": "Key",
  "exports.pdf.colBpm": "BPM",
  "exports.pdf.colEnergy": "Energy",
  "exports.pdf.colFromPrevious": "From previous",
  "exports.pdf.briefOverBrief": " · over the brief",
  "exports.pdf.briefTrackCounts": "{performance} Performance · {alternatives} Alternatives",
  "exports.pdf.popupBlocked": "Popup blocked — please allow popups for SETBUILDER and export again.",

  "exports.text.target": "Target: {target} min · Actual: {actual}",

  "exports.booth.pathMissing": "Path missing — relink the file in rekordbox",
  "exports.booth.alternativesPlaylist": "{title} Alternatives",
  "exports.xml.badLocation": "Invalid Location URI: {location}",
  "exports.xml.missingLocation": "Track {track} has no file Location. Give every title a local file path and choose XML for rekordbox again.",
  "exports.xml.httpLocation": "Track {track} has a stream URL instead of a file path. Relink the local file and choose XML for rekordbox again.",
  "exports.xml.emptySet": "The set is empty. Add titles to the set and choose XML for rekordbox again.",
  "exports.xml.controlChar": "Track {track} contains an invalid control character. Clean the name and choose XML for rekordbox again.",
  "exports.xml.invalid": "Invalid rekordbox XML. Export the collection as XML in rekordbox again and load it.",
  "exports.xml.collectionEntries": "COLLECTION Entries={entries} does not match {count} TRACK nodes. Export the collection as XML in rekordbox again and load it.",
  "exports.xml.playlistEntries": "Playlist “{playlist}”: Entries={entries} does not match {count} TRACK references. Export the collection as XML in rekordbox again and load it.",
  "exports.xml.unresolvedKey": "Playlist “{playlist}”: Key {key} does not match any track. Export the collection as XML in rekordbox again and load it.",
  "exports.xml.badKeyType": "Playlist “{playlist}” has KeyType {keyType}. Allowed values are 0 (TrackID) and 1 (Location).",
  "exports.xml.duplicateTrackId": "TrackID {id} appears more than once in COLLECTION. Export the collection as XML in rekordbox again and load it.",
  "exports.xml.selfCheck": "The written XML does not match the set. Choose XML for rekordbox again.",

  "exports.rekordbox.invalidXml": "Invalid XML — a rekordbox Export Collection (.xml) is expected.",
  "exports.rekordbox.noKeyTracks": "No tracks with key/BPM found in the XML. In rekordbox: Analysis → analyze keys, then export the collection as XML.",
  "exports.rekordbox.dbEncrypted": "rekordbox master.db is encrypted (SQLCipher since v6). In rekordbox, use File → Export Collection in XML… and load the .xml here.",
  "exports.rekordbox.noContentTable": "No content table found ({tables}). Use the XML export.",
  "exports.rekordbox.noContentTableEmpty": "No content table found (empty). Use the XML export.",
  "exports.rekordbox.noTitleColumn": "Title column not found in the DB — please export XML.",
  "exports.rekordbox.dbNoRows": "DB read, but no key/BPM rows. Analyze keys in rekordbox or export XML.",
  "exports.rekordbox.dbWarning": "Unencrypted DB read. For rekordbox 6+ the XML export is more reliable (artist + key).",
  "exports.rekordbox.csvNoColumns": "CSV without recognizable artist/title/key/BPM columns.",
  "exports.rekordbox.unsupportedFile": "Please upload a rekordbox collection XML (.xml), a CSV or a master.db.",

  "exports.stick.noPlaylists": "The XML contains no playlists. To get keys without a set order, load the collection.",
  "exports.stick.notFound": "No rekordbox stick found. Choose the stick folder or PIONEER/rekordbox/export.pdb.",
  "exports.stick.denied":
    "No read access to this folder. Allow it in the dialog, or choose the export.pdb file.",
  "exports.stick.readBusy":
    "The stick is briefly busy. Try again — you do not need to quit rekordbox to read or measure.",
  "exports.stick.invalidXml": "Invalid XML.",
  "exports.stick.whyLibrary": "Added to the set from the stick library",
  "exports.stick.whyHistory": "Played order from the rekordbox history",
  "exports.stick.whyPlaylist": "Order of the rekordbox playlist",

  "exports.pdb.tooSmall": "The file is too small to be a rekordbox export.pdb.",
  "exports.pdb.notPdb": "This is not a rekordbox export.pdb. On the stick it is located at PIONEER/rekordbox/export.pdb.",
  "exports.pdb.empty": "export.pdb was read, but it has no tracks or playlists.",
  "exports.pdbWrite.unsupported":
    "This stick database can't be written safely right now — nothing was changed{detail}.",
  "exports.pdbWrite.noRoom": "The stick database has no room left for another playlist. Nothing was changed.",
  "exports.pdbWrite.unknownTracks": "A track of the set is not in this stick database.",
  "exports.pdbWrite.verifyFailed": "Checking the new stick database failed ({detail}).",
  "exports.stickWrite.notFound": "No PIONEER/rekordbox/export.pdb found on this drive. Choose the whole stick.",
  "exports.stickWrite.noneOnStick": "None of the tracks are on this stick. Nothing was changed.",
  "exports.stickWrite.alreadyThere": "The set is already on this stick. Nothing was changed.",
  "exports.stickWrite.backupFailed": "The backup could not be written. Nothing was changed.",
  "exports.stickWrite.snapshotFailed":
    "The playable snapshot could not be saved. Nothing was changed.",
  "exports.stickWrite.snapshotRestoreFailed":
    "The stick could not be put back to that snapshot. The previous contents are on the stick again.",
  "exports.stickWrite.noPlayableSnapshot":
    "This stick has no complete snapshot that plays on a player.",
  "exports.stickWrite.readBack": "The written file differs from the planned one.",
  "exports.stickWrite.rolledBack":
    "The stick database failed the check after writing. The previous state has been restored. ({detail})",
  "exports.stickWrite.restoreFailed":
    "The stick database could not be reset. Tap “Restore backup” (SETBUILDER-Backup), or re-export the stick in rekordbox.",
  "exports.stickWrite.noBackup": "There is no SETBUILDER backup on this stick yet.",
  "exports.stickWrite.removeDenied": "This stick cannot set the player library aside. Use Chrome, Edge or the desktop app.",
  "exports.stickWrite.asideFailed": "exportLibrary.db could not be set aside. The backup is in SETBUILDER-Backup.",
  "exports.stickWrite.noAside": "There is no set-aside player library on this stick.",
  "exports.stickWrite.libraryBusy":
    "rekordbox still has the player library open. Eject the stick in rekordbox or quit rekordbox, then prepare again.",
  "exports.stickWrite.prepareTimeout":
    "Preparing took too long. Leave the stick in. Eject it in rekordbox or quit rekordbox, then try again.",
  "exports.stickWrite.playlistMissing":
    "This entry is not in the stick database. Nothing was changed.",
  "exports.stickWrite.playlistAmbiguous":
    "This entry is not unique in the stick database. Nothing was changed.",
  "exports.stickWrite.libraryUnwritable":
    "The player library on this stick cannot take the same playlist. Nothing was changed.",
  "exports.stickWrite.treeDamaged":
    "The playlist structure on this stick is damaged. Nothing was changed. Tap “Back to the last playable snapshot”.",
  "exports.stickSync.fileMissing":
    "The file {path} was not found locally. Nothing was written to the stick database.",
  "exports.stickSync.noSpace":
    "The stick does not have enough free space for the missing files. Nothing was changed.",
};

export const exports_ = { de, en };
