/**
 * Directory handle for one validated Pioneer volume. Every child path is
 * confined to that volume. Writes land in a temp file beside the target and
 * replace it with rename, so a failed write does not leave a half file.
 */

import { randomBytes } from "node:crypto";
import {
  existsSync,
  realpathSync,
  readdirSync,
  statfsSync,
  statSync,
} from "node:fs";
import { appendFile, mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { readAnlzBeatGrid, readAnlzContentPath } from "@/lib/anlz-cues";
import { spawn } from "node:child_process";
import { isPioneerVolume, stickVolumeReadsPaused, volumePath } from "@/lib/stick-eject";
import type { DirLike, FileLike } from "@/lib/rekordbox-stick-write";
import {
  confineToVolume,
  listPioneerVolumes,
  type ListedPioneerVolume,
  type VolumeListDeps,
} from "@/lib/stick-volumes";

export type VolumeIo = {
  exists(path: string): boolean;
  stat(path: string): { size: number; mtimeMs: number; isDirectory: boolean } | null;
  readdir(path: string): string[];
  /** Kind from the directory listing — no extra stat per child. */
  dirents?(path: string): { name: string; isDirectory: boolean }[] | null;
  realpath(path: string): string | null;
  readFile(path: string): Promise<Uint8Array>;
  /** Inclusive start, exclusive end. Optional so test IO can keep using readFile. */
  readRange?(path: string, start: number, end: number): Promise<Uint8Array>;
  mkdir(path: string): Promise<void>;
  writeAtomic(path: string, data: Uint8Array): Promise<void>;
  remove(path: string): Promise<void>;
};

function safeEntryName(name: string): boolean {
  return Boolean(name) && name !== "." && name !== ".." && !/[\\/\0]/.test(name);
}

/** Folder listing with kinds. Uses dirents when the IO has them so USB is not statted per file. */
export function listDirEntries(
  abs: string,
  io: VolumeIo,
): { name: string; kind: "dir" | "file" }[] {
  const dirents = io.dirents?.(abs);
  const rows: { name: string; kind: "dir" | "file" }[] = dirents
    ? dirents.map((entry) => ({
        name: entry.name,
        kind: entry.isDirectory ? "dir" : "file",
      }))
    : io.readdir(abs).map((name) => {
        const child = io.stat(`${abs}/${name}`);
        return { name, kind: child?.isDirectory ? "dir" : "file" };
      });
  return rows.filter((entry) => safeEntryName(entry.name));
}

function notFound(): Error {
  const error = new Error("not found");
  error.name = "NotFoundError";
  return error;
}

function joinSegment(parent: string, name: string): string | null {
  if (!name || name === "." || name === ".." || /[\\/\0]/.test(name)) return null;
  return parent ? `${parent}/${name}` : name;
}

type PendingWrite = { tmp: string; target: string };
const pendingWrites = new Map<string, PendingWrite>();
const pendingOrder: string[] = [];

async function dropPending(id: string): Promise<void> {
  const pending = pendingWrites.get(id);
  if (!pending) return;
  pendingWrites.delete(id);
  const index = pendingOrder.indexOf(id);
  if (index >= 0) pendingOrder.splice(index, 1);
  await rm(pending.tmp, { force: true }).catch(() => undefined);
}

/** Temp file on the same volume, then rename over the target. */
export async function replaceFileAtomic(target: string, data: Uint8Array): Promise<void> {
  const tmp = `${target}.${randomBytes(8).toString("hex")}.setbuilder-tmp`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, target);
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function beginAtomicWrite(target: string): Promise<string> {
  while (pendingOrder.length > 12) {
    const oldest = pendingOrder[0];
    if (!oldest) break;
    await dropPending(oldest);
  }
  const id = randomBytes(16).toString("hex");
  const tmp = `${target}.${id}.setbuilder-tmp`;
  await writeFile(tmp, new Uint8Array());
  pendingWrites.set(id, { tmp, target });
  pendingOrder.push(id);
  return id;
}

export async function appendAtomicWrite(id: string, chunk: Uint8Array): Promise<boolean> {
  const pending = pendingWrites.get(id);
  if (!pending) return false;
  await appendFile(pending.tmp, chunk);
  return true;
}

export async function commitAtomicWrite(id: string): Promise<boolean> {
  const pending = pendingWrites.get(id);
  if (!pending) return false;
  pendingWrites.delete(id);
  const index = pendingOrder.indexOf(id);
  if (index >= 0) pendingOrder.splice(index, 1);
  try {
    await rename(pending.tmp, pending.target);
    return true;
  } catch {
    try {
      await writeFile(pending.target, await readFile(pending.tmp));
      await rm(pending.tmp, { force: true }).catch(() => undefined);
      return true;
    } catch (error) {
      await rm(pending.tmp, { force: true }).catch(() => undefined);
      throw error;
    }
  }
}

export async function abortAtomicWrite(id: string): Promise<void> {
  await dropPending(id);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function transientUsbError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENXIO" || code === "EIO" || code === "ENODEV" || code === "EBUSY";
}

/** USB sticks drop out under parallel readers. One in-flight data read at a time. */
const VOLUME_READ_LIMIT = 1;
let volumeReadsActive = 0;
const volumeReadWaiters: Array<() => void> = [];

async function withVolumeRead<T>(run: () => Promise<T>): Promise<T> {
  if (volumeReadsActive >= VOLUME_READ_LIMIT) {
    await new Promise<void>((resolve) => {
      volumeReadWaiters.push(resolve);
    });
  }
  volumeReadsActive += 1;
  try {
    return await run();
  } finally {
    volumeReadsActive -= 1;
    volumeReadWaiters.shift()?.();
  }
}

async function readUsb<T>(run: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (stickVolumeReadsPaused()) throw new Error("ejecting");
    try {
      return await run();
    } catch (error) {
      last = error;
      if (!transientUsbError(error) || attempt === 3) throw error;
      await sleep(80 * (attempt + 1));
    }
  }
  throw last;
}

