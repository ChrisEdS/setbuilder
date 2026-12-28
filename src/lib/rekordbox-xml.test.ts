import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { decodeXmlLocation, parseRekordboxCollectionXml } from "./rekordbox-xml.ts";

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<DJ_PLAYLISTS Version="1.0.0">
  <COLLECTION Entries="2">
    <TRACK TrackID="12" Name="Night Drive" Artist="Ada" Album="Floor" Genre="Techno"
      TotalTime="200" AverageBpm="128.00" Tonality="8A" Comments="7A - Energy 6"
      Location="file://localhost/Users/dj/Music/Night%20Drive.mp3"
      ImagePath="file://localhost/Users/dj/Library/Pioneer/rekordbox/share/PIONEER/Artwork/00001/a1.jpg"
      Rating="153" Colour="0xFF007F">
      <TEMPO Inizio="0.000" Bpm="128.00" Metro="4/4" Battito="1"/>
    </TRACK>
    <TRACK TrackID="13" Name="Morning Light" Artist="Ada" Album="Floor"
      TotalTime="180" Location="file://localhost/Users/dj/Music/Morning%20Light.mp3"/>
  </COLLECTION>
  <PLAYLISTS>
    <NODE Type="0" Name="ROOT" Count="1">
      <NODE Type="0" Name="Sets" Count="1">
        <NODE Name="Friday" Type="1" KeyType="0" Entries="2">
          <TRACK Key="12"/>
          <TRACK Key="13"/>
        </NODE>
      </NODE>
    </NODE>
  </PLAYLISTS>
</DJ_PLAYLISTS>`;

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "testing");

test("collection XML yields every track and the playlist tree", () => {
  const parsed = parseRekordboxCollectionXml(SAMPLE);
  assert.equal(parsed.library.length, 2);
  const night = parsed.library.find((track) => track.id === "12");
  assert.ok(night);
  assert.equal(night.title, "Night Drive");
  assert.equal(night.artist, "Ada");
  assert.equal(night.keyCamelot, "8A");
  assert.equal(night.bpm, "128");
  assert.equal(night.durationMs, 200_000);
  assert.equal(night.energyLevel, 6);
  assert.equal(night.filePath, "/Users/dj/Music/Night Drive.mp3");
  assert.equal(
    night.artworkPath,
    "/Users/dj/Library/Pioneer/rekordbox/share/PIONEER/Artwork/00001/a1.jpg",
  );
  assert.equal(night.rating, 3);
  assert.equal(night.color, 1);
  assert.equal(night.genre, "Techno");
  assert.equal(parsed.library.find((track) => track.id === "13")?.filePath, "/Users/dj/Music/Morning Light.mp3");

  assert.equal(parsed.sets.length, 1);
  assert.equal(parsed.sets[0]?.name, "Friday");
  assert.equal(parsed.sets[0]?.path, "Sets / Friday");
  assert.deepEqual(
    parsed.sets[0]?.tracks.map((track) => track.id),
    ["12", "13"],
  );
});

test("decodeXmlLocation turns rekordbox file URLs into local paths", () => {
  assert.equal(
    decodeXmlLocation("file://localhost/Users/dj/Music/Night%20Drive.mp3"),
    "/Users/dj/Music/Night Drive.mp3",
  );
  assert.equal(decodeXmlLocation(""), "");
  assert.equal(
    decodeXmlLocation("file://localhost/Users/dj/Music/Track%20%232.mp3"),
    "/Users/dj/Music/Track #2.mp3",
  );
  assert.equal(
    decodeXmlLocation("file://localhost/Users/dj/Music/Track%20#2.mp3"),
    "/Users/dj/Music/Track #2.mp3",
  );
});

test("rejects XML that is not a rekordbox collection", () => {
  assert.throws(() => parseRekordboxCollectionXml("<html></html>"), /Ungültiges XML/);
});

test("KeyType 0 fixture keeps playlist order including umlaut and hash names", () => {
  const xml = readFileSync(join(fixtures, "rekordbox-xml-keytype0.xml"), "utf8");
  const parsed = parseRekordboxCollectionXml(xml);
  assert.deepEqual(
    parsed.sets[0]?.tracks.map((track) => track.title),
    ["Track #2", "Über Nacht"],
  );
  assert.equal(parsed.library[1]?.filePath, "/Users/dj/Music/Track #2.mp3");
});

test("KeyType 1 fixture resolves playlist tracks by Location", () => {
  const xml = readFileSync(join(fixtures, "rekordbox-xml-keytype1.xml"), "utf8");
  const parsed = parseRekordboxCollectionXml(xml);
  assert.deepEqual(
    parsed.sets[0]?.tracks.map((track) => track.id),
    ["13", "12"],
  );
});

test("COLLECTION Entries mismatch is rejected", () => {
  const xml = SAMPLE.replace('Entries="2"', 'Entries="99"');
  assert.throws(() => parseRekordboxCollectionXml(xml), /COLLECTION Entries=99/);
});

test("playlist Entries mismatch is rejected", () => {
  const xml = SAMPLE.replace('KeyType="0" Entries="2"', 'KeyType="0" Entries="99"');
  assert.throws(() => parseRekordboxCollectionXml(xml), /Entries=99/);
});

test("unresolved playlist Key is rejected", () => {
  const xml = SAMPLE.replace('<TRACK Key="13"/>', '<TRACK Key="999"/>');
  assert.throws(() => parseRekordboxCollectionXml(xml), /Key 999/);
});
