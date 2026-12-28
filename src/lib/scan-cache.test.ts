import assert from "node:assert/strict";
import test from "node:test";
import { unreadStickTracksForCues } from "./playlist-magic-cues.ts";
import type { RekordboxStickSet, StickTrack } from "./rekordbox-stick.ts";
import {
  ENERGY_MODEL_VERSION,
  applyCueCacheToStickSets,
  applyEnergyCacheToStickSets,
  cueIdentityMatch,
  energyIdentityMatch,
  loadStickScanCache,
  putScanCacheTracks,
  resetScanCacheStore,
  scanCacheTrackKey,
  type CueCachePayload,
  type EnergyCachePayload,
  type TrackScanRecord,
} from "./scan-cache.ts";
import { invalidateCueCacheEntry, persistFinishedCueScans } from "./scan-cache-hydrate.ts";
import type { DirLike, FileLike } from "./rekordbox-stick-write.ts";

const dat = { size: 120, mtimeMs: 10 };
const ext = { size: 80, mtimeMs: 11 };
const audio = { size: 4_000_000, mtimeMs: 20 };

function cuePayload(overrides: Partial<CueCachePayload> = {}): CueCachePayload {
  return {
    dat,
    ext,
    hasCues: true,
    cues: [{ slot: 0, timeMs: 1000, name: "A" }],
    memoryCues: [],
    ...overrides,
  };
}

function energyPayload(overrides: Partial<EnergyCachePayload> = {}): EnergyCachePayload {
  return {
    audio,
    known: true,
    level: 7,
    source: "tag",
    ...overrides,
  };
}

function record(overrides: Partial<TrackScanRecord> = {}): TrackScanRecord {
  const filePath = overrides.filePath ?? "/Contents/A.mp3";
  const pdbId = overrides.pdbId ?? 1;
  const stickName = overrides.stickName ?? "LE_BACKUP";
  return {
    key: scanCacheTrackKey(stickName, pdbId, filePath),
    stickName,
    pdbBytes: 1000,
    pdbMtimeMs: 50,
    pdbId,
    filePath,
    cue: cuePayload(),
    energy: energyPayload(),
    ...overrides,
  };
}

function stickTrack(overrides: Partial<StickTrack> = {}): StickTrack {
  return {
    id: "1",
    title: "A",
    artist: "B",
    album: "",
    bpm: "128",
    keyRaw: "8A",
    keyCamelot: "8A",
    durationMs: 180_000,
    comment: "",
    filePath: "/Contents/A.mp3",
    ...overrides,
  };
}

function stickSet(tracks: StickTrack[]): RekordboxStickSet {
  return {
    id: "playlist:1",
    name: "Set",
    path: "/Set",
    kind: "playlist",
    missing: 0,
    tracks,
  };
}

test("matching ANLZ and audio identity is a cache hit", () => {
  assert.equal(cueIdentityMatch(cuePayload(), { dat, ext }), true);
  assert.equal(energyIdentityMatch(energyPayload(), audio), true);
});

test("cue and energy cache miss when size or mtime changes", () => {
  assert.equal(cueIdentityMatch(cuePayload(), { dat: { size: 121, mtimeMs: 10 }, ext }), false);
  assert.equal(cueIdentityMatch(cuePayload(), { dat: { size: 120, mtimeMs: 99 }, ext }), false);
  assert.equal(energyIdentityMatch(energyPayload(), { size: 4_000_000, mtimeMs: 21 }), false);
  assert.equal(energyIdentityMatch(energyPayload(), { size: 4_000_001, mtimeMs: 20 }), false);
  assert.equal(
    energyIdentityMatch(energyPayload({ source: "measured", modelVersion: ENERGY_MODEL_VERSION - 1 }), audio),
    false,
  );
});

test("delta skip: cached cue flags keep finished tracks out of the next scan", () => {
  const sets = [
    stickSet([
      stickTrack({ id: "1", filePath: "/Contents/A.mp3" }),
      stickTrack({ id: "2", filePath: "/Contents/B.mp3" }),
    ]),
  ];
  const cached = applyCueCacheToStickSets(sets, new Map([["/Contents/A.mp3", true]]));
  const unread = unreadStickTracksForCues(cached);
  assert.deepEqual(
    unread.map((track) => track.filePath),
    ["/Contents/B.mp3"],
  );
  const energy = applyEnergyCacheToStickSets(cached, new Map([["/Contents/A.mp3", energyPayload()]]));
  assert.equal(energy.sets[0]?.tracks[0]?.energyLevel, 7);
  assert.equal(energy.checkedPaths.has("/Contents/A.mp3"), true);
  assert.equal(energy.sets[0]?.tracks[1]?.energyLevel, undefined);
});

test("incomplete scan persists only finished tracks, never unread as no cues", async () => {
  resetScanCacheStore();
  await putScanCacheTracks([
    record({
      pdbId: 1,
      filePath: "/Contents/A.mp3",
      cue: cuePayload({ hasCues: true }),
    }),
  ]);
  const rows = await loadStickScanCache("LE_BACKUP");
  assert.equal(rows.size, 1);
  assert.equal(rows.has(scanCacheTrackKey("LE_BACKUP", 2, "/Contents/B.mp3")), false);
  const applied = applyCueCacheToStickSets(
    [
      stickSet([
        stickTrack({ id: "1", filePath: "/Contents/A.mp3" }),
        stickTrack({ id: "2", filePath: "/Contents/B.mp3" }),
      ]),
    ],
    new Map([["/Contents/A.mp3", true]]),
  );
  assert.equal(applied[0]?.tracks[0]?.hasCues, true);
  assert.equal(applied[0]?.tracks[1]?.hasCues, undefined);
});

