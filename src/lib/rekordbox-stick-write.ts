/**
 * Writes a set as a playlist into the database of a rekordbox stick, so the stick can go
 * straight into a player. Uses the browser's File System Access API (Chrome, Edge, the
 * desktop app), so it works on the real files without any server.
 *
 * Order of events, each step only starts when the one before succeeded:
 *   1. read export.pdb and work out the new file in memory (nothing is written yet)
 *   2. if exportLibrary.db is present, build the same non-empty playlist in memory.
 *      A WAL on that file or on exportSyncCore.db, an unknown schema, or a missing
 *      path aborts here — the stick is unchanged. The new playlist is a root list
 *      in both databases.
 *   3. copy the original into SETBUILDER-Backup/ and read the copy back byte for byte
 *   4. stage planned bytes as export.pdb.setbuilder-new, then replace live export.pdb
 *   5. read export.pdb back and check it is the old file plus exactly the new playlist
 *   6. if that check fails: restore from RAM, then from the verified backup file
 *   7. write the staged player library. If that fails, restore export.pdb too.
 *   8. copy that player library onto exportSyncCore.db so rekordbox 7.3's sync
 *      baseline matches it. A stick with no player library drops a leftover
 *      baseline instead; rekordbox then rebuilds OneLibrary from export.pdb.
 *
 * exportLibrary.db is never deleted. The rekordbox library on the computer
 * (master.db) is never touched.
 */

import type { MessageKey } from "@/lib/i18n/core";
import { inspectPlaylistTree, parseRekordboxPdb, type PdbLibrary } from "@/lib/rekordbox-pdb";
import { withStickMutation } from "@/lib/stick-write-guard";
import {
  addPlaylistToPdb,
  addTracksToPdb,
  deletePlaylistFromPdb,
  PdbWriteError,
  replacePlaylistInPdb,
  verifyPdbDeletion,
  verifyPdbTrackUpdate,
  verifyPdbUpdate,
  verifyPdbReplacement,
  type AddPlaylistResult,
  type PdbTrackInput,
} from "@/lib/rekordbox-pdb-write";
import { buildM3u, buildM3uAlternatives } from "@/lib/export-booth";
import { buildRekordboxXmlChecked } from "@/lib/rekordbox-xml-validate";
import type { Translate } from "@/lib/i18n/core";
import { tDe } from "@/lib/i18n/core";
import type { SetDraft, SetTrack, TrackRole } from "@/lib/set";
import { anlzPathsMatch } from "@/lib/anlz-cues";
import { suggestStickMatches, type StickSuggestion } from "@/lib/stick-match";
import { BACKUP_DIR, BACKUP_DIR_LEGACY, REKORDBOX_XML_NAME, SIDECAR_DIR } from "@/lib/brand";
import {
  existingAlternativesPlaylistName,
  existingStickPlaylistName,
  stickAlternativesPlaylistName,
  stickPlaylistName,
} from "@/lib/stick-names";
import {
  removeOneLibraryPlaylists,
  updateOneLibrary,
  type OneLibraryPlaylist,
} from "@/lib/onelibrary-write";

export { BACKUP_DIR, SIDECAR_DIR };
/** Keep enough verified PDB copies that a bad run cannot wipe the last known-good. */
export const BACKUP_KEEP = 8;
export const LIBRARY_ASIDE_RE = /^exportLibrary-aside-\d{8}-\d{6}\.db$/;
export const MP3_BACKUP_RE = /^MP3-\d{8}-\d{6}-/;
const PDB_BACKUP_RE = /^export-\d{8}-\d{6}\.pdb$/;
const PDB_TEMP_NAME = "export.pdb.setbuilder-new";

type Writable = {
  write(data: ArrayBuffer | Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
};

export type FileBlobLike = {
  arrayBuffer(): Promise<ArrayBuffer>;
  size: number;
  lastModified?: number;
  stream?: () => ReadableStream<Uint8Array>;
  slice?: (start: number, end?: number) => { arrayBuffer(): Promise<ArrayBuffer> };
};

export type FileLike = {
  name: string;
  getFile(): Promise<FileBlobLike>;
  createWritable(): Promise<Writable>;
};

/** Progress while setting OneLibrary aside (old sticks can be hundreds of MB). */
export type StickPrepareProgress = {
  stage: "locate" | "copy" | "verify" | "remove" | "done";
  bytesDone?: number;
  bytesTotal?: number;
};

export type StickPrepareReporter = (progress: StickPrepareProgress) => void;

const COPY_CHUNK = 4 * 1024 * 1024;
/** USB + an open rekordbox handle can stall forever; fail instead of leaving Preparing stuck. */
const PREPARE_STEP_MS = 45_000;
const LIBRARY_SIDECARS = ["exportLibrary.db-wal", "exportLibrary.db-shm"] as const;
/** rekordbox 7.3's sync baseline. A stale copy makes the next connect merge or empty a library. */
const SYNC_BASELINE = "exportSyncCore.db";
const SYNC_SIDECARS = ["exportSyncCore.db-wal", "exportSyncCore.db-shm"] as const;

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Stream-copy a file without loading the whole thing into RAM (old OneLibrary can be huge). */
async function copyFileStreaming(
  source: FileLike,
  dest: FileLike,
  onBytes?: (done: number, total: number) => void,
): Promise<number> {
  const blob = await source.getFile();
  const total = blob.size;
  const writable = await dest.createWritable();
  try {
    if (typeof blob.stream === "function") {
      const reader = blob.stream().getReader();
      let done = 0;
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        await writable.write(chunk.value);
        done += chunk.value.byteLength;
        onBytes?.(done, total);
        await yieldToUi();
      }
    } else if (typeof blob.slice === "function" && total > COPY_CHUNK) {
      for (let offset = 0; offset < total; offset += COPY_CHUNK) {
        const end = Math.min(offset + COPY_CHUNK, total);
        const part = await blob.slice(offset, end).arrayBuffer();
        await writable.write(new Uint8Array(part));
        onBytes?.(end, total);
        await yieldToUi();
      }
    } else {
      const data = await blob.arrayBuffer();
      await writable.write(new Uint8Array(data));
      onBytes?.(total, total);
    }
    await writable.close();
  } catch (error) {
    await writable.abort?.().catch(() => undefined);
    throw error;
  }
  return total;
}

export type DirLike = {
  name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileLike>;
  /** Names of the entries, to find backups. */
  keys?(): AsyncIterable<string>;
  removeEntry?(name: string): Promise<void>;
};

export type StickLocation = {
  /** The folder that holds export.pdb. */
  dir: DirLike;
  file: FileLike;
  /** Newer players read exportLibrary.db instead of export.pdb. */
  hasLibraryDb: boolean;
};

function stickError(
  key: MessageKey,
  german: string,
  vars?: Record<string, string | number>,
) {
  let text = german;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return new PdbWriteError(key, vars, text);
}

function withTimeout<T>(promise: Promise<T>, ms: number, key: MessageKey, german: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    }),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(stickError(key, german)), ms);
    }),
  ]);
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