/** Inclusive start, exclusive end. The caller already checked the bounds. */
export async function readFileRange(file: string, start: number, end: number): Promise<Uint8Array> {
  if (stickVolumeReadsPaused()) throw new Error("ejecting");
  const length = Math.max(0, end - start);
  const buffer = new Uint8Array(length);
  if (!length) return buffer;
  return withVolumeRead(() =>
    readUsb(async () => {
      const handle = await open(file, "r");
      try {
        await handle.read(buffer, 0, length, start);
        return buffer;
      } finally {
        await handle.close();
      }
    }),
  );
}

export const nodeVolumeIo: VolumeIo = {
  exists: existsSync,
  stat(path) {
    try {
      const stat = statSync(path);
      return { size: stat.size, mtimeMs: stat.mtimeMs, isDirectory: stat.isDirectory() };
    } catch {
      return null;
    }
  },
  readdir(path) {
    return readdirSync(path);
  },
  dirents(path) {
    try {
      return readdirSync(path, { withFileTypes: true }).map((entry) => ({
        name: entry.name,
        isDirectory: entry.isDirectory(),
      }));
    } catch {
      return null;
    }
  },
  realpath(path) {
    try {
      return realpathSync(path);
    } catch {
      return null;
    }
  },
  async readFile(path) {
    if (stickVolumeReadsPaused()) throw new Error("ejecting");
    return withVolumeRead(() => readUsb(async () => new Uint8Array(await readFile(path))));
  },
  async readRange(path, start, end) {
    return readFileRange(path, start, end);
  },
  async mkdir(path) {
    await mkdir(path);
  },
  writeAtomic: replaceFileAtomic,
  async remove(path) {
    await rm(path);
  },
};

export function volumeDirectory(root: string, volumeName: string, io: VolumeIo): DirLike {
  function at(relative: string): DirLike {
    const abs = (rel: string) => {
      const confined = confineToVolume(root, rel, io.realpath);
      if (!confined) throw notFound();
      return confined;
    };
    const dir: DirLike = {
      name: relative ? (relative.split("/").pop() ?? volumeName) : volumeName,
      async getDirectoryHandle(name, options) {
        const next = joinSegment(relative, name);
        if (next == null) throw notFound();
        const target = abs(next);
        const stat = io.stat(target);
        if (stat?.isDirectory) return at(next);
        if (stat) throw notFound();
        if (!options?.create) throw notFound();
        await io.mkdir(target);
        return at(next);
      },
      async getFileHandle(name, options) {
        const next = joinSegment(relative, name);
        if (next == null) throw notFound();
        const target = abs(next);
        const stat = io.stat(target);
        if (stat?.isDirectory) throw notFound();
        if (!stat && !options?.create) throw notFound();
        return fileAt(target, name);
      },
      async *keys() {
        for (const name of io.readdir(abs(relative))) yield name;
      },
      async removeEntry(name) {
        const next = joinSegment(relative, name);
        if (next == null) throw notFound();
        await io.remove(abs(next));
      },
    };
    return dir;
  }

  function fileAt(target: string, name: string): FileLike {
    return {
      name,
      async getFile() {
        const stat = io.stat(target);
        return {
          size: stat?.size ?? 0,
          lastModified: stat?.mtimeMs,
          arrayBuffer: async () => {
            const data = await io.readFile(target);
            const copy = data.slice();
            return copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength);
          },
          slice(start: number, end?: number) {
            return {
              arrayBuffer: async () => {
                const stop = end ?? (io.stat(target)?.size ?? 0);
                const data = io.readRange
                  ? await io.readRange(target, start, stop)
                  : (await io.readFile(target)).slice(start, stop);
                const copy = data.slice();
                return copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength);
              },
            };
          },
        };
      },
      async createWritable() {
        const chunks: Uint8Array[] = [];
        let settled = false;
        return {
          async write(data) {
            const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
            chunks.push(bytes.slice());
          },
          async close() {
            if (settled) return;
            settled = true;
            const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
            const merged = new Uint8Array(total);
            let offset = 0;
            for (const chunk of chunks) {
              merged.set(chunk, offset);
              offset += chunk.byteLength;
            }
            await io.writeAtomic(target, merged);
          },
          async abort() {
            settled = true;
            chunks.length = 0;
          },
        };
      },
    };
  }

  return at("");
}

