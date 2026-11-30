import assert from "node:assert/strict";
import test from "node:test";
import { LocalizedError } from "./i18n/error.ts";
import {
  VOLUME_WRITE_CHUNK,
  localStickVolume,
  volumeWritePieces,
} from "./stick-volume-client.ts";

test("volume writes split a typical DJ MP3 into chunks under the PUT limit", () => {
  const nineMeg = new Uint8Array(9 * 1024 * 1024);
  const pieces = volumeWritePieces(nineMeg);
  assert.ok(pieces.length >= 3);
  for (const piece of pieces) {
    assert.ok(piece.byteLength <= VOLUME_WRITE_CHUNK);
  }
  assert.equal(
    pieces.reduce((sum, piece) => sum + piece.byteLength, 0),
    nineMeg.byteLength,
  );
  assert.deepEqual(volumeWritePieces(new Uint8Array(4)), [new Uint8Array(4)]);
});

test("desktop volume writes send chunked PUTs instead of one oversized body", async () => {
  const original = globalThis.fetch;
  const puts: number[] = [];
  const writeId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "PUT" && url.includes("op=chunk")) {
      const body = init.body;
      const size =
        body instanceof Uint8Array
          ? body.byteLength
          : body instanceof ArrayBuffer
            ? body.byteLength
            : 0;
      puts.push(size);
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    const payload = JSON.parse(String(init?.body ?? "{}")) as { op?: string };
    if (payload.op === "stat") {
      return new Response(JSON.stringify({ error: "missing" }), { status: 404 });
    }
    if (payload.op === "mkdir") {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (payload.op === "write-begin") {
      return new Response(JSON.stringify({ id: writeId }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (payload.op === "write-commit") {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: "missing" }), { status: 404 });
  }) as typeof fetch;
  try {
    const dir = localStickVolume("ChrisleBeat");
    const contents = await dir.getDirectoryHandle("Contents", { create: true });
    const handle = await contents.getFileHandle("Gilsa.mp3", { create: true });
    const writable = await handle.createWritable();
    const bytes = new Uint8Array(9 * 1024 * 1024);
    bytes[0] = 1;
    bytes[bytes.length - 1] = 2;
    await writable.write(bytes);
    await writable.close();
    assert.ok(puts.length >= 3);
    assert.ok(puts.every((size) => size <= VOLUME_WRITE_CHUNK));
    assert.equal(
      puts.reduce((sum, size) => sum + size, 0),
      bytes.byteLength,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("a failed volume PUT does not throw a bare write token", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "PUT" && url.includes("op=chunk")) {
      return new Response(JSON.stringify({ error: "write" }), {
        status: 413,
        headers: { "content-type": "application/json" },
      });
    }
    const payload = JSON.parse(String(init?.body ?? "{}")) as { op?: string };
    if (payload.op === "stat") {
      return new Response(JSON.stringify({ error: "missing" }), { status: 404 });
    }
    if (payload.op === "mkdir") {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (payload.op === "write-begin") {
      return new Response(
        JSON.stringify({ id: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ error: "missing" }), { status: 404 });
  }) as typeof fetch;
  try {
    const dir = localStickVolume("ChrisleBeat");
    const contents = await dir.getDirectoryHandle("Contents", { create: true });
    const handle = await contents.getFileHandle("Gilsa.mp3", { create: true });
    const writable = await handle.createWritable();
    await assert.rejects(
      writable.write(new Uint8Array(16)),
      (error: unknown) => {
        assert.ok(error instanceof LocalizedError);
        assert.equal(error.key, "builder.energy.writeFailed");
        assert.notEqual((error as Error).message, "write");
        return true;
      },
    );
  } finally {
    globalThis.fetch = original;
  }
});
