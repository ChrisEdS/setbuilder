import assert from "node:assert/strict";
import test from "node:test";
import { parseRekordboxPdb, type PdbLibrary, type PdbTrack } from "./rekordbox-pdb.ts";
import { translate } from "./i18n/core.ts";
import { LocalizedError } from "./i18n/error.ts";
import { DEFAULT_SET } from "./set.ts";
import {
  BACKUP_DIR,
  BACKUP_KEEP,
  SIDECAR_DIR,
  findStickDatabase,
  latestBackupName,
  matchSetToStick,
  planStickWrite,
  prepareStickForPlayers,
  pruneBackups,
  pruneMp3Backups,
  pruneStickBackups,
  restoreBackup,
  restoreLatestBackup,
  deletePlaylistFromStick,
  rewriteSetToStick,
  stickPlaylistKey,
  writeSetToStick,
  writeStickSidecars,
  type DirLike,
  type FileLike,
} from "./rekordbox-stick-write.ts";
import { addPlaylistToPdb, deletePlaylistFromPdb, PdbWriteError } from "./rekordbox-pdb-write.ts";
import { decryptOneLibrary, encryptOneLibrary } from "./onelibrary-write.ts";
import { fixture } from "./testing/pdb-fixture.ts";

// ---- an in-memory file system that behaves like the File System Access API --------------------

type Behaviour = {
  /** Called with the data about to be committed to a file; may throw or change it. */
  onCommit?: (name: string, data: Uint8Array, dirName?: string) => Uint8Array;
};

/** Live database writes sit in rekordbox/. Snapshot copies use another folder name. */
function isLiveDatabase(dirName?: string): boolean {
  return dirName === "rekordbox";
}

