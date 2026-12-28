import {
  anlzPathsMatch,
  cuesMatch,
  memoryMatch,
  anchorAnlzGrid,
  readAnlzBeatGrid,
  readAnlzContentPath,
  readAnlzHotCues,
  readAnlzMemoryCues,
  readAnlzPhrases,
  replaceAnlzBeatGrid,
  shiftAnlzGrid,
  writeAnlzHotCues,
  writeAnlzMemoryCues,
  type AnlzBeat,
  type AnlzCue,
  type AnlzPhrase,
} from "@/lib/anlz-cues";
import { BACKUP_DIR } from "@/lib/brand";
import { getStickFilesEpoch, listRememberedAnalysisFiles, lookupStickAnalysisFile } from "@/lib/stick-audio";
import { desktopVolumeName, readDesktopAnlzIndex } from "@/lib/stick-volume-client";
import type { DirLike, FileLike } from "@/lib/rekordbox-stick-write";
import { LocalizedError } from "@/lib/i18n/error";
import { withStickMutation } from "@/lib/stick-write-guard";
import type { MemoryCue } from "@/lib/set";

export type CueStickStatus =
  | "written"
  | "missing"
  | "rejected"
  | "no-stick"
  | "no-id"
  | "rekordbox"
  | "busy"
  | "locked";

function cueBlockStatus(error: unknown): CueStickStatus | null {
  if (!(error instanceof LocalizedError)) return null;
  if (error.key === "library.stickWrite.blockedRunning") return "rekordbox";
  if (error.key === "library.stickWrite.blockedBusy") return "busy";
  if (error.key === "library.stickWrite.blockedLocked") return "locked";
  return null;
}

async function withCueMutation(
  root: DirLike,
  run: () => Promise<CueStickStatus>,
): Promise<CueStickStatus> {
  try {
    return await withStickMutation(root, run);
  } catch (error) {
    const blocked = cueBlockStatus(error);
    if (blocked) return blocked;
    throw error;
  }
}

const DAT = "ANLZ0000.DAT";
const ANALYSIS_DAT = /^ANLZ\d+\.DAT$/i;

function pairedExt(datName: string): string {
  return datName.replace(/DAT$/i, "EXT");
}

export function rekordboxTrackId(track: { id: string; uri?: string }): number | null {
  const uri = track.uri ?? "";
  const fromUri = /^rekordbox:(\d+)$/.exec(uri);
  if (fromUri) return Number(fromUri[1]);
  const parts = track.id.split(":");
  if (parts[0] === "rekordbox" && /^\d+$/.test(parts[2] ?? "")) return Number(parts[2]);
  return null;
}

async function readBytes(file: FileLike): Promise<Uint8Array> {
  const blob = await file.getFile();
  return new Uint8Array(await blob.arrayBuffer());
}

type ByteBlob = {
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
  slice?: (start: number, end?: number) => { arrayBuffer(): Promise<ArrayBuffer> };
};

async function sliceBytes(blob: ByteBlob, start: number, end: number): Promise<Uint8Array> {
  if (blob.slice) return new Uint8Array(await blob.slice(start, end).arrayBuffer());
  const all = new Uint8Array(await blob.arrayBuffer());
  return all.subarray(start, Math.min(all.length, end));
}

function uint32be(data: Uint8Array, offset: number): number {
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(offset, false);
}

/** PMAI wrapper around tags, so the existing parsers can read a slice. */
function wrapTags(tags: readonly Uint8Array[]): Uint8Array {
  let body = 0;
  for (const tag of tags) body += tag.length;
  const out = new Uint8Array(28 + body);
  out.set([0x50, 0x4d, 0x41, 0x49], 0);
  const view = new DataView(out.buffer);
  view.setUint32(4, 28, false);
  view.setUint32(8, out.length, false);
  let offset = 28;
  for (const tag of tags) {
    out.set(tag, offset);
    offset += tag.length;
  }
  return out;
}

function wrapTag(tag: Uint8Array): Uint8Array {
  return wrapTags([tag]);
}

/**
 * The beat grid is a small tag. The same file also holds the waveform, which is
 * the large part. Read tag headers and then only the grid tag.
 */
async function readGridBuffer(blob: ByteBlob): Promise<Uint8Array | null> {
  if (blob.size < 28 || !blob.slice) return new Uint8Array(await blob.arrayBuffer());
  const head = await sliceBytes(blob, 0, Math.min(32, blob.size));
  const magic = String.fromCharCode(head[0] ?? 0, head[1] ?? 0, head[2] ?? 0, head[3] ?? 0);
  if (magic !== "PMAI") return new Uint8Array(await blob.arrayBuffer());
  let offset = uint32be(head, 4);
  for (let step = 0; step < 32 && offset + 12 <= blob.size; step += 1) {
    const tagHead = await sliceBytes(blob, offset, offset + 12);
    const length = uint32be(tagHead, 8);
    if (length < 12) break;
    const kind = String.fromCharCode(tagHead[0] ?? 0, tagHead[1] ?? 0, tagHead[2] ?? 0, tagHead[3] ?? 0);
    if (kind === "PQTZ") {
      const tag = await sliceBytes(blob, offset, Math.min(blob.size, offset + length));
      return wrapTag(tag);
    }
    offset += length;
  }
  return null;
}

