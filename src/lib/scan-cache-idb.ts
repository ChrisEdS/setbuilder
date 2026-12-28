/**
 * IndexedDB backend for the cue/energy scan cache. Works in the browser
 * File System Access path and in the desktop shell; both already persist
 * the stick handle in IndexedDB.
 */

import {
  SCAN_CACHE_SCHEMA,
  setScanCacheStore,
  type ScanCacheStore,
  type TrackScanRecord,
} from "@/lib/scan-cache";
import { SCAN_CACHE_IDB_NAME } from "@/lib/storage-keys";

const STORE = "tracks";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SCAN_CACHE_IDB_NAME, SCAN_CACHE_SCHEMA);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const tracks = db.createObjectStore(STORE, { keyPath: "key" });
        tracks.createIndex("stickName", "stickName", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function createIdbScanCache(): ScanCacheStore {
  return {
    async listStick(stickName) {
      const name = stickName.trim() || "stick";
      const db = await openDb();
      try {
        const tx = db.transaction(STORE, "readonly");
        const index = tx.objectStore(STORE).index("stickName");
        const rows = await requestToPromise(index.getAll(name));
        return (rows as TrackScanRecord[]) ?? [];
      } finally {
        db.close();
      }
    },
    async putTracks(records) {
      if (!records.length) return;
      const db = await openDb();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE, "readwrite");
          const store = tx.objectStore(STORE);
          for (const record of records) store.put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    },
    async deleteKeys(keys) {
      if (!keys.length) return;
      const db = await openDb();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE, "readwrite");
          const store = tx.objectStore(STORE);
          for (const key of keys) store.delete(key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    },
  };
}

let installed = false;

/** Use IndexedDB when the runtime has it; tests keep the memory store. */
export function installScanCacheStore(): void {
  if (installed) return;
  installed = true;
  if (typeof indexedDB === "undefined") return;
  setScanCacheStore(createIdbScanCache());
}