class MemFile implements FileLike {
  data = new Uint8Array(0);
  name: string;
  dirName = "";
  private behaviour: Behaviour;
  constructor(name: string, behaviour: Behaviour) {
    this.name = name;
    this.behaviour = behaviour;
  }
  async getFile() {
    const copy = this.data.slice();
    return { size: copy.length, arrayBuffer: async () => copy.buffer as ArrayBuffer };
  }
  async createWritable() {
    let pending: Uint8Array | null = null;
    return {
      write: async (data: ArrayBuffer | Uint8Array) => {
        const chunk = new Uint8Array(data instanceof Uint8Array ? data : new Uint8Array(data)).slice();
        // Browser writable streams append; keep that so chunked copies work in tests.
        if (!pending) {
          pending = chunk;
          return;
        }
        const merged = new Uint8Array(pending.length + chunk.length);
        merged.set(pending, 0);
        merged.set(chunk, pending.length);
        pending = merged;
      },
      // Like the browser: the file only changes when close() succeeds.
      close: async () => {
        if (!pending) return;
        const next = this.behaviour.onCommit
          ? this.behaviour.onCommit(this.name, pending, this.dirName)
          : pending;
        this.data = next.slice();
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
  private behaviour: Behaviour;
  constructor(name: string, behaviour: Behaviour = {}) {
    this.name = name;
    this.behaviour = behaviour;
  }
  async getDirectoryHandle(name: string, options?: { create?: boolean }) {
    let dir = this.dirs.get(name);
    if (!dir) {
      if (!options?.create) throw new Error("NotFoundError");
      dir = new MemDir(name, this.behaviour);
      this.dirs.set(name, dir);
    }
    return dir;
  }
  async getFileHandle(name: string, options?: { create?: boolean }) {
    let file = this.files.get(name);
    if (!file) {
      if (!options?.create) throw new Error("NotFoundError");
      file = new MemFile(name, this.behaviour);
      this.files.set(name, file);
    }
    file.dirName = this.name;
    return file;
  }
  async *keys() {
    for (const name of this.files.keys()) yield name;
  }
  async removeEntry(name: string) {
    this.files.delete(name);
    this.dirs.delete(name);
  }
}

function stick(behaviour: Behaviour = {}, pdb: ArrayBuffer = fixture()) {
  const root = new MemDir("STICK", behaviour);
  const pioneer = new MemDir("PIONEER", behaviour);
  const rekordbox = new MemDir("rekordbox", behaviour);
  root.dirs.set("PIONEER", pioneer);
  pioneer.dirs.set("rekordbox", rekordbox);
  const db = new MemFile("export.pdb", behaviour);
  db.data = new Uint8Array(pdb.slice(0));
  rekordbox.files.set("export.pdb", db);
  return { root, db, rekordbox };
}

const tracks = [
  { name: "Night Drive", artists: ["Ada"], filePath: "/Night Drive.mp3" },
  { name: "Morning Light", artists: ["Ada"], filePath: "" },
];

test("finds the database below the stick, in the PIONEER folder or when it is picked directly", async () => {
  const { root, rekordbox } = stick();
  assert.equal((await findStickDatabase(root)).dir, rekordbox);
  assert.equal((await findStickDatabase(rekordbox)).dir, rekordbox);
  await assert.rejects(findStickDatabase(new MemDir("empty")), /export\.pdb/);
});

test("matches set tracks by file path first, then by unique title and artist", () => {
  const library = parseRekordboxPdb(fixture());
  const match = matchSetToStick(
    [
      { name: "whatever", artists: ["x"], filePath: "/Night Drive.mp3" },
      { name: "morning light", artists: ["ADA"], filePath: "/elsewhere/ml.mp3" },
      { name: "Not on the stick", artists: ["Ada"], filePath: "" },
    ],
    library,
  );
  assert.deepEqual(match.trackIds, [7, 8]);
  assert.equal(match.missing.length, 1);
  assert.equal(match.missing[0].name, "Not on the stick");
});

function pdbTrack(id: number, title: string, artist: string, filePath: string): PdbTrack {
  const filename = filePath.split(/[/\\]/).pop() ?? "";
  return {
    id,
    title,
    artist,
    album: "",
    key: "",
    bpm: "",
    durationMs: 0,
    comment: "",
    mixName: "",
    filePath,
    filename,
    artworkPath: "",
  };
}

function libraryOf(rows: PdbTrack[]): PdbLibrary {
  return { tracks: rows, playlists: [] };
}

test("a stick path still matches when only the spelling differs", () => {
  const stored = "/Contents/Ada/Night Drive.mp3";
  const library = libraryOf([pdbTrack(7, "Night Drive", "Ada", stored)]);
  const paths = [
    "\\Contents\\Ada\\Night Drive.mp3",
    "/CONTENTS/Ada/Night Drive.mp3",
    "/PIONEER/Contents/Ada/Night Drive.mp3",
    "Contents/Ada/Night Drive.mp3",
  ];
  for (const filePath of paths) {
    const match = matchSetToStick([{ name: "other", artists: ["nobody"], filePath }], library);
    assert.deepEqual(match.trackIds, [7], filePath);
    assert.equal(match.missing.length, 0);
  }
});

test("a collection path matches the stick file when that file name is unique", () => {
  const library = libraryOf([
    pdbTrack(1, "Noir", "thds", "/Contents/thds/aaaaa/Noir.mp3"),
    pdbTrack(2, "Noir", "thds", "/Contents/thds/bbbbb/Other Noir.mp3"),
  ]);
  const match = matchSetToStick(
    [
      {
        name: "Noir",
        artists: ["thds"],
        filePath: "/Collection/0123456789abcdef0123456789abcd/Noir.mp3",
      },
    ],
    library,
  );
  assert.deepEqual(match.trackIds, [1]);
  assert.equal(match.missing.length, 0);
});

test("two database rows for the same path are the one file already in the set", () => {
  const path = "/Contents/Ada/Night Drive.mp3";
  const library = libraryOf([
    pdbTrack(4, "Night Drive", "Ada", path),
    pdbTrack(9, "Night Drive", "Ada", path),
  ]);
  const match = matchSetToStick(
    [{ name: "Night Drive", artists: ["Ada"], filePath: path }],
    library,
  );
  assert.deepEqual(match.trackIds, [4]);
  assert.equal(match.missing.length, 0);
});

test("two stick rows with the same file name are not guessed", () => {
  const library = libraryOf([
    pdbTrack(1, "Noir", "thds", "/Contents/thds/aaaaa/Noir.mp3"),
    pdbTrack(2, "Noir", "thds", "/Contents/thds/bbbbb/Noir.mp3"),
  ]);
  const match = matchSetToStick(
    [
      {
        name: "Noir",
        artists: ["thds"],
        filePath: "/Collection/0123456789abcdef0123456789abcd/Noir.mp3",
      },
    ],
    library,
  );
  assert.equal(match.trackIds.length, 0);
  assert.equal(match.missing.length, 1);
});

test("a complete set does not warn to pick alternatives when an alternative is absent", async () => {
  const { root } = stick();
  const set = [
    {
      name: "unrelated",
      artists: ["Nobody"],
      filePath: "/PIONEER/Night Drive.mp3",
      role: "groove" as const,
    },
    {
      name: "Morning Light",
      artists: ["Ada"],
      filePath: "\\Morning Light.mp3",
      role: "peak" as const,
    },
    {
      name: "Not on the stick",
      artists: ["Nobody"],
      filePath: "/Collection/0123456789abcdef0123456789abcd/Missing Track.mp3",
      role: "safety" as const,
    },
  ];
  const plan = await planStickWrite(root, set, "Friday");
  assert.equal(plan.performanceCount, 2);
  assert.equal(plan.match.missing.length, 0);
  assert.equal(plan.suggestions.length, 0);
  assert.equal(plan.alternativesMissing, 1);
  assert.equal(plan.alternativesCount, 0);
  assert.equal(
    translate("de", "library.stickWrite.allFound", { total: plan.match.matched.length }),
    "Alle 2 Titel des Sets liegen auf dem Stick.",
  );
  const altLine = translate("de", "library.stickWrite.altsLeftOut", {
    count: plan.alternativesMissing,
  });
  assert.equal(altLine, "Alternativen ohne eindeutige Datei: 1. Sie bleiben draußen.");
  assert.equal(altLine.includes("aussuchen"), false);
});

test("the preview writes nothing", async () => {
  const { root, db } = stick();
  const before = db.data.slice();
  const plan = await planStickWrite(root, tracks, "Friday");
  assert.equal(plan.refusal, null);
  assert.equal(plan.match.trackIds.length, 2);
  assert.equal(plan.playlistName, "SETBUILDER - Friday");
  assert.equal(plan.playlistExists, false);
  assert.equal(plan.playlistMatches, false);
  assert.equal(plan.existingTrackCount, 0);
  assert.deepEqual(db.data, before);
  assert.equal(root.dirs.has(BACKUP_DIR), false);
});

test("same playlist name with different tracks is an update, not already on the stick", async () => {
  const { root } = stick();
  await writeSetToStick(
    root,
    [{ name: "Night Drive", artists: ["Ada"], filePath: "/Night Drive.mp3" }],
    "Friday",
    new Date(2026, 9, 14, 1, 0, 0),
  );
  const plan = await planStickWrite(root, tracks, "Friday");
  assert.equal(plan.alreadyOnStick, true);
  assert.equal(plan.playlistExists, true);
  assert.equal(plan.playlistMatches, false);
  assert.equal(plan.existingTrackCount, 1);
  assert.equal(plan.performanceCount, 2);
  assert.equal(
    translate("de", "library.stickWrite.willUpdate", {
      count: plan.performanceCount,
      existing: plan.existingTrackCount,
    }),
    "2 statt 1 Titel.",
  );
});

test("writes the playlist, keeps a verified backup and leaves the rest alone", async () => {
  const { root, db } = stick();
  const original = db.data.slice();
  const done = await writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 5, 9));

  assert.equal(done.backupName, "export-20261013-180509.pdb");
  assert.equal(done.trackCount, 2);
  assert.equal(done.library, "missing");
  assert.equal(done.libraryTrackCount, 0);
  const backup = root.dirs.get(BACKUP_DIR)?.files.get(done.backupName);
  assert.deepEqual(backup?.data, original);

  const after = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer);
  const before = parseRekordboxPdb(original.slice().buffer as ArrayBuffer);
  const added = after.playlists.find((item) => item.name === "SETBUILDER - Friday");
  assert.deepEqual(added?.trackIds, [7, 8]);
  assert.deepEqual(after.tracks, before.tracks);
  assert.equal(await latestBackupName(root), done.backupName);
});

test("an unreadable player library leaves export.pdb unchanged", async () => {
  const { root, db, rekordbox } = stick();
  const before = db.data.slice();
  const lib = new MemFile("exportLibrary.db", {});
  lib.data = new Uint8Array([1, 2, 3, 4]);
  rekordbox.files.set("exportLibrary.db", lib);
  await assert.rejects(
    writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 6, 0)),
    (error: unknown) =>
      error instanceof PdbWriteError && error.key === "exports.stickWrite.libraryUnwritable",
  );
  assert.deepEqual(db.data, before);
  assert.deepEqual([...(rekordbox.files.get("exportLibrary.db")?.data ?? [])], [1, 2, 3, 4]);
});

