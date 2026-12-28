/**
 * Persistent cue and energy scan cache. Stick name alone is not the identity:
 * export.pdb size and mtime sit on every track so a swapped stick with the
 * same volume name cannot reuse another library's results. Per-track ANLZ
 * and audio size/mtime decide whether a hit is still valid after rekordbox
 * rewrites the database.
 */

import { hasKnownEnergy, isEnergySource } from "@/lib/energy";
import type { RekordboxStickSet, StickTrack } from "@/lib/rekordbox-stick";
import type { EnergySource, MemoryCue } from "@/lib/set";
import type { AnlzCue } from "@/lib/anlz-cues";

/** Bump when Essentia energy scoring or the analysis window changes. */
export const ENERGY_MODEL_VERSION = 1;

export const SCAN_CACHE_SCHEMA = 1;

export type FileIdentity = {
  size: number;
  mtimeMs: number;
};

export type StickFingerprint = {
  name: string;
  pdbBytes: number;
  pdbMtimeMs: number;
};

export type CachedHotCue = {
  slot: number;
  timeMs: number;
  name: string;
  endMs?: number;
};

export type CueCachePayload = {
  dat: FileIdentity;
  ext: FileIdentity | null;
  hasCues: boolean;
  cues: CachedHotCue[];
  memoryCues: MemoryCue[];
};

export type EnergyCachePayload = {
  audio: FileIdentity;
  /** False when the ID3 read finished and found no trusted level. */
  known: boolean;
  level?: number;
  source?: EnergySource;
  modelVersion?: number;
};

export type TrackScanRecord = {
  key: string;
  stickName: string;
  pdbBytes: number;
  pdbMtimeMs: number;
  pdbId: number;
  filePath: string;
  cue?: CueCachePayload;
  energy?: EnergyCachePayload;
};

export type ScanCacheStore = {
  listStick(stickName: string): Promise<TrackScanRecord[]>;
  putTracks(records: readonly TrackScanRecord[]): Promise<void>;
  deleteKeys(keys: readonly string[]): Promise<void>;
};

export function normalizeScanPath(path: string): string {
  return path.replaceAll("\\", "/").replace(/^\/+/, "").trim().toLowerCase();
}

export function scanCacheTrackKey(stickName: string, pdbId: number, filePath: string): string {
  return `${stickName.trim() || "stick"}\0${pdbId}\0${normalizeScanPath(filePath)}`;
}

export function fileIdentityOf(blob: { size: number; lastModified?: number }): FileIdentity {
  return { size: blob.size, mtimeMs: blob.lastModified ?? 0 };
}

export function identitiesMatch(
  left: FileIdentity | null | undefined,
  right: FileIdentity | null | undefined,
): boolean {
  if (!left && !right) return true;
  if (!left || !right) return false;
  return left.size === right.size && left.mtimeMs === right.mtimeMs;
}

export function cueIdentityMatch(
  cached: CueCachePayload,
  live: { dat: FileIdentity; ext: FileIdentity | null },
): boolean {
  return identitiesMatch(cached.dat, live.dat) && identitiesMatch(cached.ext, live.ext);
}

export function energyIdentityMatch(cached: EnergyCachePayload, live: FileIdentity): boolean {
  if (!identitiesMatch(cached.audio, live)) return false;
  if (cached.source === "measured" && cached.modelVersion !== ENERGY_MODEL_VERSION) return false;
  return true;
}

export function cachedHotCues(cues: readonly AnlzCue[] | null | undefined): CachedHotCue[] {
  if (!cues?.length) return [];
  return cues.map((cue) => ({
    slot: cue.slot,
    timeMs: cue.timeMs,
    name: cue.name,
    ...(cue.endMs != null && cue.endMs > cue.timeMs ? { endMs: cue.endMs } : {}),
  }));
}

export function energyPayloadFromTrack(
  track: { energyLevel?: number; energySource?: unknown },
  audio: FileIdentity,
): EnergyCachePayload {
  if (hasKnownEnergy(track) && track.energyLevel != null) {
    const source = isEnergySource(track.energySource) ? track.energySource : "tag";
    return {
      audio,
      known: true,
      level: track.energyLevel,
      source,
      ...(source === "measured" ? { modelVersion: ENERGY_MODEL_VERSION } : {}),
    };
  }
  return { audio, known: false };
}

export function createMemoryScanCache(): ScanCacheStore {
  const tracks = new Map<string, TrackScanRecord>();
  return {
    async listStick(stickName) {
      const name = stickName.trim() || "stick";
      return [...tracks.values()].filter((row) => row.stickName === name);
    },
    async putTracks(records) {
      for (const record of records) tracks.set(record.key, record);
    },
    async deleteKeys(keys) {
      for (const key of keys) tracks.delete(key);
    },
  };
}

