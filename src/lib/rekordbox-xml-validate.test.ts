import assert from "node:assert/strict";
import test from "node:test";
import { buildRekordboxXml } from "./export-booth.ts";
import { parseRekordboxCollectionXml } from "./rekordbox-xml.ts";
import { decodeXmlLocation, encodeXmlLocation } from "./rekordbox-xml-location.ts";
import {
  assertExportable,
  buildRekordboxXmlChecked,
  validateRekordboxXml,
} from "./rekordbox-xml-validate.ts";
import type { SetDraft, SetTrack } from "./set.ts";

function track(partial: Partial<SetTrack> & Pick<SetTrack, "id" | "name">): SetTrack {
  return {
    artists: ["Ada"],
    album: "",
    durationMs: 180_000,
    uri: "",
    externalUrl: "",
    imageUrl: null,
    phase: "lift",
    role: "groove",
    transition: "unset",
    bpm: "128",
    keyCamelot: "8A",
    note: "",
    comment: "",
    safetyAlt: "",
    filePath: `/${partial.name}.mp3`,
    ...partial,
  };
}

function draft(tracks: SetTrack[], title = "Freitag"): SetDraft {
  return {
    title,
    vibe: "",
    venue: "",
    slot: "",
    slotKind: "peaktime",
    audience: "",
    gear: "",
    durationMinutes: 60,
    tracks,
  };
}

test("location codec roundtrips hash, plus, umlaut, parentheses and Windows paths", () => {
  const paths = [
    "/Users/dj/Music/Track #2.mp3",
    "/Users/dj/Music/A+B Mix.mp3",
    "/Users/dj/Music/Über Nacht.mp3",
    "/Users/dj/Music/Catacombs (VIP Bootleg).mp3",
    "/Users/dj/Music/Rock & Roll.mp3",
    "C:\\Users\\dj\\Music\\Night Drive.mp3",
  ];
  for (const path of paths) {
    const encoded = encodeXmlLocation(path);
    assert.match(encoded, /^file:\/\/localhost\//);
    assert.equal(encoded.includes("#"), false);
    assert.equal(decodeXmlLocation(encoded), path.replaceAll("\\", "/"));
  }
  assert.equal(
    encodeXmlLocation("C:\\Users\\dj\\Music\\Night Drive.mp3"),
    "file://localhost/C:/Users/dj/Music/Night%20Drive.mp3",
  );
});

test("writer to parser roundtrip keeps order, ids and special paths", () => {
  const set = draft([
    track({ id: "a", name: "Über Nacht", filePath: "/Users/dj/Music/Über Nacht.mp3" }),
    track({ id: "b", name: "Track #2", filePath: "/Users/dj/Music/Track #2.mp3" }),
    track({ id: "c", name: "A+B", filePath: "/Users/dj/Music/A+B Mix.mp3" }),
    track({ id: "d", name: "Win", filePath: "C:\\Users\\dj\\Music\\Night Drive.mp3" }),
    track({ id: "e", name: "Same", filePath: "/dup.mp3" }),
    track({ id: "f", name: "Same", filePath: "/dup.mp3" }),
  ]);
  const xml = buildRekordboxXmlChecked(set);
  const parsed = parseRekordboxCollectionXml(xml);
  assert.deepEqual(
    parsed.library.map((row) => row.title),
    ["Über Nacht", "Track #2", "A+B", "Win", "Same", "Same"],
  );
  assert.equal(parsed.library[1]?.filePath, "/Users/dj/Music/Track #2.mp3");
  assert.equal(parsed.library[3]?.filePath, "C:/Users/dj/Music/Night Drive.mp3");
  assert.deepEqual(
    parsed.sets[0]?.tracks.map((row) => row.id),
    ["1", "2", "3", "4", "5", "6"],
  );
});

test("empty sets and tracks without a local path cannot be exported", () => {
  assert.throws(() => assertExportable(draft([])), /leer/);
  assert.throws(
    () => assertExportable(draft([track({ id: "a", name: "No Path", filePath: "" })])),
    /Datei-Location/,
  );
  assert.throws(
    () =>
      assertExportable(
        draft([
          track({
            id: "a",
            name: "Stream",
            filePath: "",
            externalUrl: "https://open.spotify.com/track/1",
          }),
        ]),
      ),
    /Stream-URL/,
  );
  assert.throws(
    () => buildRekordboxXml(draft([track({ id: "a", name: "Bad\u0001Name", filePath: "/a.mp3" })])),
    /Steuerzeichen/,
  );
});

test("validator rejects broken counters, locations and keys", () => {
  const good = buildRekordboxXmlChecked(
    draft([track({ id: "a", name: "Night Drive", filePath: "/Night Drive.mp3" })]),
  );
  validateRekordboxXml(good);
  assert.throws(
    () => validateRekordboxXml(good.replace('Entries="1"', 'Entries="99"')),
    /Entries=99/,
  );
  assert.throws(
    () =>
      validateRekordboxXml(
        good.replace("file://localhost/Night%20Drive.mp3", "/Night Drive.mp3"),
      ),
    /Location-URI/,
  );
  assert.throws(
    () => validateRekordboxXml(good.replace('<TRACK Key="1" />', '<TRACK Key="9" />')),
    /Key 9/,
  );
});

test("fuzz: random names and paths survive a checked export", () => {
  const alphabet = "abcXYZ019 +-#()&Über'";
  let seed = 188;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed;
  };
  for (let n = 0; n < 40; n++) {
    const len = 1 + (next() % 12);
    let name = "";
    for (let i = 0; i < len; i++) name += alphabet[next() % alphabet.length];
    const path = `/Music/${name.replaceAll("/", "-") || "x"}.mp3`;
    const xml = buildRekordboxXmlChecked(draft([track({ id: "a", name, filePath: path })]));
    const parsed = parseRekordboxCollectionXml(xml);
    assert.equal(parsed.library[0]?.title, name);
    assert.equal(parsed.library[0]?.filePath, path);
  }
});

test("a large set keeps collection and playlist counts aligned", () => {
  const tracks = Array.from({ length: 250 }, (_, index) =>
    track({ id: `t${index}`, name: `Track ${index + 1}`, filePath: `/Music/t${index}.mp3` }),
  );
  const xml = buildRekordboxXmlChecked(draft(tracks, "Long"));
  const parsed = parseRekordboxCollectionXml(xml);
  assert.equal(parsed.library.length, 250);
  assert.equal(parsed.sets[0]?.tracks.length, 250);
  assert.match(xml, /COLLECTION Entries="250"/);
  assert.match(xml, /Entries="250"/);
});
