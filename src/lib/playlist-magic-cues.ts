import type { AnlzBeat, AnlzCue, AnlzPhrase } from "@/lib/anlz-cues";
import type { MessageKey } from "@/lib/i18n/core";
import {
  MAGIC_PRESETS,
  magicCues,
  magicToTrackCues,
  type MagicPreset,
} from "@/lib/magic-cue";
import type { RekordboxStickSet } from "@/lib/rekordbox-stick";
import type { DirLike } from "@/lib/rekordbox-stick-write";
import type { TrackCue } from "@/lib/set";
import {
  readStickBeatGridDetail,
  readStickHotCues,
  readStickPhrases,
  saveStickHotCues,
  type CueStickStatus,
} from "@/lib/stick-cues";

export type PlaylistMagicPass = "mix" | "out";
export type PlaylistMagicConflict = "skip" | "replace";
export type PlaylistMagicSkipReason = "no-path" | "no-grid" | "no-phrases";

export type PlaylistMagicTrackInput = {
  pdbId: number;
  filePath: string;
};

export type PlaylistMagicReady = PlaylistMagicTrackInput & {
  beats: readonly AnlzBeat[];
  phrases: readonly AnlzPhrase[];
  hasCues: boolean;
};

export type PlaylistMagicScan = {
  ready: PlaylistMagicReady[];
  existingCount: number;
  skipped: { filePath: string; reason: PlaylistMagicSkipReason }[];
};

export type PlaylistMagicWrite = {
  filePath: string;
  pdbId: number;
  cues: TrackCue[];
};

export type PlaylistMagicWriteResult = {
  written: PlaylistMagicWrite[];
  failed: number;
};

export type CueScan = {
  done: number;
  total: number;
  setId?: string | null;
};

export function hasKnownCues(track: { hasCues?: boolean }): boolean {
  return track.hasCues === true;
}

export function stickCueCoverage(
  tracks: ReadonlyArray<{ hasCues?: boolean }>,
): { known: number; total: number } {
  let known = 0;
  for (const track of tracks) {
    if (hasKnownCues(track)) known += 1;
  }
  return { known, total: tracks.length };
}

export type PlaylistMagicIo = {
  readBeats: (pdbId: number, filePath: string) => Promise<readonly AnlzBeat[] | null>;
  readPhrases: (
    pdbId: number,
    beats: readonly AnlzBeat[],
    filePath: string,
  ) => Promise<readonly AnlzPhrase[] | null>;
  readCues: (pdbId: number, filePath: string) => Promise<readonly AnlzCue[] | null>;
  writeCues: (pdbId: number, cues: AnlzCue[], filePath: string) => Promise<CueStickStatus>;
  yieldEach?: () => Promise<void>;
  isCancelled?: () => boolean;
};

export function stickPlaylistMagicIo(
  root: DirLike,
  extras?: Pick<PlaylistMagicIo, "yieldEach" | "isCancelled">,
): PlaylistMagicIo {
  return {
    async readBeats(pdbId, filePath) {
      const read = await readStickBeatGridDetail(root, pdbId, filePath).catch(() => null);
      return read?.beats ?? null;
    },
    readPhrases: (pdbId, beats, filePath) =>
      readStickPhrases(root, pdbId, beats, filePath),
    readCues: (pdbId, filePath) => readStickHotCues(root, pdbId, filePath),
    writeCues: (pdbId, cues, filePath) => saveStickHotCues(root, pdbId, cues, filePath),
    ...extras,
  };
}

export function playlistMagicPreset(pass: PlaylistMagicPass): MagicPreset {
  return pass === "out"
    ? (MAGIC_PRESETS.find((preset) => preset.id === "out") ?? { id: "out", pass: "skip" })
    : (MAGIC_PRESETS.find((preset) => preset.id === "mix") ?? { id: "mix", pass: "play" });
}

export function stickTracksForMagic(
  tracks: ReadonlyArray<{ id: string; filePath: string }>,
): PlaylistMagicTrackInput[] {
  return tracks.flatMap((track) => {
    const filePath = track.filePath.trim();
    if (!filePath) return [];
    const parsed = Number(track.id);
    return [{ pdbId: Number.isFinite(parsed) && parsed > 0 ? parsed : 0, filePath }];
  });
}

