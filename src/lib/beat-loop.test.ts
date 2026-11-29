import assert from "node:assert/strict";
import test from "node:test";
import type { AnlzBeat } from "./anlz-cues";
import { mixPlayheadMs } from "./join.ts";
import {
  barMsAtBpm,
  beatLoopWindow,
  fileTempoBpm,
  loopRegionBox,
  resizeBeatLoop,
  stepBeatLoop,
  wrapBeatLoop,
} from "./beat-loop.ts";

const downbeat = (timeMs: number): AnlzBeat => ({ timeMs, beat: 1 });

test("one bar is four beats of the file tempo", () => {
  assert.equal(barMsAtBpm(120), 2_000);
  const loop = beatLoopWindow({
    playheadMs: 2_500,
    bars: 1,
    beats: null,
    playedBpm: 120,
    playbackRate: 1,
  });
  assert.deepEqual(loop, { bars: 1, startMs: 2_000, endMs: 4_000 });
});

test("four bars at 120 BPM are eight seconds from the downbeat", () => {
  const loop = beatLoopWindow({
    playheadMs: 2_500,
    bars: 4,
    beats: null,
    playedBpm: 120,
    playbackRate: 1,
  });
  assert.equal(loop?.startMs, 2_000);
  assert.equal(loop?.endMs, 10_000);
});

test("played BPM and playback rate recover the file bar, so pitch is counted once", () => {
  assert.equal(fileTempoBpm(132, 1.1), 120);
  const loop = beatLoopWindow({
    playheadMs: 2_500,
    bars: 4,
    beats: null,
    playedBpm: 132,
    playbackRate: 1.1,
  });
  assert.equal(loop?.startMs, 2_000);
  assert.equal(loop?.endMs, 10_000);
});

test("a beatgrid downbeat at the playhead starts the current bar", () => {
  const beats = [0, 2_000, 4_000, 6_000, 8_000].map(downbeat);
  const onBeat = beatLoopWindow({
    playheadMs: 4_000,
    bars: 1,
    beats,
    playedBpm: 120,
    playbackRate: 1,
  });
  assert.equal(onBeat?.startMs, 4_000);
  assert.equal(onBeat?.endMs, 6_000);
  const inside = beatLoopWindow({
    playheadMs: 4_500,
    bars: 2,
    beats,
    playedBpm: 120,
    playbackRate: 1,
  });
  assert.equal(inside?.startMs, 4_000);
  assert.equal(inside?.endMs, 8_000);
});

test("length 1 on a 4/4 grid is one bar, not the next beat", () => {
  const beats: AnlzBeat[] = [];
  for (let index = 0; index < 24; index += 1) {
    beats.push({ timeMs: index * 500, beat: (index % 4) + 1 });
  }
  const one = beatLoopWindow({
    playheadMs: 4_200,
    bars: 1,
    beats,
    playedBpm: 120,
    playbackRate: 1,
  });
  assert.equal(one?.startMs, 4_000);
  assert.equal(one?.endMs, 6_000);
  const four = beatLoopWindow({
    playheadMs: 4_200,
    bars: 4,
    beats,
    playedBpm: 120,
    playbackRate: 1,
  });
  assert.equal(four?.startMs, 4_000);
  assert.equal(four?.endMs, 12_000);
  assert.equal((four?.endMs ?? 0) - (four?.startMs ?? 0), 4 * ((one?.endMs ?? 0) - (one?.startMs ?? 0)));
});

test("the 1-bar band is one quarter of the 4-bar band in the same window", () => {
  const one = loopRegionBox({ startMs: 4_000, endMs: 6_000 }, 0, 20_000);
  const four = loopRegionBox({ startMs: 4_000, endMs: 12_000 }, 0, 20_000);
  assert.ok(one && four);
  assert.equal(one.left, four.left);
  assert.ok(Math.abs(one.width * 4 - four.width) < 1e-9);
});

