/**
 * Resolve a set track's rekordbox filePath to a File (and optional writable handle)
 * on the remembered stick directory.
 */

import { ID3_ENERGY_PREFIX, id3PrefixLength, id3v2Size } from "@/lib/openkey/decode-window";
import { artworkFromId3, energyLevelFromId3 } from "@/lib/openkey/writeEnergy";
import { hasKnownEnergy } from "@/lib/energy";
import type { EnergySource, SetDraft } from "@/lib/set";
import type { RekordboxStickSet } from "@/lib/rekordbox-stick";
import {
  addRememberedStickFiles,
  getStickFilesEpoch,
  lookupRememberedStickFile,
  rememberArtworkBlob,
  stickArtworkUrl,
} from "@/lib/stick-audio";
import { BACKUP_DIR, pruneMp3Backups, type DirLike, type FileLike } from "@/lib/rekordbox-stick-write";
import { getStickFile, readBlobBuffer } from "@/lib/stick-busy";
import { withStickMutation } from "@/lib/stick-write-guard";
import { withStickWriteLock } from "@/lib/stick-write-lock";
import {
  loadPersistedStickHandle,
  resolveStickFile,
  stickPermission,
  type PersistableDir,
} from "@/lib/stick-session";
import { savedVolumeHandle } from "@/lib/stick-volume-client";

export type StickTrackFile = {
  file: File;
  /** Present when resolved from the directory handle — needed to write ID3. */
  handle: FileLike | null;
  relativePath: string;
};

async function child(dir: DirLike, name: string): Promise<DirLike | null> {
  try {
    return await dir.getDirectoryHandle(name);
  } catch {
    return null;
  }
}

async function fileHandle(dir: DirLike, name: string): Promise<FileLike | null> {
  try {
    return await dir.getFileHandle(name);
  } catch {
    return null;
  }
}

async function asFile(handle: FileLike, relative: string): Promise<File | null> {
  const blob = await getStickFile(handle);
  if (typeof File === "undefined") return null;
  const file =
    blob instanceof File
      ? blob
      : new File([await readBlobBuffer(blob)], relative.split("/").pop() || "file");
  try {
    Object.defineProperty(file, "webkitRelativePath", {
      value: relative,
      configurable: true,
    });
  } catch {
    /* ignore */
  }
  return file;
}

/** Path variants like resolveStickFile: full path, or stripped leading folder. */
function pathVariants(filePath: string): string[] {
  const trimmed = filePath.replaceAll("\\", "/").replace(/^\/+/, "");
  if (!trimmed) return [];
  const variants = [trimmed];
  const parts = trimmed.split("/").filter(Boolean);
  if (parts.length > 1) variants.push(parts.slice(1).join("/"));
  return variants;
}

/** Resolve filePath → File + FileSystemFileHandle when the stick root is available. */
export async function resolveStickTrackFile(
  root: DirLike,
  filePath: string,
): Promise<StickTrackFile | null> {
  for (const variant of pathVariants(filePath)) {
    const segments = variant.split("/").filter(Boolean);
    let dir: DirLike | null = root;
    for (const segment of segments.slice(0, -1)) {
      dir = dir ? await child(dir, segment) : null;
      if (!dir) break;
    }
    const name = segments[segments.length - 1];
    const handle = dir && name ? await fileHandle(dir, name) : null;
    if (!handle) continue;
    const file = await asFile(handle, variant);
    if (file) return { file, handle, relativePath: variant };
  }
  return null;
}

/**
 * Resolve a track file for analysis (and write when possible).
 * Prefers the persisted stick directory handle; falls back to remembered Files
 * (analyze-only, no write handle).
 */