export function uniqueStickCueTracks(
  sets: readonly RekordboxStickSet[],
): PlaylistMagicTrackInput[] {
  const seen = new Set<string>();
  const tracks: PlaylistMagicTrackInput[] = [];
  for (const set of sets) {
    for (const track of set.tracks) {
      const filePath = track.filePath.trim();
      if (!filePath || seen.has(filePath)) continue;
      seen.add(filePath);
      const parsed = Number(track.id);
      tracks.push({
        pdbId: Number.isFinite(parsed) && parsed > 0 ? parsed : 0,
        filePath,
      });
    }
  }
  return tracks;
}

export function stickCuesFullyKnown(sets: readonly RekordboxStickSet[]): boolean {
  let sawFile = false;
  for (const set of sets) {
    for (const track of set.tracks) {
      if (!track.filePath.trim()) continue;
      sawFile = true;
      if (typeof track.hasCues !== "boolean") return false;
    }
  }
  return sawFile;
}

export function unreadStickTracksForCues(
  sets: readonly RekordboxStickSet[],
): PlaylistMagicTrackInput[] {
  const knownPaths = new Set<string>();
  const unread = new Map<string, PlaylistMagicTrackInput>();
  for (const set of sets) {
    for (const track of set.tracks) {
      const filePath = track.filePath.trim();
      if (!filePath) continue;
      if (typeof track.hasCues === "boolean") {
        knownPaths.add(filePath);
        unread.delete(filePath);
        continue;
      }
      if (knownPaths.has(filePath) || unread.has(filePath)) continue;
      const parsed = Number(track.id);
      unread.set(filePath, {
        pdbId: Number.isFinite(parsed) && parsed > 0 ? parsed : 0,
        filePath,
      });
    }
  }
  return [...unread.values()];
}

export type CueReadProgress = (
  done: number,
  total: number,
  presence?: ReadonlyMap<string, boolean>,
) => void;

export type CueScanHit = {
  hasCues: boolean;
  cues: readonly AnlzCue[] | null;
};

const CUE_READ_CONCURRENCY = 6;
const CUE_YIELD_EVERY = 8;

export async function readPlaylistCueScan(
  tracks: readonly PlaylistMagicTrackInput[],
  io: Pick<PlaylistMagicIo, "readCues" | "yieldEach" | "isCancelled">,
  onProgress?: CueReadProgress,
): Promise<Map<string, CueScanHit>> {
  const hits = new Map<string, CueScanHit>();
  const pending: PlaylistMagicTrackInput[] = [];
  const seen = new Set<string>();
  for (const track of tracks) {
    const filePath = track.filePath.trim();
    if (!filePath || seen.has(filePath)) continue;
    seen.add(filePath);
    pending.push({ ...track, filePath });
  }
  const presence = () => {
    const map = new Map<string, boolean>();
    for (const [path, hit] of hits) map.set(path, hit.hasCues);
    return map;
  };
  onProgress?.(0, pending.length, presence());
  if (!pending.length) return hits;

  let cursor = 0;
  let done = 0;
  async function worker(): Promise<void> {
    while (true) {
      if (io.isCancelled?.()) return;
      const index = cursor;
      cursor += 1;
      if (index >= pending.length) return;
      const track = pending[index];
      if (!track) return;
      const cues = await io.readCues(track.pdbId, track.filePath).catch(() => null);
      hits.set(track.filePath, { hasCues: Boolean(cues?.length), cues });
      const n = (done += 1);
      onProgress?.(n, pending.length, presence());
      if (n % CUE_YIELD_EVERY === 0 || n === pending.length) {
        if (io.yieldEach) await io.yieldEach();
        else {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 0);
          });
        }
      }
    }
  }

  const pool = Math.min(CUE_READ_CONCURRENCY, pending.length);
  await Promise.all(Array.from({ length: pool }, () => worker()));
  return hits;
}

export async function readPlaylistCueCoverage(
  tracks: readonly PlaylistMagicTrackInput[],
  io: Pick<PlaylistMagicIo, "readCues" | "yieldEach" | "isCancelled">,
  onProgress?: CueReadProgress,
): Promise<Map<string, boolean>> {
  const hits = await readPlaylistCueScan(tracks, io, onProgress);
  const presence = new Map<string, boolean>();
  for (const [path, hit] of hits) presence.set(path, hit.hasCues);
  return presence;
}

