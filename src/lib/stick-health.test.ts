import assert from "node:assert/strict";
import test from "node:test";
import {
  assessStick,
  gigStickStatus,
  inspectStick,
  primaryStickAction,
  secondaryStickActions,
  stickWriteBlocked,
  stripShowsRecheck,
  type StickActionCaps,
} from "./stick-health.ts";
import type { DirLike, FileLike } from "./rekordbox-stick-write.ts";
import { emptyPioneerPdb } from "./testing/empty-pioneer.ts";
import { fixture } from "./testing/pdb-fixture.ts";
import { inspectPlaylistTree, playlistNameIssues } from "./rekordbox-pdb.ts";
import { readFileSync } from "node:fs";

class MemoryFile implements FileLike {
  name: string;
  private data: Uint8Array;
  private lastModified?: number;
  constructor(name: string, data: Uint8Array, lastModified?: number) {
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
  async createWritable(): Promise<never> {
    throw new Error("read-only");
  }
}

class MemoryDir implements DirLike {
  name: string;
  private dirs: Map<string, MemoryDir>;
  private files: Map<string, MemoryFile>;
  constructor(
    name: string,
    dirs = new Map<string, MemoryDir>(),
    files = new Map<string, MemoryFile>(),
  ) {
    this.name = name;
    this.dirs = dirs;
    this.files = files;
  }
  putDir(name: string, dir: MemoryDir) {
    this.dirs.set(name, dir);
  }
  putFile(name: string, file: MemoryFile) {
    this.files.set(name, file);
  }
  async getDirectoryHandle(name: string) {
    const dir = this.dirs.get(name);
    if (!dir) throw new Error("NotFoundError");
    return dir;
  }
  async getFileHandle(name: string) {
    const file = this.files.get(name);
    if (!file) throw new Error("NotFoundError");
    return file;
  }
  async *keys() {
    yield* this.files.keys();
  }
  async removeEntry() {
    /* unused */
  }
}

test("a stick with only export.pdb is ready for players that read that file", () => {
  const health = assessStick({
    pioneer: "PIONEER",
    pdb: { buffer: fixture(), size: fixture().byteLength },
    libraryDb: null,
    exportExt: true,
    analysis: true,
    sidecar: false,
  });
  assert.equal(health.verdict, "ready");
  assert.ok(health.pdb.tracks >= 2);
  assert.ok(health.pdb.playlists >= 1);
  assert.equal(health.libraryDb.present, false);
});

test("a Pioneer skeleton with no tracks is empty, not broken", () => {
  const pdb = emptyPioneerPdb();
  const health = assessStick({
    pioneer: "PIONEER",
    pdb: { buffer: pdb, size: pdb.byteLength },
    libraryDb: null,
    exportExt: true,
    analysis: true,
    sidecar: false,
  });
  assert.equal(health.verdict, "empty");
  assert.equal(health.pdb.error, null);
  assert.equal(health.pdb.tracks, 0);
  assert.equal(health.pdb.playlists, 0);
  assert.equal(stickWriteBlocked(health), false);
});

test("exportLibrary.db without a known age still needs rekordbox", () => {
  const health = assessStick({
    pioneer: "PIONEER",
    pdb: { buffer: fixture(), size: fixture().byteLength },
    libraryDb: { size: 2_000_000 },
    exportExt: true,
    analysis: true,
    sidecar: true,
  });
  assert.equal(health.verdict, "needsRekordbox");
  assert.equal(health.libraryDb.present, true);
  assert.equal(health.libraryDb.synced, false);
});

test("a player library at least as new as export.pdb is ready", () => {
  const health = assessStick({
    pioneer: "PIONEER",
    pdb: { buffer: fixture(), size: fixture().byteLength, lastModified: 1 },
    libraryDb: { size: 2_000_000, lastModified: 9 },
    exportExt: true,
    analysis: true,
    sidecar: true,
  });
  assert.equal(health.verdict, "ready");
  assert.equal(health.libraryDb.synced, true);
});

test("a hidden-only PIONEER folder is a reason players miss the library", () => {
  const health = assessStick({
    pioneer: ".PIONEER",
    pdb: { buffer: fixture(), size: fixture().byteLength },
    libraryDb: null,
    exportExt: false,
    analysis: false,
    sidecar: false,
  });
  assert.equal(health.verdict, "hiddenFolder");
});

test("a missing player library with only a backup is not ready", () => {
  const health = assessStick({
    pioneer: ".PIONEER",
    pdb: { buffer: fixture(), size: fixture().byteLength },
    libraryDb: null,
    exportExt: false,
    analysis: true,
    sidecar: true,
    libraryAside: true,
  });
  assert.equal(health.verdict, "needsRekordbox");
  assert.equal(health.libraryAside, true);
  assert.equal(health.libraryDb.present, false);
});

test("a stale player library is not ready just because a backup also exists", () => {
  const health = assessStick({
    pioneer: ".PIONEER",
    pdb: { buffer: fixture(), size: fixture().byteLength, lastModified: 200 },
    libraryDb: { size: 1_000, lastModified: 50 },
    exportExt: true,
    analysis: true,
    sidecar: true,
    libraryAside: true,
  });
  assert.equal(health.libraryDb.present, true);
  assert.equal(health.libraryDb.stale, true);
  assert.equal(health.verdict, "needsRekordbox");
});

test("picking only export.pdb cannot say whether a player will find the library", () => {
  const health = assessStick({
    pioneer: "none",
    pdb: { buffer: fixture(), size: fixture().byteLength },
    libraryDb: null,
    exportExt: false,
    analysis: false,
    sidecar: false,
  });
  assert.equal(health.verdict, "incomplete");
});

test("a newer export.pdb than exportLibrary.db is the usual post-write miss", () => {
  const health = assessStick({
    pioneer: "PIONEER",
    pdb: { buffer: fixture(), size: fixture().byteLength, lastModified: 200 },
    libraryDb: { size: 1_000, lastModified: 50 },
    exportExt: false,
    analysis: false,
    sidecar: false,
  });
  assert.equal(health.verdict, "needsRekordbox");
  assert.equal(health.libraryDb.stale, true);
});

test("a missing or empty database is broken", () => {
  assert.equal(
    assessStick({
      pioneer: "none",
      pdb: null,
      libraryDb: null,
      exportExt: false,
      analysis: false,
      sidecar: false,
    }).verdict,
    "broken",
  );
  assert.equal(
    assessStick({
      pioneer: "PIONEER",
      pdb: { buffer: new ArrayBuffer(0), size: 0 },
      libraryDb: null,
      exportExt: false,
      analysis: false,
      sidecar: false,
    }).verdict,
    "broken",
  );
});

test("the stick strip uses gig verdicts a DJ can act on", () => {
  assert.equal(gigStickStatus({ verdict: "ready" }), "ready");
  assert.equal(gigStickStatus({ verdict: "ready", audioMissing: 2 }), "notSafe");
  assert.equal(gigStickStatus({ verdict: "needsRekordbox" }), "needsRekordbox");
  assert.equal(
    gigStickStatus({ verdict: "needsRekordbox" }, { rekordboxRunning: true }),
    "rekordboxHasStick",
  );
  assert.equal(gigStickStatus({ verdict: "needsRestore" }), "notSafe");
  assert.equal(gigStickStatus({ verdict: "broken" }), "notSafe");
  assert.equal(gigStickStatus({ verdict: "empty" }), "empty");
  assert.equal(gigStickStatus({ verdict: "ready" }, { rekordboxRunning: true }), "rekordboxHasStick");
  assert.equal(gigStickStatus({ verdict: "ready" }, { ejected: true }), "ejected");
});

test("playlist writes wait for a playable tree and a closed rekordbox", () => {
  assert.equal(stickWriteBlocked({ verdict: "ready" }), false);
  assert.equal(stickWriteBlocked({ verdict: "needsRekordbox" }), true);
  assert.equal(stickWriteBlocked({ verdict: "needsRestore" }), true);
  assert.equal(stickWriteBlocked({ verdict: "ready" }, true), true);
  assert.equal(stickWriteBlocked(null, true), true);
  assert.equal(stickWriteBlocked(null), false);
});

const ALL: StickActionCaps = { canPrepare: true, canEject: true, canOpenRekordbox: true };
const NONE: StickActionCaps = { canPrepare: false, canEject: false, canOpenRekordbox: false };

test("when the live library is present, rekordbox is the next step; a missing library is restored", () => {
  const base = {
    verdict: "needsRekordbox" as const,
    libraryAside: true,
    libraryDb: { present: false },
  };
  assert.equal(primaryStickAction(base, ALL), "prepare");
  assert.equal(
    primaryStickAction({ ...base, libraryAside: false }, ALL),
    "openRekordbox",
  );
  assert.equal(
    primaryStickAction({ ...base, libraryDb: { present: true } }, ALL),
    "openRekordbox",
  );
});

test("one primary action per verdict", () => {
  const at = (verdict: Parameters<typeof primaryStickAction>[0]["verdict"], libraryAside = false) => ({
    verdict,
    libraryAside,
  });
  assert.equal(primaryStickAction(at("ready"), ALL), null);
  assert.equal(primaryStickAction(at("ready", true), ALL), null);
  assert.equal(primaryStickAction(at("needsRekordbox"), ALL), "prepare");
  assert.equal(primaryStickAction(at("broken"), ALL), "openRekordbox");
  assert.equal(primaryStickAction(at("needsRestore"), ALL), null);
  assert.equal(
    primaryStickAction(at("needsRestore"), { ...ALL, canRestoreSnapshot: true }),
    "restoreSnapshot",
  );
  assert.equal(primaryStickAction(at("hiddenFolder"), ALL), "openRekordbox");
  assert.equal(primaryStickAction(at("hiddenFolder", true), ALL), "openRekordbox");
  assert.equal(primaryStickAction(at("empty"), ALL), null);
  assert.equal(primaryStickAction(at("incomplete"), ALL), null);
});

test("the primary action falls back when a capability is missing", () => {
  const files = { ...NONE, canOpenRekordbox: true };
  // Only export.pdb picked: we cannot move exportLibrary.db, rekordbox is the way.
  assert.equal(primaryStickAction({ verdict: "needsRekordbox", libraryAside: false }, files), "openRekordbox");
  assert.equal(primaryStickAction({ verdict: "needsRekordbox", libraryAside: false }, NONE), null);
  assert.equal(primaryStickAction({ verdict: "ready", libraryAside: false }, NONE), null);
  assert.equal(primaryStickAction({ verdict: "broken", libraryAside: false }, NONE), null);
  // No rekordbox installed: eject and try the player anyway.
  assert.equal(
    primaryStickAction({ verdict: "hiddenFolder", libraryAside: false }, { ...ALL, canOpenRekordbox: false }),
    "eject",
  );
  assert.equal(
    primaryStickAction({ verdict: "hiddenFolder", libraryAside: true }, { ...ALL, canEject: false }),
    "openRekordbox",
  );
});

test("on the import path, eject stays secondary when the stick is ready", () => {
  const caps = { ...ALL, canRestore: false };
  const health = { verdict: "ready" as const, libraryAside: false };
  assert.equal(primaryStickAction(health, caps, { deprioritizeEject: true }), null);
  assert.deepEqual(secondaryStickActions(health, caps, { deprioritizeEject: true }), [
    "eject",
    "openRekordbox",
  ]);
});

test("secondary actions never repeat the primary and only restore when a backup exists", () => {
  const caps = { ...ALL, canRestore: true };
  assert.deepEqual(secondaryStickActions({ verdict: "ready", libraryAside: false }, caps), [
    "eject",
    "openRekordbox",
  ]);
  assert.deepEqual(secondaryStickActions({ verdict: "ready", libraryAside: true }, caps), [
    "eject",
    "openRekordbox",
    "restore",
  ]);
  assert.deepEqual(secondaryStickActions({ verdict: "needsRekordbox", libraryAside: false }, caps), [
    "eject",
    "openRekordbox",
  ]);
  assert.deepEqual(secondaryStickActions({ verdict: "broken", libraryAside: false }, caps), ["eject"]);
  assert.deepEqual(
    secondaryStickActions({ verdict: "ready", libraryAside: true }, { ...caps, canRestore: false }),
    ["eject", "openRekordbox"],
  );
  assert.deepEqual(secondaryStickActions({ verdict: "empty", libraryAside: false }, { ...NONE, canRestore: false }), []);
  assert.deepEqual(
    secondaryStickActions(
      { verdict: "needsRestore", libraryAside: true },
      { ...ALL, canRestore: true, canRestoreSnapshot: true },
    ),
    ["eject"],
  );
});

test("the strip shows Recheck when the visible sentence names it", () => {
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      detailsOpen: false,
      primary: "openRekordbox",
      gig: "needsRekordbox",
      verdict: "needsRekordbox",
    }),
    true,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      detailsOpen: true,
      primary: "openRekordbox",
      gig: "needsRekordbox",
      verdict: "needsRekordbox",
    }),
    true,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      detailsOpen: false,
      primary: "prepare",
      gig: "needsRekordbox",
      verdict: "needsRekordbox",
    }),
    false,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      detailsOpen: false,
      primary: null,
      gig: "ready",
      verdict: "ready",
    }),
    false,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      detailsOpen: true,
      primary: null,
      gig: "ready",
      verdict: "ready",
    }),
    false,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      detailsOpen: false,
      primary: null,
      gig: "empty",
      verdict: "empty",
    }),
    true,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      detailsOpen: true,
      primary: null,
      gig: "empty",
      verdict: "empty",
    }),
    true,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      detailsOpen: false,
      primary: "openRekordbox",
      gig: "notSafe",
      verdict: "hiddenFolder",
    }),
    true,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      detailsOpen: true,
      primary: null,
      gig: "notSafe",
      verdict: "needsRestore",
      restore: "none",
    }),
    true,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      detailsOpen: true,
      primary: "restoreSnapshot",
      gig: "notSafe",
      verdict: "needsRestore",
      restore: "ready",
    }),
    false,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      rekordboxRunning: true,
      gig: "rekordboxHasStick",
      verdict: "needsRekordbox",
    }),
    true,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      ejected: true,
      gig: "ejected",
      verdict: "ready",
    }),
    true,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      waitingRecheck: true,
      gig: "needsRekordbox",
      verdict: "needsRekordbox",
    }),
    true,
  );
  assert.equal(
    stripShowsRecheck({
      canRecheck: true,
      detailsOpen: false,
      deferPrimaryAction: true,
      primary: "openRekordbox",
      gig: "needsRekordbox",
      verdict: "needsRekordbox",
    }),
    false,
  );
});

