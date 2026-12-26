import assert from "node:assert/strict";
import test from "node:test";
import {
  applyCoverUrls,
  applyEnergyLevels,
  applyMeasuredEnergy,
  applyMeasuredEnergyToStickSets,
  applyRereadEnergyLevels,
  energyTagFromFile,
  isWritableMp3,
  preserveKnownEnergy,
  writeVerifiedStickFileBytes,
} from "./stick-file.ts";
import { stickSetEnergyTargets, type RekordboxStickSet } from "./rekordbox-stick.ts";
import { DEFAULT_SET, type SetTrack } from "./set.ts";
import { BACKUP_DIR, type DirLike, type FileLike } from "./rekordbox-stick-write.ts";

class MemoryFile implements FileLike {
  name: string;
  data: Uint8Array;
  commits = 0;
  mutateRead = false;
  failCommit = false;
  failOnce = false;

  constructor(data: number[], name = "track.mp3") {
    this.name = name;
    this.data = new Uint8Array(data);
  }

  async getFile() {
    const copy = this.data.slice();
    if (this.mutateRead && this.commits === 1) copy[0] ^= 0xff;
    return { size: copy.length, arrayBuffer: async () => copy.buffer as ArrayBuffer };
  }

  async createWritable() {
    let pending: Uint8Array | null = null;
    return {
      write: async (data: ArrayBuffer | Uint8Array) => {
        pending = new Uint8Array(data).slice();
      },
      close: async () => {
        this.commits += 1;
        if (this.failCommit && this.commits === 1) {
          this.data = new Uint8Array([9, 9]);
          throw new Error("commit failed");
        }
        if (this.failOnce) {
          this.failOnce = false;
          throw new Error("commit failed");
        }
        if (pending) this.data = pending;
      },
      abort: async () => undefined,
    };
  }
}

class MemoryDir implements DirLike {
  name: string;
  dirs = new Map<string, MemoryDir>();
  files = new Map<string, MemoryFile>();

  constructor(name: string) {
    this.name = name;
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }) {
    let dir = this.dirs.get(name);
    if (!dir) {
      if (!options?.create) throw new Error("NotFoundError");
      dir = new MemoryDir(name);
      this.dirs.set(name, dir);
    }
    return dir;
  }

  async getFileHandle(name: string, options?: { create?: boolean }) {
    let file = this.files.get(name);
    if (!file) {
      if (!options?.create) throw new Error("NotFoundError");
      file = new MemoryFile([], name);
      this.files.set(name, file);
    }
    return file;
  }

  async *keys() {
    yield* this.dirs.keys();
    yield* this.files.keys();
  }

  async removeEntry(name: string) {
    this.dirs.delete(name);
    this.files.delete(name);
  }
}

test("verified stick writes commit and verify exact bytes", async () => {
  const file = new MemoryFile([1, 2, 3]);
  await writeVerifiedStickFileBytes(file, new Uint8Array([4, 5, 6]));
  assert.deepEqual([...file.data], [4, 5, 6]);
  assert.equal(file.commits, 1);
});

test("verified stick writes restore after corrupted read-back", async () => {
  const file = new MemoryFile([1, 2, 3]);
  file.mutateRead = true;
  await assert.rejects(
    writeVerifiedStickFileBytes(file, new Uint8Array([4, 5, 6])),
    /did not match/,
  );
  assert.deepEqual([...file.data], [1, 2, 3]);
  assert.equal(file.commits, 2);
});

test("verified stick writes restore after a thrown commit", async () => {
  const file = new MemoryFile([1, 2, 3]);
  file.failCommit = true;
  await assert.rejects(
    writeVerifiedStickFileBytes(file, new Uint8Array([4, 5, 6])),
    /commit failed/,
  );
  assert.deepEqual([...file.data], [1, 2, 3]);
  assert.equal(file.commits, 2);
});

test("verified stick writes use a sibling temp and drop the MP3 backup after success", async () => {
  const root = new MemoryDir("stick");
  const contents = new MemoryDir("Contents");
  const live = new MemoryFile([1, 2, 3], "Gilsa.mp3");
  contents.files.set("Gilsa.mp3", live);
  root.dirs.set("Contents", contents);
  const leftover = new MemoryDir(BACKUP_DIR);
  leftover.files.set("MP3-20261014-030000-Old.mp3", new MemoryFile([9], "MP3-20261014-030000-Old.mp3"));
  leftover.files.set("ANLZ-0001506B.DAT", new MemoryFile([8], "ANLZ-0001506B.DAT"));
  root.dirs.set(BACKUP_DIR, leftover);
  const now = new Date(2026, 10, 30, 1, 2, 3);
  await writeVerifiedStickFileBytes(live, new Uint8Array([4, 5, 6]), {
    root,
    relativePath: "Contents/Gilsa.mp3",
    now,
  });
  assert.deepEqual([...live.data], [4, 5, 6]);
  assert.equal(contents.files.has("Gilsa.mp3.setbuilder-new"), false);
  const backup = root.dirs.get(BACKUP_DIR);
  assert.ok(backup);
  assert.equal(backup.files.has("MP3-20261130-010203-Gilsa.mp3"), false);
  assert.equal(backup.files.has("MP3-20261014-030000-Old.mp3"), false);
  assert.equal(backup.files.has("ANLZ-0001506B.DAT"), true);
});

