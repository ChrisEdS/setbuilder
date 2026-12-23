import {
  computeWaveformFromChannels,
  mixdownChannels,
  type ComputedWaveform,
  type WaveformBands,
} from "@/lib/waveform";
import type { WaveformWorkerRequest, WaveformWorkerResponse } from "@/lib/waveform-worker";

/**
 * One decode per source. Opening the join unmounts the single player; that
 * used to close the AudioContext mid-decode, so both strips stayed black.
 * The promise is shared and is not cancelled on unmount.
 */
export type LoadedWaveform = {
  bands: WaveformBands;
  durationMs: number;
};

const cache = new Map<string, Promise<LoadedWaveform | null>>();

/** Join loads two sources. A third decode waits so USB and RAM stay bounded. */
const MAX_WAVEFORM_JOBS = 2;
let activeJobs = 0;
const waiters: Array<() => void> = [];

async function withWaveformSlot<T>(run: () => Promise<T>): Promise<T> {
  while (activeJobs >= MAX_WAVEFORM_JOBS) {
    await new Promise<void>((resolve) => waiters.push(resolve));
  }
  activeJobs += 1;
  try {
    return await run();
  } finally {
    activeJobs -= 1;
    waiters.shift()?.();
  }
}

let worker: Worker | null | undefined;
let nextId = 1;
const pending = new Map<
  number,
  { resolve: (value: ComputedWaveform) => void; reject: (error: Error) => void }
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
    const next = new Worker(new URL("./waveform-worker.ts", import.meta.url), { type: "module" });
    next.onmessage = (event: MessageEvent<WaveformWorkerResponse>) => {
      const request = pending.get(event.data.id);
      if (!request) return;
      pending.delete(event.data.id);
      if (event.data.error || !event.data.low || !event.data.mid || !event.data.high) {
        request.reject(new Error(event.data.error || "waveform"));
        return;
      }
      request.resolve({
        bands: { low: event.data.low, mid: event.data.mid, high: event.data.high },
        durationMs: event.data.durationMs ?? 0,
      });
    };
    next.onerror = (event) => {
      const message = event.message || "Waveform worker failed to start";
      failPending(new Error(message));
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

/** Tests swap Worker implementations. Playback never depends on this handle. */
export function resetWaveformWorker() {
  if (worker) worker.terminate();
  worker = undefined;
  failPending(new Error("waveform worker reset"));
  nextId = 1;
}

function channelsOf(buffer: AudioBuffer): Float32Array[] {
  const channels: Float32Array[] = [];
  for (let index = 0; index < buffer.numberOfChannels; index += 1) {
    channels.push(buffer.getChannelData(index));
  }
  return channels;
}

/**
 * Mixdown stays on this thread so a failed transfer still has samples.
 * The band pass is the 80 ms+ cost; that runs in the worker.
 */
async function computeOffThread(
  channels: readonly Float32Array[],
  sampleRate: number,
  duration: number,
): Promise<ComputedWaveform> {
  const mixed = mixdownChannels(channels);
  const target = getWorker();
  if (!target) return computeWaveformFromChannels(channels, sampleRate, duration);
  const id = nextId;
  nextId += 1;
  const transferred = mixed.slice();
  try {
    return await new Promise<ComputedWaveform>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      const transfer =
        transferred.buffer.byteLength > 0 ? [transferred.buffer] : [];
      target.postMessage(
        { id, sampleRate, duration, samples: transferred } satisfies WaveformWorkerRequest,
        transfer,
      );
    });
  } catch {
    return computeWaveformFromChannels(channels, sampleRate, duration);
  }
}

async function decodeWaveformBands(bytes: ArrayBuffer): Promise<LoadedWaveform | null> {
  const context = new AudioContext();
  try {
    if (context.state === "suspended") await context.resume().catch(() => undefined);
    const audio = await context.decodeAudioData(bytes.slice(0));
    return await computeOffThread(channelsOf(audio), audio.sampleRate, audio.duration);
  } catch {
    return null;
  } finally {
    await context.close().catch(() => undefined);
  }
}

export function loadWaveformBands(
  key: string,
  read: () => Promise<ArrayBuffer>,
): Promise<LoadedWaveform | null> {
  const existing = cache.get(key);
  if (existing) return existing;
  const job = withWaveformSlot(() =>
    read()
      .then((bytes) => decodeWaveformBands(bytes))
      .catch(() => null),
  ).then((bands) => {
    if (!bands) cache.delete(key);
    return bands;
  });
  cache.set(key, job);
  return job;
}

/** Tests only: drop a failed or stale cache entry. */
export function clearWaveformCache() {
  cache.clear();
}

export async function readAudioSource(src: string): Promise<ArrayBuffer> {
  const response = await fetch(src);
  if (!response.ok) throw new Error("waveform");
  return response.arrayBuffer();
}