test("inspectStick still reports a locked player library instead of treating it as missing", async () => {
  const busy = Object.assign(new Error("resource busy or locked, open"), { code: "EBUSY" });
  class LockedLibrary extends MemoryFile {
    override async getFile(): Promise<never> {
      throw busy;
    }
  }
  const rekordbox = new MemoryDir("rekordbox");
  rekordbox.putFile("export.pdb", new MemoryFile("export.pdb", new Uint8Array(fixture()), 200));
  rekordbox.putFile("exportLibrary.db", new LockedLibrary("exportLibrary.db", new Uint8Array(80), 50));
  const pioneer = new MemoryDir("PIONEER");
  pioneer.putDir("rekordbox", rekordbox);
  const root = new MemoryDir("STICK");
  root.putDir("PIONEER", pioneer);

  const health = await inspectStick(root);
  assert.equal(health.pdb.present, true);
  assert.equal(health.libraryDb.present, true);
  assert.ok(health.pdb.playlists >= 1);
});

test("inspectStick retries a briefly busy export.pdb", async () => {
  let hits = 0;
  class FlakyPdb extends MemoryFile {
    override async getFile() {
      hits += 1;
      if (hits < 3) {
        throw Object.assign(new Error("resource busy or locked, open"), { code: "EBUSY" });
      }
      return super.getFile();
    }
  }
  const rekordbox = new MemoryDir("rekordbox");
  rekordbox.putFile("export.pdb", new FlakyPdb("export.pdb", new Uint8Array(fixture()), 200));
  const pioneer = new MemoryDir("PIONEER");
  pioneer.putDir("rekordbox", rekordbox);
  const root = new MemoryDir("STICK");
  root.putDir("PIONEER", pioneer);

  const health = await inspectStick(root);
  assert.equal(health.pdb.present, true);
  assert.ok(hits >= 3);
});