test("verified stick writes restore the live file and drop the MP3 backup after a failed commit", async () => {
  const root = new MemoryDir("stick");
  const contents = new MemoryDir("Contents");
  const live = new MemoryFile([1, 2, 3], "Gilsa.mp3");
  live.failOnce = true;
  contents.files.set("Gilsa.mp3", live);
  root.dirs.set("Contents", contents);
  await assert.rejects(
    writeVerifiedStickFileBytes(live, new Uint8Array([4, 5, 6]), {
      root,
      relativePath: "Contents/Gilsa.mp3",
      now: new Date(2026, 10, 30, 4, 5, 6),
    }),
    /commit failed/,
  );
  assert.deepEqual([...live.data], [1, 2, 3]);
  assert.equal(root.dirs.get(BACKUP_DIR)?.files.has("MP3-20261130-040506-Gilsa.mp3"), false);
  assert.equal(contents.files.has("Gilsa.mp3.setbuilder-new"), false);
});

test("isWritableMp3 accepts mp3 names and MPEG types", () => {
  assert.equal(isWritableMp3(new File([], "track.mp3")), true);
  assert.equal(isWritableMp3(new File([], "TRACK.MP3")), true);
  assert.equal(isWritableMp3(new File([], "a.wav", { type: "audio/mpeg" })), true);
  assert.equal(isWritableMp3(new File([], "x"), "/Contents/Song.mp3"), true);
  assert.equal(isWritableMp3(new File([], "track.flac")), false);
  assert.equal(isWritableMp3(new File([], "track.aiff")), false);
});

function setTrack(partial: Partial<SetTrack> & Pick<SetTrack, "id">): SetTrack {
  return {
    name: "Night",
    artists: ["Ada"],
    album: "",
    durationMs: 1,
    uri: "",
    externalUrl: "",
    imageUrl: null,
    phase: "peak",
    role: "groove",
    transition: "unset",
    bpm: "",
    keyCamelot: "",
    note: "",
    safetyAlt: "",
    ...partial,
  };
}

test("applyEnergyLevels fills a missing level and an anonymous 1 from the tag", () => {
  const draft = {
    ...DEFAULT_SET,
    tracks: [
      setTrack({ id: "bare" }),
      setTrack({ id: "placeholder", energyLevel: 1 }),
      setTrack({ id: "hand", energyLevel: 1, energySource: "manual" }),
      setTrack({ id: "kept", energyLevel: 6 }),
    ],
  };
  const next = applyEnergyLevels(
    draft,
    new Map([
      ["bare", 4],
      ["placeholder", 9],
      ["hand", 2],
      ["kept", 3],
    ]),
  );
  assert.equal(next.tracks[0].energyLevel, 4);
  assert.equal(next.tracks[0].energySource, "tag");
  assert.equal(next.tracks[1].energyLevel, 9);
  assert.equal(next.tracks[1].energySource, "tag");
  assert.equal(next.tracks[2].energyLevel, 1);
  assert.equal(next.tracks[2].energySource, "manual");
  assert.equal(next.tracks[3].energyLevel, 6);
  assert.equal(next.tracks[3].energySource, undefined);
});

test("applyCoverUrls fills only tracks that still have no image", () => {
  const draft = {
    ...DEFAULT_SET,
    tracks: [
      setTrack({ id: "bare" }),
      setTrack({ id: "kept", imageUrl: "https://i.scdn.co/ok.jpg" }),
    ],
    sourcePool: [setTrack({ id: "pool" })],
  };
  const next = applyCoverUrls(
    draft,
    new Map([
      ["bare", "blob:cover-a"],
      ["kept", "blob:cover-b"],
      ["pool", "blob:cover-c"],
    ]),
  );
  assert.equal(next.tracks[0].imageUrl, "blob:cover-a");
  assert.equal(next.tracks[1].imageUrl, "https://i.scdn.co/ok.jpg");
  assert.equal(next.sourcePool?.[0].imageUrl, "blob:cover-c");
});

