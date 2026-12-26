import { homedir } from "node:os";
import { existsSync, realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { connection, NextResponse } from "next/server";
import { readAnlzContentPath } from "@/lib/anlz-cues";
import { requestT } from "@/lib/i18n/server";
import {
  confineLocalLibraryPath,
  defaultRekordboxShare,
  type LocalLibraryGrant,
} from "@/lib/local-library";

const CHUNK = 8 * 1024 * 1024;

let grant: LocalLibraryGrant = { files: [], roots: [] };
const anlzByPath = new Map<string, string>();
let anlzWalked: string | null = null;

function localRequest(request: Request): boolean {
  const host = request.headers.get("host") ?? "";
  return host.startsWith("127.0.0.1:") || host.startsWith("localhost:");
}

function resolveGranted(path: string): string | null {
  const confined = confineLocalLibraryPath(path, grant);
  if (!confined) return null;
  try {
    const real = realpathSync(confined);
    return confineLocalLibraryPath(real, grant);
  } catch {
    return existsSync(confined) ? confined : null;
  }
}

async function indexShareAnlz(share: string): Promise<void> {
  if (anlzWalked === share) return;
  anlzByPath.clear();
  const root = `${share.replace(/\/+$/, "")}/PIONEER/USBANLZ`;
  if (!existsSync(root)) {
    anlzWalked = share;
    return;
  }
  const { readdirSync } = await import("node:fs");
  const groups = readdirSync(root, { withFileTypes: true });
  for (const group of groups) {
    if (!group.isDirectory()) continue;
    const groupPath = `${root}/${group.name}`;
    let folders: { name: string; isDirectory: () => boolean }[] = [];
    try {
      folders = readdirSync(groupPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const folder of folders) {
      if (!folder.isDirectory()) continue;
      const dat = `${groupPath}/${folder.name}/ANLZ0000.DAT`;
      if (!existsSync(dat)) continue;
      try {
        const head = await readFile(dat);
        const stored = readAnlzContentPath(head.subarray(0, Math.min(head.byteLength, 8192)));
        if (stored) anlzByPath.set(stored.replaceAll("\\", "/").toLowerCase(), `${groupPath}/${folder.name}`);
      } catch {
        /* skip one analysis folder */
      }
    }
  }
  anlzWalked = share;
}

export async function GET(request: Request) {
  await connection();
  const t = requestT(request);
  if (!localRequest(request)) {
    return NextResponse.json({ error: t("api.setup.localOnly") }, { status: 403 });
  }
  const url = new URL(request.url);
  const abs = resolveGranted(url.searchParams.get("path") ?? "");
  if (!abs) {
    return NextResponse.json({ error: t("api.library.badPath") }, { status: 400 });
  }
  const stat = statSync(abs);
  if (stat.isDirectory()) {
    return NextResponse.json({ error: t("api.library.notFound") }, { status: 404 });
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
      return NextResponse.json({ error: t("api.library.badPath") }, { status: 416 });
    }
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) + 1 : stat.size;
    const bounded = Math.min(end, stat.size);
    const data = await readFile(abs);
    const slice = data.subarray(start, bounded);
    return new NextResponse(Buffer.from(slice), {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${start}-${start + slice.byteLength - 1}/${stat.size}`,
        "Content-Length": String(slice.byteLength),
      },
    });
  }
  const data = await readFile(abs);
  if (data.byteLength > CHUNK * 8) {
    return NextResponse.json({ error: t("api.library.failed") }, { status: 413 });
  }
  return new NextResponse(Buffer.from(data), {
    headers: { ...headers, "Content-Length": String(data.byteLength) },
  });
}

type Body = {
  op?: string;
  paths?: unknown;
  path?: string;
};

export async function POST(request: Request) {
  await connection();
  const t = requestT(request);
  if (!localRequest(request)) {
    return NextResponse.json({ error: t("api.setup.localOnly") }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as Body | null;
  const op = body?.op ?? "";
  if (op === "grant") {
    const paths = Array.isArray(body?.paths)
      ? body.paths.filter((path): path is string => typeof path === "string" && path.trim().length > 0)
      : [];
    const share = defaultRekordboxShare(homedir(), process.platform);
    grant = {
      files: paths.map((path) => path.replaceAll("\\", "/")),
      roots: share ? [share] : [],
    };
    anlzWalked = null;
    return NextResponse.json({ ok: true, files: grant.files.length, share: share ?? "" });
  }
  if (op === "stat") {
    const abs = resolveGranted(body?.path ?? "");
    if (!abs) return NextResponse.json({ error: t("api.library.badPath") }, { status: 400 });
    try {
      const stat = statSync(abs);
      return NextResponse.json({
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        kind: stat.isDirectory() ? "dir" : "file",
      });
    } catch {
      return NextResponse.json({ error: t("api.library.notFound") }, { status: 404 });
    }
  }
  if (op === "anlz") {
    const wanted = (body?.path ?? "").replaceAll("\\", "/");
    const share = grant.roots[0];
    if (!share) return NextResponse.json({ folder: "" });
    await indexShareAnlz(share);
    const folder = anlzByPath.get(wanted.toLowerCase()) ?? "";
    if (!folder) return NextResponse.json({ folder: "" });
    if (!confineLocalLibraryPath(folder, grant)) {
      return NextResponse.json({ error: t("api.library.badPath") }, { status: 400 });
    }
    return NextResponse.json({ folder });
  }
  return NextResponse.json({ error: t("api.library.badPath") }, { status: 400 });
}
