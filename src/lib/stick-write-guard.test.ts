import assert from "node:assert/strict";
import test from "node:test";
import type { DirLike } from "./rekordbox-stick-write.ts";
import {
  resetStickWriteGuardForTests,
  stickWriteBlock,
} from "./stick-write-guard.ts";
import { resetStickWriteLockForTests } from "./stick-write-lock.ts";

const root = {
  name: "STICK",
  async getDirectoryHandle() {
    throw new Error("missing");
  },
  async getFileHandle() {
    throw new Error("missing");
  },
} as DirLike;

async function withBrowserProbe(
  fetchImpl: typeof fetch,
  run: () => Promise<void>,
): Promise<void> {
  const originalFetch = globalThis.fetch;
  const hadWindow = "window" in globalThis;
  const originalWindow = globalThis.window;
  globalThis.fetch = fetchImpl;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: globalThis,
  });
  resetStickWriteGuardForTests();
  resetStickWriteLockForTests();
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
    if (hadWindow) {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        writable: true,
        value: originalWindow,
      });
    } else {
      Reflect.deleteProperty(globalThis, "window");
    }
    resetStickWriteGuardForTests();
    resetStickWriteLockForTests();
  }
}

test("a failed rekordbox probe blocks the stick write", async () => {
  await withBrowserProbe(
    (async () => {
      throw new Error("offline");
    }) as typeof fetch,
    async () => {
      assert.equal(await stickWriteBlock(root), "rekordbox");
    },
  );
});

test("an unreadable rekordbox probe blocks the stick write", async () => {
  await withBrowserProbe(
    (async () => new Response("nope", { status: 500 })) as typeof fetch,
    async () => {
      assert.equal(await stickWriteBlock(root), "rekordbox");
    },
  );
});

test("a quiet rekordbox probe leaves the stick writable", async () => {
  await withBrowserProbe(
    (async () =>
      new Response(JSON.stringify({ running: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch,
    async () => {
      assert.equal(await stickWriteBlock(root), null);
    },
  );
});