test("an open player library (non-empty wal) leaves export.pdb unchanged", async () => {
  const { root, db, rekordbox } = stick();
  const before = db.data.slice();
  const lib = new MemFile("exportLibrary.db", {});
  lib.data = new Uint8Array([1, 2, 3, 4]);
  rekordbox.files.set("exportLibrary.db", lib);
  const wal = new MemFile("exportLibrary.db-wal", {});
  wal.data = new Uint8Array([1]);
  rekordbox.files.set("exportLibrary.db-wal", wal);
  await assert.rejects(
    writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 7, 0)),
    /offen/,
  );
  assert.deepEqual(db.data, before);
  assert.deepEqual([...(rekordbox.files.get("exportLibrary.db")?.data ?? [])], [1, 2, 3, 4]);
  assert.equal(rekordbox.files.has("exportLibrary.db-wal"), true);
});

async function sealedPlayerLibrary(paths: string[]): Promise<Uint8Array> {
  const initSqlJs = (await import("sql.js")).default;
  const SQL = await initSqlJs({
    locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}`,
  });
  const created = new SQL.Database();
  created.run("PRAGMA page_size = 4096");
  created.run("VACUUM");
  const empty = created.export();
  created.close();
  empty[20] = 80;
  new DataView(empty.buffer, empty.byteOffset, empty.byteLength).setUint16(105, 4096 - 80);
  const db = new SQL.Database(empty);
  db.run("CREATE TABLE content (content_id INTEGER PRIMARY KEY, path TEXT)");
  db.run(`CREATE TABLE playlist (
    playlist_id INTEGER PRIMARY KEY,
    sequenceNo INTEGER,
    name TEXT,
    image_id INTEGER,
    attribute INTEGER,
    playlist_id_parent INTEGER
  )`);
  db.run("CREATE TABLE playlist_content (playlist_id INTEGER, content_id INTEGER, sequenceNo INTEGER)");
  paths.forEach((path, index) => {
    db.run("INSERT INTO content (content_id, path) VALUES (?, ?)", [index + 10, path]);
  });
  db.run(
    "INSERT INTO playlist (playlist_id, sequenceNo, name, image_id, attribute, playlist_id_parent) VALUES (1, 1, 'Existing', NULL, 0, 0)",
  );
  db.run("INSERT INTO playlist_content (playlist_id, content_id, sequenceNo) VALUES (1, 10, 1)");
  const logical = db.export();
  db.close();
  const salt = logical.slice(0, 16);
  const sealed = await encryptOneLibrary(logical, salt);
  if (!sealed) throw new Error("seal");
  return sealed;
}

test("rekordbox 7.3's sync baseline is replaced with the player library just written", async () => {
  const { root, rekordbox } = stick();
  const lib = new MemFile("exportLibrary.db", {});
  lib.data = await sealedPlayerLibrary([
    "/Contents/Night Drive.mp3",
    "/Contents/Morning Light.mp3",
  ]);
  rekordbox.files.set("exportLibrary.db", lib);
  const baseline = new MemFile("exportSyncCore.db", {});
  baseline.data = new Uint8Array([1, 2, 3]);
  rekordbox.files.set("exportSyncCore.db", baseline);
  rekordbox.files.set("exportSyncCore.db-shm", new MemFile("exportSyncCore.db-shm", {}));
  const done = await writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 8, 40));
  assert.equal(done.library, "written");
  assert.deepEqual(rekordbox.files.get("exportSyncCore.db")?.data, lib.data);
  assert.equal(rekordbox.files.has("exportSyncCore.db-shm"), false);
  assert.equal(rekordbox.files.has("exportSyncCore.db-wal"), false);
});

test("an open rekordbox 7.3 baseline blocks the write and changes nothing", async () => {
  const { root, db, rekordbox } = stick();
  const before = db.data.slice();
  const lib = new MemFile("exportLibrary.db", {});
  lib.data = await sealedPlayerLibrary([
    "/Contents/Night Drive.mp3",
    "/Contents/Morning Light.mp3",
  ]);
  rekordbox.files.set("exportLibrary.db", lib);
  const libraryBefore = lib.data.slice();
  const baseline = new MemFile("exportSyncCore.db", {});
  baseline.data = new Uint8Array([4, 5, 6]);
  rekordbox.files.set("exportSyncCore.db", baseline);
  const wal = new MemFile("exportSyncCore.db-wal", {});
  wal.data = new Uint8Array([1]);
  rekordbox.files.set("exportSyncCore.db-wal", wal);
  await assert.rejects(
    writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 8, 41)),
    (error: unknown) =>
      error instanceof LocalizedError && error.key === "library.stickWrite.blockedBusy",
  );
  assert.deepEqual(db.data, before);
  assert.deepEqual(lib.data, libraryBefore);
  assert.deepEqual([...(rekordbox.files.get("exportSyncCore.db")?.data ?? [])], [4, 5, 6]);
  assert.equal(rekordbox.files.has("exportSyncCore.db-wal"), true);
});

test("a stick with no player library drops a stale rekordbox 7.3 baseline", async () => {
  const { root, db, rekordbox } = stick();
  const baseline = new MemFile("exportSyncCore.db", {});
  baseline.data = new Uint8Array([1, 2, 3]);
  rekordbox.files.set("exportSyncCore.db", baseline);
  rekordbox.files.set("exportSyncCore.db-wal", new MemFile("exportSyncCore.db-wal", {}));
  const done = await writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 8, 42));
  assert.equal(done.library, "missing");
  assert.equal(rekordbox.files.has("exportSyncCore.db"), false);
  assert.equal(rekordbox.files.has("exportSyncCore.db-wal"), false);
  const after = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer);
  assert.deepEqual(after.playlists.find((item) => item.name === "SETBUILDER - Friday")?.trackIds, [7, 8]);
});

test("a failed sync baseline write restores export.pdb and the player library", async () => {
  const behaviour: Behaviour = {};
  const { root, db, rekordbox } = stick(behaviour);
  const lib = new MemFile("exportLibrary.db", behaviour);
  lib.data = await sealedPlayerLibrary([
    "/Contents/Night Drive.mp3",
    "/Contents/Morning Light.mp3",
  ]);
  rekordbox.files.set("exportLibrary.db", lib);
  const baseline = new MemFile("exportSyncCore.db", behaviour);
  baseline.data = new Uint8Array([7, 7, 7]);
  rekordbox.files.set("exportSyncCore.db", baseline);
  const before = db.data.slice();
  const libraryBefore = lib.data.slice();
  behaviour.onCommit = (name, data) => {
    if (name === "exportSyncCore.db") throw new Error("disk full");
    return data;
  };
  await assert.rejects(
    writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 8, 43)),
    (error: unknown) =>
      error instanceof PdbWriteError && error.key === "exports.stickWrite.libraryUnwritable",
  );
  assert.deepEqual(db.data, before);
  assert.deepEqual(lib.data, libraryBefore);
  assert.deepEqual([...(baseline.data)], [7, 7, 7]);
});

test("a player library that can take every title is written with the same count", async () => {
  const { root, db, rekordbox } = stick();
  const lib = new MemFile("exportLibrary.db", {});
  lib.data = await sealedPlayerLibrary([
    "/Contents/Night Drive.mp3",
    "/Contents/Morning Light.mp3",
  ]);
  rekordbox.files.set("exportLibrary.db", lib);
  const done = await writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 8, 30));
  assert.equal(done.trackCount, 2);
  assert.equal(done.library, "written");
  assert.equal(done.libraryTrackCount, 2);
  const after = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer);
  assert.deepEqual(after.playlists.find((item) => item.name === "SETBUILDER - Friday")?.trackIds, [7, 8]);
});

test("a player library missing a path gets a content row then the playlist", async () => {
  const { root, rekordbox } = stick();
  const lib = new MemFile("exportLibrary.db", {});
  lib.data = await sealedPlayerLibrary(["/Contents/Night Drive.mp3"]);
  rekordbox.files.set("exportLibrary.db", lib);
  const done = await writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 8, 0));
  assert.equal(done.library, "written");
  assert.equal(done.libraryTrackCount, 2);
});

test("a player-library write that fails restores export.pdb", async () => {
  const behaviour: Behaviour = {};
  const { root, db, rekordbox } = stick(behaviour);
  const lib = new MemFile("exportLibrary.db", behaviour);
  lib.data = await sealedPlayerLibrary([
    "/Contents/Night Drive.mp3",
    "/Contents/Morning Light.mp3",
  ]);
  rekordbox.files.set("exportLibrary.db", lib);
  const before = db.data.slice();
  const libraryBefore = lib.data.slice();
  let liveLibraryWrites = 0;
  behaviour.onCommit = (name, data, dirName) => {
    if (name === "exportLibrary.db" && isLiveDatabase(dirName)) {
      liveLibraryWrites += 1;
      if (liveLibraryWrites === 1) throw new Error("disk full");
    }
    return data;
  };
  await assert.rejects(
    writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 9, 0)),
    (error: unknown) =>
      error instanceof PdbWriteError && error.key === "exports.stickWrite.libraryUnwritable",
  );
  assert.deepEqual(db.data, before);
  assert.deepEqual(lib.data, libraryBefore);
});

test("refuses a set with no track on the stick and changes nothing", async () => {
  const { root, db } = stick();
  const before = db.data.slice();
  await assert.rejects(
    writeSetToStick(root, [{ name: "Nope", artists: ["Nobody"], filePath: "" }], "X"),
    /Keiner der Titel/,
  );
  assert.deepEqual(db.data, before);
  assert.equal(root.dirs.has(BACKUP_DIR), false);
});

test("a backup that does not match stops everything before the database is touched", async () => {
  const { root, db } = stick({
    onCommit: (name, data) => {
      if (!name.startsWith("export-")) return data;
      const broken = data.slice();
      broken[100] ^= 0xff;
      return broken;
    },
  });
  const before = db.data.slice();
  await assert.rejects(writeSetToStick(root, tracks, "X"), /Sicherung/);
  assert.deepEqual(db.data, before);
});

test("a write that fails leaves the original database in place", async () => {
  const { root, db } = stick({
    onCommit: (name, data) => {
      if (name === "export.pdb") throw new Error("disk full");
      return data;
    },
  });
  const before = db.data.slice();
  await assert.rejects(writeSetToStick(root, tracks, "X"), /disk full|wiederhergestellt/);
  assert.deepEqual(db.data, before);
  assert.ok(root.dirs.get(BACKUP_DIR)?.files.size);
});

test("a database that fails the check after writing is rolled back", async () => {
  let commits = 0;
  const { root, db } = stick({
    onCommit: (name, data, dirName) => {
      if (name !== "export.pdb" || !isLiveDatabase(dirName)) return data;
      commits += 1;
      if (commits > 1) return data; // the rollback itself must work
      const broken = data.slice();
      // damage a byte inside the track page
      broken[4 * 4096 + 0x30] ^= 0xff;
      return broken;
    },
  });
  const before = db.data.slice();
  await assert.rejects(writeSetToStick(root, tracks, "X"), /wiederhergestellt/);
  assert.deepEqual(db.data, before);
  assert.equal(commits, 2);
});

test("writes alternatives as a second playlist next to the set", async () => {
  const { root, db } = stick();
  const mixed = [
    { name: "Night Drive", artists: ["Ada"], filePath: "/Night Drive.mp3", role: "groove" as const },
    { name: "Morning Light", artists: ["Ada"], filePath: "", role: "safety" as const },
  ];
  const plan = await planStickWrite(root, mixed, "Friday");
  assert.equal(plan.performanceCount, 1);
  assert.equal(plan.alternativesCount, 1);
  assert.equal(plan.match.missing.length, 0);
  assert.equal(plan.alternativesMissing, 0);
  assert.equal(plan.suggestions.length, 0);
  assert.equal(plan.alternativesName, "SETBUILDER - Friday Alternativen");
  assert.equal(plan.alreadyOnStick, false);

  const done = await writeSetToStick(root, mixed, "Friday", new Date(2026, 9, 14, 2, 0, 0));
  assert.equal(done.playlistName, "SETBUILDER - Friday");
  assert.equal(done.alternativesName, "SETBUILDER - Friday Alternativen");
  assert.equal(done.trackCount, 1);
  assert.equal(done.alternativesCount, 1);
  const after = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer);
  assert.deepEqual(after.playlists.find((item) => item.name === "SETBUILDER - Friday")?.trackIds, [7]);
  assert.deepEqual(
    after.playlists.find((item) => item.name === "SETBUILDER - Friday Alternativen")?.trackIds,
    [8],
  );
});

test("a second write does not duplicate the set, it only adds missing alternatives", async () => {
  const { root, db } = stick();
  await writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 14, 2, 10, 0));
  const namesAfterFirst = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer).playlists.map(
    (item) => item.name,
  );
  assert.equal(namesAfterFirst.filter((name) => name.startsWith("SETBUILDER - Friday")).length, 1);

  const mixed = [
    { name: "Night Drive", artists: ["Ada"], filePath: "/Night Drive.mp3", role: "groove" as const },
    { name: "Morning Light", artists: ["Ada"], filePath: "", role: "safety" as const },
  ];
  const plan = await planStickWrite(root, mixed, "Friday");
  assert.equal(plan.skippedPerformance, true);
  assert.equal(plan.alreadyOnStick, false);
  assert.equal(plan.alternativesName, "SETBUILDER - Friday Alternativen");

  const done = await writeSetToStick(root, mixed, "Friday", new Date(2026, 9, 14, 2, 11, 0));
  assert.equal(done.playlistName, "SETBUILDER - Friday");
  assert.equal(done.alternativesName, "SETBUILDER - Friday Alternativen");
  const names = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer).playlists.map((item) => item.name);
  assert.equal(names.filter((name) => name === "SETBUILDER - Friday").length, 1);
  assert.ok(names.includes("SETBUILDER - Friday Alternativen"));

  await assert.rejects(writeSetToStick(root, mixed, "Friday"), /liegt schon/);
});

test("an English alternatives label does not create a second playlist", async () => {
  const { root } = stick();
  const mixed = [
    { name: "Night Drive", artists: ["Ada"], filePath: "/Night Drive.mp3", role: "groove" as const },
    { name: "Morning Light", artists: ["Ada"], filePath: "", role: "safety" as const },
  ];
  await writeSetToStick(root, mixed, "Friday", new Date(2026, 9, 14, 3, 0, 0), "Alternativen");
  const plan = await planStickWrite(root, mixed, "Friday", "Alternatives");
  assert.equal(plan.alreadyOnStick, true);
  assert.equal(plan.alternativesName, "SETBUILDER - Friday Alternativen");
});

test("keeps only the newest backups", async () => {
  const { root } = stick();
  for (let i = 1; i <= BACKUP_KEEP + 1; i += 1) {
    await writeSetToStick(
      root,
      tracks,
      `Set ${i}`,
      new Date(2026, 9, 14, 3, i, 0),
    );
  }
  const names: string[] = [];
  for await (const name of root.dirs.get(BACKUP_DIR)?.keys() ?? []) names.push(name);
  names.sort();
  assert.equal(names.length, BACKUP_KEEP);
  const newest = `export-20261014-03${String(BACKUP_KEEP + 1).padStart(2, "0")}00.pdb`;
  assert.ok(names.includes(newest));
  // Oldest of the BACKUP_KEEP+1 writes must be gone.
  assert.equal(names.includes("export-20261014-030100.pdb"), false);
  assert.deepEqual(await pruneBackups(root, 1), names.slice(0, -1));
});

test("planStickWrite drops leftover MP3 backups and keeps PDB copies", async () => {
  const { root } = stick();
  await writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 14, 3, 0, 0));
  const backup = root.dirs.get(BACKUP_DIR);
  assert.ok(backup);
  backup.files.set(
    "MP3-20261014-030000-Gilsa.mp3",
    new MemFile("MP3-20261014-030000-Gilsa.mp3", {}),
  );
  backup.files.set("ANLZ-0001506B.DAT", new MemFile("ANLZ-0001506B.DAT", {}));
  await planStickWrite(root, tracks, "Friday");
  const names: string[] = [];
  for await (const name of backup.keys()) names.push(name);
  assert.equal(names.some((name) => name.startsWith("MP3-")), false);
  assert.ok(names.some((name) => name.startsWith("export-")));
  assert.ok(names.includes("ANLZ-0001506B.DAT"));
});

test("pruneStickBackups drops MP3 copies and extra asides", async () => {
  const { root } = stick();
  await writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 14, 3, 0, 0));
  const backup = root.dirs.get(BACKUP_DIR);
  assert.ok(backup);
  backup.files.set("MP3-20261014-010000-A.mp3", new MemFile("MP3-20261014-010000-A.mp3", {}));
  backup.files.set("MP3-20261014-020000-B.mp3", new MemFile("MP3-20261014-020000-B.mp3", {}));
  for (let i = 1; i <= BACKUP_KEEP + 2; i += 1) {
    const name = `exportLibrary-aside-20261014-03${String(i).padStart(2, "0")}00.db`;
    backup.files.set(name, new MemFile(name, {}));
  }
  await pruneStickBackups(root);
  const names: string[] = [];
  for await (const name of backup.keys()) names.push(name);
  assert.equal(names.some((name) => name.startsWith("MP3-")), false);
  assert.ok(names.includes("export-20261014-030000.pdb"));
  const asides = names.filter((name) => name.startsWith("exportLibrary-aside-")).sort();
  assert.equal(asides.length, BACKUP_KEEP);
  assert.equal(asides[0], "exportLibrary-aside-20261014-030300.db");
  assert.deepEqual(await pruneMp3Backups(root), []);
});

test("updating a set changes its entries and preserves unrelated current database changes", async () => {
  const { root, db } = stick();
  await writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 14, 3, 10, 0));
  await writeSetToStick(
    root,
    [{ name: "Morning Light", artists: ["Ada"], filePath: "" }],
    "Current",
    new Date(2026, 9, 14, 3, 10, 30),
  );
  const currentBytes = db.data.slice();
  const onlyDrive = [{ name: "Night Drive", artists: ["Ada"], filePath: "/Night Drive.mp3" }];
  const done = await rewriteSetToStick(root, onlyDrive, "Friday", new Date(2026, 9, 14, 3, 11, 0));
  assert.equal(done.playlistName, "SETBUILDER - Friday");
  assert.equal(done.trackCount, 1);
  assert.equal(done.alternativesCount, 0);
  const after = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer);
  assert.deepEqual(after.playlists.find((item) => item.name === "SETBUILDER - Friday")?.trackIds, [7]);
  assert.deepEqual(after.playlists.find((item) => item.name === "SETBUILDER - Current")?.trackIds, [8]);
  const backup = root.dirs.get(BACKUP_DIR)?.files.get(done.backupName);
  assert.deepEqual(backup?.data, currentBytes);
  assert.equal(after.playlists.filter((item) => item.name === "SETBUILDER - Friday").length, 1);
});

test("rewrite also replaces the alternatives playlist when the set has Plan B", async () => {
  const { root, db } = stick();
  await writeSetToStick(
    root,
    [{ name: "Night Drive", artists: ["Ada"], filePath: "/Night Drive.mp3" }],
    "Friday",
    new Date(2026, 9, 14, 3, 12, 0),
  );
  const withAlts = [
    { name: "Night Drive", artists: ["Ada"], filePath: "/Night Drive.mp3", role: "groove" as const },
    { name: "Morning Light", artists: ["Ada"], filePath: "", role: "safety" as const },
  ];
  const done = await rewriteSetToStick(
    root,
    withAlts,
    "Friday",
    new Date(2026, 9, 14, 3, 13, 0),
    "Alternativen",
  );
  assert.equal(done.playlistName, "SETBUILDER - Friday");
  assert.equal(done.alternativesName, "SETBUILDER - Friday Alternativen");
  assert.equal(done.alternativesCount, 1);
  const after = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer);
  assert.deepEqual(after.playlists.find((item) => item.name === "SETBUILDER - Friday")?.trackIds, [7]);
  assert.deepEqual(
    after.playlists.find((item) => item.name === "SETBUILDER - Friday Alternativen")?.trackIds,
    [8],
  );
  const plan = await planStickWrite(root, withAlts, "Friday", "Alternativen");
  assert.equal(plan.playlistExists, true);
  assert.equal(plan.playlistMatches, true);
});

test("a failed targeted rewrite restores the immediate current bytes", async () => {
  const behaviour: Behaviour = {};
  const { root, db } = stick(behaviour);
  await writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 14, 4, 0, 0));
  const before = db.data.slice();
  let commits = 0;
  behaviour.onCommit = (name, data, dirName) => {
    if (name !== "export.pdb" || !isLiveDatabase(dirName)) return data;
    commits += 1;
    if (commits > 1) return data;
    const broken = data.slice();
    broken[4 * 4096 + 0x30] ^= 0xff;
    return broken;
  };
  await assert.rejects(
    rewriteSetToStick(
      root,
      [{ name: "Night Drive", artists: ["Ada"], filePath: "/Night Drive.mp3" }],
      "Friday",
      new Date(2026, 9, 14, 4, 1, 0),
    ),
    /wiederhergestellt/,
  );
  assert.deepEqual(db.data, before);
  assert.equal(commits, 2);
});

test("writes XML and M3U next to the database", async () => {
  const { root } = stick();
  const draft = {
    ...DEFAULT_SET,
    title: "Friday",
    tracks: [
      {
        id: "a",
        name: "Night Drive",
        artists: ["Ada"],
        album: "",
        durationMs: 180_000,
        uri: "",
        externalUrl: "",
        imageUrl: null,
        phase: "lift" as const,
        role: "groove" as const,
        transition: "unset" as const,
        bpm: "128",
        keyCamelot: "8A",
        note: "",
        comment: "",
        safetyAlt: "",
        filePath: "/Night Drive.mp3",
      },
    ],
  };
  const files = await writeStickSidecars(root, draft);
  assert.ok(files.includes("SETBUILDER-rekordbox.xml"));
  const xml = root.dirs.get(SIDECAR_DIR)?.files.get("SETBUILDER-rekordbox.xml");
  assert.ok(xml && new TextDecoder().decode(xml.data).includes("Night Drive"));
});

test("restores the newest backup", async () => {
  const { root, db } = stick();
  const original = db.data.slice();
  await writeSetToStick(root, tracks, "One", new Date(2026, 9, 13, 10, 0, 0));
  await writeSetToStick(root, tracks, "Two", new Date(2026, 9, 13, 11, 0, 0));
  assert.notDeepEqual(db.data, original);
  const name = await restoreLatestBackup(root);
  assert.equal(name, "export-20261013-110000.pdb");
  const names = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer).playlists.map((item) => item.name);
  assert.ok(names.includes("SETBUILDER - One") && !names.includes("SETBUILDER - Two"));

  const empty = stick();
  await assert.rejects(restoreLatestBackup(empty.root), /Sicherung/);
});

test("reads a stick playlist id and ignores an xml import", () => {
  assert.deepEqual(stickPlaylistKey("playlist:3"), { playlistId: 3, kind: "playlist" });
  assert.deepEqual(stickPlaylistKey("history:9"), { playlistId: 9, kind: "history" });
  assert.equal(stickPlaylistKey("xml:0:Friday"), null);
  assert.equal(stickPlaylistKey("playlist:0"), null);
});

test("deletes a playlist from export.pdb after a backup and leaves audio and the player library", async () => {
  const { root, db, rekordbox } = stick();
  const audio = new MemFile("Night Drive.mp3", {});
  audio.data = new Uint8Array([9, 8, 7]);
  rekordbox.files.set(audio.name, audio);
  const lib = new MemFile("exportLibrary.db", {});
  lib.data = new Uint8Array([1, 2, 3, 4]);
  rekordbox.files.set(lib.name, lib);
  const original = db.data.slice();
  const done = await deletePlaylistFromStick(root, 3, "playlist", new Date(2026, 10, 14, 4, 5, 6));
  assert.equal(done.playlistName, "Freitag");
  assert.equal(done.backupName, "export-20261114-040506.pdb");
  const after = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer);
  assert.ok(!after.playlists.some((item) => item.name === "Freitag"));
  assert.ok(after.playlists.some((item) => item.kind === "history" && item.name === "HISTORY 001"));
  assert.equal(after.tracks.length, 2);
  const backup = root.dirs.get(BACKUP_DIR)?.files.get(done.backupName);
  assert.ok(backup);
  assert.deepEqual(backup.data, original);
  assert.ok(parseRekordboxPdb(backup.data.slice().buffer as ArrayBuffer).playlists.some((item) => item.name === "Freitag"));
  assert.deepEqual([...(rekordbox.files.get("exportLibrary.db")?.data ?? [])], [1, 2, 3, 4]);
  assert.deepEqual([...(rekordbox.files.get("Night Drive.mp3")?.data ?? [])], [9, 8, 7]);
  assert.equal(rekordbox.files.has("master.db"), false);
});

test("deleting a playlist removes it from the player library and the 7.3 baseline", async () => {
  const initSqlJs = (await import("sql.js")).default;
  const SQL = await initSqlJs({
    locateFile: (file: string) => `${process.cwd()}/node_modules/sql.js/dist/${file}`,
  });
  const created = new SQL.Database();
  created.run("PRAGMA page_size = 4096");
  created.run("VACUUM");
  const empty = created.export();
  created.close();
  empty[20] = 80;
  new DataView(empty.buffer, empty.byteOffset, empty.byteLength).setUint16(105, 4096 - 80);
  const built = new SQL.Database(empty);
  built.run(`CREATE TABLE playlist (
    playlist_id INTEGER PRIMARY KEY,
    sequenceNo INTEGER,
    name TEXT,
    attribute INTEGER,
    playlist_id_parent INTEGER
  )`);
  built.run("CREATE TABLE playlist_content (playlist_id INTEGER, content_id INTEGER, sequenceNo INTEGER)");
  built.run("INSERT INTO playlist (playlist_id, sequenceNo, name, attribute, playlist_id_parent) VALUES (1, 1, 'Sets', 1, 0)");
  built.run("INSERT INTO playlist (playlist_id, sequenceNo, name, attribute, playlist_id_parent) VALUES (2, 2, 'Freitag', 0, 1)");
  built.run("INSERT INTO playlist_content (playlist_id, content_id, sequenceNo) VALUES (2, 10, 1)");
  const logical = built.export();
  built.close();
  const sealed = await encryptOneLibrary(logical, logical.slice(0, 16));
  if (!sealed) throw new Error("seal");

  const { root, db, rekordbox } = stick();
  const lib = new MemFile("exportLibrary.db", {});
  lib.data = sealed;
  rekordbox.files.set("exportLibrary.db", lib);
  const baseline = new MemFile("exportSyncCore.db", {});
  baseline.data = new Uint8Array([9, 9, 9]);
  rekordbox.files.set("exportSyncCore.db", baseline);

  const done = await deletePlaylistFromStick(root, 3, "playlist", new Date(2026, 10, 14, 4, 6, 0));
  assert.equal(done.playlistName, "Freitag");
  const after = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer);
  assert.ok(!after.playlists.some((item) => item.name === "Freitag"));
  assert.ok(after.playlists.some((item) => item.kind === "history" && item.name === "HISTORY 001"));
  assert.deepEqual(rekordbox.files.get("exportSyncCore.db")?.data, lib.data);
  const opened = await decryptOneLibrary(lib.data);
  assert.ok(opened);
  const check = new SQL.Database(opened);
  const names = check.exec("SELECT name, attribute, playlist_id_parent FROM playlist ORDER BY playlist_id");
  assert.deepEqual(names[0]?.values, [["Sets", 1, 0]]);
  check.close();
});

test("a missing playlist deletes nothing and writes no backup", async () => {
  const { root, db, rekordbox } = stick();
  const before = db.data.slice();
  await assert.rejects(deletePlaylistFromStick(root, 99, "playlist"), /nicht in der Stick-Datenbank/);
  assert.deepEqual(db.data, before);
  assert.equal(root.dirs.has(BACKUP_DIR), false);
  assert.equal(rekordbox.files.has("exportLibrary.db"), false);
});

test("a playlist delete that fails the check restores export.pdb and keeps exportLibrary.db", async () => {
  let commits = 0;
  const { root, db, rekordbox } = stick({
    onCommit: (name, data, dirName) => {
      if (name !== "export.pdb" || !isLiveDatabase(dirName)) return data;
      commits += 1;
      if (commits > 1) return data;
      const broken = data.slice();
      broken[4 * 4096 + 0x30] ^= 0xff;
      return broken;
    },
  });
  const lib = new MemFile("exportLibrary.db", {});
  lib.data = new Uint8Array([5, 5, 5]);
  rekordbox.files.set(lib.name, lib);
  const before = db.data.slice();
  await assert.rejects(deletePlaylistFromStick(root, 3, "playlist"), /wiederhergestellt/);
  assert.deepEqual(db.data, before);
  assert.equal(commits, 2);
  assert.deepEqual([...(rekordbox.files.get("exportLibrary.db")?.data ?? [])], [5, 5, 5]);
  const backups = [...(root.dirs.get(BACKUP_DIR)?.files.keys() ?? [])];
  assert.equal(backups.length, 1);
  assert.ok(backups[0]?.startsWith("export-"));
});

test("deleting a middle playlist leaves long neighbour names byte-stable", () => {
  let buffer = fixture();
  const left = "SETBUILDER - Chris le Beat - Vino Session Alternatives";
  const mid = "SETBUILDER - Chris le Beat - Stellwerk";
  const right = "SETBUILDER - Chris le Beat - Wohnzimmer Session (test) Alternativen";
  buffer = addPlaylistToPdb(buffer, { name: left, trackIds: [7] }).buffer;
  buffer = addPlaylistToPdb(buffer, { name: mid, trackIds: [8] }).buffer;
  buffer = addPlaylistToPdb(buffer, { name: right, trackIds: [7, 8] }).buffer;
  const before = parseRekordboxPdb(buffer.slice(0));
  const midId = before.playlists.find((item) => item.name === mid)?.id;
  assert.ok(midId);
  const result = deletePlaylistFromPdb(buffer, { playlistId: midId, kind: "playlist" });
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.equal(after.playlists.find((item) => item.name === left)?.name, left);
  assert.equal(after.playlists.find((item) => item.name === right)?.name, right);
  assert.ok(!after.playlists.some((item) => item.name === mid));
  assert.deepEqual(
    after.playlists.find((item) => item.name === left)?.trackIds,
    before.playlists.find((item) => item.name === left)?.trackIds,
  );
  assert.deepEqual(
    after.playlists.find((item) => item.name === right)?.trackIds,
    before.playlists.find((item) => item.name === right)?.trackIds,
  );
});

test("a truncating live writable is rolled back from RAM and keeps the backup", async () => {
  const behaviour: Behaviour = {};
  const { root, db, rekordbox } = stick(behaviour);
  const before = db.data.slice();
  let openedLive = 0;
  const live = rekordbox.files.get("export.pdb")!;
  const originalCreate = live.createWritable.bind(live);
  live.createWritable = async () => {
    openedLive += 1;
    if (openedLive === 1) {
      // Browser FSA truncates on open; abort/fail would leave an empty live file.
      live.data = new Uint8Array(0);
      throw new Error("write aborted after truncate");
    }
    return originalCreate();
  };
  await assert.rejects(deletePlaylistFromStick(root, 3, "playlist", new Date(2026, 10, 15, 1, 2, 3)), /wiederhergestellt|aborted/);
  assert.deepEqual(db.data, before);
  const backup = root.dirs.get(BACKUP_DIR)?.files.get("export-20261115-010203.pdb");
  assert.ok(backup);
  assert.deepEqual(backup.data, before);
  assert.equal(rekordbox.files.has("export.pdb.setbuilder-new"), false);
});

test("when RAM restore fails the verified backup file is put back", async () => {
  let liveWrites = 0;
  const { root, db } = stick({
    onCommit: (name, data, dirName) => {
      if (name !== "export.pdb" || !isLiveDatabase(dirName)) return data;
      liveWrites += 1;
      if (liveWrites === 1) {
        const broken = data.slice();
        broken[0] ^= 0xff;
        return broken;
      }
      if (liveWrites === 2) throw new Error("ram restore failed");
      return data;
    },
  });
  const before = db.data.slice();
  await assert.rejects(deletePlaylistFromStick(root, 3, "playlist", new Date(2026, 10, 15, 2, 0, 0)), /wiederhergestellt/);
  assert.deepEqual(db.data, before);
  assert.ok(liveWrites >= 3);
  assert.ok(root.dirs.get(BACKUP_DIR)?.files.has("export-20261115-020000.pdb"));
});

test("when both restores fail the backup stays and nothing is pruned", async () => {
  const { root, db } = stick({
    onCommit: (name, data, dirName) => {
      if (name !== "export.pdb" || !isLiveDatabase(dirName)) return data;
      const broken = data.slice();
      broken[0] ^= 0xff;
      return broken;
    },
  });
  await assert.rejects(
    deletePlaylistFromStick(root, 3, "playlist", new Date(2026, 10, 15, 3, 0, 0)),
    (error: unknown) =>
      error instanceof Error &&
      /SETBUILDER-Backup|Sicherung zurück|restoreFailed|zurückgesetzt/i.test(error.message),
  );
  const backup = root.dirs.get(BACKUP_DIR)?.files.get("export-20261115-030000.pdb");
  assert.ok(backup);
  assert.ok(parseRekordboxPdb(backup.data.slice().buffer as ArrayBuffer).playlists.some((item) => item.name === "Freitag"));
  assert.equal([...(root.dirs.get(BACKUP_DIR)?.files.keys() ?? [])].length, 1);
});

test("restoreBackup puts a named backup back over a corrupt live database", async () => {
  const { root, db } = stick();
  const original = db.data.slice();
  await writeSetToStick(root, tracks, "Safe", new Date(2026, 9, 13, 12, 0, 0));
  const name = await latestBackupName(root);
  assert.equal(name, "export-20261013-120000.pdb");
  db.data = new Uint8Array([1, 2, 3, 4]);
  const restored = await restoreBackup(root, name!);
  assert.equal(restored, name);
  assert.deepEqual(db.data, original);
  assert.ok(parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer).playlists.some((item) => item.name === "Freitag"));
});

test("prepareStickForPlayers leaves exportLibrary.db on the stick", async () => {
  const { root, rekordbox } = stick();
  const lib = new MemFile("exportLibrary.db", {});
  lib.data = new Uint8Array([9, 8, 7, 6]);
  rekordbox.files.set("exportLibrary.db", lib);
  const done = await prepareStickForPlayers(root, new Date(2026, 9, 14, 3, 0, 0));
  assert.deepEqual(done, { aside: false, backupName: null, restored: false });
  assert.deepEqual([...(rekordbox.files.get("exportLibrary.db")?.data ?? [])], [9, 8, 7, 6]);
  assert.equal(root.dirs.has(BACKUP_DIR), false);
});

test("prepareStickForPlayers does nothing when there is no OneLibrary", async () => {
  const { root } = stick();
  assert.deepEqual(await prepareStickForPlayers(root), {
    aside: false,
    backupName: null,
    restored: false,
  });
});

test("prepareStickForPlayers puts a missing player library back from the backup", async () => {
  const { root, rekordbox } = stick();
  const backup = new MemDir(BACKUP_DIR);
  const stored = new MemFile("exportLibrary-aside-20261014-030000.db", {});
  stored.data = new Uint8Array([9, 8, 7, 6]);
  backup.files.set(stored.name, stored);
  root.dirs.set(BACKUP_DIR, backup);
  rekordbox.files.set("exportLibrary.db-wal", new MemFile("exportLibrary.db-wal", {}));
  const done = await prepareStickForPlayers(root);
  assert.deepEqual(done, {
    aside: false,
    backupName: "exportLibrary-aside-20261014-030000.db",
    restored: true,
  });
  assert.deepEqual([...(rekordbox.files.get("exportLibrary.db")?.data ?? [])], [9, 8, 7, 6]);
  assert.equal(rekordbox.files.has("exportLibrary.db-wal"), false);
});

test("a stick write stores the database as a before-write and an after-write snapshot", async () => {
  const { root, db } = stick();
  const original = db.data.slice();
  await writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 5, 9));
  const snaps = root.dirs.get(BACKUP_DIR)?.dirs.get("snapshots");
  assert.ok(snaps);
  const ids = [...snaps.dirs.keys()].sort();
  assert.deepEqual(ids, ["20261013-180509", "20261013-180509-01"]);
  const before = snaps.dirs.get("20261013-180509");
  const beforeManifest = JSON.parse(
    new TextDecoder().decode(before?.files.get("snapshot.json")?.data ?? new Uint8Array()),
  ) as { kind: string; library: unknown };
  assert.equal(beforeManifest.kind, "before-write");
  assert.equal(beforeManifest.library, null);
  assert.deepEqual(before?.files.get("export.pdb")?.data, original);
  const after = snaps.dirs.get("20261013-180509-01");
  const afterManifest = JSON.parse(
    new TextDecoder().decode(after?.files.get("snapshot.json")?.data ?? new Uint8Array()),
  ) as { kind: string; playerReady: boolean };
  assert.equal(afterManifest.kind, "after-write");
  assert.equal(afterManifest.playerReady, false);
  assert.deepEqual(after?.files.get("export.pdb")?.data, db.data);
});

test("writeSetToStick appends extra tracks then writes the playlist", async () => {
  const { root, db } = stick();
  const before = parseRekordboxPdb(db.data.buffer.slice(0));
  const done = await writeSetToStick(
    root,
    [
      {
        name: "Late Ride",
        artists: ["Ada"],
        filePath: "/Contents/Ada/Floor/Late Ride.mp3",
      },
    ],
    "New",
    new Date(2026, 9, 14, 4, 0, 0),
    "Alternativen",
    [
      {
        title: "Late Ride",
        artist: "Ada",
        album: "Floor",
        key: "8A",
        bpm: "126",
        durationMs: 190_000,
        comment: "",
        filePath: "/Contents/Ada/Floor/Late Ride.mp3",
        filename: "Late Ride.mp3",
      },
    ],
  );
  assert.equal(done.trackCount, 1);
  const after = parseRekordboxPdb(db.data.buffer.slice(0));
  assert.equal(after.tracks.length, before.tracks.length + 1);
  const added = after.tracks.find((track) => track.filePath === "/Contents/Ada/Floor/Late Ride.mp3");
  assert.ok(added);
  assert.equal(added.title, "Late Ride");
  const playlist = after.playlists.find((item) => item.name === done.playlistName);
  assert.deepEqual(playlist?.trackIds, [added.id]);
});

test("a wrecked playlist tree is left unchanged", async () => {
  const wrecked = fixture({ wreckedTree: true });
  const { root, db } = stick({}, wrecked);
  const before = db.data.slice();
  await assert.rejects(
    writeSetToStick(root, tracks, "Friday", new Date(2026, 9, 13, 18, 5, 9)),
    (error: unknown) => error instanceof PdbWriteError && error.key === "exports.stickWrite.treeDamaged",
  );
  assert.deepEqual(db.data, before);
  await assert.rejects(
    rewriteSetToStick(root, tracks, "Freitag", new Date(2026, 9, 13, 18, 5, 10)),
    (error: unknown) => error instanceof PdbWriteError && error.key === "exports.stickWrite.treeDamaged",
  );
  assert.deepEqual(db.data, before);
  await assert.rejects(
    deletePlaylistFromStick(root, 3, "playlist", new Date(2026, 9, 13, 18, 5, 11)),
    (error: unknown) => error instanceof PdbWriteError && error.key === "exports.stickWrite.treeDamaged",
  );
  assert.deepEqual(db.data, before);
});