export function applyCuePresenceToStickSets(
  sets: readonly RekordboxStickSet[],
  presence: ReadonlyMap<string, boolean>,
  setId?: string | null,
): RekordboxStickSet[] {
  if (presence.size === 0) return sets as RekordboxStickSet[];
  let changed = false;
  const next = sets.map((set) => {
    if (setId && set.id !== setId) return set;
    let tracksChanged = false;
    const tracks = set.tracks.map((track) => {
      const path = track.filePath.trim();
      if (!path || !presence.has(path)) return track;
      const hasCues = presence.get(path) === true;
      if (track.hasCues === hasCues) return track;
      tracksChanged = true;
      return { ...track, hasCues };
    });
    if (!tracksChanged) return set;
    changed = true;
    return { ...set, tracks };
  });
  return changed ? next : (sets as RekordboxStickSet[]);
}

export function preserveKnownCues(
  previous: readonly RekordboxStickSet[],
  next: readonly RekordboxStickSet[],
): RekordboxStickSet[] {
  if (previous.length === 0 || next.length === 0) return next as RekordboxStickSet[];
  const byId = new Map<string, boolean>();
  const byPath = new Map<string, boolean>();
  for (const set of previous) {
    for (const track of set.tracks) {
      if (typeof track.hasCues !== "boolean") continue;
      byId.set(track.id, track.hasCues);
      const path = track.filePath.trim();
      if (path) byPath.set(path, track.hasCues);
    }
  }
  if (byId.size === 0 && byPath.size === 0) return next as RekordboxStickSet[];
  let changed = false;
  const merged = next.map((set) => {
    const tracks = set.tracks.map((track) => {
      if (typeof track.hasCues === "boolean") return track;
      const kept = byId.get(track.id) ?? byPath.get(track.filePath.trim());
      if (kept === undefined) return track;
      changed = true;
      return { ...track, hasCues: kept };
    });
    return tracks.every((track, index) => track === set.tracks[index])
      ? set
      : { ...set, tracks };
  });
  return changed ? merged : (next as RekordboxStickSet[]);
}

export function playlistMagicCuesForTrack(
  track: Pick<PlaylistMagicReady, "phrases" | "beats">,
  pass: PlaylistMagicPass,
  nameOf: (key: MessageKey) => string,
): TrackCue[] {
  return magicToTrackCues(
    magicCues(track.phrases, track.beats, true, playlistMagicPreset(pass)),
    nameOf,
  );
}

export function tracksForPlaylistMagicWrite(
  scan: PlaylistMagicScan,
  conflict: PlaylistMagicConflict,
): PlaylistMagicReady[] {
  if (conflict === "skip") return scan.ready.filter((track) => !track.hasCues);
  return [...scan.ready];
}

export async function scanPlaylistMagic(
  tracks: readonly PlaylistMagicTrackInput[],
  io: PlaylistMagicIo,
): Promise<PlaylistMagicScan> {
  const ready: PlaylistMagicReady[] = [];
  const skipped: PlaylistMagicScan["skipped"] = [];
  for (const track of tracks) {
    if (io.isCancelled?.()) break;
    if (!track.filePath.trim()) {
      skipped.push({ filePath: track.filePath, reason: "no-path" });
      continue;
    }
    const beats = await io.readBeats(track.pdbId, track.filePath);
    if (!beats?.length) {
      skipped.push({ filePath: track.filePath, reason: "no-grid" });
      await io.yieldEach?.();
      continue;
    }
    const phrases = await io.readPhrases(track.pdbId, beats, track.filePath);
    if (!phrases?.length) {
      skipped.push({ filePath: track.filePath, reason: "no-phrases" });
      await io.yieldEach?.();
      continue;
    }
    const cues = await io.readCues(track.pdbId, track.filePath);
    ready.push({
      pdbId: track.pdbId,
      filePath: track.filePath,
      beats,
      phrases,
      hasCues: Boolean(cues?.length),
    });
    await io.yieldEach?.();
  }
  return {
    ready,
    existingCount: ready.filter((track) => track.hasCues).length,
    skipped,
  };
}

export async function writePlaylistMagic(
  tracks: readonly PlaylistMagicReady[],
  pass: PlaylistMagicPass,
  nameOf: (key: MessageKey) => string,
  io: PlaylistMagicIo,
): Promise<PlaylistMagicWriteResult> {
  const written: PlaylistMagicWrite[] = [];
  let failed = 0;
  for (const track of tracks) {
    if (io.isCancelled?.()) break;
    const cues = playlistMagicCuesForTrack(track, pass, nameOf);
    if (!cues.length) {
      failed += 1;
      await io.yieldEach?.();
      continue;
    }
    const status = await io.writeCues(track.pdbId, cues, track.filePath);
    if (status === "written") written.push({ filePath: track.filePath, pdbId: track.pdbId, cues });
    else failed += 1;
    await io.yieldEach?.();
  }
  return { written, failed };
}
