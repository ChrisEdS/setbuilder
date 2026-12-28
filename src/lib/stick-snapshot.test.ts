import assert from "node:assert/strict";
import test from "node:test";
import { addPlaylistToPdb } from "./rekordbox-pdb-write.ts";
import { parseRekordboxPdb } from "./rekordbox-pdb.ts";
import { BACKUP_DIR, type DirLike, type FileLike } from "./rekordbox-stick-write.ts";
import { fixture } from "./testing/pdb-fixture.ts";
import {
  SNAPSHOT_DIR,
  captureStickSnapshot,
  chooseSnapshotId,
  snapshotRestorable,
  visibleRestorableSnapshots,
  migrateLooseBackups,
  restoreStickSnapshot,
  listStickSnapshots,
  type StickSnapshotInfo,
} from "./stick-snapshot.ts";

let clock = 1_700_000_000_000;

class MemFile implements FileLike {
  data = new Uint8Array(0);
  mtime = 0;
  name: string;
  constructor(name: string) {
    this.name = name;
  }
  async getFile() {
    const copy = this.data.slice();
    return {
      size: copy.byteLength,
      lastModified: this.mtime,
      arrayBuffer: async () => copy.buffer as ArrayBuffer,
    };
  }
  async createWritable() {
    let pending: Uint8Array | null = null;
    return {
      write: async (data: ArrayBuffer | Uint8Array) => {
        const chunk = new Uint8Array(data instanceof Uint8Array ? data : new Uint8Array(data)).slice();
        if (!pending) {
          pending = chunk;
          return;
        }
        const merged = new Uint8Array(pending.length + chunk.length);
        merged.set(pending, 0);
        merged.set(chunk, pending.length);
        pending = merged;
      },
      close: async () => {
        if (!pending) return;
        this.data = pending.slice();
        this.mtime = ++clock;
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
    if (this.files.has(name)) throw new Error("NotFoundError");
    let dir = this.dirs.get(name);
    if (!dir) {
      if (!options?.create) throw new Error("NotFoundError");
      dir = new MemDir(name);
      this.dirs.set(name, dir);
    }
    return dir;
  }
  async getFileHandle(name: string, options?: { create?: boolean }) {
    if (this.dirs.has(name)) throw new Error("NotFoundError");
    let file = this.files.get(name);
    if (!file) {
      if (!options?.create) throw new Error("NotFoundError");
      file = new MemFile(name);
      this.files.set(name, file);
    }
    return file;
  }
  async *keys() {
    for (const name of this.dirs.keys()) yield name;
    for (const name of this.files.keys()) yield name;
  }
  async removeEntry(name: string) {
    this.files.delete(name);
    this.dirs.delete(name);
  }
}

function stick(pdb: Uint8Array = new Uint8Array(fixture()), library?: Uint8Array) {
  const root = new MemDir("STICK");
  const pioneer = new MemDir("PIONEER");
  const rekordbox = new MemDir("rekordbox");
  root.dirs.set("PIONEER", pioneer);
  pioneer.dirs.set("rekordbox", rekordbox);
  const db = new MemFile("export.pdb");
  db.data = pdb.slice();
  db.mtime = ++clock;
  rekordbox.files.set("export.pdb", db);
  if (library) {
    const lib = new MemFile("exportLibrary.db");
    lib.data = library.slice();
    lib.mtime = ++clock;
    rekordbox.files.set("exportLibrary.db", lib);
  }
  return { root, rekordbox, db };
}

function info(partial: Partial<StickSnapshotInfo> & Pick<StickSnapshotInfo, "id">): StickSnapshotInfo {
  return {
    kind: "before-write",
    playerReady: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    tracks: 2,
    playlists: 1,
    hasLibrary: true,
    complete: true,
    ...partial,
  };
}

test("a damaged snapshot is not restorable as playable", () => {
  assert.equal(snapshotRestorable(info({ id: "ok", playerReady: true })), true);
  assert.equal(
    snapshotRestorable(info({ id: "bad", playerReady: true, treeOk: false })),
    false,
  );
  assert.equal(snapshotRestorable(info({ id: "empty", playlists: 0 })), false);
  assert.equal(snapshotRestorable(info({ id: "partial", complete: false })), false);
});

test("visibleRestorableSnapshots keeps mixed restorable rows and hides the rest", () => {
  const visible = visibleRestorableSnapshots(
    [
      info({ id: "ok", playerReady: true }),
      info({ id: "empty", playlists: 0 }),
      info({ id: "partial", complete: false }),
      info({ id: "damaged", treeOk: false }),
      info({ id: "also-ok", kind: "before-write" }),
    ],
    true,
  );
  assert.deepEqual(
    visible.map((item) => item.id),
    ["ok", "also-ok"],
  );
});

test("visibleRestorableSnapshots skips a PDB-only snapshot when the stick has a player library", () => {
  const list = [
    info({ id: "pair", hasLibrary: true }),
    info({ id: "pdb-only", hasLibrary: false }),
  ];
  assert.deepEqual(
    visibleRestorableSnapshots(list, true).map((item) => item.id),
    ["pair"],
  );
  assert.deepEqual(
    visibleRestorableSnapshots(list, false).map((item) => item.id),
    ["pair", "pdb-only"],
  );
});

test("visibleRestorableSnapshots hides damaged and incomplete rows", () => {
  assert.deepEqual(
    visibleRestorableSnapshots(
      [
        info({ id: "damaged", playerReady: true, treeOk: false }),
        info({ id: "partial", complete: false }),
        info({ id: "empty", playlists: 0 }),
      ],
      false,
    ),
    [],
  );
});

test("visibleRestorableSnapshots returns empty when nothing can be put back", () => {
  assert.deepEqual(visibleRestorableSnapshots([], true), []);
  assert.deepEqual(
    visibleRestorableSnapshots([info({ id: "pdb-only", hasLibrary: false })], true),
    [],
  );
});

test("chooseSnapshotId prefers a player-ready pair over a newer before-write", () => {
  const picked = chooseSnapshotId(
    [
      info({ id: "20260101-000000", kind: "player-ready", playerReady: true }),
      info({ id: "20260102-000000", kind: "before-write" }),
    ],
    true,
  );
  assert.equal(picked, "20260101-000000");
});

test("chooseSnapshotId skips a database-only snapshot when the stick has a player library", () => {
  const picked = chooseSnapshotId(
    [
      info({ id: "20260101-000000", kind: "before-write", hasLibrary: true }),
      info({ id: "20260102-000000", kind: "before-write", hasLibrary: false }),
    ],
    true,
  );
  assert.equal(picked, "20260101-000000");
  assert.equal(
    chooseSnapshotId([info({ id: "20260102-000000", hasLibrary: false })], false),
    "20260102-000000",
  );
});

test("capture keeps three player-ready snapshots and five write snapshots", async () => {
  const { root } = stick();
  let bytes = new Uint8Array(fixture());
  for (let index = 0; index < 4; index += 1) {
    await captureStickSnapshot(root, "player-ready", {
      now: new Date(2026, 0, 1, 0, 0, index),
      pdb: bytes,
      library: null,
    });
    bytes = new Uint8Array(
      addPlaylistToPdb(bytes.slice().buffer as ArrayBuffer, {
        name: `Extra ${index}`,
        trackIds: [7],
      }).buffer,
    );
  }
  for (let index = 0; index < 6; index += 1) {
    await captureStickSnapshot(root, "before-write", {
      now: new Date(2026, 0, 1, 0, 0, 10 + index),
      pdb: bytes,
      library: null,
    });
  }
  const ids = (await listStickSnapshots(root)).map((item) => item.id);
  assert.deepEqual(ids, [
    "20260101-000001",
    "20260101-000002",
    "20260101-000003",
    "20260101-000011",
    "20260101-000012",
    "20260101-000013",
    "20260101-000014",
    "20260101-000015",
  ]);
});

test("a later clean load promotes the matching after-write instead of copying it again", async () => {
  const { root } = stick();
  const pdb = new Uint8Array(fixture());
  const library = new Uint8Array([4, 5, 6]);
  const written = await captureStickSnapshot(root, "after-write", {
    now: new Date(2026, 3, 2, 1, 2, 3),
    pdb,
    library,
  });
  const ready = await captureStickSnapshot(root, "player-ready", {
    now: new Date(2026, 3, 2, 2, 0, 0),
    pdb,
    library,
  });
  assert.equal(ready, written);
  const list = await listStickSnapshots(root);
  assert.equal(list.length, 1);
  assert.equal(list[0]?.kind, "player-ready");
  assert.equal(list[0]?.playerReady, true);
  assert.equal(list[0]?.hasLibrary, true);
});

test("loose backup files become one snapshot and stay in place", async () => {
  const { root } = stick();
  const backup = new MemDir(BACKUP_DIR);
  root.dirs.set(BACKUP_DIR, backup);
  const pdb = new MemFile("export-20260301-120000.pdb");
  pdb.data = new Uint8Array(fixture());
  const library = new MemFile("exportLibrary-20260301-120000.db");
  library.data = new Uint8Array([7, 7, 7]);
  backup.files.set(pdb.name, pdb);
  backup.files.set(library.name, library);
  const made = await migrateLooseBackups(root);
  assert.deepEqual(made, ["20260301-120000"]);
  assert.equal(backup.files.has(pdb.name), true);
  assert.equal(backup.files.has(library.name), true);
  const list = await listStickSnapshots(root);
  assert.equal(list[0]?.kind, "before-write");
  assert.equal(list[0]?.playerReady, false);
  assert.equal(list[0]?.hasLibrary, true);
  assert.equal(list[0]?.playlists > 0, true);
  assert.deepEqual(await migrateLooseBackups(root), []);
});

test("restore puts the paired snapshot back and drops write leftovers", async () => {
  const original = new Uint8Array(fixture());
  const library = new Uint8Array([1, 2, 3, 4]);
  const { root, rekordbox, db } = stick(original, library);
  const next = new Uint8Array(
    addPlaylistToPdb(original.slice().buffer as ArrayBuffer, {
      name: "Extra",
      trackIds: [7],
    }).buffer,
  );
  const savedLibrary = new Uint8Array([9, 9, 9]);
  const id = await captureStickSnapshot(root, "player-ready", {
    now: new Date(2026, 4, 5, 6, 7, 8),
    pdb: next,
    library: savedLibrary,
  });
  db.data = original.slice();
  rekordbox.files.set("exportLibrary.db-wal", new MemFile("exportLibrary.db-wal"));
  rekordbox.files.set("export.pdb.setbuilder-new", new MemFile("export.pdb.setbuilder-new"));
  const restored = await restoreStickSnapshot(root, id ?? undefined);
  assert.equal(restored.id, id);
  const names = parseRekordboxPdb(db.data.slice().buffer as ArrayBuffer).playlists.map((item) => item.name);
  assert.ok(names.includes("Extra"));
  assert.deepEqual(rekordbox.files.get("exportLibrary.db")?.data, savedLibrary);
  assert.deepEqual(rekordbox.files.get("exportSyncCore.db")?.data, savedLibrary);
  assert.equal(rekordbox.files.has("exportLibrary.db-wal"), false);
  assert.equal(rekordbox.files.has("export.pdb.setbuilder-new"), false);
});

test("restore copies the snapshot library onto the rekordbox 7.3 baseline", async () => {
  const original = new Uint8Array(fixture());
  const library = new Uint8Array([1, 2, 3, 4]);
  const { root, rekordbox } = stick(original, library);
  const baseline = new MemFile("exportSyncCore.db");
  baseline.data = new Uint8Array([9, 9, 9]);
  rekordbox.files.set("exportSyncCore.db", baseline);
  rekordbox.files.set("exportSyncCore.db-shm", new MemFile("exportSyncCore.db-shm"));
  const savedLibrary = new Uint8Array([4, 5, 6]);
  const id = await captureStickSnapshot(root, "player-ready", {
    now: new Date(2026, 7, 1, 0, 0, 0),
    pdb: original,
    library: savedLibrary,
  });
  await restoreStickSnapshot(root, id ?? undefined);
  assert.deepEqual(rekordbox.files.get("exportLibrary.db")?.data, savedLibrary);
  assert.deepEqual(rekordbox.files.get("exportSyncCore.db")?.data, savedLibrary);
  assert.equal(rekordbox.files.has("exportSyncCore.db-shm"), false);
});

test("restore drops a leftover baseline when the snapshot has no player library", async () => {
  const original = new Uint8Array(fixture());
  const { root, rekordbox } = stick(original);
  const baseline = new MemFile("exportSyncCore.db");
  baseline.data = new Uint8Array([1, 1, 1]);
  rekordbox.files.set("exportSyncCore.db", baseline);
  const id = await captureStickSnapshot(root, "player-ready", {
    now: new Date(2026, 7, 2, 0, 0, 0),
    pdb: original,
    library: null,
  });
  await restoreStickSnapshot(root, id ?? undefined);
  assert.equal(rekordbox.files.has("exportLibrary.db"), false);
  assert.equal(rekordbox.files.has("exportSyncCore.db"), false);
});

test("restore leaves the stick alone while rekordbox still holds the baseline open", async () => {
  const original = new Uint8Array(fixture());
  const library = new Uint8Array([1, 2, 3, 4]);
  const { root, rekordbox, db } = stick(original, library);
  const baseline = new MemFile("exportSyncCore.db");
  baseline.data = library.slice();
  rekordbox.files.set("exportSyncCore.db", baseline);
  const wal = new MemFile("exportSyncCore.db-wal");
  wal.data = new Uint8Array([1]);
  rekordbox.files.set("exportSyncCore.db-wal", wal);
  const id = await captureStickSnapshot(root, "player-ready", {
    now: new Date(2026, 7, 3, 0, 0, 0),
    pdb: original,
    library: new Uint8Array([8, 8, 8]),
  });
  await assert.rejects(restoreStickSnapshot(root, id ?? undefined), /offen/);
  assert.deepEqual(db.data, original);
  assert.deepEqual(rekordbox.files.get("exportLibrary.db")?.data, library);
  assert.deepEqual(rekordbox.files.get("exportSyncCore.db")?.data, library);
});

test("a snapshot the player cannot read is not written onto the stick", async () => {
  const original = new Uint8Array(fixture());
  const library = new Uint8Array([1, 2, 3, 4]);
  const { root, db, rekordbox } = stick(original, library);
  const id = await captureStickSnapshot(root, "before-write", {
    now: new Date(2026, 5, 1, 0, 0, 0),
    pdb: new Uint8Array(64),
    library: new Uint8Array([8, 8]),
  });
  const baseline = new MemFile("exportSyncCore.db");
  baseline.data = new Uint8Array([5, 5, 5]);
  rekordbox.files.set("exportSyncCore.db", baseline);
  await assert.rejects(restoreStickSnapshot(root, id ?? undefined), /kein vollständiger Stand/);
  assert.deepEqual(db.data, original);
  assert.deepEqual(rekordbox.files.get("exportLibrary.db")?.data, library);
  assert.deepEqual(rekordbox.files.get("exportSyncCore.db")?.data, new Uint8Array([5, 5, 5]));
});

test("a snapshot missing its player library is not written onto the stick", async () => {
  const original = new Uint8Array(fixture());
  const library = new Uint8Array([1, 2, 3, 4]);
  const { root, db, rekordbox } = stick(original, library);
  const id = await captureStickSnapshot(root, "player-ready", {
    now: new Date(2026, 6, 1, 0, 0, 0),
    pdb: original,
    library: new Uint8Array([3, 3, 3]),
  });
  const dir = root.dirs.get(BACKUP_DIR)?.dirs.get(SNAPSHOT_DIR)?.dirs.get(id ?? "");
  dir?.files.delete("exportLibrary.db");
  await assert.rejects(restoreStickSnapshot(root, id ?? undefined), /kein vollständiger Stand/);
  assert.deepEqual(db.data, original);
  assert.deepEqual(rekordbox.files.get("exportLibrary.db")?.data, library);
});

test("chooseSnapshotId skips a damaged tree even when it was marked player-ready", () => {
  const picked = chooseSnapshotId(
    [
      info({
        id: "20261226-172100",
        kind: "player-ready",
        playerReady: true,
        treeOk: false,
      }),
      info({
        id: "20261224-035729",
        kind: "player-ready",
        playerReady: true,
        treeOk: true,
      }),
    ],
    true,
  );
  assert.equal(picked, "20261224-035729");
});

test("a wrecked tree cannot be captured as player-ready", async () => {
  const wrecked = new Uint8Array(fixture({ wreckedTree: true }));
  const { root } = stick(wrecked, new Uint8Array([1, 2, 3]));
  const id = await captureStickSnapshot(root, "player-ready", {
    now: new Date(2026, 11, 26, 17, 21, 0),
    pdb: wrecked,
    library: new Uint8Array([1, 2, 3]),
  });
  assert.equal(id, null);
});

test("listing demotes a player-ready snapshot whose playlist tree is damaged", async () => {
  const original = new Uint8Array(fixture());
  const wrecked = new Uint8Array(fixture({ wreckedTree: true }));
  const { root } = stick(original, new Uint8Array([1, 2, 3]));
  const id = await captureStickSnapshot(root, "before-write", {
    now: new Date(2026, 11, 26, 17, 21, 0),
    pdb: wrecked,
    library: new Uint8Array([1, 2, 3]),
  });
  const listed = await listStickSnapshots(root);
  const item = listed.find((entry) => entry.id === id);
  assert.equal(item?.treeOk, false);
  assert.equal(item?.playerReady, false);
});

test("restore refuses a snapshot whose playlist tree is damaged", async () => {
  const original = new Uint8Array(fixture());
  const wrecked = new Uint8Array(fixture({ wreckedTree: true }));
  const library = new Uint8Array([1, 2, 3, 4]);
  const { root, db } = stick(original, library);
  const id = await captureStickSnapshot(root, "before-write", {
    now: new Date(2026, 11, 26, 17, 22, 0),
    pdb: wrecked,
    library,
  });
  await assert.rejects(restoreStickSnapshot(root, id ?? undefined), /kein vollständiger Stand/);
  assert.deepEqual(db.data, original);
});
