import assert from "node:assert/strict";
import test from "node:test";
import { parseRekordboxPdb } from "./rekordbox-pdb.ts";
import { parseRekordboxPdbAsync, resetPdbWorker } from "./rekordbox-pdb-parse.ts";
import type { PdbWorkerRequest, PdbWorkerResponse } from "./rekordbox-pdb-worker.ts";
import { fixture } from "./testing/pdb-fixture.ts";

const previousWorker = globalThis.Worker;

class FakeWorker {
  onmessage: ((event: MessageEvent<PdbWorkerResponse>) => void) | null = null;
  onerror = null;
  postMessage(data: PdbWorkerRequest) {
    const library = parseRekordboxPdb(data.buffer);
    queueMicrotask(() => {
      this.onmessage?.({
        data: { id: data.id, library },
      } as MessageEvent<PdbWorkerResponse>);
    });
  }
  terminate() {}
}

class BrokenWorker {
  onmessage = null;
  onerror = null;
  constructor() {
    throw new Error("no worker");
  }
  postMessage() {}
  terminate() {}
}

test.afterEach(() => {
  resetPdbWorker();
});

test.after(() => {
  resetPdbWorker();
  Object.assign(globalThis, { Worker: previousWorker });
});

test("async parse matches the sync parser when the worker is missing", async () => {
  Object.assign(globalThis, { Worker: BrokenWorker });
  resetPdbWorker();
  const buffer = fixture();
  const asyncLibrary = await parseRekordboxPdbAsync(buffer.slice(0));
  const syncLibrary = parseRekordboxPdb(buffer.slice(0));
  assert.deepEqual(
    asyncLibrary.tracks.map((track) => track.title),
    syncLibrary.tracks.map((track) => track.title),
  );
  assert.deepEqual(
    asyncLibrary.playlists.map((item) => ({ name: item.name, trackIds: item.trackIds })),
    syncLibrary.playlists.map((item) => ({ name: item.name, trackIds: item.trackIds })),
  );
});

test("a worker result keeps playlist order", async () => {
  Object.assign(globalThis, { Worker: FakeWorker });
  resetPdbWorker();
  const library = await parseRekordboxPdbAsync(fixture());
  const playlist = library.playlists.find((item) => item.kind === "playlist");
  assert.ok(playlist);
  assert.equal(playlist.name, "Freitag");
  assert.deepEqual(playlist.trackIds, [7, 8]);
});
