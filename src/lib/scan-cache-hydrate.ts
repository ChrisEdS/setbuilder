/**
 * Apply cached cue/energy results on stick load, then persist only tracks
 * whose scan actually finished. Unread tracks stay absent so a cancelled
 * pass cannot look like "no cues".
 */

import type { AnlzCue } from "@/lib/anlz-cues";
import type { RekordboxStickSet } from "@/lib/rekordbox-stick";
import type { DirLike } from "@/lib/rekordbox-stick-write";
import { findStickDatabase } from "@/lib/rekordbox-stick-write";
import { resolveTrackAudio } from "@/lib/stick-file";
import { readStickCueSnapshot, statStickAnalysis } from "@/lib/stick-cues";
import { installScanCacheStore } from "@/lib/scan-cache-idb";
import {
  applyCueCacheToStickSets,
  applyEnergyCacheToStickSets,
  cachedHotCues,
  cueIdentityMatch,
  energyIdentityMatch,
  energyPayloadFromTrack,
  fileIdentityOf,
  getScanCacheStore,
  liveScanCacheKeys,
  loadStickScanCache,
  mergeTrackRecord,
  pruneStickScanCache,
  putScanCacheTracks,
  scanCacheTrackKey,
  stickTrackPdbId,
  type CueCachePayload,
  type EnergyCachePayload,
  type FileIdentity,
  type StickFingerprint,
  type TrackScanRecord,
} from "@/lib/scan-cache";
import type { MemoryCue } from "@/lib/set";

const STAT_CONCURRENCY = 6;

export async function readStickFingerprint(root: DirLike): Promise<StickFingerprint | null> {
  try {
    const location = await findStickDatabase(root);
    const blob = await location.file.getFile();
    return {
      name: root.name?.trim() || "stick",
      pdbBytes: blob.size,
      pdbMtimeMs: blob.lastModified ?? 0,
    };
  } catch {
    return null;
  }
}

async function mapPool<T>(items: readonly T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  async function worker(): Promise<void> {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      const item = items[index];
      if (item === undefined) return;
      await run(item);
    }
  }
  const pool = Math.min(limit, items.length);
  if (!pool) return;
  await Promise.all(Array.from({ length: pool }, () => worker()));
}

type LiveTrack = { pdbId: number; filePath: string; key: string };

function uniqueLiveTracks(fingerprint: StickFingerprint, sets: readonly RekordboxStickSet[]): LiveTrack[] {
  const seen = new Set<string>();
  const live: LiveTrack[] = [];
  for (const set of sets) {
    for (const track of set.tracks) {
      const filePath = track.filePath.trim();
      if (!filePath) continue;
      const pdbId = stickTrackPdbId(track);
      const key = scanCacheTrackKey(fingerprint.name, pdbId, filePath);
      if (seen.has(key)) continue;
      seen.add(key);
      live.push({ pdbId, filePath, key });
    }
  }
  return live;
}

async function audioIdentity(root: DirLike, filePath: string): Promise<FileIdentity | null> {
  try {
    const resolved = await resolveTrackAudio(filePath, root);
    if (!resolved) return null;
    return fileIdentityOf(resolved.file);
  } catch {
    return null;
  }
}

export async function applyPersistedScanCache(
  sets: readonly RekordboxStickSet[],
  root: DirLike,
): Promise<{ sets: RekordboxStickSet[]; energyCheckedPaths: Set<string> }> {
  installScanCacheStore();
  const fingerprint = await readStickFingerprint(root);
  if (!fingerprint) return { sets: sets as RekordboxStickSet[], energyCheckedPaths: new Set() };

  const cache = await loadStickScanCache(fingerprint.name);
  const live = uniqueLiveTracks(fingerprint, sets);
  await pruneStickScanCache(fingerprint, liveScanCacheKeys(fingerprint, sets));
  if (cache.size === 0) {
    return { sets: sets as RekordboxStickSet[], energyCheckedPaths: new Set() };
  }

  const cueHits = new Map<string, boolean>();
  const energyHits = new Map<string, EnergyCachePayload>();

  await mapPool(live, STAT_CONCURRENCY, async (track) => {
    const row = cache.get(track.key);
    if (!row) return;
    if (row.cue) {
      const liveAnlz = await statStickAnalysis(root, track.pdbId, track.filePath);
      if (liveAnlz && cueIdentityMatch(row.cue, liveAnlz)) {
        cueHits.set(track.filePath, row.cue.hasCues);
      }
    }
    if (row.energy) {
      const liveAudio = await audioIdentity(root, track.filePath);
      if (liveAudio && energyIdentityMatch(row.energy, liveAudio)) {
        energyHits.set(track.filePath, row.energy);
      }
    }
  });

  const withCues = applyCueCacheToStickSets(sets, cueHits);
  const withEnergy = applyEnergyCacheToStickSets(withCues, energyHits);
  return { sets: withEnergy.sets, energyCheckedPaths: withEnergy.checkedPaths };
}

function recordBase(
  fingerprint: StickFingerprint,
  pdbId: number,
  filePath: string,
): Omit<TrackScanRecord, "cue" | "energy"> {
  return {
    key: scanCacheTrackKey(fingerprint.name, pdbId, filePath),
    stickName: fingerprint.name,
    pdbBytes: fingerprint.pdbBytes,
    pdbMtimeMs: fingerprint.pdbMtimeMs,
    pdbId,
    filePath,
  };
}