/** Finds PIONEER/rekordbox/export.pdb below the folder the user picked (or the folder itself). */
export async function findStickDatabase(root: DirLike): Promise<StickLocation> {
  const candidates: DirLike[] = [];
  for (const pioneer of ["PIONEER", ".PIONEER", "Pioneer", "pioneer"]) {
    const dir = await child(root, pioneer);
    const rekordbox = dir ? await child(dir, "rekordbox") : null;
    if (rekordbox) candidates.push(rekordbox);
  }
  const direct = await child(root, "rekordbox");
  if (direct) candidates.push(direct);
  candidates.push(root);

  for (const dir of candidates) {
    const db = await file(dir, "export.pdb");
    if (!db) continue;
    const hasLibraryDb = Boolean(await file(dir, "exportLibrary.db"));
    return { dir, file: db, hasLibraryDb };
  }
  throw stickError(
    "exports.stickWrite.notFound",
    "Auf diesem Laufwerk wurde keine PIONEER/rekordbox/export.pdb gefunden. Den ganzen Stick wählen.",
  );
}

// ---------------------------------------------------------------------------------------------
// Which tracks of the set are on the stick

type Wanted = Pick<SetTrack, "name" | "artists" | "filePath"> & {
  role?: TrackRole;
  /** Accepted near-match from the write dialog. */
  stickId?: number;
};

function splitForStick(tracks: Wanted[]) {
  const alternatives = tracks.filter((track) => track.role === "safety");
  const performance = alternatives.length
    ? tracks.filter((track) => track.role !== "safety")
    : tracks;
  return { performance, alternatives };
}

function fold(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function pathKey(path: string): string {
  return path.replaceAll("\\", "/").toLowerCase();
}

/** File name only. Stick rows live under /Contents/…; a set track may still say /Collection/…/file. */
function fileBase(path: string): string {
  const slash = path.replaceAll("\\", "/").replace(/^\/+/, "").normalize("NFC").toLowerCase();
  return slash.split("/").pop() ?? "";
}

function usableFileBase(base: string): boolean {
  const dot = base.lastIndexOf(".");
  return dot > 0 && base.length >= 8;
}

function uniqueId(ids: Iterable<number>): number | null {
  let found: number | null = null;
  const seen = new Set<number>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (seen.size > 1) return null;
    found = id;
  }
  return found;
}

/** Several database rows for one path are the same file. Different paths stay ambiguous. */
function sameFileId(ids: Iterable<number>, pathOf: Map<number, string>): number | null {
  const unique = [...new Set(ids)];
  if (unique.length === 1) return unique[0] ?? null;
  if (unique.length < 2) return null;
  const paths = new Set(unique.map((id) => pathKey(pathOf.get(id) ?? "")));
  if (paths.size !== 1 || paths.has("")) return null;
  return Math.min(...unique);
}

export type StickMatch<T extends Wanted = Wanted> = {
  trackIds: number[];
  matched: T[];
  missing: T[];
};

/**
 * Maps set tracks to track ids on this stick.
 * Path first (exact, then the same looseness as analysis files: slash, case,
 * leading slash, PIONEER prefix). A unique file name still counts when the
 * folders differ. Title and artist are only used when that is still one row.
 */
