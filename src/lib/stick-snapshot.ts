/**
 * A player snapshot is one moment of export.pdb and exportLibrary.db together.
 * Restoring a snapshot puts that pair back, then checks the stick the way the
 * health card does. exportSyncCore.db is then matched to the restored library
 * so rekordbox 7.3 does not merge against a newer baseline. Audio files are left alone.
 *
 * Kinds:
 *   player-ready — the stick loaded clean, or a later load matched this pair
 *   before-write — taken immediately before a playlist write or delete
 *   after-write  — the bytes that landed; promoted to player-ready on the next clean load
 */

import { BACKUP_DIR, BACKUP_DIR_LEGACY } from "@/lib/brand";
import type { DirLike, FileLike } from "@/lib/rekordbox-stick-write";
import { inspectPlaylistTree, parseRekordboxPdb } from "@/lib/rekordbox-pdb";
import { PdbWriteError } from "@/lib/rekordbox-pdb-write";
import type { MessageKey } from "@/lib/i18n/core";
import { inspectStick, type StickHealth } from "@/lib/stick-health";
import { withStickMutation } from "@/lib/stick-write-guard";

export const SNAPSHOT_DIR = "snapshots";
export const PLAYER_READY_KEEP = 3;
export const WRITE_SNAPSHOT_KEEP = 5;

const SNAPSHOT_ID_RE = /^\d{8}-\d{6}(?:-\d{2})?$/;
const LOOSE_PDB_RE = /^export-(\d{8}-\d{6})\.pdb$/;
const LEFTOVERS = [
  "export.pdb.setbuilder-new",
  "exportLibrary.db.setbuilder-new",
  "exportLibrary.db-wal",
  "exportLibrary.db-shm",
] as const;
const SYNC_BASELINE = "exportSyncCore.db";
const SYNC_SIDECARS = ["exportSyncCore.db-wal", "exportSyncCore.db-shm"] as const;

export type SnapshotKind = "player-ready" | "before-write" | "after-write";

export type StickSnapshotInfo = {
  id: string;
  kind: SnapshotKind;
  playerReady: boolean;
  createdAt: string;
  tracks: number;
  playlists: number;
  hasLibrary: boolean;
  /** Manifest and the files it names are present and the sizes match. */
  complete: boolean;
  /** Playlist tree is rekordbox-safe. Missing on older list rows means unknown. */
  treeOk?: boolean;
};

type FileStamp = { bytes: number; sha256: string };

type Manifest = {
  version: 1;
  kind: SnapshotKind;
  playerReady: boolean;
  createdAt: string;
  tracks: number;
  playlists: number;
  pdb: FileStamp;
  library: FileStamp | null;
};

type CaptureOptions = {
  now?: Date;
  /** Live database bytes. When omitted, the file on the stick is read. */
  pdb?: Uint8Array;
  /**
   * Player-library bytes. `null` means the stick has none.
   * Omit to read whatever is on the stick now.
   */
  library?: Uint8Array | null;
};

function snapshotError(key: MessageKey, german: string): PdbWriteError {
  return new PdbWriteError(key, undefined, german);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function stamp(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(
    date.getHours(),
  )}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
}

function bufferOf(data: Uint8Array): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index]);
}

async function sha256(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bufferOf(data));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function child(dir: DirLike, name: string): Promise<DirLike | null> {
  try {
    return await dir.getDirectoryHandle(name);
  } catch {
    return null;
  }
}

async function file(dir: DirLike, name: string): Promise<FileLike | null> {
  try {
    return await dir.getFileHandle(name);
  } catch {
    return null;
  }
}

async function readBytes(handle: FileLike): Promise<Uint8Array> {
  return new Uint8Array(await (await handle.getFile()).arrayBuffer());
}

async function writeBytes(handle: FileLike, data: Uint8Array): Promise<void> {
  const writable = await handle.createWritable();
  try {
    await writable.write(data);
    await writable.close();
  } catch (error) {
    await writable.abort?.().catch(() => undefined);
    throw error;
  }
}

async function writeVerified(dir: DirLike, name: string, data: Uint8Array): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  await writeBytes(handle, data);
  const back = await readBytes(handle);
  if (!sameBytes(back, data)) {
    throw snapshotError(
      "exports.stickWrite.snapshotFailed",
      "Der spielbare Stand konnte nicht gesichert werden. Es wurde nichts verändert.",
    );
  }
}

async function entryNames(dir: DirLike): Promise<string[]> {
  if (!dir.keys) return [];
  const names: string[] = [];
  for await (const name of dir.keys()) names.push(name);
  return names;
}

