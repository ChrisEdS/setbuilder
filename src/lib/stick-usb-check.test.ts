import assert from "node:assert/strict";
import test from "node:test";
import {
  checkStickPlaylists,
  classifyStickFilesystem,
  indexStickFiles,
  usbAnalysisGapCount,
  usbAnalysisGaps,
  usbCheckBlocksReady,
  usbTrackLabel,
  type StickUsbPlaylist,
} from "./stick-usb-check.ts";

function playlist(
  name: string,
  tracks: Array<{
    id: string;
    title: string;
    artist?: string;
    filePath: string;
    bpm?: string;
    durationMs?: number;
    album?: string;
    genre?: string;
  }>,
  path = name,
): StickUsbPlaylist {
  return {
    id: path,
    name,
    path,
    tracks: tracks.map((track) => ({
      id: track.id,
      title: track.title,
      artist: track.artist ?? "Ada",
      filePath: track.filePath,
      bpm: track.bpm,
      durationMs: track.durationMs,
      album: track.album,
      genre: track.genre,
    })),
  };
}

function present(paths: string[]) {
  return indexStickFiles(paths);
}

test("a playlist whose PDB path has no file is missing, and the count matches", () => {
  const result = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [
        { id: "1", title: "Night Drive", filePath: "/Contents/Night Drive.mp3" },
        { id: "2", title: "Gone", filePath: "/Contents/Gone.mp3" },
      ]),
    ],
    present: present(["/Contents/Night Drive.mp3"]),
  });
  assert.equal(result.playlists[0]?.missing.length, 1);
  assert.equal(result.playlists[0]?.missing[0]?.reason, "missing");
  assert.equal(result.playlists[0]?.missing[0]?.title, "Gone");
  assert.equal(result.totals.missing, 1);
  assert.equal(usbCheckBlocksReady(result), true);
});

test("a streaming catalog Location is streaming, not missing", () => {
  const result = checkStickPlaylists({
    stickPlaylists: [
      playlist("Stream", [
        {
          id: "9",
          title: "Beatport Track",
          filePath: "/v4/catalog/tracks/12345678/",
        },
      ]),
    ],
    present: () => "missing",
  });
  assert.equal(result.playlists[0]?.missing[0]?.reason, "streaming");
  assert.equal(result.totals.streaming, 1);
  assert.equal(result.totals.missing, 0);
  assert.equal(usbCheckBlocksReady(result), false);
});

test("NFC umlaut paths match the file on the stick", () => {
  const composed = "/Contents/Bökken/WONTON.mp3";
  const decomposed = "/Contents/Bo\u0308kken/WONTON.mp3";
  assert.notEqual(composed, decomposed);
  const result = checkStickPlaylists({
    stickPlaylists: [
      playlist("Umlaut", [{ id: "3", title: "WONTON", filePath: decomposed }]),
    ],
    present: present([composed]),
  });
  assert.equal(result.playlists[0]?.missing.length, 0);
  assert.equal(usbCheckBlocksReady(result), false);
});

test("two library playlists with the same name are not guessed onto one stick playlist", () => {
  const result = checkStickPlaylists({
    stickPlaylists: [
      playlist("Techno", [{ id: "1", title: "A", filePath: "/Contents/A.mp3" }], "Techno"),
    ],
    libraryPlaylists: [
      playlist("Techno", [{ id: "1", title: "A", filePath: "/Music/A.mp3" }], "A / Techno"),
      playlist(
        "Techno",
        [
          { id: "1", title: "A", filePath: "/Music/A.mp3" },
          { id: "2", title: "B", filePath: "/Music/B.mp3" },
        ],
        "B / Techno",
      ),
    ],
    present: present(["/Contents/A.mp3"]),
  });
  assert.equal(result.playlists[0]?.libraryMatched, false);
  assert.equal(result.totals["not-on-stick"], 0);
});

test("a uniquely named library playlist reports tracks that never landed on the stick", () => {
  const result = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [{ id: "1", title: "Night Drive", filePath: "/Contents/Night Drive.mp3" }]),
    ],
    libraryPlaylists: [
      playlist("Friday", [
        { id: "1", title: "Night Drive", filePath: "/Music/Night Drive.mp3" },
        { id: "2", title: "Late Ride", filePath: "/Music/Late Ride.mp3" },
      ]),
    ],
    present: present(["/Contents/Night Drive.mp3"]),
  });
  assert.equal(result.playlists[0]?.libraryMatched, true);
  assert.equal(result.totals["not-on-stick"], 1);
  assert.equal(result.playlists[0]?.missing.some((row) => row.reason === "not-on-stick"), true);
  assert.equal(usbCheckBlocksReady(result), true);
});