test("write invalidation drops the cue payload so the next load cannot reuse it", async () => {
  resetScanCacheStore();
  await putScanCacheTracks([record()]);
  await invalidateCueCacheEntry("LE_BACKUP", 1, "/Contents/A.mp3");
  const rows = await loadStickScanCache("LE_BACKUP");
  const row = rows.get(scanCacheTrackKey("LE_BACKUP", 1, "/Contents/A.mp3"));
  assert.equal(row?.cue, undefined);
  assert.equal(row?.energy?.level, 7);
  const applied = applyCueCacheToStickSets(
    [stickSet([stickTrack()])],
    new Map(),
  );
  assert.equal(applied[0]?.tracks[0]?.hasCues, undefined);
});

class MemoryFile implements FileLike {
  name: string;
  data: Uint8Array;
  lastModified: number;
  constructor(name: string, data: Uint8Array, lastModified = 1) {
    this.name = name;
    this.data = data;
    this.lastModified = lastModified;
  }
  async getFile() {
    const copy = this.data.slice();
    return {
      size: copy.length,
      lastModified: this.lastModified,
      arrayBuffer: async () => copy.buffer as ArrayBuffer,
    };
  }
  async createWritable() {
    return { write: async () => undefined, close: async () => undefined, abort: async () => undefined };
  }
}

class MemoryDir implements DirLike {
  dirs = new Map<string, MemoryDir>();
  files = new Map<string, MemoryFile>();
  name: string;
  constructor(name: string) {
    this.name = name;
  }
  async *keys(): AsyncIterable<string> {
    for (const name of [...this.dirs.keys(), ...this.files.keys()]) yield name;
  }
  async getDirectoryHandle(name: string) {
    const dir = this.dirs.get(name);
    if (!dir) throw new Error(`missing ${name}`);
    return dir;
  }
  async getFileHandle(name: string) {
    const file = this.files.get(name);
    if (!file) throw new Error(`missing ${name}`);
    return file;
  }
}

function ascii(value: string): Uint8Array {
  return Uint8Array.from(value, (char) => char.charCodeAt(0));
}

function pathTag(path: string): Uint8Array {
  const encoded = new Uint8Array(path.length * 2);
  const encodedView = new DataView(encoded.buffer);
  for (let index = 0; index < path.length; index += 1) {
    encodedView.setUint16(index * 2, path.charCodeAt(index), false);
  }
  const tag = new Uint8Array(16 + encoded.length);
  const view = new DataView(tag.buffer);
  tag.set(ascii("PPTH"), 0);
  view.setUint32(4, 0x10, false);
  view.setUint32(8, tag.length, false);
  view.setUint32(12, encoded.length, false);
  tag.set(encoded, 16);
  return tag;
}

function anlzWithPath(path: string): Uint8Array {
  const tag = pathTag(path);
  const out = new Uint8Array(28 + tag.length);
  const view = new DataView(out.buffer);
  out.set(ascii("PMAI"), 0);
  view.setUint32(4, 28, false);
  view.setUint32(8, out.length, false);
  out.set(tag, 28);
  return out;
}

function addAnalysis(library: MemoryDir, groupName: string, folder: string, path: string): void {
  const group = new MemoryDir(groupName);
  const track = new MemoryDir(folder);
  track.files.set("ANLZ0000.DAT", new MemoryFile("ANLZ0000.DAT", anlzWithPath(path), 3));
  group.dirs.set(folder, track);
  library.dirs.set(group.name, group);
}

test("persistFinishedCueScans writes only tracks present in the finished map", async () => {
  resetScanCacheStore();
  const root = new MemoryDir("LE_BACKUP");
  const pioneer = new MemoryDir("PIONEER");
  const rekordbox = new MemoryDir("rekordbox");
  const library = new MemoryDir("USBANLZ");
  rekordbox.files.set("export.pdb", new MemoryFile("export.pdb", new Uint8Array([1, 2, 3]), 9));
  addAnalysis(library, "P001", "00000001", "/Contents/A.mp3");
  addAnalysis(library, "P002", "00000002", "/Contents/B.mp3");
  pioneer.dirs.set("rekordbox", rekordbox);
  pioneer.dirs.set("USBANLZ", library);
  root.dirs.set("PIONEER", pioneer);

  await persistFinishedCueScans(
    root,
    [
      { pdbId: 1, filePath: "/Contents/A.mp3" },
      { pdbId: 2, filePath: "/Contents/B.mp3" },
    ],
    new Map([["/Contents/A.mp3", true]]),
    new Map([["/Contents/A.mp3", { cues: [{ slot: 0, timeMs: 1, name: "A" }] }]]),
  );
  const rows = await loadStickScanCache("LE_BACKUP");
  assert.equal(rows.get(scanCacheTrackKey("LE_BACKUP", 1, "/Contents/A.mp3"))?.cue?.hasCues, true);
  assert.equal(rows.has(scanCacheTrackKey("LE_BACKUP", 2, "/Contents/B.mp3")), false);

  await persistFinishedCueScans(
    root,
    [{ pdbId: 2, filePath: "/Contents/B.mp3" }],
    new Map([["/Contents/B.mp3", false]]),
    new Map([["/Contents/B.mp3", { cues: null }]]),
  );
  const afterFailed = await loadStickScanCache("LE_BACKUP");
  assert.equal(afterFailed.has(scanCacheTrackKey("LE_BACKUP", 2, "/Contents/B.mp3")), false);
});