function summarize(pdb: Uint8Array): { tracks: number; playlists: number } {
  try {
    const library = parseRekordboxPdb(bufferOf(pdb.slice()));
    let playlists = 0;
    for (const set of library.playlists) if (set.kind === "playlist") playlists += 1;
    return { tracks: library.tracks.length, playlists };
  } catch {
    return { tracks: 0, playlists: 0 };
  }
}

async function fileStamp(data: Uint8Array): Promise<FileStamp> {
  return { bytes: data.byteLength, sha256: await sha256(data) };
}

function newest<T extends { id: string }>(items: readonly T[]): T | null {
  if (!items.length) return null;
  return [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).at(-1) ?? null;
}

/** A damaged or incomplete snapshot must not be offered as playable. */
export function snapshotRestorable(
  item: StickSnapshotInfo,
  liveHasLibrary = false,
): boolean {
  return (
    item.complete &&
    item.playlists > 0 &&
    item.treeOk !== false &&
    (!liveHasLibrary || item.hasLibrary)
  );
}

/** Rows the DJ can put back on this stick. Incomplete, empty, damaged, and library-mismatched snapshots stay hidden. */
export function visibleRestorableSnapshots(
  list: readonly StickSnapshotInfo[],
  liveHasLibrary = false,
): StickSnapshotInfo[] {
  return list.filter((item) => snapshotRestorable(item, liveHasLibrary));
}

/**
 * Which snapshot "Auf letzten spielbaren Stand" uses.
 * A stick that already has a player library only accepts a snapshot that brings one back.
 */
export function chooseSnapshotId(
  list: readonly StickSnapshotInfo[],
  liveHasLibrary: boolean,
): string | null {
  const fits = (item: StickSnapshotInfo) => snapshotRestorable(item, liveHasLibrary);
  const ready = newest(list.filter((item) => item.playerReady && fits(item)));
  if (ready) return ready.id;
  const before = newest(list.filter((item) => item.kind === "before-write" && fits(item)));
  return before?.id ?? null;
}

/** The pair a player reads. Folder names and sidecars are outside what a restore can repair. */
export function restoredPairPlays(
  health: Pick<StickHealth, "pdb" | "libraryDb" | "tree" | "verdict">,
  expectLibrary: boolean,
): boolean {
  if (health.verdict === "needsRestore" || health.tree?.ok === false) return false;
  if (!health.pdb.present || health.pdb.error || health.pdb.playlists < 1) return false;
  if (!expectLibrary) return !health.libraryDb.present;
  return health.libraryDb.present && health.libraryDb.synced;
}

async function backupDirs(root: DirLike): Promise<DirLike[]> {
  const dirs: DirLike[] = [];
  for (const name of [BACKUP_DIR, BACKUP_DIR_LEGACY]) {
    const dir = await child(root, name);
    if (dir) dirs.push(dir);
  }
  return dirs;
}

async function snapshotParents(root: DirLike): Promise<DirLike[]> {
  const parents: DirLike[] = [];
  for (const backup of await backupDirs(root)) {
    const snaps = await child(backup, SNAPSHOT_DIR);
    if (snaps) parents.push(snaps);
  }
  return parents;
}

async function snapshotWriteRoot(root: DirLike): Promise<DirLike> {
  const backup = await root.getDirectoryHandle(BACKUP_DIR, { create: true });
  return backup.getDirectoryHandle(SNAPSHOT_DIR, { create: true });
}