test("the check only reads file state and never writes", () => {
  const reads: string[] = [];
  const stickPlaylists = Object.freeze([
    playlist("Friday", [{ id: "1", title: "Night Drive", filePath: "/Contents/Night Drive.mp3" }]),
  ]);
  const result = checkStickPlaylists({
    stickPlaylists,
    present: (filePath) => {
      reads.push(filePath);
      return "ok";
    },
  });
  assert.deepEqual(reads, ["/Contents/Night Drive.mp3"]);
  assert.equal(stickPlaylists[0]?.tracks[0]?.filePath, "/Contents/Night Drive.mp3");
  assert.equal(result.playlists[0]?.missing.length, 0);
});

test("no-access is reported separately from a missing file", () => {
  const result = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [{ id: "1", title: "Locked", filePath: "/Contents/Locked.mp3" }]),
    ],
    present: () => "no-access",
  });
  assert.equal(result.playlists[0]?.missing[0]?.reason, "no-access");
  assert.equal(result.totals["no-access"], 1);
  assert.equal(usbCheckBlocksReady(result), true);
});

test("a unique file name in another folder is moved, and the player still cannot open the PDB path", () => {
  const present = indexStickFiles(["/Contents/Moved/Night Drive.mp3"]);
  assert.equal(present("/Contents/Night Drive.mp3"), "moved");
  const result = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [{ id: "1", title: "Night Drive", filePath: "/Contents/Night Drive.mp3" }]),
    ],
    present,
  });
  assert.equal(result.playlists[0]?.missing[0]?.reason, "moved");
  assert.equal(result.totals.moved, 1);
  assert.equal(result.totals.missing, 0);
  assert.equal(usbCheckBlocksReady(result), true);
});

test("two files with the same name stay missing when the PDB path is gone", () => {
  const present = indexStickFiles([
    "/Contents/A/Night Drive.mp3",
    "/Contents/B/Night Drive.mp3",
  ]);
  assert.equal(present("/Contents/Night Drive.mp3"), "missing");
});

test("a present file with no ANLZ is no-analysis and does not block Ready", () => {
  const result = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [{ id: "1", title: "Night Drive", filePath: "/Contents/Night Drive.mp3" }]),
    ],
    present: () => "ok",
    analysis: () => "missing",
  });
  assert.equal(result.totals["no-analysis"], 1);
  assert.equal(result.playlists[0]?.missing[0]?.reason, "no-analysis");
  assert.equal(usbCheckBlocksReady(result), false);
});

test("an empty ANLZ and a DAT without a beat grid are reported separately", () => {
  const empty = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [{ id: "1", title: "Empty", filePath: "/Contents/Empty.mp3" }]),
    ],
    present: () => "ok",
    analysis: () => "empty",
  });
  assert.equal(empty.totals["empty-analysis"], 1);
  assert.equal(usbCheckBlocksReady(empty), false);

  const grid = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [{ id: "2", title: "Flat", filePath: "/Contents/Flat.mp3" }]),
    ],
    present: () => "ok",
    analysis: () => "no-grid",
  });
  assert.equal(grid.totals["no-grid"], 1);
  assert.equal(usbCheckBlocksReady(grid), false);
  assert.deepEqual(usbAnalysisGaps(grid), [
    {
      trackId: "2",
      title: "Flat",
      artist: "Ada",
      filePath: "/Contents/Flat.mp3",
      reason: "no-grid",
      playlist: "Friday",
    },
  ]);
  assert.equal(usbTrackLabel({ artist: "Ada", title: "Flat" }), "Ada – Flat");
});

test("Contents audio that no stick track indexes is unlisted, and AppleDouble files are ignored", () => {
  const result = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [{ id: "1", title: "Night Drive", filePath: "/Contents/Night Drive.mp3" }]),
    ],
    present: () => "ok",
    contentsFiles: [
      "Contents/Night Drive.mp3",
      "Contents/Orphan.mp3",
      "Contents/._Night Drive.mp3",
      "Contents/notes.txt",
    ],
    libraryPaths: ["/Contents/Night Drive.mp3"],
  });
  assert.equal(result.unlisted, 1);
  assert.equal(usbCheckBlocksReady(result), false);
});

test("an empty stick library does not count Contents files as unlisted", () => {
  const result = checkStickPlaylists({
    stickPlaylists: [],
    present: () => "missing",
    contentsFiles: ["Contents/Orphan.mp3"],
    libraryPaths: [],
  });
  assert.equal(result.unlisted, 0);
  assert.equal(usbCheckBlocksReady(result), false);
});

