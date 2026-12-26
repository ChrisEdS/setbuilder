import assert from "node:assert/strict";
import test from "node:test";
import { parseRekordboxPdb } from "./rekordbox-pdb.ts";
import { artworkStickPath, pdbInputFromCopy, planStickSync, syncSetToStick } from "./stick-sync.ts";
import type { DirLike, FileLike } from "./rekordbox-stick-write.ts";
import { fixture } from "./testing/pdb-fixture.ts";

test("planStickSync copies local files that are not on the stick", () => {
  const library = parseRekordboxPdb(fixture());
  const plan = planStickSync(
    [
      { name: "Night Drive", artists: ["Ada"], filePath: "/Night Drive.mp3" },
      {
        name: "Ada — Late Ride",
        artists: ["Ada"],
        album: "Floor",
        filePath: "/Users/dj/Music/Late Ride.mp3",
        title: "Late Ride",
      },
    ],
    library,
  );
  assert.equal(plan.already.length, 1);
  assert.equal(plan.toCopy.length, 1);
  assert.equal(plan.toCopy[0]?.stickPath, "/Contents/Ada/Floor/Late Ride.mp3");
  assert.equal(plan.missingLocal.length, 0);
  assert.equal(pdbInputFromCopy(plan.toCopy[0]!).filePath, "/Contents/Ada/Floor/Late Ride.mp3");
});

test("planStickSync lists titles without a local file", () => {
  const library = parseRekordboxPdb(fixture());
  const plan = planStickSync(
    [{ name: "Ghost", artists: ["No"], filePath: "spotify:abc" }],
    library,
  );
  assert.equal(plan.missingLocal.length, 1);
  assert.equal(plan.toCopy.length, 0);
});

test("artwork stick path is stable under Artwork/SB001", () => {
  assert.equal(artworkStickPath("Late Ride.mp3"), artworkStickPath("Late Ride.mp3"));
  assert.match(artworkStickPath("Late Ride.mp3"), /^\/PIONEER\/Artwork\/SB001\/[0-9a-f]{8}\.jpg$/);
});

class MemFile implements FileLike {
  data = new Uint8Array(0);
  name: string;
  constructor(name: string) {
    this.name = name;
  }
  async getFile() {
    const copy = this.data.slice();
    return { size: copy.length, arrayBuffer: async () => copy.buffer as ArrayBuffer };
  }
  async createWritable() {
    let pending: Uint8Array | null = null;
    return {
      write: async (data: ArrayBuffer | Uint8Array) => {
        pending = new Uint8Array(data instanceof Uint8Array ? data : new Uint8Array(data)).slice();
      },
      close: async () => {
        if (pending) this.data = pending;
      },
      abort: async () => {
        pending = null;
      },
    };
  }
}

class MemDir implements DirLike {
  dirs = new Map<string, MemDir>();
  files = new Map<string, MemFile>();
  name: string;
  constructor(name: string) {
    this.name = name;
  }
  async getDirectoryHandle(name: string, options?: { create?: boolean }) {
    let dir = this.dirs.get(name);
    if (!dir) {
      if (!options?.create) throw new Error("NotFoundError");
      dir = new MemDir(name);
      this.dirs.set(name, dir);
    }
    return dir;
  }
  async getFileHandle(name: string, options?: { create?: boolean }) {
    let file = this.files.get(name);
    if (!file) {
      if (!options?.create) throw new Error("NotFoundError");
      file = new MemFile(name);
      this.files.set(name, file);
    }
    return file;
  }
}

test("syncSetToStick copies a local file and adds it to export.pdb", async () => {
  const root = new MemDir("STICK");
  const pioneer = new MemDir("PIONEER");
  const rekordbox = new MemDir("rekordbox");
  root.dirs.set("PIONEER", pioneer);
  pioneer.dirs.set("rekordbox", rekordbox);
  const db = new MemFile("export.pdb");
  db.data = new Uint8Array(fixture());
  rekordbox.files.set("export.pdb", db);
  const audio = new Uint8Array([1, 2, 3, 4]);
  const done = await syncSetToStick(
    root,
    [
      {
        name: "Ada — Late Ride",
        artists: ["Ada"],
        album: "Floor",
        filePath: "/Users/dj/Music/Late Ride.mp3",
        title: "Late Ride",
      },
    ],
    "New",
    {
      size: async () => audio.byteLength,
      read: async () => audio,
      anlz: async () => null,
    },
    new Date(2026, 9, 14, 5, 0, 0),
  );
  assert.equal(done.copied, 1);
  assert.equal(done.added, 1);
  const copied = root.dirs.get("Contents")?.dirs.get("Ada")?.dirs.get("Floor")?.files.get("Late Ride.mp3");
  assert.deepEqual(copied?.data, audio);
  const after = parseRekordboxPdb(db.data.buffer.slice(0));
  assert.ok(after.tracks.some((track) => track.filePath === "/Contents/Ada/Floor/Late Ride.mp3"));
});

test("syncSetToStick refuses when the stick has no room", async () => {
  const root = new MemDir("STICK");
  const pioneer = new MemDir("PIONEER");
  const rekordbox = new MemDir("rekordbox");
  root.dirs.set("PIONEER", pioneer);
  pioneer.dirs.set("rekordbox", rekordbox);
  const db = new MemFile("export.pdb");
  db.data = new Uint8Array(fixture());
  rekordbox.files.set("export.pdb", db);
  await assert.rejects(
    syncSetToStick(
      root,
      [
        {
          name: "Ada — Late Ride",
          artists: ["Ada"],
          album: "Floor",
          filePath: "/Users/dj/Music/Late Ride.mp3",
          title: "Late Ride",
        },
      ],
      "New",
      {
        size: async () => 1000,
        read: async () => new Uint8Array(1000),
        anlz: async () => null,
      },
      new Date(2026, 9, 14, 5, 1, 0),
      "Alternativen",
      undefined,
      10,
    ),
    /freier Speicher|free space/,
  );
});

test("syncSetToStick refuses a copy when the player library WAL is open", async () => {
  const root = new MemDir("STICK");
  const pioneer = new MemDir("PIONEER");
  const rekordbox = new MemDir("rekordbox");
  root.dirs.set("PIONEER", pioneer);
  pioneer.dirs.set("rekordbox", rekordbox);
  const db = new MemFile("export.pdb");
  db.data = new Uint8Array(fixture());
  rekordbox.files.set("export.pdb", db);
  const wal = new MemFile("exportLibrary.db-wal");
  wal.data = new Uint8Array([1]);
  rekordbox.files.set("exportLibrary.db-wal", wal);
  let read = 0;
  await assert.rejects(
    syncSetToStick(
      root,
      [
        {
          name: "Ada — Late Ride",
          artists: ["Ada"],
          album: "Floor",
          filePath: "/Users/dj/Music/Late Ride.mp3",
          title: "Late Ride",
        },
      ],
      "New",
      {
        size: async () => 4,
        read: async () => {
          read += 1;
          return new Uint8Array([1, 2, 3, 4]);
        },
        anlz: async () => null,
      },
      new Date(2026, 9, 14, 5, 2, 0),
    ),
    /offen/,
  );
  assert.equal(read, 0);
  assert.equal(root.dirs.has("Contents"), false);
});