/**
 * Hot-cue tags are small. The same file also holds the waveform.
 * Read tag headers and then only PCOB/PCO2.
 */
async function readCueBuffer(blob: ByteBlob): Promise<Uint8Array | null> {
  if (blob.size < 28 || !blob.slice) return new Uint8Array(await blob.arrayBuffer());
  const head = await sliceBytes(blob, 0, Math.min(32, blob.size));
  const magic = String.fromCharCode(head[0] ?? 0, head[1] ?? 0, head[2] ?? 0, head[3] ?? 0);
  if (magic !== "PMAI") return new Uint8Array(await blob.arrayBuffer());
  let offset = uint32be(head, 4);
  const tags: Uint8Array[] = [];
  for (let step = 0; step < 48 && offset + 12 <= blob.size; step += 1) {
    const tagHead = await sliceBytes(blob, offset, offset + 12);
    const length = uint32be(tagHead, 8);
    if (length < 12) break;
    const kind = String.fromCharCode(
      tagHead[0] ?? 0,
      tagHead[1] ?? 0,
      tagHead[2] ?? 0,
      tagHead[3] ?? 0,
    );
    if (kind === "PCOB" || kind === "PCO2") {
      tags.push(await sliceBytes(blob, offset, Math.min(blob.size, offset + length)));
    }
    offset += length;
  }
  return tags.length ? wrapTags(tags) : wrapTags([]);
}

async function writeBytes(file: FileLike, data: Uint8Array): Promise<void> {
  const writable = await file.createWritable();
  try {
    await writable.write(data);
    await writable.close();
  } catch (error) {
    await writable.abort?.();
    throw error;
  }
}

async function findChild(dir: DirLike, name: string): Promise<DirLike | null> {
  const want = name.toLowerCase();
  if (dir.keys) {
    for await (const entry of dir.keys()) {
      if (entry.toLowerCase() !== want) continue;
      try {
        return await dir.getDirectoryHandle(entry);
      } catch {
        return null;
      }
    }
  }
  try {
    return await dir.getDirectoryHandle(name);
  } catch {
    return null;
  }
}

const PIONEER_DIRS = ["PIONEER", ".PIONEER"] as const;

/** Volume root has PIONEER/USBANLZ (or hidden .PIONEER). A pick of that folder has USBANLZ itself. */
async function analysisLibrary(root: DirLike): Promise<DirLike | null> {
  for (const name of PIONEER_DIRS) {
    const pioneer = await findChild(root, name);
    const nested = pioneer ? await findChild(pioneer, "USBANLZ") : null;
    if (nested) return nested;
  }
  return findChild(root, "USBANLZ");
}

async function analysisDir(root: DirLike, trackId: number): Promise<DirLike | null> {
  const library = await analysisLibrary(root);
  if (!library?.keys) return null;
  const folder = trackId.toString(16).toUpperCase().padStart(8, "0");
  for await (const parent of library.keys()) {
    let group: DirLike;
    try {
      group = await library.getDirectoryHandle(parent);
    } catch {
      continue;
    }
    const track = await findChild(group, folder);
    if (track) return track;
  }
  return null;
}

async function maybeFile(dir: DirLike, name: string): Promise<FileLike | null> {
  try {
    return await dir.getFileHandle(name);
  } catch {
    return null;
  }
}

type Located = { dir: DirLike; folder: string; datName: string };

async function readHead(file: FileLike): Promise<Uint8Array> {
  const blob = await file.getFile();
  const head = typeof (blob as Blob).slice === "function" ? (blob as Blob).slice(0, 4096) : blob;
  return new Uint8Array(await head.arrayBuffer());
}

type IndexWaiter = { path: string; resolve: (found: Located | null) => void };

type LiveIndex = {
  map: Map<string, Located>;
  promise: Promise<Map<string, Located>>;
  done: boolean;
  waiters: Set<IndexWaiter>;
};

const analysisIndexes = new WeakMap<DirLike, LiveIndex>();
const indexRetried = new WeakSet<DirLike>();

/** Files already read over files still to look at. `total` 0 means the count is not known yet. */
export type StickIndexWalk = { finished: number; total: number };

const indexListeners = new WeakMap<DirLike, Set<(walk: StickIndexWalk | null) => void>>();
const indexLive = new WeakMap<DirLike, StickIndexWalk>();

/**
 * The first lookup walks every analysis file. Later lookups of the same
 * directory handle use the cached index and do not notify.
 * A null walk means that build has finished.
 */
export function subscribeStickIndexProgress(
  root: DirLike,
  listener: (walk: StickIndexWalk | null) => void,
): () => void {
  let set = indexListeners.get(root);
  if (!set) {
    set = new Set();
    indexListeners.set(root, set);
  }
  set.add(listener);
  const live = indexLive.get(root);
  if (live) listener(live);
  const listeners = set;
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) indexListeners.delete(root);
  };
}

function reportIndex(root: DirLike, walk: StickIndexWalk | null): void {
  if (walk) indexLive.set(root, walk);
  else indexLive.delete(root);
  const set = indexListeners.get(root);
  if (!set) return;
  for (const listener of [...set]) listener(walk);
}

/** Whole percent from files finished / files to look at. Null until the count is known. */
export function indexWalkPercent(finished: number, total: number): number | null {
  if (!Number.isFinite(finished) || !Number.isFinite(total) || total <= 0) return null;
  const bounded = Math.min(1, Math.max(0, finished / total));
  return Math.round(bounded * 100);
}