async function readManifest(dir: DirLike): Promise<Manifest | null> {
  const handle = await file(dir, "snapshot.json");
  if (!handle) return null;
  try {
    const text = new TextDecoder().decode(await readBytes(handle));
    const parsed = JSON.parse(text) as Manifest;
    if (parsed.version !== 1 || !parsed.pdb?.sha256) return null;
    if (
      parsed.kind !== "player-ready" &&
      parsed.kind !== "before-write" &&
      parsed.kind !== "after-write"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function describe(id: string, dir: DirLike): Promise<StickSnapshotInfo | null> {
  const manifest = await readManifest(dir);
  if (!manifest) return null;
  const pdb = await file(dir, "export.pdb");
  const pdbSize = pdb ? (await pdb.getFile()).size : -1;
  const pdbOk = pdbSize === manifest.pdb.bytes;
  let libraryOk = manifest.library == null;
  if (manifest.library) {
    const libraryFile = await file(dir, "exportLibrary.db");
    const size = libraryFile ? (await libraryFile.getFile()).size : -1;
    libraryOk = size === manifest.library.bytes;
  }
  let treeOk = true;
  if (pdb && pdbOk) {
    try {
      const bytes = await readBytes(pdb);
      treeOk = inspectPlaylistTree(bufferOf(bytes)).ok;
    } catch {
      treeOk = false;
    }
  }
  return {
    id,
    kind: manifest.kind,
    playerReady: treeOk && (manifest.playerReady || manifest.kind === "player-ready"),
    createdAt: manifest.createdAt,
    tracks: manifest.tracks,
    playlists: manifest.playlists,
    hasLibrary: manifest.library != null,
    complete: pdbOk && libraryOk,
    treeOk,
  };
}

export async function listStickSnapshots(root: DirLike): Promise<StickSnapshotInfo[]> {
  const byId = new Map<string, StickSnapshotInfo>();
  const jobs: Array<Promise<void>> = [];
  for (const parent of await snapshotParents(root)) {
    for (const name of await entryNames(parent)) {
      if (!SNAPSHOT_ID_RE.test(name) || byId.has(name)) continue;
      jobs.push(
        (async () => {
          const dir = await child(parent, name);
          if (!dir) return;
          try {
            const info = await describe(name, dir);
            if (info) byId.set(name, info);
          } catch {
            /* one bad folder must not hide the rest */
          }
        })(),
      );
    }
  }
  await Promise.all(jobs);
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

async function takenIds(root: DirLike): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const parent of await snapshotParents(root)) {
    for (const name of await entryNames(parent)) if (SNAPSHOT_ID_RE.test(name)) ids.add(name);
  }
  return ids;
}

async function allocateId(parent: DirLike, taken: Set<string>, now: Date): Promise<string> {
  const base = stamp(now);
  for (let n = 0; n < 100; n += 1) {
    const id = n === 0 ? base : `${base}-${pad2(n)}`;
    if (taken.has(id)) continue;
    // A folder can exist even when keys() did not list it.
    if (await child(parent, id)) continue;
    return id;
  }
  throw snapshotError(
    "exports.stickWrite.snapshotFailed",
    "Der spielbare Stand konnte nicht gesichert werden. Es wurde nichts verändert.",
  );
}

async function removeTree(parent: DirLike, name: string): Promise<void> {
  const dir = await child(parent, name);
  if (dir?.keys && dir.removeEntry) {
    const names = await entryNames(dir);
    for (const entry of names) {
      if (await child(dir, entry)) await removeTree(dir, entry);
      else await dir.removeEntry(entry).catch(() => undefined);
    }
  }
  await parent.removeEntry?.(name);
}

async function pruneSnapshots(root: DirLike): Promise<void> {
  const list = await listStickSnapshots(root);
  const ready = list.filter((item) => item.playerReady);
  const writes = list.filter((item) => !item.playerReady);
  const drop = new Set<string>([
    ...ready.slice(0, Math.max(0, ready.length - PLAYER_READY_KEEP)).map((item) => item.id),
    ...writes.slice(0, Math.max(0, writes.length - WRITE_SNAPSHOT_KEEP)).map((item) => item.id),
  ]);
  if (!drop.size) return;
  for (const parent of await snapshotParents(root)) {
    for (const name of await entryNames(parent)) {
      if (drop.has(name)) await removeTree(parent, name);
    }
  }
}

async function findSnapshotDir(root: DirLike, id: string): Promise<DirLike | null> {
  for (const parent of await snapshotParents(root)) {
    const dir = await child(parent, id);
    if (dir) return dir;
  }
  return null;
}

async function hashesOf(
  pdb: Uint8Array,
  library: Uint8Array | null,
): Promise<{ pdb: string; library: string | null }> {
  return {
    pdb: await sha256(pdb),
    library: library ? await sha256(library) : null,
  };
}

async function matchingSnapshot(
  root: DirLike,
  pdb: Uint8Array,
  library: Uint8Array | null,
): Promise<StickSnapshotInfo | null> {
  const want = await hashesOf(pdb, library);
  const list = await listStickSnapshots(root);
  const hits: StickSnapshotInfo[] = [];
  for (const info of list) {
    if (!info.complete) continue;
    const dir = await findSnapshotDir(root, info.id);
    const manifest = dir ? await readManifest(dir) : null;
    if (!manifest) continue;
    if (manifest.pdb.sha256 !== want.pdb) continue;
    const librarySha = manifest.library?.sha256 ?? null;
    if (librarySha !== want.library) continue;
    hits.push(info);
  }
  return newest(hits);
}

async function writeManifest(dir: DirLike, manifest: Manifest): Promise<void> {
  const bytes = new TextEncoder().encode(JSON.stringify(manifest));
  await writeVerified(dir, "snapshot.json", bytes);
}

async function livePair(
  root: DirLike,
  options: CaptureOptions,
): Promise<{ pdb: Uint8Array; library: Uint8Array | null }> {
  let pdb = options.pdb;
  if (!pdb) {
    const location = await rekordboxDir(root);
    const handle = await file(location, "export.pdb");
    if (!handle) {
      throw snapshotError(
        "exports.stickWrite.notFound",
        "Auf diesem Laufwerk wurde keine PIONEER/rekordbox/export.pdb gefunden. Den ganzen Stick wählen.",
      );
    }
    pdb = await readBytes(handle);
  }
  if (options.library !== undefined) return { pdb, library: options.library };
  const location = await rekordboxDir(root);
  const handle = await file(location, "exportLibrary.db");
  return { pdb, library: handle ? await readBytes(handle) : null };
}

/** Copies one coherent pair into SETBUILDER-Backup/snapshots. Returns the folder id. */
export async function captureStickSnapshot(
  root: DirLike,
  kind: SnapshotKind,
  options: CaptureOptions = {},
): Promise<string | null> {
  const now = options.now ?? new Date();
  const { pdb, library } = await livePair(root, options);
  const summary = summarize(pdb);
  if (kind === "player-ready" && summary.playlists < 1) return null;
  if (kind === "player-ready" && !inspectPlaylistTree(bufferOf(pdb)).ok) return null;

  if (kind === "player-ready") {
    const match = await matchingSnapshot(root, pdb, library);
    if (match?.playerReady) return match.id;
    if (match) {
      const dir = await findSnapshotDir(root, match.id);
      const manifest = dir ? await readManifest(dir) : null;
      if (dir && manifest) {
        await writeManifest(dir, {
          ...manifest,
          kind: "player-ready",
          playerReady: true,
        });
        await pruneSnapshots(root);
        return match.id;
      }
    }
  }

  const parent = await snapshotWriteRoot(root);
  const id = await allocateId(parent, await takenIds(root), now);
  const dir = await parent.getDirectoryHandle(id, { create: true });
  try {
    await writeVerified(dir, "export.pdb", pdb);
    if (library) await writeVerified(dir, "exportLibrary.db", library);
    const manifest: Manifest = {
      version: 1,
      kind,
      playerReady: kind === "player-ready",
      createdAt: now.toISOString(),
      tracks: summary.tracks,
      playlists: summary.playlists,
      pdb: await fileStamp(pdb),
      library: library ? await fileStamp(library) : null,
    };
    await writeManifest(dir, manifest);
  } catch (error) {
    await removeTree(parent, id).catch(() => undefined);
    throw error;
  }
  await pruneSnapshots(root);
  return id;
}

/**
 * Turns loose export-*.pdb / exportLibrary-*.db copies into paired snapshots.
 * The loose files stay, so the older single-file restore keeps working.
 */
export async function migrateLooseBackups(root: DirLike): Promise<string[]> {
  const taken = await takenIds(root);
  const made: string[] = [];
  for (const backup of await backupDirs(root)) {
    const libraries = new Map<string, string>();
    for (const name of await entryNames(backup)) {
      const match = /^exportLibrary-(\d{8}-\d{6})\.db$/.exec(name);
      if (match?.[1]) libraries.set(match[1], name);
    }
    for (const name of await entryNames(backup)) {
      const match = LOOSE_PDB_RE.exec(name);
      const id = match?.[1];
      if (!id || taken.has(id)) continue;
      const pdbHandle = await file(backup, name);
      if (!pdbHandle) continue;
      const pdb = await readBytes(pdbHandle);
      const libraryName = libraries.get(id);
      const libraryHandle = libraryName ? await file(backup, libraryName) : null;
      const library = libraryHandle ? await readBytes(libraryHandle) : null;
      const summary = summarize(pdb);
      const parent = await snapshotWriteRoot(root);
      const dir = await parent.getDirectoryHandle(id, { create: true });
      await writeVerified(dir, "export.pdb", pdb);
      if (library) await writeVerified(dir, "exportLibrary.db", library);
      const when = new Date(
        Number(id.slice(0, 4)),
        Number(id.slice(4, 6)) - 1,
        Number(id.slice(6, 8)),
        Number(id.slice(9, 11)),
        Number(id.slice(11, 13)),
        Number(id.slice(13, 15)),
      );
      await writeManifest(dir, {
        version: 1,
        kind: "before-write",
        playerReady: false,
        createdAt: when.toISOString(),
        tracks: summary.tracks,
        playlists: summary.playlists,
        pdb: await fileStamp(pdb),
        library: library ? await fileStamp(library) : null,
      });
      taken.add(id);
      made.push(id);
    }
  }
  if (made.length) await pruneSnapshots(root);
  return made;
}

/** On a clean load: adopt old loose copies, then remember this pair as player-ready. */
export async function syncStickSnapshots(root: DirLike, playerReady: boolean, now = new Date()): Promise<StickSnapshotInfo[]> {
  await migrateLooseBackups(root).catch(() => undefined);
  if (playerReady) await captureStickSnapshot(root, "player-ready", { now }).catch(() => undefined);
  return listStickSnapshots(root);
}

async function rekordboxDir(root: DirLike): Promise<DirLike> {
  for (const pioneer of ["PIONEER", ".PIONEER", "Pioneer", "pioneer"]) {
    const dir = await child(root, pioneer);
    const rekordbox = dir ? await child(dir, "rekordbox") : null;
    if (rekordbox) return rekordbox;
  }
  const direct = await child(root, "rekordbox");
  if (direct) return direct;
  throw snapshotError(
    "exports.stickWrite.notFound",
    "Auf diesem Laufwerk wurde keine PIONEER/rekordbox/export.pdb gefunden. Den ganzen Stick wählen.",
  );
}

async function commitNamed(dir: DirLike, name: string, data: Uint8Array): Promise<void> {
  const tempName = `${name}.setbuilder-new`;
  const temp = await dir.getFileHandle(tempName, { create: true });
  try {
    await writeBytes(temp, data);
    if (!sameBytes(await readBytes(temp), data)) throw new Error("readback");
    const live = await dir.getFileHandle(name, { create: true });
    await writeBytes(live, data);
    if (!sameBytes(await readBytes(live), data)) throw new Error("readback");
  } finally {
    await dir.removeEntry?.(tempName).catch(() => undefined);
  }
}

async function clearLeftovers(dir: DirLike): Promise<void> {
  if (!dir.removeEntry) return;
  for (const name of LEFTOVERS) await dir.removeEntry(name).catch(() => undefined);
}

async function libraryBusy(dir: DirLike): Promise<boolean> {
  for (const name of ["exportLibrary.db-wal", SYNC_SIDECARS[0]]) {
    const wal = await file(dir, name);
    if (wal && (await wal.getFile()).size > 0) return true;
  }
  return false;
}

async function dropSyncSidecars(dir: DirLike): Promise<void> {
  if (!dir.removeEntry) return;
  for (const name of SYNC_SIDECARS) await dir.removeEntry(name).catch(() => undefined);
}

/** After a restore, rekordbox 7.3's baseline must match the library that is now live. */
async function alignSyncBaseline(dir: DirLike, library: Uint8Array | null): Promise<void> {
  if (library) {
    await commitNamed(dir, SYNC_BASELINE, library);
    await dropSyncSidecars(dir);
    return;
  }
  if (!dir.removeEntry) {
    throw snapshotError(
      "exports.stickWrite.snapshotRestoreFailed",
      "Der Stick konnte nicht auf diesen Stand zurückgelegt werden. Der vorherige Inhalt liegt wieder auf dem Stick.",
    );
  }
  await dropSyncSidecars(dir);
  await dir.removeEntry(SYNC_BASELINE).catch(() => undefined);
  if (await file(dir, SYNC_BASELINE)) {
    throw snapshotError(
      "exports.stickWrite.snapshotRestoreFailed",
      "Der Stick konnte nicht auf diesen Stand zurückgelegt werden. Der vorherige Inhalt liegt wieder auf dem Stick.",
    );
  }
}

/**
 * Puts one snapshot back as export.pdb and, when the snapshot has one, exportLibrary.db.
 * exportSyncCore.db is then copied from that library, or removed when the snapshot has none.
 * Omitting `id` picks the newest player-ready pair, then the newest before-write pair.
 * If the stick would not play that pair, both live files go back to what they were.
 */
export async function restoreStickSnapshot(
  root: DirLike,
  id?: string,
): Promise<{ id: string; tracks: number; playlists: number }> {
  return withStickMutation(root, () => restoreStickSnapshotUnlocked(root, id));
}

async function restoreStickSnapshotUnlocked(
  root: DirLike,
  id?: string,
): Promise<{ id: string; tracks: number; playlists: number }> {
  const list = await listStickSnapshots(root);
  const location = await rekordboxDir(root);
  if (await libraryBusy(location)) {
    throw snapshotError(
      "exports.stickWrite.libraryBusy",
      "rekordbox hält die Player-Library noch offen. In rekordbox den Stick auswerfen oder rekordbox schließen, dann erneut vorbereiten.",
    );
  }
  const liveLibrary = await file(location, "exportLibrary.db");
  const chosenId = id ?? chooseSnapshotId(list, Boolean(liveLibrary));
  const info = chosenId ? list.find((item) => item.id === chosenId) : undefined;
  if (!chosenId || !info?.complete) {
    throw snapshotError(
      "exports.stickWrite.noPlayableSnapshot",
      "Auf diesem Stick liegt kein vollständiger Stand, der auf einem Player läuft.",
    );
  }
  const dir = await findSnapshotDir(root, chosenId);
  const manifest = dir ? await readManifest(dir) : null;
  const pdbHandle = dir ? await file(dir, "export.pdb") : null;
  if (!dir || !manifest || !pdbHandle) {
    throw snapshotError(
      "exports.stickWrite.noPlayableSnapshot",
      "Auf diesem Stick liegt kein vollständiger Stand, der auf einem Player läuft.",
    );
  }
  const pdb = await readBytes(pdbHandle);
  if (!inspectPlaylistTree(bufferOf(pdb)).ok) {
    throw snapshotError(
      "exports.stickWrite.noPlayableSnapshot",
      "Auf diesem Stick liegt kein vollständiger Stand, der auf einem Player läuft.",
    );
  }
  if ((await sha256(pdb)) !== manifest.pdb.sha256) {
    throw snapshotError(
      "exports.stickWrite.snapshotRestoreFailed",
      "Der Stick konnte nicht auf diesen Stand zurückgelegt werden. Der vorherige Inhalt liegt wieder auf dem Stick.",
    );
  }
  let library: Uint8Array | null = null;
  if (manifest.library) {
    const handle = await file(dir, "exportLibrary.db");
    if (!handle) {
      throw snapshotError(
        "exports.stickWrite.noPlayableSnapshot",
        "Auf diesem Stick liegt kein vollständiger Stand, der auf einem Player läuft.",
      );
    }
    library = await readBytes(handle);
    if ((await sha256(library)) !== manifest.library.sha256) {
      throw snapshotError(
        "exports.stickWrite.snapshotRestoreFailed",
        "Der Stick konnte nicht auf diesen Stand zurückgelegt werden. Der vorherige Inhalt liegt wieder auf dem Stick.",
      );
    }
  }

  const livePdb = await file(location, "export.pdb");
  const originalPdb = livePdb ? await readBytes(livePdb) : null;
  const originalLibrary = liveLibrary ? await readBytes(liveLibrary) : null;
  const liveBaseline = await file(location, SYNC_BASELINE);
  const originalBaseline = liveBaseline ? await readBytes(liveBaseline) : null;
  const createdLibrary = !liveLibrary && Boolean(library);

  const rollback = async () => {
    if (originalPdb) await commitNamed(location, "export.pdb", originalPdb);
    else await location.removeEntry?.("export.pdb").catch(() => undefined);
    if (originalLibrary) await commitNamed(location, "exportLibrary.db", originalLibrary);
    else if (createdLibrary) await location.removeEntry?.("exportLibrary.db").catch(() => undefined);
    if (originalBaseline) await commitNamed(location, SYNC_BASELINE, originalBaseline);
    else await location.removeEntry?.(SYNC_BASELINE).catch(() => undefined);
  };

  try {
    await commitNamed(location, "export.pdb", pdb);
    if (library) await commitNamed(location, "exportLibrary.db", library);
    await clearLeftovers(location);
    const health = await inspectStick(root);
    if (!restoredPairPlays(health, Boolean(library))) throw new Error("unplayable");
    await alignSyncBaseline(location, library);
  } catch (error) {
    await rollback().catch(() => undefined);
    if (error instanceof PdbWriteError) throw error;
    throw snapshotError(
      "exports.stickWrite.snapshotRestoreFailed",
      "Der Stick konnte nicht auf diesen Stand zurückgelegt werden. Der vorherige Inhalt liegt wieder auf dem Stick.",
    );
  }

  return { id: chosenId, tracks: manifest.tracks, playlists: manifest.playlists };
}