const ANALYSIS_DAT = /^ANLZ\d+\.DAT$/i;
/** USB is slower with 16 overlapping 4 KB reads while preview may also fetch audio. */
const INDEX_READERS = 4;

export type AnlzIndexEntry = {
  storedPath: string;
  relativePath: string;
  size: number;
  hasGrid: boolean;
};

function safeName(name: string): boolean {
  return Boolean(name) && name !== "." && name !== ".." && !/[\\/\0]/.test(name);
}

function confinedDir(
  volumeRoot: string,
  relative: string,
  io: VolumeIo,
): string | null {
  const abs = confineToVolume(volumeRoot, relative, io.realpath);
  if (!abs) return null;
  return io.stat(abs)?.isDirectory ? abs : null;
}

function dirNames(abs: string, io: VolumeIo): string[] {
  try {
    return io.readdir(abs).filter(safeName);
  } catch {
    return [];
  }
}

function wholePercent(finished: number, total: number): number | null {
  if (!Number.isFinite(finished) || !Number.isFinite(total) || total <= 0) return null;
  return Math.round(Math.min(1, Math.max(0, finished / total)) * 100);
}

/**
 * Content path of every ANLZ file under USBANLZ, read from the first 4 KB.
 * One local pass. Nothing is written. `onProgress` fires when the whole percent changes.
 */
export async function readUsbAnlzIndex(
  volumeRoot: string,
  io: VolumeIo = nodeVolumeIo,
  onProgress?: (walk: { finished: number; total: number }) => void,
): Promise<AnlzIndexEntry[]> {
  const libraryRelative =
    (confinedDir(volumeRoot, "PIONEER/USBANLZ", io) && "PIONEER/USBANLZ") ||
    (confinedDir(volumeRoot, ".PIONEER/USBANLZ", io) && ".PIONEER/USBANLZ") ||
    (confinedDir(volumeRoot, "USBANLZ", io) && "USBANLZ") ||
    "";
  const libraryAbs = libraryRelative ? confinedDir(volumeRoot, libraryRelative, io) : null;
  if (!libraryRelative || !libraryAbs) return [];
  type Job = { abs: string; relativePath: string };
  const jobs: Job[] = [];
  const stored: Array<string | null> = [];
  const sizes: number[] = [];
  const grids: boolean[] = [];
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
  const publish = () => {
    const percent = wholePercent(finished, total);
    if (percent == null || percent === shown) return;
    shown = percent;
    onProgress?.({ finished, total });
  };
  const queueFile = (abs: string, relativePath: string) => {
    jobs.push({ abs, relativePath });
    stored.push(null);
    sizes.push(0);
    grids.push(false);
    total += 1;
    publish();
    wake();
  };
  async function readNext(): Promise<void> {
    for (;;) {
      if (stickVolumeReadsPaused()) {
        listing = false;
        wake();
        throw new Error("ejecting");
      }
      if (cursor >= jobs.length) {
        if (!listing) return;
        await new Promise<void>((resolve) => {
          waiters.push(resolve);
        });
        continue;
      }
      const index = cursor;
      cursor += 1;
      const job = jobs[index];
      if (!job) continue;
      try {
        const stat = io.stat(job.abs);
        const size = stat && !stat.isDirectory ? stat.size : 0;
        sizes[index] = size;
        if (size > 0) {
          const bytes = await io.readFile(job.abs);
          stored[index] = readAnlzContentPath(bytes.subarray(0, Math.min(4096, bytes.length)));
          grids[index] = Boolean(readAnlzBeatGrid(bytes)?.length);
        }
      } catch {
        stored[index] = null;
      }
      finished += 1;
      publish();
    }
  }
  const readers = Array.from({ length: INDEX_READERS }, () => readNext());
  for (const groupName of dirNames(libraryAbs, io)) {
    const groupRelative = `${libraryRelative}/${groupName}`;
    const groupAbs = confinedDir(volumeRoot, groupRelative, io);
    if (!groupAbs) continue;
    for (const trackName of dirNames(groupAbs, io)) {
      const trackRelative = `${groupRelative}/${trackName}`;
      const trackAbs = confinedDir(volumeRoot, trackRelative, io);
      if (!trackAbs) continue;
      for (const fileName of dirNames(trackAbs, io)) {
        if (!ANALYSIS_DAT.test(fileName)) continue;
        const relativePath = `${trackRelative}/${fileName}`;
        const abs = confineToVolume(volumeRoot, relativePath, io.realpath);
        if (!abs) continue;
        const stat = io.stat(abs);
        if (!stat || stat.isDirectory || stat.size <= 0) continue;
        queueFile(abs, relativePath);
      }
    }
  }
  listing = false;
  wake();
  await Promise.all(readers);
  const entries: AnlzIndexEntry[] = [];
  for (let index = 0; index < jobs.length; index += 1) {
    const storedPath = stored[index];
    const job = jobs[index];
    if (!storedPath || !job) continue;
    entries.push({
      storedPath,
      relativePath: job.relativePath,
      size: sizes[index] ?? 0,
      hasGrid: grids[index] ?? false,
    });
  }
  return entries;
}

