import { readFile } from "node:fs/promises";
import { connection, NextResponse } from "next/server";
import {
  desktopPdbCacheKey,
  loadCachedPdbLibrary,
  PDB_PARSE_LIMIT,
  pdbCountsOf,
} from "@/lib/desktop-pdb-cache";
import { requestT } from "@/lib/i18n/server";
import { stickVolumeReadsPaused } from "@/lib/stick-eject";
import { listMountedPioneerVolumes, resolvePioneerFile } from "@/lib/stick-volume-dir";
import {
  pdbTooLargeToParse,
  type ListedPioneerVolume,
  type PdbCounts,
  type PioneerVolumeInfo,
} from "@/lib/stick-volumes";

function localRequest(request: Request): boolean {
  const host = request.headers.get("host") ?? "";
  return host.startsWith("127.0.0.1:") || host.startsWith("localhost:");
}

async function countsFor(volume: ListedPioneerVolume): Promise<PdbCounts | null> {
  const id = desktopPdbCacheKey(volume.name, volume.pdbRelative);
  if (volume.pdbBytes > PDB_PARSE_LIMIT) return null;
  const abs = resolvePioneerFile(volume.name, volume.pdbRelative);
  if (!abs) return null;
  const loaded = await loadCachedPdbLibrary(id, volume.pdbBytes, volume.pdbMtimeMs, async () => {
    const bytes = new Uint8Array(await readFile(abs));
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  });
  return pdbCountsOf(loaded.library);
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
  const listed = listMountedPioneerVolumes();
  const volumes: PioneerVolumeInfo[] = [];
  for (const volume of listed) {
    const counts = await countsFor(volume);
    volumes.push({
      name: volume.name,
      freeBytes: volume.freeBytes,
      pdbBytes: volume.pdbBytes,
      pdbMtimeMs: volume.pdbMtimeMs,
      tracks: counts?.tracks ?? null,
      playlists: counts?.playlists ?? null,
      tooLarge: pdbTooLargeToParse(volume.pdbBytes),
    });
  }
  return NextResponse.json({ volumes }, { headers: { "Cache-Control": "no-store" } });
}