test("a library track that is not in a playlist is not unlisted", () => {
  const result = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [{ id: "1", title: "Night Drive", filePath: "/Contents/Night Drive.mp3" }]),
    ],
    present: () => "ok",
    contentsFiles: ["Contents/Night Drive.mp3", "Contents/Library Only.mp3"],
    libraryPaths: ["/Contents/Night Drive.mp3", "/Contents/Library Only.mp3"],
  });
  assert.equal(result.unlisted, 0);
});

test("FAT32 and HFS+ stay Ready; another filesystem blocks Ready; exFAT is a warning", () => {
  assert.equal(classifyStickFilesystem("MS-DOS FAT32"), "fat32");
  assert.equal(classifyStickFilesystem("HFS+"), "hfs");
  assert.equal(classifyStickFilesystem("ExFAT"), "exfat");
  assert.equal(classifyStickFilesystem("APFS"), "other");

  const fat = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [{ id: "1", title: "Night Drive", filePath: "/Contents/Night Drive.mp3" }]),
    ],
    present: () => "ok",
    filesystem: "MS-DOS FAT32",
  });
  assert.equal(fat.filesystem, "fat32");
  assert.equal(usbCheckBlocksReady(fat), false);

  const apfs = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [{ id: "1", title: "Night Drive", filePath: "/Contents/Night Drive.mp3" }]),
    ],
    present: () => "ok",
    filesystem: "APFS",
  });
  assert.equal(apfs.filesystem, "other");
  assert.equal(usbCheckBlocksReady(apfs), true);

  const exfat = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [{ id: "1", title: "Night Drive", filePath: "/Contents/Night Drive.mp3" }]),
    ],
    present: () => "ok",
    filesystem: "ExFAT",
  });
  assert.equal(exfat.filesystem, "exfat");
  assert.equal(usbCheckBlocksReady(exfat), false);
});

test("a skit without a beatgrid is ignored, and a music track without a grid is still named", () => {
  const skit = checkStickPlaylists({
    stickPlaylists: [
      playlist("Schneckno Skits", [
        {
          id: "3725",
          title: "Unleash Your Inner Strength",
          artist: "Motivation Theory/Motivation/Best Motivational Speeches",
          filePath: "/Contents/Motivation Theory - Unleash Your Inner Strength.mp3",
          bpm: "",
          durationMs: 69_000,
          album: "Inspiring Motivational Speeches - Deep Meditational Speeches and Affirmations",
        },
      ]),
    ],
    present: () => "ok",
    analysis: () => "no-grid",
  });
  assert.equal(skit.totals["no-grid"], 0);
  assert.equal(usbAnalysisGapCount(skit), 0);
  assert.deepEqual(usbAnalysisGaps(skit), []);
  assert.equal(usbCheckBlocksReady(skit), false);

  const musicInSkitPlaylist = checkStickPlaylists({
    stickPlaylists: [
      playlist("Schneckno Skits", [
        {
          id: "1338",
          title: "Everyday",
          artist: "Adana Twins",
          filePath: "/Contents/Adana Twins - Everyday.mp3",
          bpm: "120",
          durationMs: 412_000,
        },
      ]),
    ],
    present: () => "ok",
    analysis: () => "no-grid",
  });
  assert.equal(musicInSkitPlaylist.totals["no-grid"], 1);
  assert.equal(usbAnalysisGaps(musicInSkitPlaylist)[0]?.title, "Everyday");

  const music = checkStickPlaylists({
    stickPlaylists: [
      playlist("Friday", [
        {
          id: "2",
          title: "Night Drive",
          filePath: "/Contents/Night Drive.mp3",
          bpm: "128",
          durationMs: 214_000,
        },
      ]),
    ],
    present: () => "ok",
    analysis: () => "no-grid",
  });
  assert.equal(music.totals["no-grid"], 1);
  assert.equal(usbAnalysisGapCount(music), 1);
  assert.deepEqual(usbAnalysisGaps(music), [
    {
      trackId: "2",
      title: "Night Drive",
      artist: "Ada",
      filePath: "/Contents/Night Drive.mp3",
      reason: "no-grid",
      playlist: "Friday",
    },
  ]);
});

test("streaming tracks skip the analysis check", () => {
  const reads: string[] = [];
  const result = checkStickPlaylists({
    stickPlaylists: [
      playlist("Stream", [
        { id: "9", title: "Beatport Track", filePath: "/v4/catalog/tracks/12345678/" },
      ]),
    ],
    present: () => "missing",
    analysis: (filePath) => {
      reads.push(filePath);
      return "missing";
    },
  });
  assert.deepEqual(reads, []);
  assert.equal(result.totals["no-analysis"], 0);
});
