import assert from "node:assert/strict";
import test from "node:test";
import { beatsFromBpm, type AnlzPhrase, type PhraseName } from "./anlz-cues.ts";
import {
  applyCuePresenceToStickSets,
  hasKnownCues,
  playlistMagicCuesForTrack,
  playlistMagicPreset,
  preserveKnownCues,
  readPlaylistCueCoverage,
  scanPlaylistMagic,
  stickCueCoverage,
  stickCuesFullyKnown,
  stickTracksForMagic,
  tracksForPlaylistMagicWrite,
  uniqueStickCueTracks,
  unreadStickTracksForCues,
  writePlaylistMagic,
  type PlaylistMagicIo,
  type PlaylistMagicReady,
  type PlaylistMagicScan,
} from "./playlist-magic-cues.ts";
import type { RekordboxStickSet, StickTrack } from "./rekordbox-stick.ts";

function phrase(name: PhraseName, timeMs: number, endMs: number): AnlzPhrase {
  return { beat: 1, endBeat: 2, timeMs, endMs, name };
}

const beats = beatsFromBpm(120, 180_000);
const song = [
  phrase("intro", 0, 64_000),
  phrase("chorus", 64_000, 96_000),
  phrase("down", 96_000, 112_000),
  phrase("chorus2", 112_000, 144_000),
  phrase("outro", 144_000, 180_000),
];

function ready(overrides: Partial<PlaylistMagicReady> = {}): PlaylistMagicReady {
  return {
    pdbId: 1,
    filePath: "/Contents/A.mp3",
    beats,
    phrases: song,
    hasCues: false,
    ...overrides,
  };
}

test("Mix and Out presets stay on the two structure passes", () => {
  assert.equal(playlistMagicPreset("mix").id, "mix");
  assert.equal(playlistMagicPreset("mix").pass, "play");
  assert.equal(playlistMagicPreset("out").id, "out");
  assert.equal(playlistMagicPreset("out").pass, "skip");
});

test("Mix lands mix-in at intro end; Out mixes in later and keeps section exits", () => {
  const mix = playlistMagicCuesForTrack({ phrases: song, beats }, "mix", (key) => key);
  const out = playlistMagicCuesForTrack({ phrases: song, beats }, "out", (key) => key);
  assert.equal(mix[0]?.timeMs, 0);
  assert.equal(out[0]?.timeMs, 0);
  assert.ok(mix.some((cue) => cue.timeMs === 64_000 && cue.name === "crates.player.structure.entry"));
  assert.ok(out.some((cue) => cue.timeMs === 64_000));
  assert.ok(out.some((cue) => cue.name === "crates.player.structure.dropEnd"));
  assert.notDeepEqual(
    mix.map((cue) => cue.name),
    out.map((cue) => cue.name),
  );
  assert.equal(mix.at(-1)?.name, "crates.player.structure.outro");
  assert.equal(out.at(-1)?.name, "crates.player.structure.outro");
});

test("skip leaves tracks that already have A–H; replace includes them", () => {
  const scan: PlaylistMagicScan = {
    ready: [ready({ pdbId: 1, filePath: "/a", hasCues: true }), ready({ pdbId: 2, filePath: "/b", hasCues: false })],
    existingCount: 1,
    skipped: [{ filePath: "/c", reason: "no-phrases" }],
  };
  assert.deepEqual(
    tracksForPlaylistMagicWrite(scan, "skip").map((track) => track.pdbId),
    [2],
  );
  assert.deepEqual(
    tracksForPlaylistMagicWrite(scan, "replace").map((track) => track.pdbId),
    [1, 2],
  );
});

test("scan skips missing paths, grids, and phrases", async () => {
  const io: PlaylistMagicIo = {
    readBeats: async (_pdbId, path) => {
      if (path.endsWith("nobeats.mp3")) return [];
      return beats;
    },
    readPhrases: async (_pdbId, _beats, path) => {
      if (path.endsWith("nophrase.mp3")) return [];
      return song;
    },
    readCues: async (_pdbId, path) => {
      if (path.endsWith("cued.mp3")) return [{ slot: 0, timeMs: 0, name: "A" }];
      return [];
    },
    writeCues: async () => "written",
  };
  const scan = await scanPlaylistMagic(
    [
      { pdbId: 1, filePath: "" },
      { pdbId: 2, filePath: "/Contents/nobeats.mp3" },
      { pdbId: 3, filePath: "/Contents/nophrase.mp3" },
      { pdbId: 4, filePath: "/Contents/fresh.mp3" },
      { pdbId: 5, filePath: "/Contents/cued.mp3" },
    ],
    io,
  );
  assert.deepEqual(
    scan.skipped.map((item) => item.reason),
    ["no-path", "no-grid", "no-phrases"],
  );
  assert.equal(scan.ready.length, 2);
  assert.equal(scan.existingCount, 1);
  assert.equal(scan.ready.find((track) => track.filePath.endsWith("cued.mp3"))?.hasCues, true);
});

test("write only stores Mix/Out maps for the chosen tracks", async () => {
  const wrote: string[] = [];
  const io: PlaylistMagicIo = {
    readBeats: async () => beats,
    readPhrases: async () => song,
    readCues: async () => [],
    writeCues: async (_pdbId, cues, path) => {
      wrote.push(path);
      assert.ok(cues.length > 0);
      assert.equal(cues[0]?.timeMs, 0);
      return "written";
    },
  };
  const result = await writePlaylistMagic(
    [ready({ filePath: "/a" }), ready({ pdbId: 2, filePath: "/b" })],
    "mix",
    (key) => key,
    io,
  );
  assert.deepEqual(wrote, ["/a", "/b"]);
  assert.equal(result.written.length, 2);
  assert.equal(result.failed, 0);
});