export async function resolveTrackAudio(
  filePath: string,
  root?: DirLike | null,
): Promise<StickTrackFile | null> {
  const stick =
    root ??
    (await loadPersistedStickHandle().catch(() => null));
  if (stick) {
    const fromHandle = await resolveStickTrackFile(stick, filePath);
    if (fromHandle) return fromHandle;
    // Read-only path walk without write handle (older resolveStickFile).
    const file = await resolveStickFile(stick, filePath);
    if (file) {
      return {
        file,
        handle: null,
        relativePath: filePath.replaceAll("\\", "/").replace(/^\/+/, ""),
      };
    }
  }
  if (filePath.replaceAll("\\", "/").startsWith("/") || /^[A-Za-z]:\//.test(filePath.replaceAll("\\", "/"))) {
    try {
      const { isLocalMusicPath } = await import("@/lib/local-library");
      const { readLocalLibraryFile } = await import("@/lib/local-library-client");
      if (isLocalMusicPath(filePath)) {
        const local = await readLocalLibraryFile(filePath);
        if (local) {
          return { file: local, handle: null, relativePath: filePath.replaceAll("\\", "/") };
        }
      }
    } catch {
      /* Browser without the desktop library API. */
    }
  }
  const remembered = lookupRememberedStickFile(filePath);
  if (!remembered) return null;
  return {
    file: remembered,
    handle: null,
    relativePath: remembered.webkitRelativePath || remembered.name,
  };
}

const artworkMiss = new Set<string>();
const artworkInflight = new Set<string>();
let artworkEpoch = -1;

function artworkCached(path: string): boolean {
  const large = path.replace(/(\.[a-z]+)$/i, "_m$1");
  return Boolean((large !== path && stickArtworkUrl(large)) || stickArtworkUrl(path));
}

async function resolveArtworkFile(roots: DirLike[], path: string): Promise<File | null> {
  const large = path.replace(/(\.[a-z]+)$/i, "_m$1");
  const candidates = large !== path ? [large, path] : [path];
  for (const root of roots) {
    for (const candidate of candidates) {
      try {
        const file = await resolveStickFile(root, candidate);
        if (file && file.size > 0) return file;
      } catch {
        /* The other size, or the other stick root, may still have it. */
      }
    }
  }
  return null;
}

/**
 * Read Artwork-folder JPEGs for library rows that are not already in memory.
 * A full folder pick already holds them; a volume reconnect only hydrated the set.
 */
export async function rememberLibraryArtwork(paths: readonly string[]): Promise<void> {
  const epoch = getStickFilesEpoch();
  if (artworkEpoch !== epoch) {
    artworkMiss.clear();
    artworkEpoch = epoch;
  }
  const missing = [...new Set(paths.map((path) => path.trim()).filter(Boolean))].filter(
    (path) => !artworkCached(path) && !artworkMiss.has(path) && !artworkInflight.has(path),
  );
  if (!missing.length) return;
  for (const path of missing) artworkInflight.add(path);
  let attempted = false;
  try {
    const roots: DirLike[] = [];
    const volume = savedVolumeHandle();
    if (volume) roots.push(volume);
    try {
      const persisted = await loadPersistedStickHandle();
      if (
        persisted &&
        !roots.includes(persisted) &&
        (await stickPermission(persisted, "read", false))
      ) {
        roots.push(persisted);
      }
    } catch {
      /* The saved volume can still serve the jpegs. */
    }
    if (!roots.length) return;
    attempted = true;
    for (let index = 0; index < missing.length; index += 8) {
      const slice = missing.slice(index, index + 8);
      const files = (
        await Promise.all(slice.map((path) => resolveArtworkFile(roots, path)))
      ).filter((file): file is File => Boolean(file));
      if (!files.length) continue;
      addRememberedStickFiles(files);
      artworkEpoch = getStickFilesEpoch();
    }
  } finally {
    for (const path of missing) artworkInflight.delete(path);
    if (attempted) {
      for (const path of missing) {
        if (!artworkCached(path)) artworkMiss.add(path);
      }
    }
  }
}