/** File paths under a volume folder. Read-only; used to check playlist audio. */
export function walkVolumeFiles(
  absDir: string,
  io: VolumeIo,
  prefix: string,
): string[] {
  const files: string[] = [];
  const stack = [{ abs: absDir, rel: prefix }];
  while (stack.length) {
    const current = stack.pop();
    if (!current) continue;
    for (const entry of listDirEntries(current.abs, io)) {
      const childAbs = `${current.abs}/${entry.name}`;
      const childRel = current.rel ? `${current.rel}/${entry.name}` : entry.name;
      if (entry.kind === "dir") stack.push({ abs: childAbs, rel: childRel });
      else files.push(childRel);
    }
  }
  return files;
}

function diskutilInfo(path: string): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn("diskutil", ["info", path], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.on("error", () => resolve(""));
    child.on("close", () => resolve(stdout));
  });
}

/** Filesystem personality from diskutil, or null when this is not a Mac volume. */
export async function readVolumeFilesystem(name: string): Promise<string | null> {
  const path = volumePath(name);
  if (!path || process.platform !== "darwin") return null;
  const info = await diskutilInfo(path);
  const match = /File System Personality:\s+(.+)/.exec(info);
  return match?.[1]?.trim() || null;
}

/** The mounted Pioneer volume, or null when the name is not one. */
export function openPioneerVolume(name: string, platform = process.platform): DirLike | null {
  const root = volumePath(name, platform);
  if (!root || !existsSync(root) || !isPioneerVolume(root)) return null;
  return volumeDirectory(root, name.trim(), nodeVolumeIo);
}

export function resolvePioneerFile(
  name: string,
  relative: string,
  platform = process.platform,
): string | null {
  const root = volumePath(name, platform);
  if (!root || !existsSync(root) || !isPioneerVolume(root)) return null;
  return confineToVolume(root, relative, nodeVolumeIo.realpath);
}

export function darwinVolumeNames(): string[] {
  if (process.platform !== "darwin") return [];
  try {
    return readdirSync("/Volumes", { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

export function freeBytesOf(dir: string): number | null {
  try {
    const space = statfsSync(dir);
    return Number(space.bavail) * Number(space.bsize);
  } catch {
    return null;
  }
}

export function listMountedPioneerVolumes(
  deps?: Partial<VolumeListDeps>,
): ListedPioneerVolume[] {
  return listPioneerVolumes({
    names: deps?.names ?? darwinVolumeNames(),
    volumePath: deps?.volumePath ?? volumePath,
    exists: deps?.exists ?? existsSync,
    stat(file) {
      const stat = nodeVolumeIo.stat(file);
      return stat && !stat.isDirectory ? { size: stat.size, mtimeMs: stat.mtimeMs } : null;
    },
    freeBytes: deps?.freeBytes ?? freeBytesOf,
    platform: deps?.platform,
  });
}