let store: ScanCacheStore = createMemoryScanCache();

export function getScanCacheStore(): ScanCacheStore {
  return store;
}

export function setScanCacheStore(next: ScanCacheStore): void {
  store = next;
}

export function resetScanCacheStore(): void {
  store = createMemoryScanCache();
}

export async function loadStickScanCache(stickName: string): Promise<Map<string, TrackScanRecord>> {
  const rows = await getScanCacheStore().listStick(stickName);
  return new Map(rows.map((row) => [row.key, row]));
}

export async function putScanCacheTracks(records: readonly TrackScanRecord[]): Promise<void> {
  if (!records.length) return;
  await getScanCacheStore().putTracks(records);
}

export async function pruneStickScanCache(
  fingerprint: StickFingerprint,
  liveKeys: ReadonlySet<string>,
): Promise<void> {
  const rows = await getScanCacheStore().listStick(fingerprint.name);
  const drop = rows.filter((row) => !liveKeys.has(row.key)).map((row) => row.key);
  if (drop.length) await getScanCacheStore().deleteKeys(drop);
}

export function liveScanCacheKeys(
  fingerprint: StickFingerprint,
  sets: readonly RekordboxStickSet[],
): Set<string> {
  const keys = new Set<string>();
  for (const set of sets) {
    for (const track of set.tracks) {
      const filePath = track.filePath.trim();
      if (!filePath) continue;
      keys.add(scanCacheTrackKey(fingerprint.name, stickTrackPdbId(track), filePath));
    }
  }
  return keys;
}

export function applyCueCacheToStickSets(
  sets: readonly RekordboxStickSet[],
  hits: ReadonlyMap<string, boolean>,
): RekordboxStickSet[] {
  if (hits.size === 0) return sets as RekordboxStickSet[];
  let changed = false;
  const next = sets.map((set) => {
    let tracksChanged = false;
    const tracks = set.tracks.map((track) => {
      const path = track.filePath.trim();
      if (!path || typeof track.hasCues === "boolean") return track;
      const hit = hits.get(path) ?? hits.get(normalizeScanPath(path));
      if (hit === undefined) return track;
      tracksChanged = true;
      return { ...track, hasCues: hit };
    });
    if (!tracksChanged) return set;
    changed = true;
    return { ...set, tracks };
  });
  return changed ? next : (sets as RekordboxStickSet[]);
}

export function applyEnergyCacheToStickSets(
  sets: readonly RekordboxStickSet[],
  hits: ReadonlyMap<string, EnergyCachePayload>,
): { sets: RekordboxStickSet[]; checkedPaths: Set<string> } {
  const checkedPaths = new Set<string>();
  if (hits.size === 0) return { sets: sets as RekordboxStickSet[], checkedPaths };
  let changed = false;
  const next = sets.map((set) => {
    let tracksChanged = false;
    const tracks = set.tracks.map((track) => {
      const path = track.filePath.trim();
      if (!path) return track;
      const hit = hits.get(path) ?? hits.get(normalizeScanPath(path));
      if (!hit) return track;
      checkedPaths.add(path);
      if (!hit.known || hit.level == null) return track;
      if (hasKnownEnergy(track)) return track;
      tracksChanged = true;
      return {
        ...track,
        energyLevel: hit.level,
        energySource: hit.source ?? "tag",
      };
    });
    if (!tracksChanged) return set;
    changed = true;
    return { ...set, tracks };
  });
  return { sets: changed ? next : (sets as RekordboxStickSet[]), checkedPaths };
}

export function mergeTrackRecord(
  previous: TrackScanRecord | undefined,
  patch: Omit<TrackScanRecord, "cue" | "energy"> & {
    cue?: CueCachePayload;
    energy?: EnergyCachePayload;
  },
): TrackScanRecord {
  const cue = patch.cue ?? previous?.cue;
  const energy = patch.energy ?? previous?.energy;
  return {
    key: patch.key,
    stickName: patch.stickName,
    pdbBytes: patch.pdbBytes,
    pdbMtimeMs: patch.pdbMtimeMs,
    pdbId: patch.pdbId,
    filePath: patch.filePath,
    ...(cue ? { cue } : {}),
    ...(energy ? { energy } : {}),
  };
}

export function stickTrackPdbId(track: Pick<StickTrack, "id"> & { uri?: string }): number {
  const fromUri = /^rekordbox:(\d+)$/.exec(track.uri ?? "");
  if (fromUri) return Number(fromUri[1]);
  const parts = track.id.split(":");
  if (parts[0] === "rekordbox" && /^\d+$/.test(parts[2] ?? "")) return Number(parts[2]);
  const parsed = Number(track.id);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}