test("inspectStick reads PIONEER/rekordbox and flags a player library", async () => {
  const rekordbox = new MemoryDir("rekordbox");
  rekordbox.putFile("export.pdb", new MemoryFile("export.pdb", new Uint8Array(fixture()), 200));
  rekordbox.putFile(
    "exportLibrary.db",
    new MemoryFile("exportLibrary.db", new Uint8Array(80), 50),
  );
  const pioneer = new MemoryDir("PIONEER");
  pioneer.putDir("rekordbox", rekordbox);
  pioneer.putDir("USBANLZ", new MemoryDir("USBANLZ"));
  const root = new MemoryDir("STICK");
  root.putDir("PIONEER", pioneer);
  root.putDir("SETBUILDER", new MemoryDir("SETBUILDER"));

  const health = await inspectStick(root);
  assert.equal(health.verdict, "needsRekordbox");
  assert.equal(health.pioneer, "PIONEER");
  assert.equal(health.libraryDb.stale, true);
  assert.equal(health.analysis, true);
  assert.equal(health.sidecar, true);
  assert.ok(health.pdb.playlists >= 1);
});

test("a wrecked playlist tree is never ready, even with a current player library", () => {
  const buffer = fixture({ wreckedTree: true });
  const health = assessStick({
    pioneer: "PIONEER",
    pdb: {
      buffer,
      size: buffer.byteLength,
      lastModified: 1,
    },
    libraryDb: { size: 2_000_000, lastModified: 9 },
    exportExt: true,
    analysis: true,
    sidecar: true,
  });
  assert.equal(health.verdict, "needsRestore");
  assert.equal(health.tree.ok, false);
  assert.ok(health.tree.issues.includes("placeholderName"));
  assert.ok(health.tree.issues.includes("nulName"));
  assert.ok(health.tree.issues.includes("wildId"));
  assert.ok(health.tree.issues.includes("leftoverRow"));
  assert.ok(health.tree.issues.includes("duplicateId"));
});