/** Short sentence once the index exists. The first walk names itself, with a percent when the count is known. */
export function formatGridReadingNote(
  walk: StickIndexWalk | null,
  text: {
    reading: string;
    first: string;
    withPercent: (percent: number) => string;
  },
): string {
  if (!walk) return text.reading;
  const percent = indexWalkPercent(walk.finished, walk.total);
  if (percent == null) return text.first;
  return text.withPercent(percent);
}

type IndexFile = { dir: DirLike; folder: string; datName: string; file: FileLike };
type TrackRef = { group: DirLike; name: string };
type IndexedPath = { located: Located; stored: string | null };

async function analysisFilesIn(ref: TrackRef): Promise<IndexFile[]> {
  let track: DirLike;
  try {
    track = await ref.group.getDirectoryHandle(ref.name);
  } catch {
    return [];
  }
  if (!track.keys) return [];
  const found: IndexFile[] = [];
  const folder = ref.name.toUpperCase();
  for await (const entry of track.keys()) {
    if (!ANALYSIS_DAT.test(entry)) continue;
    const dat = await maybeFile(track, entry);
    if (!dat) continue;
    found.push({ dir: track, folder, datName: entry, file: dat });
  }
  return found;
}

function nestedDir(root: DirLike, parts: readonly string[]): DirLike {
  let opened: Promise<DirLike> | null = null;
  const open = () => {
    opened ??= parts.reduce(
      (pending, name) => pending.then((dir) => dir.getDirectoryHandle(name)),
      Promise.resolve(root),
    );
    return opened;
  };
  return {
    name: parts[parts.length - 1] ?? root.name,
    getDirectoryHandle(name, options) {
      return open().then((dir) => dir.getDirectoryHandle(name, options));
    },
    getFileHandle(name, options) {
      return open().then((dir) => dir.getFileHandle(name, options));
    },
    async *keys() {
      const dir = await open();
      if (!dir.keys) return;
      yield* dir.keys();
    },
    async removeEntry(name) {
      const dir = await open();
      await dir.removeEntry?.(name);
    },
  };
}

function locatedFromRelative(root: DirLike, relativePath: string): Located | null {
  if (!relativePath || relativePath.startsWith("/") || /[\\?\0]/.test(relativePath)) return null;
  const parts = relativePath.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) return null;
  const datName = parts.pop();
  if (!datName || !ANALYSIS_DAT.test(datName)) return null;
  const folder = parts[parts.length - 1];
  if (!folder) return null;
  return { dir: nestedDir(root, parts), folder, datName };
}

async function indexFromDesktop(root: DirLike, volume: string): Promise<Map<string, Located> | null> {
  const entries = await readDesktopAnlzIndex(volume, (walk) => reportIndex(root, walk));
  if (!entries?.length) return null;
  const map = new Map<string, Located>();
  for (const entry of entries) {
    const located = locatedFromRelative(root, entry.relativePath);
    if (!located) continue;
    map.set(entry.storedPath, located);
  }
  return map.size ? map : null;
}

function offerLocated(live: LiveIndex, stored: string, located: Located) {
  live.map.set(stored, located);
  for (const waiter of [...live.waiters]) {
    if (anlzPathsMatch(waiter.path, stored)) {
      live.waiters.delete(waiter);
      waiter.resolve(located);
    }
  }
}

function finishIndexWaiters(live: LiveIndex) {
  live.done = true;
  for (const waiter of [...live.waiters]) {
    live.waiters.delete(waiter);
    waiter.resolve(matchLocated(live.map, waiter.path));
  }
}

function waitForLocated(live: LiveIndex, filePath: string): Promise<Located | null> {
  const now = matchLocated(live.map, filePath);
  if (now) return Promise.resolve(now);
  if (live.done) return Promise.resolve(null);
  return new Promise((resolve) => {
    const waiter: IndexWaiter = { path: filePath, resolve };
    live.waiters.add(waiter);
    const raced = matchLocated(live.map, filePath);
    if (raced || live.done) {
      live.waiters.delete(waiter);
      resolve(raced);
    }
  });
}

