/**
 * Cross-app stick lock. SETBUILDER and Magic Cue both write
 * `.stick-write.lock` on the stick root so only one process mutates files.
 */

import { BRAND } from "@/lib/brand";
import type { DirLike, FileLike } from "@/lib/rekordbox-stick-write";

export const STICK_LOCK_NAME = ".stick-write.lock";
export const STICK_LOCK_STALE_MS = 120_000;

export type StickPeerLock = {
  v: 1;
  app: string;
  token: string;
  at: number;
};

function encodeLock(lock: StickPeerLock): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(lock));
}

function decodeLock(bytes: Uint8Array): StickPeerLock | null {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<StickPeerLock>;
    if (parsed?.v !== 1) return null;
    if (typeof parsed.app !== "string" || !parsed.app) return null;
    if (typeof parsed.token !== "string" || !parsed.token) return null;
    if (typeof parsed.at !== "number" || !Number.isFinite(parsed.at)) return null;
    return { v: 1, app: parsed.app, token: parsed.token, at: parsed.at };
  } catch {
    return null;
  }
}

async function readBytes(file: FileLike): Promise<Uint8Array> {
  const blob = await file.getFile();
  return new Uint8Array(await blob.arrayBuffer());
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

export async function readStickPeerLock(root: DirLike): Promise<StickPeerLock | null> {
  try {
    const file = await root.getFileHandle(STICK_LOCK_NAME);
    return decodeLock(await readBytes(file));
  } catch {
    return null;
  }
}

export function stickPeerLockHeldByOther(
  lock: StickPeerLock | null,
  token: string,
  now = Date.now(),
): boolean {
  if (!lock) return false;
  if (lock.token === token) return false;
  return now - lock.at < STICK_LOCK_STALE_MS;
}

async function writeLock(root: DirLike, lock: StickPeerLock): Promise<void> {
  const file = await root.getFileHandle(STICK_LOCK_NAME, { create: true });
  await writeBytes(file, encodeLock(lock));
}

export async function acquireStickPeerLock(
  root: DirLike,
  token: string,
  now = Date.now(),
): Promise<StickPeerLock | "locked"> {
  const existing = await readStickPeerLock(root);
  if (stickPeerLockHeldByOther(existing, token, now)) return "locked";
  const next: StickPeerLock = { v: 1, app: BRAND, token, at: now };
  await writeLock(root, next);
  const back = await readStickPeerLock(root);
  if (!back || back.token !== token) return "locked";
  return back;
}

export async function refreshStickPeerLock(
  root: DirLike,
  token: string,
  now = Date.now(),
): Promise<boolean> {
  const existing = await readStickPeerLock(root);
  if (!existing || existing.token !== token) return false;
  await writeLock(root, { ...existing, at: now });
  const back = await readStickPeerLock(root);
  return Boolean(back && back.token === token);
}

export async function releaseStickPeerLock(root: DirLike, token: string): Promise<void> {
  const existing = await readStickPeerLock(root);
  if (!existing || existing.token !== token) return;
  if (root.removeEntry) {
    try {
      await root.removeEntry(STICK_LOCK_NAME);
      return;
    } catch {
      /* fall through and mark released */
    }
  }
  try {
    const file = await root.getFileHandle(STICK_LOCK_NAME, { create: true });
    await writeBytes(file, new TextEncoder().encode(JSON.stringify({ v: 1, released: true })));
  } catch {
    /* stick gone */
  }
}

export function newStickLockToken(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `sb-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}
