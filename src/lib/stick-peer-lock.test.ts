import assert from "node:assert/strict";
import test from "node:test";
import type { DirLike, FileLike } from "./rekordbox-stick-write.ts";
import {
  STICK_LOCK_NAME,
  acquireStickPeerLock,
  readStickPeerLock,
  releaseStickPeerLock,
  stickPeerLockHeldByOther,
} from "./stick-peer-lock.ts";

class MemoryFile implements FileLike {
  name: string;
  data: Uint8Array;
  constructor(name: string, data = new Uint8Array()) {
    this.name = name;
    this.data = data;
  }
  async getFile() {
    const copy = this.data.slice();
    return {
      size: copy.length,
      arrayBuffer: async () => copy.buffer as ArrayBuffer,
    };
  }
  async createWritable() {
    let pending: Uint8Array | null = null;
    return {
      write: async (data: ArrayBuffer | Uint8Array) => {
        pending = new Uint8Array(data).slice();
      },
      close: async () => {
        if (pending) this.data = pending;
      },
    };
  }
}

class MemoryDir implements DirLike {
  name = "STICK";
  files = new Map<string, MemoryFile>();
  async getDirectoryHandle(): Promise<DirLike> {
    throw new Error("no dirs");
  }
  async getFileHandle(name: string, options?: { create?: boolean }) {
    let file = this.files.get(name);
    if (!file && options?.create) {
      file = new MemoryFile(name);
      this.files.set(name, file);
    }
    if (!file) throw new Error(`missing ${name}`);
    return file;
  }
  async removeEntry(name: string) {
    this.files.delete(name);
  }
}

test("a fresh foreign lock blocks another writer", async () => {
  const root = new MemoryDir();
  const first = await acquireStickPeerLock(root, "token-a", 1_000);
  assert.notEqual(first, "locked");
  const second = await acquireStickPeerLock(root, "token-b", 1_100);
  assert.equal(second, "locked");
  const held = await readStickPeerLock(root);
  assert.equal(held?.token, "token-a");
});

test("the holder can refresh and then release the lock", async () => {
  const root = new MemoryDir();
  assert.notEqual(await acquireStickPeerLock(root, "token-a", 1_000), "locked");
  assert.notEqual(await acquireStickPeerLock(root, "token-a", 2_000), "locked");
  await releaseStickPeerLock(root, "token-a");
  assert.equal(root.files.has(STICK_LOCK_NAME), false);
  assert.notEqual(await acquireStickPeerLock(root, "token-b", 3_000), "locked");
});

test("a stale lock can be taken over", () => {
  assert.equal(
    stickPeerLockHeldByOther({ v: 1, app: "MagicCue", token: "old", at: 1_000 }, "new", 1_000 + 120_000),
    false,
  );
  assert.equal(
    stickPeerLockHeldByOther({ v: 1, app: "MagicCue", token: "old", at: 1_000 }, "new", 1_500),
    true,
  );
});
