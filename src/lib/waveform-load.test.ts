import assert from "node:assert/strict";
import test from "node:test";
import { computeWaveformFromChannels } from "./waveform.ts";
import {
  clearWaveformCache,
  loadWaveformBands,
  resetWaveformWorker,
} from "./waveform-load.ts";
import type { WaveformWorkerRequest, WaveformWorkerResponse } from "./waveform-worker.ts";

const previousAudioContext = globalThis.AudioContext;
const previousWorker = globalThis.Worker;

function tone(length: number, amplitude: number): Float32Array {
  const samples = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    samples[index] = Math.sin((2 * Math.PI * 110 * index) / length) * amplitude;
  }
  return samples;
}

function fakeBuffer(channels: Float32Array[], sampleRate = 8000): AudioBuffer {
  const length = channels[0]?.length ?? 0;
  return {
    numberOfChannels: Math.max(1, channels.length),
    duration: sampleRate > 0 ? length / sampleRate : 0,
    sampleRate,
    length,
    getChannelData(index: number) {
      return channels[index] ?? new Float32Array(length);
    },
  } as AudioBuffer;
}

class FakeAudioContext {
  state = "running";
  buffer: AudioBuffer;
  constructor(buffer: AudioBuffer) {
    this.buffer = buffer;
  }
  resume() {
    return Promise.resolve();
  }
  close() {
    return Promise.resolve();
  }
  decodeAudioData() {
    return Promise.resolve(this.buffer);
  }
}

class FakeWorker {
  onmessage: ((event: MessageEvent<WaveformWorkerResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(data: WaveformWorkerRequest) {
    const loaded = computeWaveformFromChannels([data.samples], data.sampleRate, data.duration);
    queueMicrotask(() => {
      this.onmessage?.({
        data: {
          id: data.id,
          durationMs: loaded.durationMs,
          low: loaded.bands.low,
          mid: loaded.bands.mid,
          high: loaded.bands.high,
        },
      } as MessageEvent<WaveformWorkerResponse>);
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

function installAudio(buffer: AudioBuffer) {
  Object.assign(globalThis, {
    AudioContext: class extends FakeAudioContext {
      constructor() {
        super(buffer);
      }
    },
  });
}

test.beforeEach(() => {
  clearWaveformCache();
  resetWaveformWorker();
});

test.after(() => {
  clearWaveformCache();
  resetWaveformWorker();
  Object.assign(globalThis, { AudioContext: previousAudioContext, Worker: previousWorker });
});

test("two loads of the same source share one read", async () => {
  const left = tone(8000, 0.4);
  installAudio(fakeBuffer([left]));
  Object.assign(globalThis, { Worker: FakeWorker });
  let reads = 0;
  const read = async () => {
    reads += 1;
    return new ArrayBuffer(8);
  };
  const first = loadWaveformBands("same", read);
  const second = loadWaveformBands("same", read);
  const loaded = await Promise.all([first, second]);
  assert.equal(reads, 1);
  assert.ok(loaded[0]);
  assert.equal(loaded[0], loaded[1]);
});

test("a failed read leaves the cache empty so the next load retries", async () => {
  const left = tone(8000, 0.2);
  installAudio(fakeBuffer([left]));
  Object.assign(globalThis, { Worker: FakeWorker });
  let reads = 0;
  const read = async () => {
    reads += 1;
    if (reads === 1) throw new Error("usb");
    return new ArrayBuffer(8);
  };
  assert.equal(await loadWaveformBands("retry", read), null);
  const loaded = await loadWaveformBands("retry", read);
  assert.equal(reads, 2);
  assert.ok(loaded);
  assert.equal(loaded.durationMs, 1000);
});

test("stereo decode matches the main-thread mixdown when the worker is missing", async () => {
  const left = tone(4000, 0.5);
  const right = tone(4000, -0.25);
  const buffer = fakeBuffer([left, right], 4000);
  installAudio(buffer);
  Object.assign(globalThis, { Worker: BrokenWorker });
  const loaded = await loadWaveformBands("fallback", async () => new ArrayBuffer(8));
  const expected = computeWaveformFromChannels([left, right], 4000, 1);
  assert.ok(loaded);
  assert.equal(loaded.durationMs, expected.durationMs);
  assert.deepEqual(Array.from(loaded.bands.low), Array.from(expected.bands.low));
  assert.deepEqual(Array.from(loaded.bands.high), Array.from(expected.bands.high));
});

test("a worker result is used when it arrives", async () => {
  const left = tone(4000, 0.3);
  installAudio(fakeBuffer([left], 4000));
  Object.assign(globalThis, { Worker: FakeWorker });
  const loaded = await loadWaveformBands("worker", async () => new ArrayBuffer(8));
  const expected = computeWaveformFromChannels([left], 4000, 1);
  assert.ok(loaded);
  assert.deepEqual(Array.from(loaded.bands.low), Array.from(expected.bands.low));
});