async function buildAnalysisIndex(root: DirLike, live: LiveIndex): Promise<Map<string, Located>> {
  reportIndex(root, { finished: 0, total: 0 });
  try {
    const volume = desktopVolumeName(root);
    if (volume) {
      const indexed = await indexFromDesktop(root, volume);
      if (indexed?.size) {
        for (const [stored, located] of indexed) offerLocated(live, stored, located);
        return live.map;
      }
    }
    const map = live.map;
    const library = await analysisLibrary(root);
    if (!library?.keys) return map;
    // Group handles only. The file count for a group is known from its names,
    // and those files are read while the next groups are still being listed.
    // Waiting for every name first keeps the note on the bare first-read
    // sentence for the whole slow walk.
    const groups: DirLike[] = [];
    for await (const parent of library.keys()) {
      let group: DirLike;
      try {
        group = await library.getDirectoryHandle(parent);
      } catch {
        continue;
      }
      if (!group.keys) continue;
      groups.push(group);
    }
    const tracks: TrackRef[] = [];
    const perTrack: Array<IndexedPath[] | null> = [];
    let cursor = 0;
    let finished = 0;
    let total = 0;
    let shown: number | null = null;
    let listing = true;
    let waiters: Array<() => void> = [];
    const wake = () => {
      const pending = waiters;
      waiters = [];
      for (const resolve of pending) resolve();
    };
    const waitForTracks = () =>
      new Promise<void>((resolve) => {
        waiters.push(resolve);
      });
    const publish = () => {
      const percent = indexWalkPercent(finished, total);
      if (percent == null || percent === shown) return;
      shown = percent;
      reportIndex(root, { finished, total });
    };
    async function readNext(): Promise<void> {
      for (;;) {
        if (cursor >= tracks.length) {
          if (!listing) return;
          await waitForTracks();
          continue;
        }
        const index = cursor;
        cursor += 1;
        const ref = tracks[index];
        if (!ref) continue;
        const files = await analysisFilesIn(ref);
        if (files.length !== 1) total += files.length - 1;
        const indexed: IndexedPath[] = [];
        perTrack[index] = indexed;
        if (files.length === 0) {
          publish();
          continue;
        }
        for (const file of files) {
          let stored: string | null = null;
          try {
            stored = readAnlzContentPath(await readHead(file.file));
          } catch {
            stored = null;
          }
          const located = { dir: file.dir, folder: file.folder, datName: file.datName };
          indexed.push({ located, stored });
          if (stored) offerLocated(live, stored, located);
          finished += 1;
          publish();
        }
      }
    }
    const readers = Array.from({ length: 8 }, () => readNext());
    for (const group of groups) {
      const batch: TrackRef[] = [];
      const names = group.keys?.();
      if (!names) continue;
      for await (const name of names) batch.push({ group, name });
      if (batch.length === 0) continue;
      tracks.push(...batch);
      total += batch.length;
      publish();
      wake();
    }
    listing = false;
    wake();
    await Promise.all(readers);
    for (const indexed of perTrack) {
      if (!indexed) continue;
      for (const entry of indexed) {
        if (entry.stored) map.set(entry.stored, entry.located);
      }
    }
    return map;
  } finally {
    reportIndex(root, null);
  }
}

function liveIndex(root: DirLike): LiveIndex {
  let live = analysisIndexes.get(root);
  if (!live) {
    live = {
      map: new Map(),
      promise: Promise.resolve(new Map()),
      done: false,
      waiters: new Set(),
    };
    const index: LiveIndex = live;
    live.promise = buildAnalysisIndex(root, index).then(
      (map) => {
        finishIndexWaiters(index);
        return map;
      },
      (error: unknown) => {
        finishIndexWaiters(index);
        analysisIndexes.delete(root);
        throw error;
      },
    );
    analysisIndexes.set(root, live);
  }
  return live;
}

function analysisIndex(root: DirLike): Promise<Map<string, Located>> {
  return liveIndex(root).promise;
}

/**
 * Start the folder walk the player caches on this directory handle.
 * A second call shares that promise and does not walk again. Reads only.
 */
export function preloadStickAnalysisIndex(root: DirLike): Promise<void> {
  return analysisIndex(root).then(
    () => undefined,
    () => undefined,
  );
}

function matchLocated(map: Map<string, Located>, filePath: string): Located | null {
  for (const [stored, located] of map) {
    if (anlzPathsMatch(filePath, stored)) return located;
  }
  return null;
}

/**
 * The USBANLZ folder is not the track id in export.pdb.
 * The path inside the analysis file is the link.
 */
async function locateAnalysis(root: DirLike, trackId: number, filePath: string): Promise<Located | null> {
  if (filePath) {
    let live = liveIndex(root);
    let found = await waitForLocated(live, filePath);
    // An empty index is cached on the folder handle. A scan that ran before
    // USBANLZ was readable would otherwise miss every later track.
    if (!found && live.done && live.map.size === 0 && !indexRetried.has(root)) {
      indexRetried.add(root);
      analysisIndexes.delete(root);
      live = liveIndex(root);
      found = await waitForLocated(live, filePath);
    }
    if (found) return found;
  }
  if (filePath || !Number.isInteger(trackId) || trackId <= 0) return null;
  const dir = await analysisDir(root, trackId);
  if (!dir) return null;
  const folder = trackId.toString(16).toUpperCase().padStart(8, "0");
  return { dir, folder, datName: DAT };
}

type RememberedWaiter = { path: string; resolve: (file: File | null) => void };

type RememberedLive = {
  epoch: number;
  paths: Map<string, File>;
  done: boolean;
  waiters: Set<RememberedWaiter>;
};

let remembered: RememberedLive | null = null;

function rememberedMatch(paths: Map<string, File>, filePath: string): File | null {
  for (const [stored, file] of paths) {
    if (anlzPathsMatch(filePath, stored)) return file;
  }
  return null;
}

function offerRemembered(live: RememberedLive, stored: string, file: File) {
  live.paths.set(stored, file);
  for (const waiter of [...live.waiters]) {
    if (anlzPathsMatch(waiter.path, stored)) {
      live.waiters.delete(waiter);
      waiter.resolve(file);
    }
  }
}

function finishRemembered(live: RememberedLive) {
  live.done = true;
  for (const waiter of [...live.waiters]) {
    live.waiters.delete(waiter);
    waiter.resolve(rememberedMatch(live.paths, waiter.path));
  }
}

