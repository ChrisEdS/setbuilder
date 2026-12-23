import { parseRekordboxPdb, type PdbLibrary } from "@/lib/rekordbox-pdb";
import type { PdbWorkerRequest, PdbWorkerResponse } from "@/lib/rekordbox-pdb-worker";

let worker: Worker | null | undefined;
let nextId = 1;
const pending = new Map<
  number,
  { resolve: (library: PdbLibrary) => void; reject: (error: Error) => void }
>();

function failPending(error: Error) {
  for (const request of pending.values()) request.reject(error);
  pending.clear();
}

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  if (typeof Worker === "undefined") {
    worker = null;
    return null;
  }
  try {
    const next = new Worker(new URL("./rekordbox-pdb-worker.ts", import.meta.url), { type: "module" });
    next.onmessage = (event: MessageEvent<PdbWorkerResponse>) => {
      const request = pending.get(event.data.id);
      if (!request) return;
      pending.delete(event.data.id);
      if (event.data.error || !event.data.library) {
        request.reject(new Error(event.data.error || "pdb"));
        return;
      }
      request.resolve(event.data.library);
    };
    next.onerror = (event) => {
      failPending(new Error(event.message || "PDB worker failed to start"));
      next.terminate();
      worker = null;
    };
    worker = next;
    return next;
  } catch {
    worker = null;
    return null;
  }
}

/** Tests swap Worker implementations. */
export function resetPdbWorker() {
  if (worker) worker.terminate();
  worker = undefined;
  failPending(new Error("pdb worker reset"));
  nextId = 1;
}

/**
 * Browser stick import. Desktop already parses on the server.
 * A worker failure falls back to the same parser on this thread.
 */
export async function parseRekordboxPdbAsync(buffer: ArrayBuffer): Promise<PdbLibrary> {
  const target = getWorker();
  if (!target) return parseRekordboxPdb(buffer);
  const id = nextId;
  nextId += 1;
  const transferred = buffer.slice(0);
  try {
    return await new Promise<PdbLibrary>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      target.postMessage(
        { id, buffer: transferred } satisfies PdbWorkerRequest,
        transferred.byteLength > 0 ? [transferred] : [],
      );
    });
  } catch {
    return parseRekordboxPdb(buffer);
  }
}