test("a finished OpenKey reading lands on the track and survives as a known level", () => {
  const draft = {
    ...DEFAULT_SET,
    tracks: [
      setTrack({ id: "a", filePath: "/Ada/Never Knew.mp3" }),
      setTrack({ id: "b", filePath: "/Ada/Anchor.mp3", energyLevel: 4, energySource: "manual" }),
      setTrack({ id: "c" }),
    ],
    sourcePool: [setTrack({ id: "pool", filePath: "/Ada/Never Knew.mp3" })],
  };
  const levels = new Map([
    ["a", { energy: 7, source: "measured" as const, filePath: "/Ada/Never Knew.mp3" }],
    ["missing", { energy: 1, source: "measured" as const, filePath: "/nope.mp3" }],
  ]);
  const filled = applyMeasuredEnergy(draft, levels, "fill");
  assert.equal(filled.tracks[0].energyLevel, 7);
  assert.equal(filled.tracks[0].energySource, "measured");
  assert.equal(filled.tracks[1].energyLevel, 4);
  assert.equal(filled.tracks[1].energySource, "manual");
  assert.equal(filled.sourcePool?.[0].energyLevel, 7);
  assert.equal(filled.sourcePool?.[0].energySource, "measured");
  const replaced = applyMeasuredEnergy(
    filled,
    new Map([["b", { energy: 9, source: "measured" as const, filePath: "/Ada/Anchor.mp3" }]]),
    "replace",
  );
  assert.equal(replaced.tracks[1].energyLevel, 9);
  assert.equal(replaced.tracks[1].energySource, "measured");
  const bogus = applyMeasuredEnergy(
    draft,
    new Map([["c", { energy: 0, source: "measured" as const, filePath: "" }]]),
  );
  assert.equal(bogus, draft);
});

test("applyRereadEnergyLevels replaces a known level with the tag", () => {
  const draft = {
    ...DEFAULT_SET,
    tracks: [
      setTrack({ id: "measured", energyLevel: 8, energySource: "measured" }),
      setTrack({ id: "untagged", energyLevel: 4, energySource: "manual" }),
    ],
  };
  const next = applyRereadEnergyLevels(draft, new Map([["measured", 5]]));
  assert.equal(next.tracks[0].energyLevel, 5);
  assert.equal(next.tracks[0].energySource, "tag");
  assert.equal(next.tracks[1].energyLevel, 4);
  assert.equal(next.tracks[1].energySource, "manual");
});

function stickSet(partial: Partial<RekordboxStickSet> & Pick<RekordboxStickSet, "id">): RekordboxStickSet {
  return {
    name: "Deep",
    path: "Playlists/Deep",
    kind: "playlist",
    missing: 0,
    tracks: [],
    ...partial,
  };
}

test("measured energy stamps a stick playlist by id and filePath without touching other sets", () => {
  const sets = [
    stickSet({
      id: "playlist:1",
      tracks: [
        {
          id: "a",
          title: "Night",
          artist: "Ada",
          album: "",
          bpm: "124",
          keyRaw: "8A",
          keyCamelot: "8A",
          durationMs: 1,
          comment: "",
          filePath: "/Ada/Night.mp3",
        },
        {
          id: "b",
          title: "Kept",
          artist: "Ada",
          album: "",
          bpm: "122",
          keyRaw: "7A",
          keyCamelot: "7A",
          durationMs: 1,
          comment: "",
          energyLevel: 4,
          energySource: "tag",
          filePath: "/Ada/Kept.mp3",
        },
      ],
    }),
    stickSet({
      id: "playlist:2",
      tracks: [
        {
          id: "c",
          title: "Other",
          artist: "Ada",
          album: "",
          bpm: "120",
          keyRaw: "6A",
          keyCamelot: "6A",
          durationMs: 1,
          comment: "",
          filePath: "/Ada/Night.mp3",
        },
      ],
    }),
  ];
  const filled = applyMeasuredEnergyToStickSets(
    sets,
    new Map([
      ["a", { energy: 7, source: "measured", filePath: "/Ada/Night.mp3" }],
    ]),
    "fill",
    "playlist:1",
  );
  assert.equal(filled[0].tracks[0].energyLevel, 7);
  assert.equal(filled[0].tracks[0].energySource, "measured");
  assert.equal(filled[0].tracks[1].energyLevel, 4);
  assert.equal(filled[1].tracks[0].energyLevel, undefined);
  const replaced = applyMeasuredEnergyToStickSets(
    filled,
    new Map([
      ["x", { energy: 9, source: "measured", filePath: "/Ada/Kept.mp3" }],
    ]),
    "replace",
    "playlist:1",
  );
  assert.equal(replaced[0].tracks[1].energyLevel, 9);
  assert.equal(replaced[0].tracks[1].energySource, "measured");
  const targets = stickSetEnergyTargets(sets[0]);
  assert.equal(targets.length, 2);
  assert.equal(targets[0].id, "a");
  assert.equal(targets[0].filePath, "/Ada/Night.mp3");
});