test("stick playlist rows with empty paths are left out of the batch", () => {
  assert.deepEqual(
    stickTracksForMagic([
      { id: "12", filePath: "/Contents/A.mp3" },
      { id: "13", filePath: "  " },
      { id: "x", filePath: "/Contents/B.mp3" },
    ]),
    [
      { pdbId: 12, filePath: "/Contents/A.mp3" },
      { pdbId: 0, filePath: "/Contents/B.mp3" },
    ],
  );
});

function stickTrack(partial: Partial<StickTrack> & Pick<StickTrack, "id" | "filePath">): StickTrack {
  return {
    title: "Night",
    artist: "Ada",
    album: "",
    bpm: "124",
    keyRaw: "8A",
    keyCamelot: "8A",
    durationMs: 1,
    comment: "",
    ...partial,
  };
}

function stickSet(
  partial: Partial<RekordboxStickSet> & Pick<RekordboxStickSet, "id">,
): RekordboxStickSet {
  return {
    name: "Deep",
    path: "Playlists/Deep",
    kind: "playlist",
    missing: 0,
    tracks: [],
    ...partial,
  };
}

test("cue coverage counts only tracks that already have A–H", () => {
  assert.equal(hasKnownCues({}), false);
  assert.equal(hasKnownCues({ hasCues: false }), false);
  assert.equal(hasKnownCues({ hasCues: true }), true);
  assert.deepEqual(stickCueCoverage([]), { known: 0, total: 0 });
  assert.deepEqual(
    stickCueCoverage([{ hasCues: true }, { hasCues: false }, {}]),
    { known: 1, total: 3 },
  );
});

test("unread cue tracks skip paths already known on any playlist copy", () => {
  const sets = [
    stickSet({
      id: "playlist:1",
      tracks: [
        stickTrack({ id: "1", filePath: "/a.mp3", hasCues: true }),
        stickTrack({ id: "2", filePath: "/b.mp3" }),
        stickTrack({ id: "3", filePath: "  " }),
      ],
    }),
    stickSet({
      id: "playlist:2",
      tracks: [
        stickTrack({ id: "2", filePath: "/b.mp3" }),
        stickTrack({ id: "4", filePath: "/c.mp3" }),
      ],
    }),
  ];
  assert.deepEqual(unreadStickTracksForCues(sets), [
    { pdbId: 2, filePath: "/b.mp3" },
    { pdbId: 4, filePath: "/c.mp3" },
  ]);
  assert.equal(stickCuesFullyKnown(sets), false);
  assert.deepEqual(
    uniqueStickCueTracks(sets).map((track) => track.filePath),
    ["/a.mp3", "/b.mp3", "/c.mp3"],
  );
});

test("read playlist cue coverage is path-first and treats empty ANLZ as missing", async () => {
  const reads: string[] = [];
  const io: Pick<PlaylistMagicIo, "readCues"> = {
    readCues: async (_pdbId, path) => {
      reads.push(path);
      if (path.endsWith("cued.mp3")) return [{ slot: 0, timeMs: 0, name: "A" }];
      return [];
    },
  };
  const presence = await readPlaylistCueCoverage(
    [
      { pdbId: 1, filePath: "/Contents/cued.mp3" },
      { pdbId: 1, filePath: "/Contents/cued.mp3" },
      { pdbId: 2, filePath: "/Contents/empty.mp3" },
      { pdbId: 3, filePath: "  " },
    ],
    io,
  );
  assert.equal(reads.sort().join("\n"), ["/Contents/cued.mp3", "/Contents/empty.mp3"].join("\n"));
  assert.equal(presence.get("/Contents/cued.mp3"), true);
  assert.equal(presence.get("/Contents/empty.mp3"), false);
});

test("read playlist cue coverage reports done/total while files open", async () => {
  const ticks: Array<[number, number]> = [];
  const io: Pick<PlaylistMagicIo, "readCues"> = {
    readCues: async () => [{ slot: 0, timeMs: 0, name: "A" }],
  };
  await readPlaylistCueCoverage(
    [
      { pdbId: 1, filePath: "/a.mp3" },
      { pdbId: 2, filePath: "/b.mp3" },
      { pdbId: 3, filePath: "/c.mp3" },
    ],
    io,
    (done, total) => {
      ticks.push([done, total]);
    },
  );
  assert.deepEqual(ticks[0], [0, 3]);
  assert.deepEqual(ticks.at(-1), [3, 3]);
  assert.equal(ticks.length, 4);
});

test("apply cue presence stamps matching paths and preserve keeps them across a pdb reread", () => {
  const sets = [
    stickSet({
      id: "playlist:1",
      tracks: [
        stickTrack({ id: "1", filePath: "/a.mp3" }),
        stickTrack({ id: "2", filePath: "/b.mp3" }),
      ],
    }),
    stickSet({
      id: "playlist:2",
      tracks: [stickTrack({ id: "1", filePath: "/a.mp3" })],
    }),
  ];
  const stamped = applyCuePresenceToStickSets(
    sets,
    new Map([
      ["/a.mp3", true],
      ["/b.mp3", false],
    ]),
    "playlist:1",
  );
  assert.equal(stamped[0].tracks[0].hasCues, true);
  assert.equal(stamped[0].tracks[1].hasCues, false);
  assert.equal(stamped[1].tracks[0].hasCues, undefined);
  const reread = [
    stickSet({
      id: "playlist:1",
      tracks: [
        stickTrack({ id: "1", filePath: "/a.mp3" }),
        stickTrack({ id: "2", filePath: "/b.mp3" }),
      ],
    }),
  ];
  const kept = preserveKnownCues(stamped, reread);
  assert.equal(kept[0].tracks[0].hasCues, true);
  assert.equal(kept[0].tracks[1].hasCues, false);
});