/** MP3 / MPEG only — ID3 write is unsupported for other formats. */
export function isWritableMp3(file: File, filePath = ""): boolean {
  const name = (file.name || "").toLowerCase();
  const path = filePath.toLowerCase();
  if (
    name.endsWith(".mp3") ||
    name.endsWith(".mp2") ||
    path.endsWith(".mp3") ||
    path.endsWith(".mp2")
  ) {
    return true;
  }
  const type = (file.type || "").toLowerCase();
  return type === "audio/mpeg" || type === "audio/mp3" || type === "audio/mpeg3";
}

/** Prompt once for batch readwrite on the stick root. */
export async function ensureStickWriteAccess(
  handle?: PersistableDir | null,
): Promise<PersistableDir | null> {
  const root = handle ?? (await loadPersistedStickHandle().catch(() => null));
  if (!root) return null;
  if (!(await stickPermission(root, "readwrite", true))) return null;
  return root;
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index]);
}

async function commitStickFileBytes(
  handle: FileLike,
  data: Uint8Array,
): Promise<void> {
  const writable = await handle.createWritable();
  try {
    // Copy into a fresh ArrayBuffer — some browsers reject SharedArrayBuffer views.
    const buffer = new Uint8Array(data.byteLength);
    buffer.set(data);
    await writable.write(buffer);
    await writable.close();
  } catch (error) {
    await writable.abort?.().catch(() => undefined);
    throw error;
  }
}

async function readHandleBytes(handle: FileLike): Promise<Uint8Array> {
  return new Uint8Array(await (await handle.getFile()).arrayBuffer());
}