test("variable grid bars use the stored downbeats, then the last bar length", () => {
  const beats = [0, 2_000, 3_800].map(downbeat);
  const two = beatLoopWindow({
    playheadMs: 100,
    bars: 2,
    beats,
    playedBpm: 120,
    playbackRate: 1,
  });
  assert.equal(two?.startMs, 0);
  assert.equal(two?.endMs, 3_800);
  const four = beatLoopWindow({
    playheadMs: 100,
    bars: 4,
    beats: [0, 2_000].map(downbeat),
    playedBpm: 120,
    playbackRate: 1,
  });
  assert.equal(four?.endMs, 8_000);
});

test("resize keeps the loop start and moves the end", () => {
  const loop = beatLoopWindow({
    playheadMs: 2_500,
    bars: 4,
    beats: null,
    playedBpm: 120,
    playbackRate: 1,
  });
  assert.ok(loop);
  const next = resizeBeatLoop(loop, 1, { beats: null, playedBpm: 120, playbackRate: 1 });
  assert.equal(next?.startMs, loop.startMs);
  assert.equal(next?.endMs, 4_000);
  assert.equal(next?.bars, 1);
});

test("wrap jumps to the start at the end and keeps the overshoot", () => {
  const loop = { startMs: 8_000, endMs: 10_000 };
  assert.equal(wrapBeatLoop(5_000, loop), null);
  assert.equal(wrapBeatLoop(10_000, loop), 8_000);
  assert.equal(wrapBeatLoop(10_050, loop), 8_050);
  assert.equal(wrapBeatLoop(12_050, loop), 8_050);
});

test("a landing seek does not count the same jump twice", () => {
  const loop = { startMs: 8_000, endMs: 10_000 };
  const first = stepBeatLoop(10_000, loop, null);
  assert.equal(first.seekMs, 8_000);
  assert.equal(first.slipMs, 2_000);
  assert.equal(first.fileMs + first.slipMs, 10_000);
  const second = stepBeatLoop(10_016, loop, first.pending);
  assert.equal(second.slipMs, 0);
  assert.equal(second.seekMs, 8_016);
  assert.equal(second.fileMs + first.slipMs + second.slipMs, 10_016);
});

test("turning the loop off keeps the wrapped file time and does not seek ahead", () => {
  const loop = { startMs: 8_000, endMs: 10_000 };
  const wrapped = stepBeatLoop(12_050, loop, null);
  assert.equal(wrapped.fileMs, 8_050);
  assert.equal(wrapped.slipMs, 4_000);
  const off = stepBeatLoop(wrapped.fileMs, null, wrapped.pending);
  assert.equal(off.fileMs, 8_050);
  assert.equal(off.slipMs, 0);
  assert.equal(off.seekMs, null);
});

test("loop EXIT hold clear leaves the wrapped file so mix clock can drop the freeze", () => {
  const loop = { startMs: 8_000, endMs: 10_000 };
  const wrapped = stepBeatLoop(12_050, loop, null);
  const off = stepBeatLoop(wrapped.fileMs, null, wrapped.pending);
  assert.equal(off.fileMs, wrapped.fileMs);
  assert.equal(off.slipMs, 0);
  assert.equal(off.seekMs, null);
  assert.equal(mixPlayheadMs(off.fileMs, wrapped.slipMs), 12_050);
});

test("no grid and no tempo cannot arm a loop", () => {
  assert.equal(
    beatLoopWindow({ playheadMs: 1_000, bars: 4, beats: null, playedBpm: 0, playbackRate: 1 }),
    null,
  );
});

test("the visible loop band is clipped to the zoom window", () => {
  const loop = { startMs: 2_000, endMs: 10_000 };
  assert.equal(loopRegionBox(null, 0, 10_000), null);
  assert.deepEqual(loopRegionBox(loop, 0, 10_000), { left: 0.2, width: 0.8, start: true, end: true });
  assert.deepEqual(loopRegionBox(loop, 5_000, 15_000), { left: 0, width: 0.5, start: false, end: true });
  assert.deepEqual(loopRegionBox(loop, 0, 4_000), { left: 0.5, width: 0.5, start: true, end: false });
  assert.deepEqual(loopRegionBox(loop, 4_000, 6_000), { left: 0, width: 1, start: false, end: false });
  assert.equal(loopRegionBox(loop, 12_000, 20_000), null);
  assert.equal(loopRegionBox(loop, 0, 1_000), null);
});