function ensureRememberedScan(): RememberedLive {
  const epoch = getStickFilesEpoch();
  if (remembered && remembered.epoch === epoch) return remembered;
  const prev = remembered;
  const live: RememberedLive = {
    epoch,
    paths: new Map(),
    done: false,
    waiters: new Set(),
  };
  remembered = live;
  if (prev && !prev.done) finishRemembered(prev);
  void (async () => {
    try {
      for (const file of listRememberedAnalysisFiles()) {
        if (remembered !== live) return;
        const rel = (file.webkitRelativePath || file.name).replaceAll("\\", "/").toLowerCase();
        if (!/\/anlz\d+\.dat$/.test(rel)) continue;
        try {
          const stored = readAnlzContentPath(new Uint8Array(await file.slice(0, 4096).arrayBuffer()));
          if (stored) offerRemembered(live, stored, file);
        } catch {
          /* a file the volume no longer serves is skipped */
        }
      }
    } finally {
      if (remembered === live) finishRemembered(live);
    }
  })();
  return live;
}

async function rememberedDat(filePath: string): Promise<File | null> {
  if (!filePath) return null;
  const live = ensureRememberedScan();
  const now = rememberedMatch(live.paths, filePath);
  if (now) return now;
  if (live.done) return null;
  return new Promise((resolve) => {
    const waiter: RememberedWaiter = { path: filePath, resolve };
    live.waiters.add(waiter);
    const raced = rememberedMatch(live.paths, filePath);
    if (raced || live.done) {
      live.waiters.delete(waiter);
      resolve(raced);
    }
  });
}

function rememberedExt(dat: File): File | null {
  const rel = (dat.webkitRelativePath || "").replaceAll("\\", "/");
  if (!rel) return null;
  const want = rel.replace(/ANLZ(\d+)\.DAT$/i, "ANLZ$1.EXT").toLowerCase();
  for (const file of listRememberedAnalysisFiles()) {
    const path = (file.webkitRelativePath || file.name).replaceAll("\\", "/").toLowerCase();
    if (path === want) return file;
  }
  return null;
}

async function backup(root: DirLike, name: string, data: Uint8Array): Promise<void> {
  const dir = await root.getDirectoryHandle(BACKUP_DIR, { create: true });
  const file = await dir.getFileHandle(name, { create: true });
  await writeBytes(file, data);
}

async function commitFile(file: FileLike, cues: AnlzCue[]): Promise<"written" | "missing" | "rejected"> {
  const original = await readBytes(file);
  const next = writeAnlzHotCues(original, cues);
  if (!next.wrote) return "missing";
  const expected = readAnlzHotCues(next.bytes);
  await writeBytes(file, next.bytes);
  const back = await readBytes(file);
  if (!cuesMatch(readAnlzHotCues(back), expected) || back.length !== next.bytes.length) {
    await writeBytes(file, original);
    return "rejected";
  }
  return "written";
}

/** Beat grid from the ANLZ file still held after the stick folder was picked. */
export async function readRememberedBeatGrid(trackId: number, filePath = ""): Promise<AnlzBeat[] | null> {
  try {
    if (trackId > 0) {
      const byId = lookupStickAnalysisFile(trackId);
      if (byId) {
        let ok = !filePath;
        if (filePath) {
          try {
            const stored = readAnlzContentPath(new Uint8Array(await byId.slice(0, 4096).arrayBuffer()));
            ok = !stored || anlzPathsMatch(filePath, stored);
          } catch {
            ok = true;
          }
        }
        if (ok) {
          const bytes = await readGridBuffer(byId);
          const beats = bytes ? readAnlzBeatGrid(bytes) : null;
          if (beats?.length) return beats;
        }
      }
    }
    const file = filePath ? await rememberedDat(filePath) : trackId > 0 ? lookupStickAnalysisFile(trackId) : null;
    if (!file) return null;
    const bytes = await readGridBuffer(file);
    return bytes ? readAnlzBeatGrid(bytes) : null;
  } catch {
    return null;
  }
}

/** Hot cues from the remembered analysis files. Read only. */
export async function readRememberedHotCues(trackId: number, filePath = ""): Promise<AnlzCue[] | null> {
  try {
    const dat = filePath
      ? await rememberedDat(filePath)
      : trackId > 0
        ? lookupStickAnalysisFile(trackId)
        : null;
    if (!dat) return null;
    const ext = rememberedExt(dat);
    if (ext) {
      const named = readAnlzHotCues(new Uint8Array(await ext.arrayBuffer()));
      if (named.length) return named;
    }
    return readAnlzHotCues(new Uint8Array(await dat.arrayBuffer()));
  } catch {
    return null;
  }
}

async function cuesFromFile(file: FileLike): Promise<AnlzCue[]> {
  const blob = await file.getFile();
  const bytes = await readCueBuffer(blob);
  return bytes ? readAnlzHotCues(bytes) : [];
}

