import { readFile } from "node:fs/promises";
import { connection, NextResponse } from "next/server";
import {
  desktopPdbCacheKey,
  loadCachedPdbLibrary,
  PDB_PARSE_LIMIT,
} from "@/lib/desktop-pdb-cache";
import { requestT } from "@/lib/i18n/server";
import { stickVolumeReadsPaused, volumePath } from "@/lib/stick-eject";
import {
  abortAtomicWrite,
  appendAtomicWrite,
  beginAtomicWrite,
  commitAtomicWrite,
  listDirEntries,
  listMountedPioneerVolumes,
  nodeVolumeIo,
  readFileRange,
  readUsbAnlzIndex,
  readVolumeFilesystem,
  resolvePioneerFile,
  walkVolumeFiles,
} from "@/lib/stick-volume-dir";

const CHUNK_LIMIT = 8 * 1024 * 1024;
const WRITE_ID = /^[a-f0-9]{32}$/;
const INDEX_ID = /^[a-f0-9]{32}$/;

type AnlzIndexJob = {
  finished: number;
  total: number;
  entries: { storedPath: string; relativePath: string }[] | null;
  error: boolean;
};

const anlzIndexJobs = new Map<string, AnlzIndexJob>();

function localRequest(request: Request): boolean {
  const host = request.headers.get("host") ?? "";
  return host.startsWith("127.0.0.1:") || host.startsWith("localhost:");
}

function parentOf(file: string): string {
  const slash = file.lastIndexOf("/");
  if (slash <= 0) return "/";
  return file.slice(0, slash);
}

export async function GET(request: Request) {
  await connection();
  const t = requestT(request);
  if (!localRequest(request)) {
    return NextResponse.json({ error: t("api.setup.localOnly") }, { status: 403 });
  }
  if (stickVolumeReadsPaused()) {
    return NextResponse.json({ error: t("api.volume.failed") }, { status: 409 });
  }
  const url = new URL(request.url);
  const abs = resolvePioneerFile(url.searchParams.get("name") ?? "", url.searchParams.get("path") ?? "");
  if (!abs) {
    return NextResponse.json({ error: t("api.volume.badPath") }, { status: 400 });
  }
  const stat = nodeVolumeIo.stat(abs);
  if (!stat || stat.isDirectory) {
    return NextResponse.json({ error: t("api.volume.notFound") }, { status: 404 });
  }
  const range = request.headers.get("range");
  const headers = {
    "Content-Type": "application/octet-stream",
    "Cache-Control": "no-store",
    "Accept-Ranges": "bytes",
  };
  if (range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range);
    if (!match) {
      return NextResponse.json({ error: t("api.volume.badPath") }, { status: 416 });
    }
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) + 1 : stat.size;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= stat.size || end <= start) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${stat.size}` },
      });
    }
    const bounded = Math.min(end, stat.size);
    const slice = await readFileRange(abs, start, bounded);
    return new NextResponse(Buffer.from(slice), {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${start}-${start + slice.byteLength - 1}/${stat.size}`,
        "Content-Length": String(slice.byteLength),
      },
    });
  }
  const data = await nodeVolumeIo.readFile(abs);
  return new NextResponse(Buffer.from(data), {
    headers: { ...headers, "Content-Length": String(data.byteLength) },
  });
}

