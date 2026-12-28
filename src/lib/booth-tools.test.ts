import assert from "node:assert/strict";
import test from "node:test";
import { buildM3u, buildRekordboxXml } from "./export-booth.ts";
import { tEn } from "./i18n/core.ts";
import { pickStreamingMatch } from "./match-link.ts";
import {
  autoInsertAfter,
  bestFollowId,
  rankFitsAfter,
  rankReplacements,
  replacementOrigin,
  swapIntoSlot,
} from "./replace-track.ts";
import { artistLine, type SetDraft, type SetTrack } from "./set.ts";
import { matchStickFile } from "./stick-audio.ts";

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
    ...partial,
  };
}

const draft: SetDraft = {
  title: "Freitag",
  vibe: "",
  venue: "",
  slot: "",
  slotKind: "peaktime",
  audience: "",
  gear: "",
  durationMinutes: 60,
  tracks: [
    track({ id: "a", name: "Night Drive", filePath: "/Contents/Night Drive.mp3", keyCamelot: "8A" }),
    track({
      id: "b",
      name: "Plan B",
      role: "safety",
      keyCamelot: "8A",
      bpm: "126",
      filePath: "/Contents/Plan B.mp3",
    }),
  ],
};

test("rekordbox XML keeps performance order and a second alternatives playlist", () => {
  const xml = buildRekordboxXml(draft);
  assert.match(xml, /Name="Freitag"/);
  assert.match(xml, /Name="Night Drive"/);
  assert.match(xml, /Tonality="8A"/);
  assert.match(xml, /file:\/\/localhost\/Contents\/Night%20Drive\.mp3/);
  assert.match(xml, /Freitag Alternativen/);
  const main = xml.indexOf("Night Drive");
  const alt = xml.indexOf("Plan B");
  assert.ok(main > 0 && alt > main);
});

test("rekordbox XML reads a comma BPM and never writes NaN or a machine note as path", () => {
  const xml = buildRekordboxXml({
    ...draft,
    tracks: [
      track({ id: "a", name: "Komma", bpm: "122,5", filePath: "/Komma.mp3" }),
      track({ id: "b", name: "Leer", bpm: "", filePath: "/Leer.mp3" }),
      track({ id: "c", name: "Text", bpm: "fast", filePath: "/Text.mp3" }),
      track({
        id: "d",
        name: "Alt",
        source: "rekordbox",
        note: "open/groove · Übergang: long-blend · Nachbar-Key (±1)",
        filePath: "/Alt.mp3",
      }),
    ],
  });
  assert.match(xml, /AverageBpm="122\.50"/);
  assert.equal(xml.includes("NaN"), false);
  assert.equal(xml.includes("Location=\"file://localhost/open"), false);
});

test("rekordbox XML refuses a track whose only path is a generated note", () => {
  assert.throws(
    () =>
      buildRekordboxXml({
        ...draft,
        tracks: [
          track({
            id: "d",
            name: "Alt",
            source: "rekordbox",
            note: "open/groove · Übergang: long-blend · Nachbar-Key (±1)",
          }),
        ],
      }),
    /Datei-Location/,
  );
});

