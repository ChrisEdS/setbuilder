import assert from "node:assert/strict";
import test from "node:test";
import { ENERGY_WINDOW_SECONDS } from "./energy.ts";
import {
  buildPcmWav,
  ID3_ENERGY_PREFIX,
  id3EnergyPrefixLength,
  id3PrefixLength,
  id3v2Size,
  mp3WindowRange,
  parseWavLayout,
  pcmWindowRange,
  probeMp3,
} from "./decode-window.ts";

/** MPEG1 Layer III, 128 kbps, 44100 Hz, no padding. One frame is 417 bytes. */
function cbrFrame(): Uint8Array {
  const frame = new Uint8Array(417);
  frame[0] = 0xff;
  frame[1] = 0xfb;
  frame[2] = 0x90;
  frame[3] = 0x00;
  return frame;
}

function cbrFile(seconds: number): Uint8Array {
  const frame = cbrFrame();
  const count = Math.ceil(seconds / (1152 / 44100));
  const file = new Uint8Array(count * frame.length);
  for (let i = 0; i < count; i++) file.set(frame, i * frame.length);
  return file;
}

test("a long mp3 energy window is about 45s of the body, not the whole file", () => {
  const file = cbrFile(80);
  const probe = probeMp3(file.subarray(0, 8192), file.length, 0);
  assert.ok(probe);
  assert.ok(probe.durationSeconds > ENERGY_WINDOW_SECONDS);
  const range = mp3WindowRange(probe, file.length);
  assert.ok(range);
  assert.ok(range.start > frameBytes(probe), "window starts after the intro");
  assert.ok(range.end < file.length);
  const seconds = (range.end - range.start) / probe.avgBytesPerSecond;
  assert.ok(seconds > 44 && seconds < 47, `window was ${seconds}s of a ${probe.durationSeconds}s file`);
});

test("a short mp3 is already the energy window", () => {
  const file = cbrFile(20);
  const probe = probeMp3(file, file.length, 0);
  assert.ok(probe);
  assert.equal(mp3WindowRange(probe, file.length), null);
});

test("an id3 tag is not part of the mp3 audio the window is measured from", () => {
  const audio = cbrFile(80);
  const id3 = new Uint8Array(10 + 128);
  id3[0] = 0x49;
  id3[1] = 0x44;
  id3[2] = 0x33;
  id3[3] = 3;
  // Synchsafe size: 128 bytes of tag body after the 10-byte header.
  id3[8] = 0x01;
  const file = new Uint8Array(id3.length + audio.length);
  file.set(id3, 0);
  file.set(audio, id3.length);
  assert.equal(id3v2Size(file), id3.length);
  const probe = probeMp3(file.subarray(id3.length, id3.length + 8192), file.length, id3.length);
  assert.ok(probe);
  const range = mp3WindowRange(probe, file.length);
  assert.ok(range);
  assert.ok(range.start >= id3.length);
  assert.ok(range.end - range.start < audio.length);
});

test("a long wav energy window is 45s starting a fifth of the way in", () => {
  const rate = 8000;
  const pcm = new Uint8Array(rate * 100);
  pcm[20 * rate] = 77;
  const wav = buildPcmWav({
    channels: 1,
    sampleRate: rate,
    bitsPerSample: 8,
    pcm,
  });
  const layout = parseWavLayout(wav);
  assert.ok(layout);
  const range = pcmWindowRange(
    layout.dataOffset,
    layout.dataSize,
    layout.sampleRate,
    layout.blockAlign,
  );
  assert.ok(range);
  assert.equal(range.positioned, true);
  assert.equal(range.end - range.start, ENERGY_WINDOW_SECONDS * rate);
  assert.equal(wav[range.start], 77);
  assert.ok(range.end < wav.length);
});

test("32-bit integer PCM stays PCM while 32-bit float stays float", () => {
  const pcm32 = buildPcmWav({
    channels: 1,
    sampleRate: 48000,
    bitsPerSample: 32,
    pcm: new Uint8Array(16),
    format: "pcm",
  });
  const float32 = buildPcmWav({
    channels: 1,
    sampleRate: 48000,
    bitsPerSample: 32,
    pcm: new Uint8Array(16),
    format: "float",
  });
  assert.equal(pcm32[20] | (pcm32[21] << 8), 1);
  assert.equal(float32[20] | (float32[21] << 8), 3);
  assert.equal(parseWavLayout(pcm32)?.format, "pcm");
  assert.equal(parseWavLayout(float32)?.format, "float");
});

test("malformed WAV chunks are rejected instead of slicing arbitrary bytes", () => {
  const malformed = new Uint8Array(24);
  malformed.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  malformed.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  malformed.set([0x4a, 0x55, 0x4e, 0x4b], 12); // JUNK
  malformed.set([0xff, 0xff, 0xff, 0x7f], 16);
  assert.equal(parseWavLayout(malformed), null);

  const invalidFloat = buildPcmWav({
    channels: 1,
    sampleRate: 44100,
    bitsPerSample: 16,
    pcm: new Uint8Array(8),
  });
  invalidFloat[20] = 3;
  assert.equal(parseWavLayout(invalidFloat), null);
});

test("Xing metadata drives representative VBR duration and byte range", () => {
  const first = cbrFrame();
  first.set([0x58, 0x69, 0x6e, 0x67], 36); // Xing
  first.set([0, 0, 0, 1], 40); // frame-count flag
  const frames = 4000;
  first.set(
    [(frames >>> 24) & 0xff, (frames >>> 16) & 0xff, (frames >>> 8) & 0xff, frames & 0xff],
    44,
  );
  const prefix = new Uint8Array(first.length * 2);
  prefix.set(first);
  prefix.set(cbrFrame(), first.length);
  const fileSize = 2_000_000;
  const probe = probeMp3(prefix, fileSize, 0);
  assert.ok(probe);
  assert.equal(probe.cbr, false);
  assert.ok(Math.abs(probe.durationSeconds - (frames * 1152) / 44100) < 0.001);
  const range = mp3WindowRange(probe, fileSize);
  assert.ok(range);
  assert.ok(range.start > 0);
  assert.ok(range.end <= fileSize);
});

function frameBytes(probe: { frameBytes: number }): number {
  return probe.frameBytes;
}

test("energy prefix stays small when the ID3 size claims megabytes of artwork", () => {
  const header = new Uint8Array(10);
  header[0] = 0x49;
  header[1] = 0x44;
  header[2] = 0x33;
  header[3] = 3;
  const body = 2 * 1024 * 1024;
  header[6] = (body >> 21) & 0x7f;
  header[7] = (body >> 14) & 0x7f;
  header[8] = (body >> 7) & 0x7f;
  header[9] = body & 0x7f;
  const fileSize = 10 * 1024 * 1024;
  assert.equal(id3EnergyPrefixLength(header, fileSize), ID3_ENERGY_PREFIX);
  assert.ok(id3PrefixLength(header, fileSize) > ID3_ENERGY_PREFIX);
});