export async function PUT(request: Request) {
  await connection();
  const t = requestT(request);
  if (!localRequest(request)) {
    return NextResponse.json({ error: t("api.setup.localOnly") }, { status: 403 });
  }
  if (stickVolumeReadsPaused()) {
    return NextResponse.json({ error: t("api.volume.failed") }, { status: 409 });
  }
  const url = new URL(request.url);
  if (url.searchParams.get("op") !== "chunk") {
    return NextResponse.json({ error: t("api.volume.badPath") }, { status: 400 });
  }
  const id = url.searchParams.get("id") ?? "";
  if (!WRITE_ID.test(id)) {
    return NextResponse.json({ error: t("api.volume.badPath") }, { status: 400 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > CHUNK_LIMIT) {
    return NextResponse.json({ error: t("api.volume.failed") }, { status: 413 });
  }
  const ok = await appendAtomicWrite(id, bytes);
  if (!ok) return NextResponse.json({ error: t("api.volume.notFound") }, { status: 404 });
  return NextResponse.json({ ok: true });
}

type VolumeBody = {
  op?: string;
  name?: string;
  path?: string;
  id?: string;
  size?: number;
  mtimeMs?: number;
};

export async function POST(request: Request) {
  await connection();
  const t = requestT(request);
  if (!localRequest(request)) {
    return NextResponse.json({ error: t("api.setup.localOnly") }, { status: 403 });
  }
  if (stickVolumeReadsPaused()) {
    return NextResponse.json({ error: t("api.volume.failed") }, { status: 409 });
  }
  const body = (await request.json().catch(() => null)) as VolumeBody | null;
  const op = body?.op ?? "";
  try {
    if (op === "write-commit") {
      const id = body?.id ?? "";
      if (!WRITE_ID.test(id) || !(await commitAtomicWrite(id))) {
        return NextResponse.json({ error: t("api.volume.notFound") }, { status: 404 });
      }
      return NextResponse.json({ ok: true });
    }
    if (op === "write-abort") {
      const id = body?.id ?? "";
      if (WRITE_ID.test(id)) await abortAtomicWrite(id);
      return NextResponse.json({ ok: true });
    }
    if (op === "anlz-progress") {
      const id = body?.id ?? "";
      const job = INDEX_ID.test(id) ? anlzIndexJobs.get(id) : undefined;
      if (!job) return NextResponse.json({ error: t("api.volume.notFound") }, { status: 404 });
      if (job.error) {
        anlzIndexJobs.delete(id);
        return NextResponse.json({ error: true });
      }
      if (job.entries) {
        anlzIndexJobs.delete(id);
        return NextResponse.json({ finished: job.finished, total: job.total, entries: job.entries });
      }
      return NextResponse.json({ finished: job.finished, total: job.total });
    }
    if (op === "pdb-library") {
      const volumeName = body?.name ?? "";
      if (!volumePath(volumeName)) {
        return NextResponse.json({ error: t("api.volume.badPath") }, { status: 400 });
      }
      const listed = listMountedPioneerVolumes().find((volume) => volume.name === volumeName);
      if (!listed) {
        return NextResponse.json({ error: t("api.volume.notFound") }, { status: 404 });
      }
      const id = desktopPdbCacheKey(listed.name, listed.pdbRelative);
      const knownSize = typeof body?.size === "number" ? body.size : null;
      const knownMtime = typeof body?.mtimeMs === "number" ? body.mtimeMs : null;
      if (knownSize === listed.pdbBytes && knownMtime === listed.pdbMtimeMs) {
        return NextResponse.json({
          unchanged: true,
          cached: true,
          pdbBytes: listed.pdbBytes,
          pdbMtimeMs: listed.pdbMtimeMs,
          pdbRelative: listed.pdbRelative,
        });
      }
      if (listed.pdbBytes > PDB_PARSE_LIMIT) {
        return NextResponse.json({
          library: null,
          tooLarge: true,
          cached: false,
          pdbBytes: listed.pdbBytes,
          pdbMtimeMs: listed.pdbMtimeMs,
          pdbRelative: listed.pdbRelative,
        });
      }
      const abs = resolvePioneerFile(listed.name, listed.pdbRelative);
      if (!abs) {
        return NextResponse.json({ error: t("api.volume.notFound") }, { status: 404 });
      }
      const loaded = await loadCachedPdbLibrary(id, listed.pdbBytes, listed.pdbMtimeMs, async () => {
        const bytes = new Uint8Array(await readFile(abs));
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      });
      return NextResponse.json({
        library: loaded.library,
        tooLarge: loaded.tooLarge,
        cached: loaded.cached,
        pdbBytes: listed.pdbBytes,
        pdbMtimeMs: listed.pdbMtimeMs,
        pdbRelative: listed.pdbRelative,
      });
    }

    const name = body?.name ?? "";
    const relative = body?.path ?? "";
    if (!volumePath(name)) {
      return NextResponse.json({ error: t("api.volume.badPath") }, { status: 400 });
    }
    const abs = resolvePioneerFile(name, relative);
    if (!abs) {
      return NextResponse.json({ error: t("api.volume.badPath") }, { status: 400 });
    }
    if (op === "anlz-index") {
      if (relative !== "") {
        return NextResponse.json({ error: t("api.volume.badPath") }, { status: 400 });
      }
      const id = crypto.randomUUID().replaceAll("-", "");
      const job: AnlzIndexJob = { finished: 0, total: 0, entries: null, error: false };
      anlzIndexJobs.set(id, job);
      const timer = setTimeout(() => {
        const current = anlzIndexJobs.get(id);
        if (!current || current.entries || current.error) anlzIndexJobs.delete(id);
      }, 10 * 60 * 1000);
      if (typeof timer === "object" && timer && "unref" in timer) timer.unref();
      void readUsbAnlzIndex(abs, nodeVolumeIo, (walk) => {
        job.finished = walk.finished;
        job.total = walk.total;
      }).then(
        (entries) => {
          job.entries = entries;
        },
        () => {
          job.error = true;
        },
      );
      return NextResponse.json({ id });
    }

    const stat = nodeVolumeIo.stat(abs);

    if (op === "stat") {
      if (!stat) return NextResponse.json({ error: t("api.volume.notFound") }, { status: 404 });
      return NextResponse.json({
        kind: stat.isDirectory ? "dir" : "file",
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    }
    if (op === "entries") {
      if (!stat?.isDirectory) {
        return NextResponse.json({ error: t("api.volume.notFound") }, { status: 404 });
      }
      return NextResponse.json({ entries: listDirEntries(abs, nodeVolumeIo) });
    }
    if (op === "walk") {
      if (!stat?.isDirectory) {
        return NextResponse.json({ error: t("api.volume.notFound") }, { status: 404 });
      }
      return NextResponse.json({ files: walkVolumeFiles(abs, nodeVolumeIo, relative) });
    }
    if (op === "fs") {
      if (relative !== "") {
        return NextResponse.json({ error: t("api.volume.badPath") }, { status: 400 });
      }
      return NextResponse.json({ filesystem: await readVolumeFilesystem(name) });
    }
    if (op === "mkdir") {
      if (stat?.isDirectory) return NextResponse.json({ ok: true });
      if (stat) return NextResponse.json({ error: t("api.volume.badPath") }, { status: 400 });
      await nodeVolumeIo.mkdir(abs);
      return NextResponse.json({ ok: true });
    }
    if (op === "remove") {
      if (!stat) return NextResponse.json({ ok: true });
      await nodeVolumeIo.remove(abs);
      return NextResponse.json({ ok: true });
    }
    if (op === "write-begin") {
      if (!relative.trim() || stat?.isDirectory) {
        return NextResponse.json({ error: t("api.volume.badPath") }, { status: 400 });
      }
      const parent = nodeVolumeIo.stat(parentOf(abs));
      if (!parent?.isDirectory) {
        return NextResponse.json({ error: t("api.volume.notFound") }, { status: 404 });
      }
      const id = await beginAtomicWrite(abs);
      return NextResponse.json({ id });
    }
    return NextResponse.json({ error: t("api.volume.badPath") }, { status: 400 });
  } catch {
    return NextResponse.json({ error: t("api.volume.failed") }, { status: 500 });
  }
}