test("m3u lists only the performance order", () => {
  const m3u = buildM3u(draft);
  assert.match(m3u, /#EXTM3U/);
  assert.match(m3u, /Ada - Night Drive/);
  assert.match(m3u, /SETBUILDER - Freitag Alternativen/);
  assert.equal(m3u.includes("Plan B"), false);
  const english = buildM3u(draft, tEn);
  assert.match(english, /SETBUILDER - Freitag Alternatives/);
  assert.doesNotMatch(english, /Alternativen/);
});

test("the Unknown placeholder of hand-made entries reads in the UI language", () => {
  assert.equal(artistLine(["Unknown"]), "unbekannt");
  assert.equal(artistLine(["Unknown"], tEn), "unknown");
  assert.equal(artistLine([]), "unbekannt");
  assert.equal(artistLine(["Ada", "Unknown", ""]), "Ada");
  assert.equal(rankReplacements(
    [
      track({ id: "slot", name: "Slot" }),
      track({ id: "alt", name: "Alt", role: "safety", artists: ["Unknown"] }),
    ],
    "slot",
  )[0]?.artist, "unbekannt");
});

test("replacement ranking prefers the closer key and bpm", () => {
  const tracks = [
    track({ id: "prev", name: "Prev", keyCamelot: "8A", bpm: "120" }),
    track({ id: "slot", name: "Slot", keyCamelot: "8A", bpm: "128" }),
    track({ id: "next", name: "Next", keyCamelot: "9A", bpm: "130" }),
    track({ id: "close", name: "Close", role: "safety", keyCamelot: "8A", bpm: "129" }),
    track({ id: "far", name: "Far", role: "safety", keyCamelot: "1B", bpm: "100" }),
  ];
  const ranked = rankReplacements(tracks, "slot");
  assert.equal(ranked[0]?.id, "close");
  const swapped = swapIntoSlot(tracks, "slot", "close");
  assert.equal(swapped[1]?.id, "close");
  assert.equal(swapped[1]?.role, "groove");
  assert.equal(swapped.find((item) => item.id === "slot")?.role, "safety");
});

test("auto insert follows the best in-phase neighbor and leaves everyone else", () => {
  const tracks = [
    track({ id: "open", name: "Open", phase: "open", keyCamelot: "8A", bpm: "120", energyLevel: 4 }),
    track({ id: "good", name: "Good", phase: "lift", keyCamelot: "8A", bpm: "122", energyLevel: 6 }),
    track({ id: "far", name: "Far", phase: "lift", keyCamelot: "1B", bpm: "150", energyLevel: 6 }),
    track({ id: "pin", name: "Pin", phase: "lift", keyCamelot: "8A", bpm: "140", energyLevel: 6 }),
  ];
  assert.equal(
    bestFollowId(tracks, {
      name: "Next",
      artists: ["Bea"],
      keyCamelot: "9A",
      bpm: "124",
      energyLevel: 6,
      phase: "lift",
    }),
    "good",
  );
  assert.equal(
    bestFollowId(tracks, {
      name: "Nowhere",
      artists: ["Bea"],
      keyCamelot: "3A",
      bpm: "90",
      energyLevel: 2,
      phase: "peak",
    }),
    null,
  );
  assert.deepEqual(
    autoInsertAfter(tracks, {
      name: "Next",
      artists: ["Bea"],
      keyCamelot: "9A",
      bpm: "124",
      energyLevel: 6,
      phase: "open",
    }),
    { afterId: "good", phase: "lift" },
  );
  assert.equal(
    autoInsertAfter(tracks, {
      name: "Nowhere",
      artists: ["Bea"],
      keyCamelot: "3A",
      bpm: "90",
      energyLevel: 2,
      phase: "peak",
    }),
    null,
  );
  assert.deepEqual(tracks.map((item) => item.id), ["open", "good", "far", "pin"]);
});

test("fits-after uses the same key and bpm window as Passt zu", () => {
  const ranked = rankFitsAfter(
    [
      { artist: "Ada", title: "Close", key: "9A", bpm: "124", energy: 6 },
      { artist: "Ada", title: "Far", key: "1B", bpm: "140", energy: 6 },
      { artist: "Ada", title: "Jump", key: "8A", bpm: "122", energy: 10 },
    ],
    { name: "Now", artists: ["Bea"], keyCamelot: "8A", bpm: "122", energyLevel: 6 },
    (raw) => raw,
  );
  assert.deepEqual(
    ranked.map((item) => item.row.title),
    ["Close"],
  );
});

test("replacement origin prefers history, then playlist path, then the file folder", () => {
  assert.deepEqual(
    replacementOrigin({ playlists: ["HISTORY 001", "History / HISTORY 001"] }),
    { kind: "history", name: "HISTORY 001" },
  );
  assert.deepEqual(
    replacementOrigin({ playlists: ["Freitag", "Sets / Freitag"] }),
    { kind: "playlist", name: "Sets / Freitag" },
  );
  assert.deepEqual(
    replacementOrigin({ stick: { filePath: "Contents/House/Night Drive.mp3" } }),
    { kind: "folder", name: "Contents / House" },
  );
});

test("streaming match requires the title and prefers the artist", () => {
  const picked = pickStreamingMatch(
    { name: "Night Drive", artists: ["Ada"] },
    [
      { name: "Other Song", artists: ["Ada"], externalUrl: "https://open.spotify.com/track/no", imageUrl: null },
      { name: "Night Drive", artists: ["Someone"], externalUrl: "https://open.spotify.com/track/weak", imageUrl: null },
      { name: "Night Drive (Edit)", artists: ["Ada"], externalUrl: "https://open.spotify.com/track/yes", imageUrl: null },
    ],
  );
  assert.equal(picked?.externalUrl, "https://open.spotify.com/track/yes");
});

test("stick file match accepts the folder prefix the browser adds", () => {
  const files = [
    { name: "Night Drive.mp3", path: "USB/Contents/Night Drive.mp3" },
    { name: "export.pdb", path: "USB/PIONEER/rekordbox/export.pdb" },
  ];
  const hit = matchStickFile(files, "/Contents/Night Drive.mp3", "Night Drive.mp3");
  assert.equal(hit?.name, "Night Drive.mp3");
});

test("stick file match accepts a title without the audio extension", () => {
  const files = [{ name: "Night Drive.mp3", path: "USB/Contents/Night Drive.mp3" }];
  const hit = matchStickFile(files, "", "Night Drive");
  assert.equal(hit?.name, "Night Drive.mp3");
});