test("LE_BACKUP wreck samples fail the playlist-name checks", () => {
  const wreck = JSON.parse(
    readFileSync(new URL("./testing/le-backup-wreck-playlists.json", import.meta.url), "utf8"),
  ) as { samples: Array<{ id: number; name: string }> };
  assert.ok(wreck.samples.length > 0);
  assert.ok(wreck.samples.every((sample) => playlistNameIssues(sample.name, sample.id).length > 0));
});

test("inspectPlaylistTree accepts a clean Pioneer-style fixture", () => {
  assert.deepEqual(inspectPlaylistTree(fixture()), { ok: true, issues: [] });
});

test("inspectStick still flags a wrecked tree when a summary is already known", async () => {
  const rekordbox = new MemoryDir("rekordbox");
  rekordbox.putFile(
    "export.pdb",
    new MemoryFile("export.pdb", new Uint8Array(fixture({ wreckedTree: true })), 200),
  );
  rekordbox.putFile(
    "exportLibrary.db",
    new MemoryFile("exportLibrary.db", new Uint8Array(2_000_000), 400),
  );
  const pioneer = new MemoryDir("PIONEER");
  pioneer.putDir("rekordbox", rekordbox);
  const root = new MemoryDir("STICK");
  root.putDir("PIONEER", pioneer);

  const health = await inspectStick(root, { tracks: 2, playlists: 7, names: ["USG"] });
  assert.equal(health.verdict, "needsRestore");
  assert.equal(health.tree.ok, false);
});