const MP3_TEMP_SUFFIX = ".setbuilder-new";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function stampFile(now: Date): string {
  return `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
}

function mp3BackupName(relativePath: string, now: Date): string {
  const base = (relativePath.split("/").pop() || "track.mp3")
    .replace(/[^\w.\-]+/g, "_")
    .slice(0, 80);
  return `MP3-${stampFile(now)}-${base}`;
}

async function parentDirOf(
  root: DirLike,
  relativePath: string,
): Promise<{ dir: DirLike; name: string } | null> {
  const parts = relativePath.replaceAll("\\", "/").replace(/^\/+/, "").split("/").filter(Boolean);
  if (!parts.length) return null;
  let dir: DirLike = root;
  for (const segment of parts.slice(0, -1)) {
    try {
      dir = await dir.getDirectoryHandle(segment);
    } catch {
      return null;
    }
  }
  return { dir, name: parts[parts.length - 1] };
}

export type StickFileWriteOptions = {
  /** Stick root — SETBUILDER-Backup lives here, same as export.pdb. */
  root?: DirLike | null;
  /** rekordbox filePath, used for the sibling temp and the backup name. */
  relativePath?: string;
  now?: Date;
};

/**
 * Replace a stick file the way export.pdb is replaced: verified SETBUILDER-Backup
 * copy, sibling temp, live read-back, then RAM restore and backup-file restore
 * if anything fails.
 */
export async function writeVerifiedStickFileBytes(
  handle: FileLike,
  data: Uint8Array,
  options?: StickFileWriteOptions,
): Promise<void> {
  if (options?.root) {
    return withStickMutation(options.root, () => writeVerifiedStickFileBytesUnlocked(handle, data, options));
  }
  return withStickWriteLock(() => writeVerifiedStickFileBytesUnlocked(handle, data, options));
}

async function writeVerifiedStickFileBytesUnlocked(
  handle: FileLike,
  data: Uint8Array,
  options?: StickFileWriteOptions,
): Promise<void> {
  const original = (await readHandleBytes(handle)).slice();
  const expected = data.slice();
  const root = options?.root ?? null;
  const relativePath = (options?.relativePath ?? handle.name).trim();
  let backupHandle: FileLike | null = null;
  let backupName: string | null = null;

  async function restoreLive(): Promise<void> {
    const current = await readHandleBytes(handle).catch(() => null);
    if (current && sameBytes(current, original)) return;
    try {
      await commitStickFileBytes(handle, original);
      if (sameBytes(await readHandleBytes(handle), original)) return;
    } catch {
      /* fall through to the on-stick backup */
    }
    if (!backupHandle) {
      throw new Error("The original stick file could not be restored.");
    }
    const fromBackup = await readHandleBytes(backupHandle);
    await commitStickFileBytes(handle, fromBackup);
    const restored = await readHandleBytes(handle);
    if (!sameBytes(restored, original) && !sameBytes(restored, fromBackup)) {
      throw new Error("The original stick file could not be restored.");
    }
  }

  try {
    if (root) {
      await pruneMp3Backups(root).catch(() => undefined);
      const backupDir = await root.getDirectoryHandle(BACKUP_DIR, { create: true });
      backupName = mp3BackupName(relativePath, options?.now ?? new Date());
      backupHandle = await backupDir.getFileHandle(backupName, { create: true });
      await commitStickFileBytes(backupHandle, original);
      if (!sameBytes(await readHandleBytes(backupHandle), original)) {
        throw new Error("The MP3 backup could not be verified.");
      }
    }

    const parent = root ? await parentDirOf(root, relativePath) : null;
    if (parent) {
      const tempName = `${parent.name}${MP3_TEMP_SUFFIX}`;
      const temp = await parent.dir.getFileHandle(tempName, { create: true });
      try {
        await commitStickFileBytes(temp, expected);
        if (!sameBytes(await readHandleBytes(temp), expected)) {
          throw new Error("The written stick file did not match the expected bytes.");
        }
        await commitStickFileBytes(handle, expected);
        if (!sameBytes(await readHandleBytes(handle), expected)) {
          throw new Error("The written stick file did not match the expected bytes.");
        }
      } finally {
        await parent.dir.removeEntry?.(tempName).catch(() => undefined);
      }
    } else {
      await commitStickFileBytes(handle, expected);
      if (!sameBytes(await readHandleBytes(handle), expected)) {
        throw new Error("The written stick file did not match the expected bytes.");
      }
    }
    if (root) await pruneMp3Backups(root).catch(() => undefined);
  } catch (error) {
    try {
      await restoreLive();
    } catch (restoreError) {
      if (root) await pruneMp3Backups(root, backupName ?? undefined).catch(() => undefined);
      throw new AggregateError(
        [error, restoreError],
        "The stick file write failed and rollback could not be verified.",
      );
    }
    if (root) await pruneMp3Backups(root).catch(() => undefined);
    throw error;
  }
}

export type EnergyReadProgress = (
  done: number,
  total: number,
  levels?: ReadonlyMap<string, number>,
) => void;

const ENERGY_READ_CONCURRENCY = 6;
const ENERGY_YIELD_EVERY = 8;
const SKIP_ID3_FRAMES = new Set(["APIC", "GEOB", "PRIV", "MCDI"]);
const ENERGY_ID3_FRAMES = new Set(["TXXX", "COMM", "TIT1", "TPE4", "TPUB"]);

/** ID3 Energy Level from the front of an MP3. Does not decode audio or artwork. */
export async function energyTagFromFile(file: Blob): Promise<number | undefined> {
  if (file.size < 10) return undefined;
  const prefix = new Uint8Array(
    await readBlobBuffer(file.slice(0, Math.min(file.size, ID3_ENERGY_PREFIX))),
  );
  const tagLen = id3v2Size(prefix);
  if (tagLen <= 0) return undefined;
  const fromPrefix = energyLevelFromId3(prefix.subarray(0, Math.min(prefix.length, tagLen)));
  if (fromPrefix != null || prefix.length >= tagLen) return fromPrefix;
  return energySkippingArtwork(file, prefix, tagLen);
}

function packId3(version: 3 | 4, frames: readonly Uint8Array[]): Uint8Array {
  let bodyLen = 0;
  for (const frame of frames) bodyLen += frame.length;
  const out = new Uint8Array(10 + bodyLen);
  out[0] = 0x49;
  out[1] = 0x44;
  out[2] = 0x33;
  out[3] = version;
  out[6] = (bodyLen >> 21) & 0x7f;
  out[7] = (bodyLen >> 14) & 0x7f;
  out[8] = (bodyLen >> 7) & 0x7f;
  out[9] = bodyLen & 0x7f;
  let offset = 10;
  for (const frame of frames) {
    out.set(frame, offset);
    offset += frame.length;
  }
  return out;
}

function id3FrameSize(header: Uint8Array, version: 3 | 4): number {
  return version === 4
    ? ((header[4] & 0x7f) << 21) |
        ((header[5] & 0x7f) << 14) |
        ((header[6] & 0x7f) << 7) |
        (header[7] & 0x7f)
    : ((header[4] << 24) | (header[5] << 16) | (header[6] << 8) | header[7]) >>> 0;
}

/** After a short prefix missed Energy, jump past APIC/GEOB instead of reading them. */
async function energySkippingArtwork(
  file: Blob,
  prefix: Uint8Array,
  tagLen: number,
): Promise<number | undefined> {
  const versionByte = prefix[3];
  if (versionByte !== 3 && versionByte !== 4) return undefined;
  const version = versionByte as 3 | 4;
  let offset = 10;
  if ((prefix[5] & 0x40) !== 0 && prefix.length >= 14) {
    const extended =
      version === 3
        ? ((prefix[10] << 24) | (prefix[11] << 16) | (prefix[12] << 8) | prefix[13]) + 4
        : ((prefix[10] & 0x7f) << 21) |
          ((prefix[11] & 0x7f) << 14) |
          ((prefix[12] & 0x7f) << 7) |
          (prefix[13] & 0x7f);
    offset = 10 + extended;
  }

  const tagEnd = Math.min(file.size, tagLen);
  let bufStart = 0;
  let buf = prefix;
  const collected: Uint8Array[] = [];

  async function bytesAt(abs: number, n: number): Promise<Uint8Array | null> {
    if (n <= 0 || abs + n > tagEnd) return null;
    if (abs >= bufStart && abs + n <= bufStart + buf.length) {
      return buf.subarray(abs - bufStart, abs - bufStart + n);
    }
    const end = Math.min(tagEnd, abs + Math.max(n, 32 * 1024));
    buf = new Uint8Array(await readBlobBuffer(file.slice(abs, end)));
    bufStart = abs;
    if (buf.length < n) return null;
    return buf.subarray(0, n);
  }

  while (offset + 10 <= tagEnd) {
    const head = await bytesAt(offset, 10);
    if (!head || head[0] === 0) break;
    const id = String.fromCharCode(head[0], head[1], head[2], head[3]);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const size = id3FrameSize(head, version);
    if (size < 0 || offset + 10 + size > tagEnd) break;
    if (SKIP_ID3_FRAMES.has(id) || size > 16 * 1024) {
      offset += 10 + size;
      continue;
    }
    if (ENERGY_ID3_FRAMES.has(id)) {
      const raw = await bytesAt(offset, 10 + size);
      if (!raw) break;
      collected.push(raw.slice());
      const hit = energyLevelFromId3(packId3(version, collected));
      if (hit != null) return hit;
    }
    offset += 10 + size;
  }
  return collected.length
    ? energyLevelFromId3(packId3(version, collected))
    : undefined;
}

/**
 * Energy levels found in MP3 tags for tracks that do not have one yet.
 * An anonymous Energy 1 counts as missing. Keyed by track id. Callers merge
 * this into the latest draft so a slow read cannot replace edits made while
 * the files were open.
 */
export async function missingEnergyFromFiles(
  tracks: Array<{
    id: string;
    energyLevel?: number;
    energySource?: EnergySource;
    filePath?: string;
  }>,
  root?: DirLike | null,
  onProgress?: EnergyReadProgress,
  skipPaths?: ReadonlySet<string>,
): Promise<Map<string, number>> {
  const pending = tracks.filter(
    (track) =>
      !hasKnownEnergy(track) &&
      Boolean(track.filePath?.trim()) &&
      !skipPaths?.has(track.filePath!.trim()),
  );
  const levels = new Map<string, number>();
  const byPath = new Map<string, number | undefined>();
  const inflight = new Map<string, Promise<number | undefined>>();
  onProgress?.(0, pending.length, levels);
  if (!pending.length) return levels;

  async function energyForPath(path: string): Promise<number | undefined> {
    if (byPath.has(path)) return byPath.get(path);
    const running = inflight.get(path);
    if (running) return running;
    const task = (async () => {
      try {
        const resolved = await resolveTrackAudio(path, root);
        const energy = resolved ? await energyTagFromFile(resolved.file) : undefined;
        byPath.set(path, energy);
        return energy;
      } catch {
        byPath.set(path, undefined);
        return undefined;
      } finally {
        inflight.delete(path);
      }
    })();
    inflight.set(path, task);
    return task;
  }

  let cursor = 0;
  let done = 0;
  async function worker(): Promise<void> {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= pending.length) return;
      const track = pending[index];
      if (!track) return;
      const path = track.filePath!.trim();
      const energy = await energyForPath(path);
      if (energy != null) levels.set(track.id, energy);
      const n = (done += 1);
      onProgress?.(n, pending.length, levels);
      if (n % ENERGY_YIELD_EVERY === 0 || n === pending.length) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
      }
    }
  }

  const pool = Math.min(ENERGY_READ_CONCURRENCY, pending.length);
  await Promise.all(Array.from({ length: pool }, () => worker()));
  return levels;
}

export type MeasuredEnergy = {
  energy: number;
  source: "tag" | "measured";
  filePath: string;
};

/**
 * Write a finished OpenKey / tag reading onto matching tracks.
 * `fill` leaves a level that is already known. `replace` is a fresh measurement.
 * A value outside 1–10, or an anonymous 1, is not written.
 */
export function stampMeasuredEnergy<T extends {
  id: string;
  filePath?: string;
  energyLevel?: number;
  energySource?: EnergySource;
}>(
  items: readonly T[],
  levels: ReadonlyMap<string, MeasuredEnergy>,
  mode: "replace" | "fill" = "replace",
): T[] {
  if (levels.size === 0) return items as T[];
  return items.map((item) => {
    const entry = measuredEnergyFor(item, levels);
    if (!entry || !hasKnownEnergy({ energyLevel: entry.energy, energySource: entry.source })) {
      return item;
    }
    if (mode === "fill" && hasKnownEnergy(item)) return item;
    if (item.energyLevel === entry.energy && item.energySource === entry.source) return item;
    return { ...item, energyLevel: entry.energy, energySource: entry.source };
  });
}

function measuredEnergyFor<T extends { id: string; filePath?: string }>(
  item: T,
  levels: ReadonlyMap<string, MeasuredEnergy>,
): MeasuredEnergy | undefined {
  const direct = levels.get(item.id);
  if (direct) return direct;
  const path = item.filePath?.trim();
  if (!path) return undefined;
  for (const entry of levels.values()) {
    if (entry.filePath === path) return entry;
  }
  return undefined;
}

/** Merge a finished measurement into the latest draft. Same object when nothing changes. */
export function applyMeasuredEnergyToStickSets(
  sets: readonly RekordboxStickSet[],
  levels: ReadonlyMap<string, MeasuredEnergy>,
  mode: "replace" | "fill" = "replace",
  setId?: string | null,
): RekordboxStickSet[] {
  if (levels.size === 0) return sets as RekordboxStickSet[];
  let changed = false;
  const next = sets.map((set) => {
    if (setId && set.id !== setId) return set;
    const tracks = stampMeasuredEnergy(set.tracks, levels, mode);
    if (tracks.every((track, index) => track === set.tracks[index])) return set;
    changed = true;
    return { ...set, tracks };
  });
  return changed ? next : (sets as RekordboxStickSet[]);
}

/**
 * Keep Energy that this session already measured or tagged when export.pdb
 * is read again. PDB comments lag behind ID3, so a wholesale replace would
 * make the playlist lightning look unsaved.
 */
export function preserveKnownEnergy(
  previous: readonly RekordboxStickSet[],
  next: readonly RekordboxStickSet[],
): RekordboxStickSet[] {
  if (previous.length === 0 || next.length === 0) return next as RekordboxStickSet[];
  const byId = new Map<string, { energyLevel: number; energySource: EnergySource }>();
  const byPath = new Map<string, { energyLevel: number; energySource: EnergySource }>();
  for (const set of previous) {
    for (const track of set.tracks) {
      if (!hasKnownEnergy(track) || track.energyLevel == null) continue;
      const source: EnergySource =
        track.energySource === "tag" ||
        track.energySource === "measured" ||
        track.energySource === "manual"
          ? track.energySource
          : "measured";
      const kept = { energyLevel: track.energyLevel, energySource: source };
      byId.set(track.id, kept);
      const path = track.filePath.trim();
      if (path) byPath.set(path, kept);
    }
  }
  if (byId.size === 0 && byPath.size === 0) return next as RekordboxStickSet[];
  let changed = false;
  const merged = next.map((set) => {
    const tracks = set.tracks.map((track) => {
      if (hasKnownEnergy(track)) return track;
      const prior = byId.get(track.id) ?? byPath.get(track.filePath.trim());
      if (!prior) return track;
      changed = true;
      return { ...track, energyLevel: prior.energyLevel, energySource: prior.energySource };
    });
    return tracks.every((track, index) => track === set.tracks[index])
      ? set
      : { ...set, tracks };
  });
  return changed ? merged : (next as RekordboxStickSet[]);
}

export function taggedEnergyFromLevels(
  tracks: Array<{ id: string; filePath?: string }>,
  levels: ReadonlyMap<string, number>,
): Map<string, MeasuredEnergy> {
  const measured = new Map<string, MeasuredEnergy>();
  if (levels.size === 0) return measured;
  for (const track of tracks) {
    const energy = levels.get(track.id);
    if (energy == null) continue;
    measured.set(track.id, {
      energy,
      source: "tag",
      filePath: track.filePath?.trim() ?? "",
    });
  }
  return measured;
}

/** ID3 Energy for stick playlist rows that export.pdb still has as missing. */
export async function missingStickEnergyFromFiles(
  sets: readonly RekordboxStickSet[],
  root?: DirLike | null,
  onProgress?: EnergyReadProgress,
  skipPaths?: ReadonlySet<string>,
): Promise<Map<string, MeasuredEnergy>> {
  const tracks = sets.flatMap((set) => set.tracks);
  const levels = await missingEnergyFromFiles(tracks, root, onProgress, skipPaths);
  return taggedEnergyFromLevels(tracks, levels);
}

export function applyMeasuredEnergy(
  draft: SetDraft,
  levels: ReadonlyMap<string, MeasuredEnergy>,
  mode: "replace" | "fill" = "replace",
): SetDraft {
  if (levels.size === 0) return draft;
  const tracks = stampMeasuredEnergy(draft.tracks, levels, mode);
  const sourcePool = draft.sourcePool
    ? stampMeasuredEnergy(draft.sourcePool, levels, mode)
    : draft.sourcePool;
  if (
    tracks.every((track, index) => track === draft.tracks[index]) &&
    (sourcePool ?? []).every((track, index) => track === draft.sourcePool?.[index])
  ) {
    return draft;
  }
  return { ...draft, tracks, sourcePool };
}

/** Fill gaps only. Tracks that already have energy, and unknown ids, stay as they are. */
export function applyEnergyLevels(
  draft: SetDraft,
  levels: ReadonlyMap<string, number>,
): SetDraft {
  return stampTaggedEnergy(draft, levels, "fill");
}

/**
 * Replace the set's energy with the tag, including a level the user already
 * had. Tracks with no tag in the map stay as they are.
 */
export function applyRereadEnergyLevels(
  draft: SetDraft,
  levels: ReadonlyMap<string, number>,
): SetDraft {
  return stampTaggedEnergy(draft, levels, "replace");
}

function stampTaggedEnergy(
  draft: SetDraft,
  levels: ReadonlyMap<string, number>,
  mode: "fill" | "replace",
): SetDraft {
  if (levels.size === 0) return draft;
  let changed = false;
  const stamp = <T extends { id: string; energyLevel?: number; energySource?: EnergySource; filePath?: string }>(
    track: T,
  ): T => {
    if (mode === "fill" && hasKnownEnergy(track)) return track;
    const level = levels.get(track.id);
    if (level == null) return track;
    if (track.energyLevel === level && track.energySource === "tag") return track;
    changed = true;
    return { ...track, energyLevel: level, energySource: "tag" as const };
  };
  const tracks = draft.tracks.map(stamp);
  const sourcePool = draft.sourcePool?.map(stamp);
  if (!changed) return draft;
  return { ...draft, tracks, sourcePool };
}

/** ID3 APIC cover from the front of an MP3. Does not decode audio. */
export async function artworkFromFile(
  file: Blob,
): Promise<{ mime: string; bytes: Uint8Array } | null> {
  const header = new Uint8Array(
    await file.slice(0, Math.min(file.size, 10)).arrayBuffer(),
  );
  const length = id3PrefixLength(header, file.size);
  const bytes = new Uint8Array(await file.slice(0, length).arrayBuffer());
  return artworkFromId3(bytes);
}

/**
 * Embedded MP3 covers for tracks that still have no Artwork-folder JPEG.
 * Keyed by track id. Callers merge into the latest draft so a slow read cannot
 * replace a cover the stick JPEG already supplied.
 */
export async function missingCoversFromFiles(
  tracks: Array<{ id: string; imageUrl: string | null; filePath?: string }>,
  root?: DirLike | null,
): Promise<Map<string, string>> {
  const pending = tracks.filter(
    (track) => !track.imageUrl?.trim() && Boolean(track.filePath?.trim()),
  );
  const covers = new Map<string, string>();
  for (const track of pending) {
    try {
      const resolved = await resolveTrackAudio(track.filePath ?? "", root);
      if (!resolved || !isWritableMp3(resolved.file, track.filePath)) continue;
      const picture = await artworkFromFile(resolved.file);
      if (!picture) continue;
      const copy = new Uint8Array(picture.bytes);
      const url = rememberArtworkBlob(
        `id3:${track.filePath}`,
        new Blob([copy], { type: picture.mime }),
      );
      if (url) covers.set(track.id, url);
    } catch {
      // Missing or unreadable files stay without a cover.
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }
  return covers;
}

export function applyCoverUrls(
  draft: SetDraft,
  covers: ReadonlyMap<string, string>,
): SetDraft {
  if (covers.size === 0) return draft;
  let changed = false;
  const stamp = <T extends { id: string; imageUrl: string | null }>(track: T): T => {
    if (track.imageUrl?.trim()) return track;
    const url = covers.get(track.id);
    if (!url) return track;
    changed = true;
    return { ...track, imageUrl: url };
  };
  const tracks = draft.tracks.map(stamp);
  const sourcePool = draft.sourcePool?.map(stamp);
  if (!changed) return draft;
  return { ...draft, tracks, sourcePool };
}