test("preserveKnownEnergy keeps a measured level when export.pdb is read again", () => {
  const previous = [
    stickSet({
      id: "playlist:1",
      tracks: [
        {
          id: "a",
          title: "Night",
          artist: "Ada",
          album: "",
          bpm: "124",
          keyRaw: "8A",
          keyCamelot: "8A",
          durationMs: 1,
          comment: "",
          energyLevel: 7,
          energySource: "measured",
          filePath: "/Ada/Night.mp3",
        },
      ],
    }),
  ];
  const next = [
    stickSet({
      id: "playlist:1",
      tracks: [
        {
          id: "a",
          title: "Night",
          artist: "Ada",
          album: "",
          bpm: "124",
          keyRaw: "8A",
          keyCamelot: "8A",
          durationMs: 1,
          comment: "",
          filePath: "/Ada/Night.mp3",
        },
      ],
    }),
  ];
  const merged = preserveKnownEnergy(previous, next);
  assert.equal(merged[0].tracks[0].energyLevel, 7);
  assert.equal(merged[0].tracks[0].energySource, "measured");
  const pdbKnown = [
    stickSet({
      id: "playlist:1",
      tracks: [
        {
          id: "a",
          title: "Night",
          artist: "Ada",
          album: "",
          bpm: "124",
          keyRaw: "8A",
          keyCamelot: "8A",
          durationMs: 1,
          comment: "Energy 4",
          energyLevel: 4,
          energySource: "tag",
          filePath: "/Ada/Night.mp3",
        },
      ],
    }),
  ];
  const kept = preserveKnownEnergy(previous, pdbKnown);
  assert.equal(kept[0].tracks[0].energyLevel, 4);
  assert.equal(kept[0].tracks[0].energySource, "tag");
});

function syncsafe(size: number): number[] {
  return [(size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f];
}

function u32(size: number): number[] {
  return [(size >>> 24) & 0xff, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff];
}

function chars(text: string): number[] {
  return [...text].map((char) => char.charCodeAt(0));
}

function id3Frame(id: string, body: number[]): number[] {
  return [...chars(id), ...u32(body.length), 0, 0, ...body];
}

function id3Tag(frames: number[][]): Uint8Array {
  const body = frames.flat();
  return Uint8Array.from([0x49, 0x44, 0x33, 3, 0, 0, ...syncsafe(body.length), ...body]);
}

function energyBody(value: string): number[] {
  return [0, ...chars("EnergyLevel"), 0, ...chars(value), 0];
}

function watchBlob(bytes: Uint8Array): {
  file: Blob;
  ranges: Array<[number, number]>;
} {
  const inner = new Blob([bytes]);
  const ranges: Array<[number, number]> = [];
  const file = {
    size: inner.size,
    slice(start?: number, end?: number) {
      const from = start ?? 0;
      const to = end ?? inner.size;
      ranges.push([from, to]);
      return inner.slice(from, to);
    },
  } as Blob;
  return { file, ranges };
}

test("energyTagFromFile reads Energy without pulling a trailing APIC body", async () => {
  const tag = id3Tag([
    id3Frame("TXXX", energyBody("6")),
    id3Frame("APIC", new Array(200_000).fill(2)),
  ]);
  const { file, ranges } = watchBlob(tag);
  assert.equal(await energyTagFromFile(file), 6);
  assert.ok(ranges.every(([, to]) => to <= 64 * 1024));
});

test("energyTagFromFile jumps past a leading APIC instead of reading it", async () => {
  const apic = id3Frame("APIC", new Array(100_000).fill(3));
  const energy = id3Frame("TXXX", energyBody("5"));
  const tag = id3Tag([apic, energy]);
  const { file, ranges } = watchBlob(tag);
  assert.equal(await energyTagFromFile(file), 5);
  const apicBodyStart = 10 + 10;
  const apicEnd = 10 + apic.length;
  assert.ok(
    ranges.every(([from]) => from === 0 || from >= apicEnd),
    `slices entered APIC body: ${JSON.stringify(ranges)}`,
  );
  assert.ok(apicBodyStart < apicEnd);
});
