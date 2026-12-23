import { waveformBands, waveformBucketCount } from "./waveform";

export type WaveformWorkerRequest = {
  id: number;
  sampleRate: number;
  duration: number;
  samples: Float32Array;
};

export type WaveformWorkerResponse = {
  id: number;
  durationMs?: number;
  low?: Float32Array;
  mid?: Float32Array;
  high?: Float32Array;
  error?: string;
};

type WorkerScope = {
  onmessage: ((event: MessageEvent<WaveformWorkerRequest>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const request = event.data;
  try {
    const duration = Number.isFinite(request.duration) && request.duration > 0 ? request.duration : 0;
    const bands = waveformBands(
      request.samples,
      request.sampleRate,
      waveformBucketCount(duration),
    );
    scope.postMessage(
      {
        id: request.id,
        durationMs: duration * 1000,
        low: bands.low,
        mid: bands.mid,
        high: bands.high,
      } satisfies WaveformWorkerResponse,
      [bands.low.buffer, bands.mid.buffer, bands.high.buffer],
    );
  } catch (error) {
    scope.postMessage({
      id: request.id,
      error: error instanceof Error ? error.message : "waveform",
    } satisfies WaveformWorkerResponse);
  }
};