export async function persistFinishedCueScans(
  root: DirLike,
  tracks: ReadonlyArray<{ pdbId: number; filePath: string }>,
  presence: ReadonlyMap<string, boolean>,
  details?: ReadonlyMap<string, { cues: AnlzCue[] | null; memoryCues?: MemoryCue[] | null }>,
): Promise<void> {
  installScanCacheStore();
  const fingerprint = await readStickFingerprint(root);
  if (!fingerprint || presence.size === 0) return;
  const cache = await loadStickScanCache(fingerprint.name);
  const records: TrackScanRecord[] = [];
  await mapPool(tracks, STAT_CONCURRENCY, async (track) => {
    const filePath = track.filePath.trim();
    if (!filePath || !presence.has(filePath)) return;
    const snapshot = details?.get(filePath);
    // A null cue list means the ANLZ read failed. Do not store that as "no cues".
    if (snapshot && snapshot.cues == null) return;
    const identity = await statStickAnalysis(root, track.pdbId, filePath);
    if (!identity) return;
    const live = snapshot ? null : await readStickCueSnapshot(root, track.pdbId, filePath);
    if (!snapshot && !live) return;
    const cues = snapshot?.cues ?? live?.cues ?? [];
    const memoryCues = snapshot?.memoryCues ?? live?.memoryCues ?? [];
    const cue: CueCachePayload = {
      dat: identity.dat,
      ext: identity.ext,
      hasCues: presence.get(filePath) === true,
      cues: cachedHotCues(cues),
      memoryCues: memoryCues ?? [],
    };
    const key = scanCacheTrackKey(fingerprint.name, track.pdbId, filePath);
    records.push(
      mergeTrackRecord(cache.get(key), {
        ...recordBase(fingerprint, track.pdbId, filePath),
        cue,
      }),
    );
  });
  await putScanCacheTracks(records);
}

export async function persistFinishedEnergyScans(
  root: DirLike | null | undefined,
  tracks: ReadonlyArray<{
    id: string;
    filePath?: string;
    energyLevel?: number;
    energySource?: unknown;
  }>,
  finishedIds: ReadonlySet<string>,
): Promise<void> {
  if (!root || finishedIds.size === 0) return;
  installScanCacheStore();
  const fingerprint = await readStickFingerprint(root);
  if (!fingerprint) return;
  const cache = await loadStickScanCache(fingerprint.name);
  const records: TrackScanRecord[] = [];
  await mapPool(tracks, STAT_CONCURRENCY, async (track) => {
    if (!finishedIds.has(track.id)) return;
    const filePath = track.filePath?.trim() ?? "";
    if (!filePath) return;
    const audio = await audioIdentity(root, filePath);
    if (!audio) return;
    const pdbId = stickTrackPdbId(track);
    const key = scanCacheTrackKey(fingerprint.name, pdbId, filePath);
    records.push(
      mergeTrackRecord(cache.get(key), {
        ...recordBase(fingerprint, pdbId, filePath),
        energy: energyPayloadFromTrack(track, audio),
      }),
    );
  });
  await putScanCacheTracks(records);
}

async function dropField(
  stickName: string,
  pdbId: number,
  filePath: string,
  field: "cue" | "energy",
): Promise<void> {
  const cache = await loadStickScanCache(stickName);
  const key = scanCacheTrackKey(stickName, pdbId, filePath);
  const previous = cache.get(key);
  if (!previous) return;
  const next = { ...previous };
  delete next[field];
  if (!next.cue && !next.energy) await getScanCacheStore().deleteKeys([key]);
  else await putScanCacheTracks([mergeTrackRecord(undefined, next)]);
}

export async function refreshCueCacheAfterWrite(
  root: DirLike,
  pdbId: number,
  filePath: string,
): Promise<void> {
  const path = filePath.trim();
  if (!path) return;
  installScanCacheStore();
  const fingerprint = await readStickFingerprint(root);
  if (!fingerprint) return;
  const snapshot = await readStickCueSnapshot(root, pdbId, path);
  const identity = await statStickAnalysis(root, pdbId, path);
  if (!snapshot || !identity) {
    await dropField(fingerprint.name, pdbId, path, "cue");
    return;
  }
  const cache = await loadStickScanCache(fingerprint.name);
  const key = scanCacheTrackKey(fingerprint.name, pdbId, path);
  await putScanCacheTracks([
    mergeTrackRecord(cache.get(key), {
      ...recordBase(fingerprint, pdbId, path),
      cue: {
        dat: identity.dat,
        ext: identity.ext,
        hasCues: snapshot.cues.length > 0,
        cues: cachedHotCues(snapshot.cues),
        memoryCues: snapshot.memoryCues,
      },
    }),
  ]);
}

export async function refreshEnergyCacheAfterWrite(
  root: DirLike,
  track: { id: string; filePath?: string; energyLevel?: number; energySource?: unknown },
): Promise<void> {
  const filePath = track.filePath?.trim() ?? "";
  if (!filePath) return;
  installScanCacheStore();
  const fingerprint = await readStickFingerprint(root);
  if (!fingerprint) return;
  const audio = await audioIdentity(root, filePath);
  const pdbId = stickTrackPdbId(track);
  if (!audio) {
    await dropField(fingerprint.name, pdbId, filePath, "energy");
    return;
  }
  const cache = await loadStickScanCache(fingerprint.name);
  const key = scanCacheTrackKey(fingerprint.name, pdbId, filePath);
  await putScanCacheTracks([
    mergeTrackRecord(cache.get(key), {
      ...recordBase(fingerprint, pdbId, filePath),
      energy: energyPayloadFromTrack(track, audio),
    }),
  ]);
}

export async function invalidateCueCacheEntry(
  stickName: string,
  pdbId: number,
  filePath: string,
): Promise<void> {
  installScanCacheStore();
  await dropField(stickName, pdbId, filePath, "cue");
}

export async function invalidateEnergyCacheEntry(
  stickName: string,
  pdbId: number,
  filePath: string,
): Promise<void> {
  installScanCacheStore();
  await dropField(stickName, pdbId, filePath, "energy");
}