export function matchSetToStick<T extends Wanted>(tracks: T[], library: PdbLibrary): StickMatch<T> {
  const byPath = new Map<string, number[]>();
  const byBase = new Map<string, number[]>();
  const byName = new Map<string, number[]>();
  const stickPaths: { id: number; filePath: string }[] = [];
  for (const stick of library.tracks) {
    if (stick.filePath) {
      const key = pathKey(stick.filePath);
      const pathIds = byPath.get(key);
      if (pathIds) pathIds.push(stick.id);
      else byPath.set(key, [stick.id]);
      const base = fileBase(stick.filePath);
      if (usableFileBase(base)) {
        const baseIds = byBase.get(base);
        if (baseIds) baseIds.push(stick.id);
        else byBase.set(base, [stick.id]);
      }
      stickPaths.push({ id: stick.id, filePath: stick.filePath });
    }
    const nameKey = `${fold(stick.title)}|${fold(stick.artist)}`;
    const nameIds = byName.get(nameKey);
    if (nameIds) nameIds.push(stick.id);
    else byName.set(nameKey, [stick.id]);
  }

  const known = new Set(library.tracks.map((item) => item.id));
  const pathOf = new Map(library.tracks.map((item) => [item.id, item.filePath]));
  const result: StickMatch<T> = { trackIds: [], matched: [], missing: [] };
  for (const track of tracks) {
    if (track.stickId && known.has(track.stickId)) {
      result.trackIds.push(track.stickId);
      result.matched.push(track);
      continue;
    }
    const filePath = track.filePath;
    // Same path under several row ids is still the one file the set already uses.
    let id = filePath ? sameFileId(byPath.get(pathKey(filePath)) ?? [], pathOf) : null;
    if (id == null && filePath) {
      id = sameFileId(
        stickPaths
          .filter((stick) => anlzPathsMatch(filePath, stick.filePath))
          .map((stick) => stick.id),
        pathOf,
      );
    }
    if (id == null && filePath) {
      const base = fileBase(filePath);
      if (usableFileBase(base)) id = uniqueId(byBase.get(base) ?? []);
    }
    if (id == null) {
      const artists = track.artists.filter((name) => name && name !== "Unknown");
      const keys = artists.length
        ? artists.map((artist) => `${fold(track.name)}|${fold(artist)}`)
        : [`${fold(track.name)}|`];
      const found = new Set<number>();
      for (const key of keys) for (const nameId of byName.get(key) ?? []) found.add(nameId);
      id = sameFileId(found, pathOf);
    }
    if (id == null) result.missing.push(track);
    else {
      result.trackIds.push(id);
      result.matched.push(track);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Preview and write

export type StickPlan = {
  location: StickLocation;
  library: PdbLibrary;
  /** Performance tracks only. The found / missing warning is about the set. */
  match: StickMatch;
  performanceCount: number;
  alternativesCount: number;
  /** Alternatives that are not on the stick. They are not missing set tracks. */
  alternativesMissing: number;
  /** Name the playlist will get (a number is added when it exists). */
  playlistName: string;
  /** Alternatives playlist, when the set has Plan B tracks that are on the stick. */
  alternativesName: string | null;
  /** Performance playlist is already there; only alternatives still need writing. */
  skippedPerformance: boolean;
  /** Both playlists are already on the stick. */
  alreadyOnStick: boolean;
  /** Performance playlist name already exists on the stick. */
  playlistExists: boolean;
  /** Existing performance playlist has the same track ids in the same order. */
  playlistMatches: boolean;
  /** Track count of the existing performance playlist, else 0. */
  existingTrackCount: number;
  /** Missing tracks that look like a title on this stick. */
  suggestions: StickSuggestion[];
  /** Set when the database cannot take the playlist; nothing is written then. */
  refusal: PdbWriteError | null;
  hasLibraryDb: boolean;
  newPages: number;
};

export { stickAlternativesPlaylistName, stickPlaylistName };

async function readBytes(handle: FileLike): Promise<ArrayBuffer> {
  const buffer = await (await handle.getFile()).arrayBuffer();
  return buffer.slice(0);
}

function sameTrackIds(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function sameBytes(a: ArrayBuffer, b: ArrayBuffer): boolean {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

type StagedWrite = {
  perfMatch: StickMatch;
  altMatch: StickMatch;
  match: StickMatch;
  playlistName: string;
  alternativesName: string | null;
  writePerf: boolean;
  writeAlt: boolean;
  skippedPerformance: boolean;
  alreadyOnStick: boolean;
  result: AddPlaylistResult | null;
  altResult: AddPlaylistResult | null;
  final: ArrayBuffer;
  newPages: number;
  refusal: PdbWriteError | null;
};

/** Builds both playlists in memory. Writes nothing. Skips a name that is already there. */
function stageStickWrite(
  original: ArrayBuffer,
  library: PdbLibrary,
  tracks: Wanted[],
  title: string,
  alternativesLabel: string,
): StagedWrite {
  const { performance, alternatives } = splitForStick(tracks);
  const perfMatch = matchSetToStick(performance, library);
  const altMatch = matchSetToStick(alternatives, library);
  const match: StickMatch = {
    trackIds: [...perfMatch.trackIds, ...altMatch.trackIds],
    matched: [...perfMatch.matched, ...altMatch.matched],
    missing: [...perfMatch.missing, ...altMatch.missing],
  };
  const wanted = stickPlaylistName(title);
  const altWanted = stickAlternativesPlaylistName(title, alternativesLabel);
  const havePerfName = existingStickPlaylistName(library.playlists, title);
  const havePerf = Boolean(havePerfName);
  const haveAltName = existingAlternativesPlaylistName(library.playlists, title);
  const haveAlt = Boolean(haveAltName);
  const writePerf = perfMatch.trackIds.length > 0 && !havePerf;
  const writeAlt = altMatch.trackIds.length > 0 && !haveAlt;

  const empty: StagedWrite = {
    perfMatch,
    altMatch,
    match,
    playlistName: wanted,
    alternativesName: altMatch.trackIds.length ? haveAltName ?? null : null,
    writePerf,
    writeAlt,
    skippedPerformance: havePerf && perfMatch.trackIds.length > 0,
    alreadyOnStick: !writePerf && !writeAlt && (havePerf || haveAlt),
    result: null,
    altResult: null,
    final: original,
    newPages: 0,
    refusal: null,
  };

  if (!writePerf && !writeAlt) return empty;

  try {
    let current = original;
    let result: AddPlaylistResult | null = null;
    let altResult: AddPlaylistResult | null = null;
    let newPages = 0;
    if (writePerf) {
      result = addPlaylistToPdb(current, { name: wanted, trackIds: perfMatch.trackIds });
      current = result.buffer;
      newPages += result.allocated.length;
    }
    if (writeAlt) {
      altResult = addPlaylistToPdb(current, {
        name: altWanted,
        trackIds: altMatch.trackIds,
      });
      current = altResult.buffer;
      newPages += altResult.allocated.length;
    }
    return {
      ...empty,
      playlistName: result?.name ?? wanted,
      alternativesName: altResult?.name ?? empty.alternativesName,
      result,
      altResult,
      final: current,
      newPages,
    };
  } catch (error) {
    if (!(error instanceof PdbWriteError)) throw error;
    return { ...empty, refusal: error };
  }
}

/** Reads the stick and does the whole job in memory. Writes nothing. */
export async function planStickWrite(
  root: DirLike,
  tracks: Wanted[],
  title: string,
  alternativesLabel = "Alternativen",
): Promise<StickPlan> {
  const location = await findStickDatabase(root);
  const original = await readBytes(location.file);
  const library = parseRekordboxPdb(original.slice(0));
  const staged = stageStickWrite(original, library, tracks, title, alternativesLabel);
  await pruneStickBackups(root).catch(() => undefined);
  const existingName = existingStickPlaylistName(library.playlists, title);
  const existing = existingName
    ? library.playlists.find((item) => item.kind === "playlist" && item.name === existingName)
    : undefined;
  const playlistExists = Boolean(existing);
  const playlistMatches = Boolean(
    existing && sameTrackIds(existing.trackIds, staged.perfMatch.trackIds),
  );
  return {
    location,
    library,
    match: staged.perfMatch,
    performanceCount: staged.perfMatch.trackIds.length,
    alternativesCount: staged.altMatch.trackIds.length,
    alternativesMissing: staged.altMatch.missing.length,
    playlistName: existingName ?? staged.playlistName,
    alternativesName: staged.alternativesName,
    skippedPerformance: staged.skippedPerformance,
    alreadyOnStick: staged.alreadyOnStick,
    playlistExists,
    playlistMatches,
    existingTrackCount: existing?.trackIds.length ?? 0,
    suggestions: suggestStickMatches(staged.perfMatch.missing, library),
    refusal: staged.refusal,
    hasLibraryDb: location.hasLibraryDb,
    newPages: staged.newPages,
  };
}

function stamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(
    date.getMinutes(),
  )}${p(date.getSeconds())}`;
}

async function replaceFile(handle: FileLike, data: ArrayBuffer | Uint8Array) {
  const writable = await handle.createWritable();
  try {
    await writable.write(data);
    await writable.close();
  } catch (error) {
    await writable.abort?.().catch(() => undefined);
    throw error;
  }
}

function asBuffer(data: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (data instanceof ArrayBuffer) return data.slice(0);
  return bytesToBuffer(data);
}

/**
 * Write a verified SETBUILDER-Backup copy of the live PDB before touching export.pdb.
 * The backup must match byte-for-byte and parse as a rekordbox database.
 */
async function writeVerifiedPdbBackup(
  root: DirLike,
  original: ArrayBuffer,
  now: Date,
): Promise<{ backupName: string; backupDir: DirLike }> {
  const backupDir = await root.getDirectoryHandle(BACKUP_DIR, { create: true });
  const backupName = `export-${stamp(now)}.pdb`;
  const backup = await backupDir.getFileHandle(backupName, { create: true });
  await replaceFile(backup, original);
  const readBack = await readBytes(backup);
  if (!sameBytes(readBack, original)) {
    throw stickError(
      "exports.stickWrite.backupFailed",
      "Die Sicherung konnte nicht geschrieben werden. Es wurde nichts verändert.",
    );
  }
  try {
    parseRekordboxPdb(readBack.slice(0));
  } catch {
    throw stickError(
      "exports.stickWrite.backupFailed",
      "Die Sicherung konnte nicht geschrieben werden. Es wurde nichts verändert.",
    );
  }
  return { backupName, backupDir };
}

/**
 * Stage planned bytes in a sibling temp file, then replace live export.pdb.
 * Abort/remove the temp; never leave a half-written temp as the live database.
 */
async function replaceLivePdb(location: StickLocation, planned: ArrayBuffer): Promise<void> {
  const temp = await location.dir.getFileHandle(PDB_TEMP_NAME, { create: true });
  try {
    await replaceFile(temp, planned);
    if (!sameBytes(await readBytes(temp), planned)) {
      throw stickError(
        "exports.stickWrite.readBack",
        "Die geschriebene Datei weicht von der geplanten ab.",
      );
    }
    await replaceFile(location.file, planned);
    if (!sameBytes(await readBytes(location.file), planned)) {
      throw stickError(
        "exports.stickWrite.readBack",
        "Die geschriebene Datei weicht von der geplanten ab.",
      );
    }
  } finally {
    await location.dir.removeEntry?.(PDB_TEMP_NAME).catch(() => undefined);
  }
}

/** Put live export.pdb back: RAM original first, then this op's verified backup file. */
async function restoreLivePdb(
  location: StickLocation,
  original: ArrayBuffer,
  backupDir: DirLike,
  backupName: string,
): Promise<void> {
  try {
    await restoreOriginal(location.file, original);
    if (sameBytes(await readBytes(location.file), original)) return;
  } catch {
    /* fall through to the on-stick backup */
  }
  const backup = await readBytes(await backupDir.getFileHandle(backupName));
  await replaceFile(location.file, backup);
  if (!sameBytes(await readBytes(location.file), backup)) {
    throw stickError(
      "exports.stickWrite.restoreFailed",
      "Die Stick-Datenbank konnte nicht zurückgesetzt werden. Tippe „Sicherung zurück“ (SETBUILDER-Backup), oder exportiere den Stick in rekordbox neu.",
      { backup: backupName },
    );
  }
}

/**
 * Backup → non-truncating live replace → verify → prune.
 * On any failure: RAM then backup-file restore; never prune.
 */
async function commitStickPdb(options: {
  root: DirLike;
  location: StickLocation;
  original: ArrayBuffer;
  planned: ArrayBuffer | Uint8Array;
  now?: Date;
  /** Bytes of exportLibrary.db before this write. Null when the stick has none. */
  libraryOriginal?: ArrayBuffer | null;
  verify: (written: ArrayBuffer) => void;
}): Promise<{ backupName: string }> {
  const now = options.now ?? new Date();
  const planned = asBuffer(options.planned);
  const { backupName, backupDir } = await writeVerifiedPdbBackup(
    options.root,
    options.original,
    now,
  );
  let libraryCopy: Uint8Array | null;
  if (options.libraryOriginal === undefined) {
    const handle = await file(options.location.dir, "exportLibrary.db");
    libraryCopy = handle ? new Uint8Array(await readBytes(handle)) : null;
  } else if (options.libraryOriginal === null) {
    libraryCopy = null;
  } else {
    libraryCopy = new Uint8Array(options.libraryOriginal);
  }
  const { captureStickSnapshot } = await import("./stick-snapshot");
  await captureStickSnapshot(options.root, "before-write", {
    now,
    pdb: new Uint8Array(options.original),
    library: libraryCopy,
  });
  try {
    await replaceLivePdb(options.location, planned);
    const written = await readBytes(options.location.file);
    if (!sameBytes(written, planned)) {
      throw stickError(
        "exports.stickWrite.readBack",
        "Die geschriebene Datei weicht von der geplanten ab.",
      );
    }
    options.verify(written);
  } catch (error) {
    try {
      await restoreLivePdb(options.location, options.original, backupDir, backupName);
    } catch (restoreError) {
      throw restoreError;
    }
    throw stickError(
      "exports.stickWrite.rolledBack",
      "Die Stick-Datenbank hat die Prüfung nach dem Schreiben nicht bestanden. Der vorherige Stand ist wiederhergestellt. ({detail})",
      {
        detail: error instanceof Error ? error.message : "",
        backup: backupName,
      },
    );
  }
  await pruneStickBackups(options.root);
  return { backupName };
}

async function rememberWrittenSnapshot(
  root: DirLike,
  now: Date,
  pdb: ArrayBuffer | Uint8Array,
  library: Uint8Array | null,
): Promise<void> {
  try {
    const { captureStickSnapshot } = await import("./stick-snapshot");
    await captureStickSnapshot(root, "after-write", {
      now,
      pdb: pdb instanceof Uint8Array ? pdb : new Uint8Array(pdb),
      library,
    });
  } catch {
    /* The live pair is already on the stick. A missing after-write copy is not a failed write. */
  }
}

export type StickLibraryResult = "written" | "untouched" | "missing";

export type StickWriteDone = {
  playlistName: string;
  alternativesName: string | null;
  /** Tracks in the set playlist the user is looking at (performance order). */
  trackCount: number;
  /** Tracks in the alternatives playlist. Not part of trackCount. */
  alternativesCount: number;
  backupName: string;
  newPages: number;
  /** Which player library the write reached. */
  library: StickLibraryResult;
  libraryTrackCount: number;
  libraryBackupName: string | null;
};

function playlistTrackCount(library: PdbLibrary, name: string | null): number {
  if (!name) return 0;
  const found = library.playlists.find((item) => item.kind === "playlist" && item.name === name);
  return found?.trackIds.length ?? 0;
}

function bytesToBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function pathsForIds(library: PdbLibrary, ids: number[]): string[] {
  const byId = new Map(library.tracks.map((track) => [track.id, track.filePath]));
  return ids.map((id) => byId.get(id) ?? "");
}

const LIBRARY_BACKUP_RE = /^exportLibrary-\d{8}-\d{6}\.db$/;

async function pruneNamedBackups(root: DirLike, re: RegExp, keep: number): Promise<string[]> {
  const dir = await resolveBackupDir(root);
  if (!dir?.keys || !dir.removeEntry) return [];
  const names: string[] = [];
  for await (const name of dir.keys()) if (re.test(name)) names.push(name);
  names.sort();
  const drop = names.slice(0, Math.max(0, names.length - keep));
  for (const name of drop) await dir.removeEntry(name);
  return drop;
}

async function pruneLibraryBackups(root: DirLike): Promise<void> {
  await pruneNamedBackups(root, LIBRARY_BACKUP_RE, BACKUP_KEEP);
}

type StagedPlayerLibrary =
  | { kind: "missing"; dir: DirLike; dropBaseline: boolean }
  | { kind: "baseline"; dir: DirLike; bytes: Uint8Array }
  | {
      kind: "planned";
      dir: DirLike;
      handle: FileLike;
      original: ArrayBuffer;
      bytes: Uint8Array;
      trackCount: number;
    };

function libraryUnwritable(): PdbWriteError {
  return stickError(
    "exports.stickWrite.libraryUnwritable",
    "Die Player-Bibliothek auf dem Stick lässt sich nicht mit derselben Playlist schreiben. Es wurde nichts verändert.",
  );
}

function libraryBusy(): PdbWriteError {
  return stickError(
    "exports.stickWrite.libraryBusy",
    "rekordbox hält die Player-Library noch offen. In rekordbox den Stick auswerfen oder rekordbox schließen, dann erneut vorbereiten.",
  );
}

function treeDamaged(): PdbWriteError {
  return stickError(
    "exports.stickWrite.treeDamaged",
    "Die Playlist-Struktur auf diesem Stick ist beschädigt. Es wurde nichts verändert. Tippe „Auf letzten spielbaren Stand“.",
  );
}

function assertPlayableTree(buffer: ArrayBuffer): void {
  if (!inspectPlaylistTree(buffer).ok) throw treeDamaged();
}

/** A non-empty WAL means rekordbox still has the library or its 7.3 baseline open. */
export async function assertLibrariesQuiet(dir: DirLike): Promise<void> {
  for (const name of [LIBRARY_SIDECARS[0], SYNC_SIDECARS[0]]) {
    const wal = await file(dir, name);
    if (wal && (await wal.getFile()).size > 0) throw libraryBusy();
  }
}

async function removeNamed(dir: DirLike, name: string): Promise<void> {
  if (!dir.removeEntry) return;
  try {
    await dir.removeEntry(name);
  } catch {
    /* already gone */
  }
}

async function removeSyncSidecars(dir: DirLike): Promise<void> {
  for (const name of SYNC_SIDECARS) await removeNamed(dir, name);
}

/** Drops rekordbox 7.3's baseline so the next connect rebuilds from export.pdb. */
async function removeSyncBaseline(dir: DirLike): Promise<void> {
  if (!dir.removeEntry) throw libraryUnwritable();
  await removeSyncSidecars(dir);
  await removeNamed(dir, SYNC_BASELINE);
  if (await file(dir, SYNC_BASELINE)) throw libraryUnwritable();
}

/** Makes exportSyncCore.db a byte copy of the player library we just wrote. */
async function publishSyncBaseline(dir: DirLike, bytes: Uint8Array): Promise<void> {
  const existing = await file(dir, SYNC_BASELINE);
  const original = existing ? await readBytes(existing) : null;
  const next = bytesToBuffer(bytes);
  if (original && sameBytes(original, next)) {
    await removeSyncSidecars(dir);
    return;
  }
  const handle = existing ?? (await dir.getFileHandle(SYNC_BASELINE, { create: true }));
  try {
    await replaceFile(handle, bytes);
    if (!sameBytes(await readBytes(handle), next)) throw new Error("readback");
    await removeSyncSidecars(dir);
  } catch (error) {
    if (original) await restoreOriginal(handle, original).catch(() => undefined);
    else await removeNamed(dir, SYNC_BASELINE);
    throw error;
  }
}

/** Builds the player-library bytes in memory. Writes nothing. */
async function stagePlayerLibrary(
  dir: DirLike,
  library: PdbLibrary,
  lists: { name: string; ids: number[] }[],
  now: Date,
): Promise<StagedPlayerLibrary> {
  await assertLibrariesQuiet(dir);
  const handle = await file(dir, "exportLibrary.db");
  const baseline = await file(dir, SYNC_BASELINE);
  if (!handle) return { kind: "missing", dir, dropBaseline: Boolean(baseline) };
  const expected = lists.reduce((sum, list) => sum + list.ids.length, 0);
  if (!lists.length || expected < 1 || lists.some((list) => !list.ids.length)) {
    throw libraryUnwritable();
  }
  const playlists: OneLibraryPlaylist[] = lists.map((list) => ({
    name: list.name,
    paths: pathsForIds(library, list.ids),
  }));
  if (playlists.some((playlist) => playlist.paths.some((path) => !path))) {
    throw libraryUnwritable();
  }
  const original = await readBytes(handle);
  const planned = await updateOneLibrary(new Uint8Array(original), playlists, now, {
    createMissingContent: true,
  });
  if (planned.status !== "written" || planned.trackCount !== expected) {
    throw libraryUnwritable();
  }
  return {
    kind: "planned",
    dir,
    handle,
    original,
    bytes: planned.bytes,
    trackCount: planned.trackCount,
  };
}

/** Writes a staged player library after export.pdb is already live. */
async function commitPlayerLibrary(
  root: DirLike,
  staged: StagedPlayerLibrary,
  now: Date,
): Promise<Pick<StickWriteDone, "library" | "libraryTrackCount" | "libraryBackupName">> {
  if (staged.kind === "missing") {
    if (staged.dropBaseline) await removeSyncBaseline(staged.dir);
    return { library: "missing", libraryTrackCount: 0, libraryBackupName: null };
  }
  if (staged.kind === "baseline") {
    await publishSyncBaseline(staged.dir, staged.bytes);
    return { library: "untouched", libraryTrackCount: 0, libraryBackupName: null };
  }
  const { dir, handle, original, bytes, trackCount } = staged;
  await assertLibrariesQuiet(dir);

  const backupDir = await root.getDirectoryHandle(BACKUP_DIR, { create: true });
  const backupName = `exportLibrary-${stamp(now)}.db`;
  const backup = await backupDir.getFileHandle(backupName, { create: true });
  try {
    await replaceFile(backup, original);
    if (!sameBytes(await readBytes(backup), original)) throw libraryUnwritable();
  } catch (error) {
    if (error instanceof PdbWriteError) throw error;
    throw libraryUnwritable();
  }

  const next = bytesToBuffer(bytes);
  try {
    await replaceFile(handle, bytes);
    const written = await readBytes(handle);
    if (!sameBytes(written, next)) throw new Error("readback");
    await publishSyncBaseline(dir, bytes);
  } catch {
    try {
      await restoreOriginal(handle, original);
    } catch {
      throw stickError(
        "exports.stickWrite.restoreFailed",
        "Die Player-Bibliothek konnte nach dem Schreiben nicht zurückgesetzt werden. export.pdb enthält die Playlist. Die Sicherung liegt in SETBUILDER-Backup.",
      );
    }
    throw libraryUnwritable();
  }
  await pruneLibraryBackups(root).catch(() => undefined);
  return { library: "written", libraryTrackCount: trackCount, libraryBackupName: backupName };
}

export async function writeSetToStick(
  root: DirLike,
  tracks: Wanted[],
  title: string,
  now: Date = new Date(),
  alternativesLabel = "Alternativen",
  extraTracks: PdbTrackInput[] = [],
  alreadyLocked = false,
): Promise<StickWriteDone> {
  const run = () =>
    writeSetToStickUnlocked(root, tracks, title, now, alternativesLabel, extraTracks);
  return alreadyLocked ? run() : withStickMutation(root, run);
}

async function writeSetToStickUnlocked(
  root: DirLike,
  tracks: Wanted[],
  title: string,
  now: Date,
  alternativesLabel: string,
  extraTracks: PdbTrackInput[],
): Promise<StickWriteDone> {
  const location = await findStickDatabase(root);
  await assertLibrariesQuiet(location.dir);
  const original = await readBytes(location.file);
  assertPlayableTree(original);
  const added = extraTracks.length ? addTracksToPdb(original.slice(0), extraTracks) : null;
  const source = added ? added.buffer : original;
  const library = parseRekordboxPdb(source.slice(0));
  const staged = stageStickWrite(source, library, tracks, title, alternativesLabel);
  if (!staged.match.trackIds.length) {
    throw stickError(
      "exports.stickWrite.noneOnStick",
      "Keiner der Titel liegt auf diesem Stick. Es wurde nichts verändert.",
    );
  }
  if (staged.alreadyOnStick || (!staged.writePerf && !staged.writeAlt)) {
    if (!added) {
      throw stickError(
        "exports.stickWrite.alreadyThere",
        "Das Set liegt schon auf diesem Stick. Es wurde nichts verändert.",
      );
    }
  }
  if (staged.refusal) throw staged.refusal;

  // Everything is computed and checked before the first byte is written.
  const writePlaylist = Boolean(staged.writePerf || staged.writeAlt);
  const { result, altResult, final, perfMatch, altMatch } = staged;
  const plannedPdb = writePlaylist ? final : added?.buffer ?? final;
  assertPlayableTree(asBuffer(plannedPdb));
  const lists = [
    ...(result ? [{ name: result.name, ids: perfMatch.trackIds }] : []),
    ...(altResult ? [{ name: altResult.name, ids: altMatch.trackIds }] : []),
  ];
  const stagedLibrary = lists.length
    ? await stagePlayerLibrary(location.dir, library, lists, now)
    : { kind: "missing" as const, dir: location.dir, dropBaseline: false };

  const { backupName } = await commitStickPdb({
    root,
    location,
    original,
    planned: plannedPdb,
    now,
    libraryOriginal: stagedLibrary.kind === "planned" ? stagedLibrary.original : null,
    verify: (written) => {
      if (added) {
        verifyPdbTrackUpdate(original, added.buffer, {
          tracks: added.tracks,
          changedPages: added.changedPages,
          allocated: added.allocated,
        });
      }
      if (result) {
        verifyPdbUpdate(added?.buffer ?? original, result.buffer, {
          playlistId: result.playlistId,
          name: result.name,
          trackIds: perfMatch.trackIds,
          changedPages: result.changedPages,
          allocated: result.allocated,
        });
      }
      if (altResult) {
        verifyPdbUpdate(result?.buffer ?? added?.buffer ?? original, written, {
          playlistId: altResult.playlistId,
          name: altResult.name,
          trackIds: altMatch.trackIds,
          changedPages: altResult.changedPages,
          allocated: altResult.allocated,
        });
      } else if (result) {
        verifyPdbUpdate(added?.buffer ?? original, written, {
          playlistId: result.playlistId,
          name: result.name,
          trackIds: perfMatch.trackIds,
          changedPages: result.changedPages,
          allocated: result.allocated,
        });
      }
      assertPlayableTree(written);
    },
  });

  let libraryState: Pick<StickWriteDone, "library" | "libraryTrackCount" | "libraryBackupName">;
  try {
    libraryState = await commitPlayerLibrary(root, stagedLibrary, now);
  } catch (error) {
    await restoreOriginal(location.file, original);
    throw error;
  }

  const playlistName = result?.name ?? staged.playlistName;
  const alternativesName = altResult?.name ?? staged.alternativesName;
  const already = playlistTrackCount(library, playlistName);
  const trackCount = result ? perfMatch.trackIds.length : already || perfMatch.trackIds.length;
  const libraryCount = lists.reduce((sum, list) => sum + list.ids.length, 0);
  if (
    trackCount < 1 ||
    (libraryState.library === "written" && libraryState.libraryTrackCount !== libraryCount)
  ) {
    if (stagedLibrary.kind === "planned") {
      await restoreOriginal(stagedLibrary.handle, stagedLibrary.original).catch(() => undefined);
      await publishSyncBaseline(stagedLibrary.dir, new Uint8Array(stagedLibrary.original)).catch(
        () => undefined,
      );
    }
    await restoreOriginal(location.file, original);
    throw libraryUnwritable();
  }
  await rememberWrittenSnapshot(
    root,
    now,
    plannedPdb,
    stagedLibrary.kind === "planned" ? stagedLibrary.bytes : null,
  );
  return {
    playlistName,
    alternativesName,
    // The set playlist receives only the performance tracks. Alternatives are a second playlist.
    trackCount,
    alternativesCount: altResult
      ? altMatch.trackIds.length
      : playlistTrackCount(library, alternativesName),
    backupName,
    newPages: staged.newPages,
    ...libraryState,
  };
}

/** Transactionally replaces one existing playlist against the current database bytes. */
export async function rewriteSetToStick(
  root: DirLike,
  tracks: Wanted[],
  title: string,
  now: Date = new Date(),
  alternativesLabel = "Alternativen",
): Promise<StickWriteDone> {
  return withStickMutation(root, () => rewriteSetToStickUnlocked(root, tracks, title, now, alternativesLabel));
}

async function rewriteSetToStickUnlocked(
  root: DirLike,
  tracks: Wanted[],
  title: string,
  now: Date,
  alternativesLabel: string,
): Promise<StickWriteDone> {
  const location = await findStickDatabase(root);
  await assertLibrariesQuiet(location.dir);
  const original = await readBytes(location.file);
  assertPlayableTree(original);
  const library = parseRekordboxPdb(original.slice(0));
  const existingName = existingStickPlaylistName(library.playlists, title);
  const candidates = library.playlists.filter(
    (item) => item.kind === "playlist" && item.name === existingName,
  );
  if (!existingName || candidates.length !== 1) {
    throw stickError(
      "exports.stickWrite.alreadyThere",
      "Die bestehende Playlist konnte nicht eindeutig gefunden werden. Es wurde nichts verändert.",
    );
  }
  const { performance, alternatives } = splitForStick(tracks);
  const match = matchSetToStick(performance, library);
  const altMatch = matchSetToStick(alternatives, library);
  if (!match.trackIds.length) {
    throw stickError(
      "exports.stickWrite.noneOnStick",
      "Keiner der Titel liegt auf diesem Stick. Es wurde nichts verändert.",
    );
  }

  // Build and fully validate against the current bytes before any database write.
  const playlist = candidates[0];
  const result = replacePlaylistInPdb(original, {
    playlistId: playlist.id,
    trackIds: match.trackIds,
  });
  verifyPdbReplacement(original, result.buffer, {
    playlistId: playlist.id,
    name: playlist.name,
    trackIds: match.trackIds,
  });

  let planned = result.buffer;
  let alternativesName = existingAlternativesPlaylistName(library.playlists, title);
  let altAllocated = 0;
  let altAdded: AddPlaylistResult | null = null;
  let altReplacedId: number | null = null;

  if (altMatch.trackIds.length) {
    if (alternativesName) {
      const altPlaylist = library.playlists.filter(
        (item) => item.kind === "playlist" && item.name === alternativesName,
      );
      if (altPlaylist.length === 1) {
        const altResult = replacePlaylistInPdb(planned, {
          playlistId: altPlaylist[0].id,
          trackIds: altMatch.trackIds,
        });
        verifyPdbReplacement(planned, altResult.buffer, {
          playlistId: altPlaylist[0].id,
          name: altPlaylist[0].name,
          trackIds: altMatch.trackIds,
        });
        planned = altResult.buffer;
        altAllocated = altResult.allocated.length;
        altReplacedId = altPlaylist[0].id;
      }
    } else {
      altAdded = addPlaylistToPdb(planned, {
        name: stickAlternativesPlaylistName(title, alternativesLabel),
        trackIds: altMatch.trackIds,
      });
      planned = altAdded.buffer;
      alternativesName = altAdded.name;
      altAllocated = altAdded.allocated.length;
    }
  }

  const lists = [
    { name: playlist.name, ids: match.trackIds },
    ...(altMatch.trackIds.length && alternativesName
      ? [{ name: alternativesName, ids: altMatch.trackIds }]
      : []),
  ];
  const stagedLibrary = await stagePlayerLibrary(location.dir, library, lists, now);
  const libraryCount = lists.reduce((sum, list) => sum + list.ids.length, 0);
  assertPlayableTree(planned);

  const { backupName } = await commitStickPdb({
    root,
    location,
    original,
    planned,
    now,
    libraryOriginal: stagedLibrary.kind === "planned" ? stagedLibrary.original : null,
    verify: (written) => {
      verifyPdbReplacement(original, result.buffer, {
        playlistId: playlist.id,
        name: playlist.name,
        trackIds: match.trackIds,
      });
      if (altAdded) {
        verifyPdbUpdate(result.buffer, written, {
          playlistId: altAdded.playlistId,
          name: altAdded.name,
          trackIds: altMatch.trackIds,
          changedPages: altAdded.changedPages,
          allocated: altAdded.allocated,
        });
      } else if (altReplacedId != null && alternativesName) {
        verifyPdbReplacement(result.buffer, written, {
          playlistId: altReplacedId,
          name: alternativesName,
          trackIds: altMatch.trackIds,
        });
      } else {
        verifyPdbReplacement(original, written, {
          playlistId: playlist.id,
          name: playlist.name,
          trackIds: match.trackIds,
        });
      }
      assertPlayableTree(written);
    },
  });
  let libraryState: Pick<StickWriteDone, "library" | "libraryTrackCount" | "libraryBackupName">;
  try {
    libraryState = await commitPlayerLibrary(root, stagedLibrary, now);
  } catch (error) {
    await restoreOriginal(location.file, original);
    throw error;
  }
  if (libraryState.library === "written" && libraryState.libraryTrackCount !== libraryCount) {
    if (stagedLibrary.kind === "planned") {
      await restoreOriginal(stagedLibrary.handle, stagedLibrary.original).catch(() => undefined);
      await publishSyncBaseline(stagedLibrary.dir, new Uint8Array(stagedLibrary.original)).catch(
        () => undefined,
      );
    }
    await restoreOriginal(location.file, original);
    throw libraryUnwritable();
  }
  await rememberWrittenSnapshot(
    root,
    now,
    planned,
    stagedLibrary.kind === "planned" ? stagedLibrary.bytes : null,
  );
  return {
    playlistName: playlist.name,
    alternativesName,
    trackCount: match.trackIds.length,
    alternativesCount: altMatch.trackIds.length
      ? altMatch.trackIds.length
      : playlistTrackCount(library, alternativesName),
    backupName,
    newPages: result.allocated.length + altAllocated,
    ...libraryState,
  };
}

export type StickPlaylistDeleteDone = {
  playlistName: string;
  kind: "playlist" | "history";
  backupName: string;
};

/** Id used by the stick playlist list (`playlist:3`, `history:9`). XML imports do not match. */
export function stickPlaylistKey(
  setId: string,
): { playlistId: number; kind: "playlist" | "history" } | null {
  const match = /^(playlist|history):(\d+)$/.exec(setId);
  if (!match) return null;
  const playlistId = Number(match[2]);
  if (!Number.isSafeInteger(playlistId) || playlistId <= 0) return null;
  return { playlistId, kind: match[1] === "history" ? "history" : "playlist" };
}

/**
 * Plans the same playlist removal in the player library. Writes nothing.
 * An unreadable library is left byte-for-byte and the Device Library delete still proceeds.
 * Two rows with the same name abort before either database is touched.
 */
async function stagePlaylistRemoval(dir: DirLike, name: string): Promise<StagedPlayerLibrary> {
  await assertLibrariesQuiet(dir);
  const handle = await file(dir, "exportLibrary.db");
  const baseline = await file(dir, SYNC_BASELINE);
  if (!handle) return { kind: "missing", dir, dropBaseline: Boolean(baseline) };
  const original = await readBytes(handle);
  const planned = await removeOneLibraryPlaylists(new Uint8Array(original), [name]);
  if (planned.status === "ambiguous") throw libraryUnwritable();
  if (planned.status === "untouched") return { kind: "missing", dir, dropBaseline: false };
  if (planned.status === "absent") return { kind: "baseline", dir, bytes: new Uint8Array(original) };
  return {
    kind: "planned",
    dir,
    handle,
    original,
    bytes: planned.bytes,
    trackCount: 1,
  };
}

/**
 * Removes one playlist or history list from export.pdb.
 * A readable player library loses that playlist too, and exportSyncCore.db is
 * updated to match. Audio files stay. master.db on the computer is not touched.
 * A SETBUILDER-Backup copy is written and checked before the database is replaced.
 */
export async function deletePlaylistFromStick(
  root: DirLike,
  playlistId: number,
  kind: "playlist" | "history",
  now: Date = new Date(),
): Promise<StickPlaylistDeleteDone> {
  return withStickMutation(root, () => deletePlaylistFromStickUnlocked(root, playlistId, kind, now));
}

async function deletePlaylistFromStickUnlocked(
  root: DirLike,
  playlistId: number,
  kind: "playlist" | "history",
  now: Date,
): Promise<StickPlaylistDeleteDone> {
  const location = await findStickDatabase(root);
  await assertLibrariesQuiet(location.dir);
  const original = await readBytes(location.file);
  assertPlayableTree(original);
  const result = deletePlaylistFromPdb(original, { playlistId, kind });
  const stagedLibrary =
    kind === "playlist"
      ? await stagePlaylistRemoval(location.dir, result.name)
      : { kind: "missing" as const, dir: location.dir, dropBaseline: false };

  const { backupName } = await commitStickPdb({
    root,
    location,
    original,
    planned: result.buffer,
    now,
    verify: (written) => {
      verifyPdbDeletion(original, written, {
        playlistId: result.playlistId,
        kind: result.kind,
        name: result.name,
        changedPages: result.changedPages,
      });
      if (kind === "playlist") assertPlayableTree(written);
    },
  });
  try {
    await commitPlayerLibrary(root, stagedLibrary, now);
  } catch (error) {
    await restoreOriginal(location.file, original);
    throw error;
  }
  return { playlistName: result.name, kind: result.kind, backupName };
}

async function writeTextFile(dir: DirLike, name: string, text: string) {
  const handle = await dir.getFileHandle(name, { create: true });
  await replaceFile(handle, new TextEncoder().encode(text));
}

/** Prefer SETBUILDER-Backup; fall back to legacy SETFORM-Backup for reads. */
async function resolveBackupDir(root: DirLike): Promise<DirLike | null> {
  return (await child(root, BACKUP_DIR)) ?? (await child(root, BACKUP_DIR_LEGACY));
}

/** XML and M3U next to the database, for players that ignore export.pdb. */
export async function writeStickSidecars(
  root: DirLike,
  draft: SetDraft,
  t: Translate = tDe,
): Promise<string[]> {
  const dir = await root.getDirectoryHandle(SIDECAR_DIR, { create: true });
  const slug = (draft.title || "setbuilder")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "setbuilder";
  const written = [REKORDBOX_XML_NAME, `${slug}.m3u`];
  await writeTextFile(dir, REKORDBOX_XML_NAME, buildRekordboxXmlChecked(draft, t));
  await writeTextFile(dir, `${slug}.m3u`, buildM3u(draft, t));
  if (draft.tracks.some((track) => track.role === "safety")) {
    const altName = `${slug}-alternatives.m3u`;
    await writeTextFile(dir, altName, buildM3uAlternatives(draft, t));
    written.push(altName);
  }
  return written;
}

/** Keeps the newest PDB backups, deletes the rest. */
export async function pruneBackups(root: DirLike, keep = BACKUP_KEEP): Promise<string[]> {
  return pruneNamedBackups(root, PDB_BACKUP_RE, keep);
}

/**
 * Full MP3 copies in SETBUILDER-Backup are only needed while a write is in
 * flight. Drop leftovers; keep `keepName` when rollback could not be verified.
 */
export async function pruneMp3Backups(root: DirLike, keepName?: string): Promise<string[]> {
  const dir = await resolveBackupDir(root);
  if (!dir?.keys || !dir.removeEntry) return [];
  const drop: string[] = [];
  for await (const name of dir.keys()) {
    if (!MP3_BACKUP_RE.test(name) || name === keepName) continue;
    drop.push(name);
  }
  drop.sort();
  for (const name of drop) await dir.removeEntry(name);
  return drop;
}

/** Newest PDB / library copies stay; leftover MP3 copies go. */
export async function pruneStickBackups(root: DirLike): Promise<void> {
  await pruneBackups(root, BACKUP_KEEP);
  await pruneLibraryBackups(root);
  await pruneNamedBackups(root, LIBRARY_ASIDE_RE, BACKUP_KEEP);
  await pruneMp3Backups(root);
}

async function restoreOriginal(handle: FileLike, original: ArrayBuffer) {
  const current = await readBytes(handle).catch(() => null);
  if (current && sameBytes(current, original)) return;
  await replaceFile(handle, original);
  if (!sameBytes(await readBytes(handle), original)) {
    throw stickError(
      "exports.stickWrite.restoreFailed",
      "Die Stick-Datenbank konnte nicht zurückgesetzt werden. Bitte den Stick in rekordbox neu exportieren oder die Sicherung in SETBUILDER-Backup kopieren.",
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Restore

export async function latestBackupName(root: DirLike): Promise<string | null> {
  const dir = await resolveBackupDir(root);
  if (!dir?.keys) return null;
  const names: string[] = [];
  for await (const name of dir.keys()) if (/^export-\d{8}-\d{6}\.pdb$/.test(name)) names.push(name);
  names.sort();
  return names.length ? names[names.length - 1] : null;
}

/** Puts a named SETBUILDER-Backup export-*.pdb back as export.pdb after a parse check. */
export async function restoreBackup(root: DirLike, backupName: string): Promise<string> {
  return withStickMutation(root, () => restoreBackupUnlocked(root, backupName));
}

async function restoreBackupUnlocked(root: DirLike, backupName: string): Promise<string> {
  const location = await findStickDatabase(root);
  const dir = await resolveBackupDir(root);
  if (!dir || !/^export-\d{8}-\d{6}\.pdb$/.test(backupName)) {
    throw stickError(
      "exports.stickWrite.noBackup",
      "Auf diesem Stick gibt es noch keine SETBUILDER-Sicherung.",
    );
  }
  const backup = await readBytes(await dir.getFileHandle(backupName));
  parseRekordboxPdb(backup.slice(0));
  const current = await readBytes(location.file);
  try {
    await replaceLivePdb(location, backup);
  } catch {
    await replaceFile(location.file, current).catch(() => undefined);
    throw stickError(
      "exports.stickWrite.restoreFailed",
      "Die Stick-Datenbank konnte nicht zurückgesetzt werden. Tippe „Sicherung zurück“ (SETBUILDER-Backup), oder exportiere den Stick in rekordbox neu.",
      { backup: backupName },
    );
  }
  if (!sameBytes(await readBytes(location.file), backup)) {
    await replaceFile(location.file, current);
    throw stickError(
      "exports.stickWrite.restoreFailed",
      "Die Stick-Datenbank konnte nicht zurückgesetzt werden. Tippe „Sicherung zurück“ (SETBUILDER-Backup), oder exportiere den Stick in rekordbox neu.",
      { backup: backupName },
    );
  }
  return backupName;
}

/** Puts the newest backup back as export.pdb, after checking it is a readable database. */
export async function restoreLatestBackup(root: DirLike): Promise<string> {
  const name = await latestBackupName(root);
  if (!name) {
    throw stickError(
      "exports.stickWrite.noBackup",
      "Auf diesem Stick gibt es noch keine SETBUILDER-Sicherung.",
    );
  }
  return restoreBackup(root, name);
}

export async function listLibraryAsides(root: DirLike): Promise<string[]> {
  const dir = await resolveBackupDir(root);
  if (!dir?.keys) return [];
  const names: string[] = [];
  for await (const name of dir.keys()) if (LIBRARY_ASIDE_RE.test(name)) names.push(name);
  names.sort();
  return names;
}

async function latestLibraryAside(root: DirLike): Promise<string | null> {
  const names = await listLibraryAsides(root);
  return names.at(-1) ?? null;
}

/** Drops WAL leftovers only after the live player library is confirmed back. */
async function clearLibrarySidecars(dir: DirLike): Promise<void> {
  if (!dir.removeEntry) return;
  for (const name of LIBRARY_SIDECARS) {
    try {
      await withTimeout(
        dir.removeEntry(name),
        5_000,
        "exports.stickWrite.libraryBusy",
        "rekordbox hält die Player-Library noch offen. In rekordbox den Stick auswerfen oder rekordbox schließen, dann erneut vorbereiten.",
      );
    } catch {
      /* wal/shm may stay locked; the main db is what players prefer */
    }
  }
}

/**
 * Leaves the player library on the stick. When the live file is missing and a
 * backup remains, that backup is copied back. Nothing is deleted.
 */
export async function prepareStickForPlayers(
  root: DirLike,
  now = new Date(),
  report?: StickPrepareReporter,
): Promise<{
  aside: boolean;
  backupName: string | null;
  restored: boolean;
}> {
  return withStickMutation(root, () => prepareStickForPlayersUnlocked(root, now, report));
}

async function prepareStickForPlayersUnlocked(
  root: DirLike,
  now: Date,
  report?: StickPrepareReporter,
): Promise<{
  aside: boolean;
  backupName: string | null;
  restored: boolean;
}> {
  void now;
  report?.({ stage: "locate" });
  const location = await withTimeout(
    findStickDatabase(root),
    PREPARE_STEP_MS,
    "exports.stickWrite.prepareTimeout",
    "Die Player-Library wurde zu lange nicht gefunden. Stick stecken lassen. In rekordbox auswerfen oder rekordbox schließen, dann erneut versuchen.",
  );
  const lib = await file(location.dir, "exportLibrary.db");
  if (lib) {
    report?.({ stage: "done" });
    return { aside: false, backupName: null, restored: false };
  }
  const existing = await latestLibraryAside(root);
  if (!existing) {
    report?.({ stage: "done" });
    return { aside: false, backupName: null, restored: false };
  }
  const backupName = await restorePlayerLibraryUnlocked(root, report);
  if (!(await file(location.dir, "exportLibrary.db"))) {
    throw stickError(
      "exports.stickWrite.restoreFailed",
      "Die Player-Bibliothek konnte nicht aus der Sicherung zurückgelegt werden. Es wurde nichts gelöscht.",
    );
  }
  await clearLibrarySidecars(location.dir);
  report?.({ stage: "done" });
  return { aside: false, backupName, restored: true };
}

/** Puts the newest set-aside OneLibrary back as exportLibrary.db. */
export async function restorePlayerLibrary(
  root: DirLike,
  report?: StickPrepareReporter,
): Promise<string> {
  return withStickMutation(root, () => restorePlayerLibraryUnlocked(root, report));
}

async function restorePlayerLibraryUnlocked(
  root: DirLike,
  report?: StickPrepareReporter,
): Promise<string> {
  report?.({ stage: "locate" });
  const location = await findStickDatabase(root);
  const names = await listLibraryAsides(root);
  const dir = await resolveBackupDir(root);
  const name = names.at(-1);
  if (!name || !dir) {
    throw stickError(
      "exports.stickWrite.noAside",
      "Auf diesem Stick liegt keine beiseitegelegte Player-Library.",
    );
  }
  const source = await dir.getFileHandle(name);
  const sourceMeta = await source.getFile();
  const handle = await location.dir.getFileHandle("exportLibrary.db", { create: true });
  report?.({ stage: "copy", bytesDone: 0, bytesTotal: sourceMeta.size });
  const copied = await copyFileStreaming(source, handle, (bytesDone, bytesTotal) => {
    report?.({ stage: "copy", bytesDone, bytesTotal });
  });
  report?.({ stage: "verify", bytesDone: copied, bytesTotal: copied });
  const written = await handle.getFile();
  if (written.size !== copied || written.size !== sourceMeta.size) {
    throw stickError(
      "exports.stickWrite.restoreFailed",
      "Die Stick-Datenbank konnte nicht zurückgesetzt werden. Bitte den Stick in rekordbox neu exportieren oder die Datei aus SETBUILDER-Backup zurückkopieren.",
    );
  }
  report?.({ stage: "done" });
  return name;
}