async function cuesIn(dir: DirLike, datName = DAT): Promise<AnlzCue[] | null> {
  const ext = await maybeFile(dir, pairedExt(datName));
  const dat = await maybeFile(dir, datName);
  if (ext) {
    const named = await cuesFromFile(ext);
    if (named.length) return named;
  }
  if (!dat) return null;
  return cuesFromFile(dat);
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

async function commitBytes(file: FileLike, next: Uint8Array): Promise<"written" | "rejected"> {
  const original = await readBytes(file);
  await writeBytes(file, next);
  const back = await readBytes(file);
  if (!sameBytes(back, next)) {
    await writeBytes(file, original);
    return "rejected";
  }
  return "written";
}

/** Result of a stick beatgrid read. `located` means USBANLZ had a matching ANLZ file. */
export type StickBeatGridRead = {
  beats: AnlzBeat[] | null;
  located: boolean;
};

/**
 * Read the stored beat grid and whether the analysis file was found.
 * `located: false` is a path/index miss — not the same as a file with no PQTZ tag.
 */
export async function readStickBeatGridDetail(
  root: DirLike,
  trackId: number,
  filePath = "",
): Promise<StickBeatGridRead> {
  const located = await locateAnalysis(root, trackId, filePath);
  if (!located) return { beats: null, located: false };
  const dat = await maybeFile(located.dir, located.datName);
  if (!dat) return { beats: null, located: true };
  const bytes = await readGridBuffer(await dat.getFile());
  return { beats: bytes ? readAnlzBeatGrid(bytes) : null, located: true };
}

/** Read the stored beat grid. Null when this track has no analysis file or no grid tag. */
export async function readStickBeatGrid(root: DirLike, trackId: number, filePath = ""): Promise<AnlzBeat[] | null> {
  return (await readStickBeatGridDetail(root, trackId, filePath)).beats;
}

async function identityOf(file: FileLike | null): Promise<{ size: number; mtimeMs: number } | null> {
  if (!file) return null;
  try {
    const blob = await file.getFile();
    return { size: blob.size, mtimeMs: blob.lastModified ?? 0 };
  } catch {
    return null;
  }
}

/** Size and mtime of the ANLZ DAT/EXT the cue reader would open. */
export async function statStickAnalysis(
  root: DirLike,
  trackId: number,
  filePath = "",
): Promise<{ dat: { size: number; mtimeMs: number }; ext: { size: number; mtimeMs: number } | null } | null> {
  const located = await locateAnalysis(root, trackId, filePath);
  if (!located) return null;
  const datFile = await maybeFile(located.dir, located.datName);
  const extFile = await maybeFile(located.dir, pairedExt(located.datName));
  const dat = (await identityOf(datFile)) ?? (await identityOf(extFile));
  if (!dat) return null;
  return { dat, ext: await identityOf(extFile) };
}

/** Hot cues, memory cues, and ANLZ identity after a finished read or write. */
export async function readStickCueSnapshot(
  root: DirLike,
  trackId: number,
  filePath = "",
): Promise<{
  cues: AnlzCue[];
  memoryCues: MemoryCue[];
  dat: { size: number; mtimeMs: number };
  ext: { size: number; mtimeMs: number } | null;
} | null> {
  const identity = await statStickAnalysis(root, trackId, filePath);
  if (!identity) return null;
  const cues = (await readStickHotCues(root, trackId, filePath)) ?? [];
  const memoryCues = (await readStickMemoryCues(root, trackId, filePath)) ?? [];
  return { cues, memoryCues, dat: identity.dat, ext: identity.ext };
}

/**
 * Beat grid from the newest SETBUILDER-Backup of this analysis file.
 * Read only. A missing backup is null and does not create the folder.
 */
export async function readBackupBeatGrid(root: DirLike, trackId: number, filePath = ""): Promise<AnlzBeat[] | null> {
  try {
    const located = await locateAnalysis(root, trackId, filePath);
    if (!located) return null;
    const hex = located.folder.replace(/[^0-9A-F]/gi, "").toUpperCase().padStart(8, "0").slice(-8);
    const dir = await root.getDirectoryHandle(BACKUP_DIR);
    const file = await maybeFile(dir, `ANLZ-${hex}.DAT`);
    if (!file) return null;
    const bytes = await readGridBuffer(await file.getFile());
    return bytes ? readAnlzBeatGrid(bytes) : null;
  } catch {
    return null;
  }
}

/** Phrases from the exported PSSI tag. Null when the file has none, or the mask does not read as phrases. */
export async function readStickPhrases(
  root: DirLike,
  trackId: number,
  beats: readonly AnlzBeat[],
  filePath = "",
): Promise<AnlzPhrase[] | null> {
  const located = await locateAnalysis(root, trackId, filePath);
  if (!located || !beats.length) return null;
  const ext = await maybeFile(located.dir, pairedExt(located.datName));
  if (!ext) return null;
  return readAnlzPhrases(await readBytes(ext), beats);
}

export async function readRememberedPhrases(
  trackId: number,
  beats: readonly AnlzBeat[],
  filePath = "",
): Promise<AnlzPhrase[] | null> {
  try {
    const dat = filePath
      ? await rememberedDat(filePath)
      : trackId > 0
        ? lookupStickAnalysisFile(trackId)
        : null;
    if (!dat || !beats.length) return null;
    const ext = rememberedExt(dat);
    if (!ext) return null;
    return readAnlzPhrases(new Uint8Array(await ext.arrayBuffer()), beats);
  } catch {
    return null;
  }
}

/**
 * Shift the existing beat grid by one delta and write those times back.
 * A step before zero is refused and nothing is written.
 */
export async function saveStickBeatGrid(
  root: DirLike,
  trackId: number,
  deltaMs: number,
  filePath = "",
): Promise<CueStickStatus> {
  return withCueMutation(root, () => saveStickBeatGridUnlocked(root, trackId, deltaMs, filePath));
}

async function saveStickBeatGridUnlocked(
  root: DirLike,
  trackId: number,
  deltaMs: number,
  filePath: string,
): Promise<CueStickStatus> {
  const located = await locateAnalysis(root, trackId, filePath);
  if (!located) return "missing";
  const dat = await maybeFile(located.dir, located.datName);
  if (!dat) return "missing";
  const ext = await maybeFile(located.dir, pairedExt(located.datName));
  const datBytes = await readBytes(dat);
  const extBytes = ext ? await readBytes(ext) : null;
  const shifted = shiftAnlzGrid(datBytes, extBytes, deltaMs);
  if (!shifted) return "rejected";
  const expected = readAnlzBeatGrid(shifted.dat);
  if (!expected?.length) return "rejected";
  const hex = located.folder.replace(/[^0-9A-F]/gi, "").toUpperCase().padStart(8, "0").slice(-8);
  const writeExt = Boolean(ext && shifted.ext && !sameBytes(extBytes ?? new Uint8Array(), shifted.ext));
  await backup(root, `ANLZ-${hex}.DAT`, datBytes);
  if (writeExt && ext && extBytes) await backup(root, `ANLZ-${hex}.EXT`, extBytes);
  const datStatus = await commitBytes(dat, shifted.dat);
  if (datStatus === "rejected") return "rejected";
  if (!sameBytes(await readBytes(dat), shifted.dat) || !beatTimes(readAnlzBeatGrid(await readBytes(dat)), expected)) {
    await writeBytes(dat, datBytes);
    return "rejected";
  }
  if (writeExt && ext && shifted.ext) {
    const extStatus = await commitBytes(ext, shifted.ext);
    if (extStatus === "rejected") {
      await writeBytes(dat, datBytes);
      if (extBytes) await writeBytes(ext, extBytes);
      return "rejected";
    }
  }
  return "written";
}

/**
 * Replace the beat grid in the track's existing analysis file.
 * A file with no beat-grid tag is left untouched.
 * The original bytes are copied into SETBUILDER-Backup first.
 */
export async function saveStickAnalyzedGrid(
  root: DirLike,
  trackId: number,
  beats: readonly AnlzBeat[],
  filePath = "",
): Promise<CueStickStatus> {
  return withCueMutation(root, () => saveStickAnalyzedGridUnlocked(root, trackId, beats, filePath));
}

async function saveStickAnalyzedGridUnlocked(
  root: DirLike,
  trackId: number,
  beats: readonly AnlzBeat[],
  filePath: string,
): Promise<CueStickStatus> {
  const located = await locateAnalysis(root, trackId, filePath);
  if (!located || !beats.length) return "missing";
  const dat = await maybeFile(located.dir, located.datName);
  if (!dat) return "missing";
  const ext = await maybeFile(located.dir, pairedExt(located.datName));
  const datBytes = await readBytes(dat);
  const replaced = replaceAnlzBeatGrid(datBytes, beats);
  if (!replaced.wrote) return "missing";
  const expected = readAnlzBeatGrid(replaced.bytes);
  if (!beatTimes(expected, beats)) return "rejected";
  const extBytes = ext ? await readBytes(ext) : null;
  const anchored = extBytes ? anchorAnlzGrid(extBytes, beats) : null;
  const hex = located.folder.replace(/[^0-9A-F]/gi, "").toUpperCase().padStart(8, "0").slice(-8);
  await backup(root, `ANLZ-${hex}.DAT`, datBytes);
  if (anchored && ext && extBytes) await backup(root, `ANLZ-${hex}.EXT`, extBytes);
  const datStatus = await commitBytes(dat, replaced.bytes);
  if (datStatus === "rejected") return "rejected";
  const readBack = await readBytes(dat);
  if (!expected || !sameBytes(readBack, replaced.bytes) || !beatTimes(readAnlzBeatGrid(readBack), expected)) {
    await writeBytes(dat, datBytes);
    return "rejected";
  }
  if (anchored && ext) {
    const extStatus = await commitBytes(ext, anchored);
    if (extStatus === "rejected" || !sameBytes(await readBytes(ext), anchored)) {
      await writeBytes(dat, datBytes);
      if (extBytes) await writeBytes(ext, extBytes);
      return "rejected";
    }
  }
  return "written";
}

function beatTimes(left: AnlzBeat[] | null, right: readonly AnlzBeat[]): boolean {
  if (!left || left.length !== right.length) return false;
  return left.every((beat, index) => beat.timeMs === right[index]?.timeMs && beat.beat === right[index]?.beat);
}

export async function readStickHotCues(root: DirLike, trackId: number, filePath = ""): Promise<AnlzCue[] | null> {
  const located = await locateAnalysis(root, trackId, filePath);
  if (!located) return null;
  return cuesIn(located.dir, located.datName);
}

/**
 * Rewrite the hot-cue tag of the track's existing ANLZ files.
 * The original bytes are copied into SETBUILDER-Backup first.
 * A mismatched read-back puts those bytes back.
 */
export async function saveStickHotCues(
  root: DirLike,
  trackId: number,
  cues: AnlzCue[],
  filePath = "",
): Promise<CueStickStatus> {
  return withCueMutation(root, () => saveStickHotCuesUnlocked(root, trackId, cues, filePath));
}

async function saveStickHotCuesUnlocked(
  root: DirLike,
  trackId: number,
  cues: AnlzCue[],
  filePath: string,
): Promise<CueStickStatus> {
  const located = await locateAnalysis(root, trackId, filePath);
  if (!located) return "missing";
  const { dir } = located;
  const dat = await maybeFile(dir, located.datName);
  const ext = await maybeFile(dir, pairedExt(located.datName));
  if (!dat && !ext) return "missing";
  const originals = new Map<FileLike, Uint8Array>();
  const hex = located.folder.replace(/[^0-9A-F]/gi, "").toUpperCase().padStart(8, "0").slice(-8);
  for (const [file, suffix] of [
    [dat, "DAT"],
    [ext, "EXT"],
  ] as const) {
    if (!file) continue;
    const original = await readBytes(file);
    originals.set(file, original);
    await backup(root, `ANLZ-${hex}.${suffix}`, original);
  }
  let status: CueStickStatus = "missing";
  for (const file of originals.keys()) {
    const result = await commitFile(file, cues);
    if (result === "rejected") {
      for (const [item, original] of originals) await writeBytes(item, original);
      return "rejected";
    }
    if (result === "written") status = "written";
  }
  if (status === "written") {
    void import("@/lib/scan-cache-hydrate")
      .then((mod) => mod.refreshCueCacheAfterWrite(root, trackId, filePath))
      .catch(() => undefined);
  }
  return status;
}

async function memoryIn(dir: DirLike, datName = DAT): Promise<MemoryCue[] | null> {
  const ext = await maybeFile(dir, pairedExt(datName));
  const dat = await maybeFile(dir, datName);
  if (ext) {
    const named = readAnlzMemoryCues(await readBytes(ext));
    if (named && named.length) return named;
  }
  if (!dat) return null;
  return readAnlzMemoryCues(await readBytes(dat));
}

export async function readStickMemoryCues(root: DirLike, trackId: number, filePath = ""): Promise<MemoryCue[] | null> {
  const located = await locateAnalysis(root, trackId, filePath);
  if (!located) return null;
  return memoryIn(located.dir, located.datName);
}

export async function readRememberedMemoryCues(trackId: number, filePath = ""): Promise<MemoryCue[] | null> {
  try {
    const dat = filePath
      ? await rememberedDat(filePath)
      : trackId > 0
        ? lookupStickAnalysisFile(trackId)
        : null;
    if (!dat) return null;
    const ext = rememberedExt(dat);
    if (ext) {
      const named = readAnlzMemoryCues(new Uint8Array(await ext.arrayBuffer()));
      if (named && named.length) return named;
    }
    return readAnlzMemoryCues(new Uint8Array(await dat.arrayBuffer()));
  } catch {
    return null;
  }
}

async function commitMemory(file: FileLike, cues: readonly MemoryCue[]): Promise<"written" | "missing" | "rejected"> {
  const original = await readBytes(file);
  const next = writeAnlzMemoryCues(original, cues);
  if (!next.wrote) return "missing";
  const expected = readAnlzMemoryCues(next.bytes) ?? [];
  await writeBytes(file, next.bytes);
  const back = await readBytes(file);
  if (!memoryMatch(readAnlzMemoryCues(back) ?? [], expected) || back.length !== next.bytes.length) {
    await writeBytes(file, original);
    return "rejected";
  }
  return "written";
}

/**
 * Rewrite memory-cue tags only. Hot cues and unknown sections stay.
 * The original bytes are copied into SETBUILDER-Backup first.
 */
export async function saveStickMemoryCues(
  root: DirLike,
  trackId: number,
  cues: readonly MemoryCue[],
  filePath = "",
): Promise<CueStickStatus> {
  return withCueMutation(root, () => saveStickMemoryCuesUnlocked(root, trackId, cues, filePath));
}

async function saveStickMemoryCuesUnlocked(
  root: DirLike,
  trackId: number,
  cues: readonly MemoryCue[],
  filePath: string,
): Promise<CueStickStatus> {
  const located = await locateAnalysis(root, trackId, filePath);
  if (!located) return "missing";
  const { dir } = located;
  const dat = await maybeFile(dir, located.datName);
  const ext = await maybeFile(dir, pairedExt(located.datName));
  if (!dat && !ext) return "missing";
  const originals = new Map<FileLike, Uint8Array>();
  const hex = located.folder.replace(/[^0-9A-F]/gi, "").toUpperCase().padStart(8, "0").slice(-8);
  for (const [file, suffix] of [
    [dat, "DAT"],
    [ext, "EXT"],
  ] as const) {
    if (!file) continue;
    const original = await readBytes(file);
    originals.set(file, original);
    await backup(root, `ANLZ-${hex}.${suffix}`, original);
  }
  let status: CueStickStatus = "missing";
  for (const file of originals.keys()) {
    const result = await commitMemory(file, cues);
    if (result === "rejected") {
      for (const [item, original] of originals) await writeBytes(item, original);
      return "rejected";
    }
    if (result === "written") status = "written";
  }
  if (status === "written") {
    void import("@/lib/scan-cache-hydrate")
      .then((mod) => mod.refreshCueCacheAfterWrite(root, trackId, filePath))
      .catch(() => undefined);
  }
  return status;
}
