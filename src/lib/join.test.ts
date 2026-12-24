import assert from "node:assert/strict";
import test from "node:test";
import type { AnlzBeat } from "./anlz-cues";
import type { AnlzPhrase } from "./anlz-cues";
import {
  applyIncomingOffset,
  barLock,
  cueStartMs,
  driftCorrection,
  equalPowerGains,
  expectedIncomingMs,
  gridSyncRate,
  joinElapsedWallMs,
  joinPlan,
  joinPlayMs,
  mixBarsLeft,
  mixClock,
  mixOverlapMs,
  mixPlayheadMs,
  incomingLoopHold,
  joinViewClock,
  nearestDownbeatMs,
  outgoingStartMs,
  overlapFromDrag,
  overlapFromVisibleDrag,
  pairedIncomingStartMs,
  phaseAlignedStartMs,
  phraseAlignedStartMs,
  phraseAt,
  phraseBarMs,
  phraseBarOffset,
  phraseSyncAnchors,
  overlapFromEndDrag,
  quantizeSlipMs,
  resyncIncomingMs,
  slipResumeMs,
  sharedJoinView,
  slipStartMs,
  JOIN_DRIFT_MS,
  JOIN_PLAYHEAD,
  JOIN_SEEK_MS,
  JOIN_ZOOM_MAX,
  syncedIncomingRate,
  syncRate,
} from "./join.ts";

const downbeat = (timeMs: number): AnlzBeat => ({ timeMs, beat: 1 });

test("the outgoing overlap starts at the file end minus the planned length", () => {
  assert.equal(outgoingStartMs(100_000, 30_000), 70_000);
  assert.equal(outgoingStartMs(100_000, 400_000), 0);
  assert.equal(outgoingStartMs(0, 30_000), 0);
});

test("hot cue A is the incoming start, otherwise the file start", () => {
  assert.equal(cueStartMs([{ slot: 0, timeMs: 5_000 }]), 5_000);
  assert.equal(cueStartMs([{ slot: 1, timeMs: 5_000 }]), 0);
  assert.equal(cueStartMs(undefined), 0);
});

test("sync matches the played outgoing BPM and keeps the rate inside an octave", () => {
  assert.equal(syncRate(128, 0, 120), 128 / 120);
  assert.equal(syncRate(128, 10, 128), 1.1);
  assert.equal(syncRate(0, 0, 120), null);
  assert.equal(syncRate(80, 0, 200), 0.5);
});

test("grid rate matches wall-time bars when metadata BPM is the same", () => {
  const outgoing = Array.from({ length: 20 }, (_, index) => downbeat(index * 1_960));
  const incoming = Array.from({ length: 20 }, (_, index) => downbeat(index * 2_000));
  const rate = gridSyncRate(outgoing, incoming, 9_800, 10_000, 122, 122, 0);
  assert.ok(rate != null);
  assert.ok(Math.abs(rate - 2_000 / 1_960) < 1e-9);
  assert.ok(Math.abs(1_960 / 1 - 2_000 / rate) < 1e-6);
  const fallback = gridSyncRate(null, null, 0, 0, 122, 120, 0);
  assert.equal(fallback, syncRate(122, 0, 120));
});

test("per-bar rate matches the grid rate on even bars", () => {
  const outgoing = Array.from({ length: 8 }, (_, index) => downbeat(index * 2_000));
  const incoming = Array.from({ length: 8 }, (_, index) => downbeat(index * 2_000));
  const planned = gridSyncRate(outgoing, incoming, 0, 0, 120, 120, 0);
  const lock = barLock({
    outgoingBeats: outgoing,
    incomingBeats: incoming,
    outStartMs: 0,
    inStartMs: 0,
    outNowMs: 1_000,
    inNowMs: 1_000,
    outRate: 1,
  });
  assert.ok(planned != null);
  assert.ok(lock.rate != null);
  assert.ok(Math.abs(lock.rate - planned) < 1e-9);
  assert.ok(Math.abs((lock.pairedMs ?? 0) - 1_000) < 1e-9);
  assert.equal(lock.seekMs, null);
});

test("a longer incoming bar raises the rate for that bar only", () => {
  const outgoing = [downbeat(0), downbeat(2_000), downbeat(4_000), downbeat(6_000)];
  const incoming = [downbeat(0), downbeat(2_000), downbeat(5_000), downbeat(7_000)];
  const first = barLock({
    outgoingBeats: outgoing,
    incomingBeats: incoming,
    outStartMs: 0,
    inStartMs: 0,
    outNowMs: 1_000,
    inNowMs: 1_000,
    outRate: 1,
  });
  const second = barLock({
    outgoingBeats: outgoing,
    incomingBeats: incoming,
    outStartMs: 0,
    inStartMs: 0,
    outNowMs: 3_000,
    inNowMs: 3_500,
    outRate: 1,
  });
  assert.ok(first.rate != null);
  assert.ok(Math.abs(first.rate - 1) < 1e-9);
  assert.ok(second.rate != null);
  assert.ok(Math.abs(second.rate - 1.5) < 1e-9);
  assert.equal(second.seekMs, null);
});

test("bar lock on a long grid stays cheap across many preview frames", () => {
  const outgoing = Array.from({ length: 2_400 }, (_, index) => downbeat(index * 2_000));
  const incoming = Array.from({ length: 2_400 }, (_, index) => downbeat(index * 2_000));
  const sample = barLock({
    outgoingBeats: outgoing,
    incomingBeats: incoming,
    outStartMs: 0,
    inStartMs: 0,
    outNowMs: 1_000,
    inNowMs: 1_000,
    outRate: 1,
  });
  assert.ok(sample.rate != null);
  const started = performance.now();
  for (let frame = 0; frame < 2_000; frame += 1) {
    const now = (frame % 2_000) * 2 + 1_000;
    barLock({
      outgoingBeats: outgoing,
      incomingBeats: incoming,
      outStartMs: 0,
      inStartMs: 0,
      outNowMs: now,
      inNowMs: now,
      outRate: 1,
    });
  }
  assert.ok(performance.now() - started < 80, "sync must not rebuild the grid every frame");
});

test("a 30ms late incoming closes the gap by the next downbeat", () => {
  const beats = Array.from({ length: 6 }, (_, index) => downbeat(index * 2_000));
  const lock = barLock({
    outgoingBeats: beats,
    incomingBeats: beats,
    outStartMs: 0,
    inStartMs: 0,
    outNowMs: 1_000,
    inNowMs: 970,
    outRate: 1,
  });
  assert.equal(lock.seekMs, null);
  assert.ok(lock.rate != null);
  assert.ok(lock.rate > 1);
  assert.ok(Math.abs(lock.rate - 1.03) < 1e-9);
  assert.ok(Math.abs((1_000 / 1) * lock.rate - (2_000 - 970)) < 1e-6);
});

test("a gap larger than half a beat seeks to the pair", () => {
  const beats = Array.from({ length: 6 }, (_, index) => downbeat(index * 2_000));
  const lock = barLock({
    outgoingBeats: beats,
    incomingBeats: beats,
    outStartMs: 0,
    inStartMs: 0,
    outNowMs: 1_000,
    inNowMs: 749,
    outRate: 1,
  });
  assert.equal(lock.rate, null);
  assert.ok(lock.seekMs != null);
  assert.ok(Math.abs(lock.seekMs - 1_000) < 1e-9);
});

test("no grid leaves the PLL in place", () => {
  const lock = barLock({
    outgoingBeats: null,
    incomingBeats: null,
    outStartMs: 0,
    inStartMs: 0,
    outNowMs: 1_000,
    inNowMs: 1_000,
    outRate: 1,
  });
  assert.equal(lock.rate, null);
  assert.equal(lock.pairedMs, null);
  assert.equal(lock.seekMs, null);
});

test("an incoming ms offset is the mix origin, not a seek", () => {
  const beats = Array.from({ length: 8 }, (_, index) => downbeat(index * 2_000));
  const start = barLock({
    outgoingBeats: beats,
    incomingBeats: beats,
    outStartMs: 0,
    inStartMs: 7,
    outNowMs: 0,
    inNowMs: 7,
    outRate: 1,
  });
  assert.equal(start.seekMs, null);
  assert.ok(Math.abs((start.pairedMs ?? 0) - 7) < 1e-9);
  const mid = barLock({
    outgoingBeats: beats,
    incomingBeats: beats,
    outStartMs: 0,
    inStartMs: 7,
    outNowMs: 1_000,
    inNowMs: 1_007,
    outRate: 1,
  });
  assert.equal(mid.seekMs, null);
  assert.ok(mid.pairedMs != null);
  assert.ok(Math.abs(mid.pairedMs - (7 + 0.5 * (2_000 - 7))) < 1e-6);
});

test("sync sits the incoming mix on a downbeat", () => {
  const bars = (offset: number, step: number) =>
    Array.from({ length: 40 }, (_, index) => downbeat(offset + index * step));
  const plan = joinPlan({
    outgoingDurationMs: 80_000,
    overlapMs: 31_000,
    incomingCueMs: 100,
    outgoingBpm: 122,
    incomingBpm: 122,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: bars(0, 1_960),
    incomingBeats: bars(80, 2_000),
  });
  assert.equal(plan.outStartMs % 1_960, 0);
  assert.equal((plan.inStartMs - 80) % 2_000, 0);
  assert.ok(Math.abs(plan.inRate - 2_000 / 1_960) < 1e-6);
  assert.equal(plan.phase, true);
});

test("equal power starts on the outgoing track and ends on the incoming one", () => {
  const start = equalPowerGains(0);
  const mid = equalPowerGains(0.5);
  const end = equalPowerGains(1);
  assert.ok(Math.abs(start.outgoing - 1) < 1e-9);
  assert.ok(Math.abs(start.incoming) < 1e-9);
  assert.ok(Math.abs(end.outgoing) < 1e-9);
  assert.ok(Math.abs(end.incoming - 1) < 1e-9);
  assert.ok(Math.abs(mid.outgoing - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(mid.incoming - Math.SQRT1_2) < 1e-9);
});

test("phase shifts the incoming start by less than half a beat", () => {
  const beats = [downbeat(0), downbeat(500)];
  const aligned = phaseAlignedStartMs(0, 100, beats, beats, 120, 120);
  assert.equal(aligned.phase, true);
  assert.ok(Math.abs(aligned.startMs - 100) < 1);
  const untouched = phaseAlignedStartMs(0, 100, null, beats, 120, 120);
  assert.equal(untouched.phase, false);
  assert.equal(untouched.startMs, 0);
});

test("phase that would leave the file takes the other direction", () => {
  const incoming = [downbeat(79), downbeat(579)];
  const outgoing = [downbeat(0), downbeat(500)];
  const aligned = phaseAlignedStartMs(79, 300, outgoing, incoming, 120, 120);
  assert.equal(aligned.phase, true);
  assert.ok(aligned.startMs > 79);
  const beat = 500;
  const phase = ((aligned.startMs - 79) % beat) / beat;
  assert.ok(Math.abs(phase - 0.6) < 0.02);
});

test("phase follows the grid spacing instead of the metadata BPM", () => {
  const outgoing = [downbeat(0), downbeat(480), downbeat(960)];
  const incoming = [downbeat(50), downbeat(530), downbeat(1010)];
  const aligned = phaseAlignedStartMs(50, 480, outgoing, incoming, 120, 120);
  assert.equal(aligned.phase, true);
  assert.ok(Math.abs(aligned.startMs - 50) < 0.05);
});

test("sync puts both downbeats on the mix point when one is within half a bar", () => {
  const bars = (offset: number) =>
    Array.from({ length: 40 }, (_, index) => downbeat(offset + index * 2_000));
  const plan = joinPlan({
    outgoingDurationMs: 80_000,
    overlapMs: 31_000,
    incomingCueMs: 0,
    outgoingBpm: 120,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: bars(0),
    incomingBeats: bars(79),
  });
  assert.equal(plan.outStartMs, 50_000);
  assert.ok(Math.abs(plan.inStartMs - 79) < 0.05);
  assert.equal(plan.phase, true);
});

test("the incoming clock is nudged only past the drift threshold", () => {
  assert.equal(expectedIncomingMs(1_000, 2_000, 1.1), 3_200);
  assert.equal(driftCorrection(3_210, 3_200), null);
  assert.equal(driftCorrection(3_230, 3_200), null);
  assert.equal(driftCorrection(3_200 + JOIN_SEEK_MS + 1, 3_200), 3_200);
});

test("dragging the wave pulls the start earlier and stays inside the file", () => {
  assert.equal(slipStartMs(40_000, 10, 100, 20_000, 180_000), 38_000);
  assert.equal(slipStartMs(1_000, 50, 100, 20_000, 180_000), 0);
  assert.equal(slipStartMs(170_000, -100, 100, 20_000, 180_000), 180_000);
});

test("both starts sit on one playhead even when a track has no lead-in", () => {
  const fraction = (start: number, view: { startMs: number; endMs: number }) =>
    (start - view.startMs) / (view.endMs - view.startMs);
  const out = sharedJoinView(40_000, 1, 30_000, 1);
  const inn = sharedJoinView(0, 122 / 120, 30_000, 1);
  assert.ok(Math.abs(fraction(40_000, out) - JOIN_PLAYHEAD) < 1e-6);
  assert.ok(Math.abs(fraction(0, inn) - JOIN_PLAYHEAD) < 1e-6);
  assert.ok(inn.startMs < 0);
  const later = 5_000;
  const outHead = fraction(40_000 + later, out);
  const inHead = fraction(later * (122 / 120), inn);
  assert.ok(Math.abs(outHead - inHead) < 1e-6);
  const closer = sharedJoinView(0, 1, 30_000, 4);
  assert.ok(Math.abs(fraction(0, closer) - JOIN_PLAYHEAD) < 1e-6);
  assert.ok(closer.endMs - closer.startMs < inn.endMs - inn.startMs);
});

test("join zoom can close in as far as the player", () => {
  const eight = sharedJoinView(10_000, 1, 30_000, 8);
  const tight = sharedJoinView(10_000, 1, 30_000, 32);
  assert.equal(JOIN_ZOOM_MAX, 128);
  assert.ok((tight.endMs - tight.startMs) * 3.9 < eight.endMs - eight.startMs);
});

test("dragging the overlap end lengthens the mix", () => {
  assert.equal(overlapFromEndDrag(30_000, 10, 100, 8_000, 180_000), 30_000 + 10 * (8_000 / 100));
  assert.equal(overlapFromEndDrag(1_000, 500, 100, 8_000, 5_000), 5_000);
});

test("dragging across the visible window shortens the overlap", () => {
  assert.equal(overlapFromVisibleDrag(30_000, 10, 100, 8_000, 180_000), 30_000 - 10 * (8_000 / 100));
  assert.equal(overlapFromVisibleDrag(1_000, -500, 100, 8_000, 5_000), 5_000);
});

test("dragging the edge shortens the overlap and stays inside the file", () => {
  assert.equal(overlapFromDrag(30_000, 10, 100, 8_000, 180_000), 30_000 - 10 * (38_000 / 100));
  assert.equal(overlapFromDrag(1_000, -500, 100, 8_000, 5_000), 5_000);
  assert.equal(overlapFromDrag(1_000, 500, 100, 8_000, 5_000), 0);
});

test("a chosen cue starts that side and stays on the cue", () => {
  const plan = joinPlan({
    outgoingDurationMs: 180_000,
    overlapMs: 30_000,
    incomingCueMs: 12_000,
    outgoingAnchorMs: 40_100,
    incomingLocked: true,
    outgoingBpm: 120,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: [downbeat(0), downbeat(2_000)],
    incomingBeats: [downbeat(0), downbeat(2_000)],
  });
  assert.equal(plan.outStartMs, 40_100);
  assert.equal(plan.inStartMs, 12_000);
  assert.equal(plan.phase, false);
});

test("incoming offset survives a replan and sits on the locked cue", () => {
  const base = {
    outgoingDurationMs: 180_000,
    overlapMs: 30_000,
    incomingCueMs: 12_000,
    outgoingAnchorMs: 40_000,
    incomingLocked: true as const,
    outgoingBpm: 120,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: [downbeat(0), downbeat(2_000)],
    incomingBeats: [downbeat(0), downbeat(2_000)],
  };
  const first = joinPlan({ ...base, incomingOffsetMs: 7 });
  const again = joinPlan({ ...base, incomingOffsetMs: 7 });
  assert.equal(first.inStartMs, 12_007);
  assert.equal(again.inStartMs, 12_007);
  assert.equal(applyIncomingOffset(12_000, -20_000), 0);
  assert.equal(resyncIncomingMs(first, first.outStartMs + 1_000), 13_007);
});

test("sync off keeps the incoming file tempo", () => {
  const plan = joinPlan({
    outgoingDurationMs: 180_000,
    overlapMs: 30_000,
    incomingCueMs: 12_000,
    outgoingBpm: 128,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: false,
    outgoingBeats: [downbeat(0), downbeat(1_875)],
    incomingBeats: [downbeat(0), downbeat(2_000)],
  });
  assert.equal(plan.inRate, 1);
  assert.equal(plan.phase, false);
  assert.equal(plan.inStartMs, 12_000);
});

test("mix overlap follows a later drag, not the play-start snapshot", () => {
  assert.equal(mixOverlapMs(30_000, 31_000), 31_000);
  assert.equal(mixOverlapMs(32_000, 30_000), 32_000);
  assert.equal(mixOverlapMs(0, 0), 0);
});

test("a zero-length join stays silent even with a synced tail or a previous blend", () => {
  const input = {
    outgoingDurationMs: 80_000,
    incomingCueMs: 0,
    outgoingBpm: 120,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: [downbeat(77_500), downbeat(79_500)],
    incomingBeats: null,
  };
  const cut = joinPlan({ ...input, overlapMs: 0 });
  assert.equal(cut.outStartMs, 79_500);
  assert.equal(cut.outViewEndMs, cut.outStartMs);
  assert.equal(mixOverlapMs(60_000, 0), 0);

  const anchored = { ...input, outgoingAnchorMs: 10_000 };
  const reset = joinPlan({ ...anchored, overlapMs: 0 });
  assert.equal(reset.outViewEndMs, reset.outStartMs);
  const blend = joinPlan({ ...anchored, overlapMs: 60_000 });
  assert.equal(blend.outStartMs, reset.outStartMs);
  assert.equal(blend.outViewEndMs - blend.outStartMs, 60_000);
});

test("playing resync keeps the running outgoing origin", () => {
  const next = joinPlan({
    outgoingDurationMs: 180_000,
    overlapMs: 30_000,
    incomingCueMs: 12_000,
    outgoingAnchorMs: 40_000,
    incomingLocked: true,
    outgoingBpm: 120,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: null,
    incomingBeats: null,
  });
  const runningOutStart = 50_000;
  const paired = pairedIncomingStartMs(next, runningOutStart);
  assert.equal(paired, next.inStartMs + (runningOutStart - next.outStartMs));
  assert.equal(resyncIncomingMs({ ...next, outStartMs: runningOutStart, inStartMs: paired }, 55_000), resyncIncomingMs(next, 55_000));
});

test("a nudge bends the incoming tempo and a small drift only eases it", () => {
  assert.equal(syncedIncomingRate(1, 0, 0), 1);
  assert.ok(syncedIncomingRate(1, 0, 1) > 1);
  assert.ok(syncedIncomingRate(1, 0, -1) < 1);
  assert.equal(syncedIncomingRate(1, JOIN_DRIFT_MS, 0), 1);
  assert.ok(syncedIncomingRate(1, 40, 0) > 1);
  assert.ok(syncedIncomingRate(1, 40, 0) <= 1.04);
});

test("the mix edge shares one x even when the tempos differ", () => {
  const plan = joinPlan({
    outgoingDurationMs: 180_000,
    overlapMs: 30_000,
    incomingCueMs: 20_000,
    outgoingAnchorMs: 40_000,
    outgoingBpm: 122,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: null,
    incomingBeats: null,
  });
  assert.equal(plan.outViewEndMs, 70_000);
  const outSpan = plan.outViewEndMs - plan.outViewStartMs;
  const inSpan = plan.inViewEndMs - plan.inViewStartMs;
  const outEdge = (plan.outStartMs - plan.outViewStartMs) / outSpan;
  const inEdge = (plan.inStartMs - plan.inViewStartMs) / inSpan;
  assert.ok(Math.abs(outEdge - inEdge) < 1e-6);
  const later = 10_000;
  const outHead = (plan.outStartMs + later * plan.outRate - plan.outViewStartMs) / outSpan;
  const inHead = (plan.inStartMs + later * plan.inRate - plan.inViewStartMs) / inSpan;
  assert.ok(Math.abs(outHead - inHead) < 1e-6);
});

test("the join window lines both waves up on one playhead", () => {
  const plan = joinPlan({
    outgoingDurationMs: 180_000,
    overlapMs: 30_000,
    incomingCueMs: 0,
    outgoingBpm: 120,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: [downbeat(0), downbeat(2_000)],
    incomingBeats: [downbeat(0), downbeat(2_000)],
  });
  assert.equal(plan.outStartMs, 150_000);
  assert.equal(plan.outRate, 1);
  assert.equal(plan.inRate, 1);
  assert.equal(plan.phase, true);
  assert.equal(plan.outViewEndMs - plan.outViewStartMs, plan.inViewEndMs - plan.inViewStartMs);
});

function phrase(name: AnlzPhrase["name"], timeMs: number, endMs: number): AnlzPhrase {
  return { beat: 1, endBeat: 8, timeMs, endMs, name };
}

test("quantize snap lands on the nearest downbeat inside the file", () => {
  const beats = [downbeat(0), downbeat(2_000), downbeat(4_000)];
  assert.equal(nearestDownbeatMs(beats, 2_100, 120), 2_000);
  assert.equal(quantizeSlipMs(2_100, beats, 120, 10_000), 2_000);
  assert.equal(quantizeSlipMs(50, beats, 120, 10_000), 0);
  assert.equal(quantizeSlipMs(8_000, null, 120, 10_000), 8_000);
});

test("mix remaining is whole bars and a clock", () => {
  assert.equal(mixBarsLeft(64_000, 120), 32);
  assert.equal(mixClock(64_000), "1:04");
  assert.equal(mixBarsLeft(0, 120), 0);
});

test("phrase at the mix is the band that contains the time", () => {
  const phrases = [phrase("outro", 0, 16_000), phrase("chorus", 16_000, 32_000)];
  assert.equal(phraseAt(phrases, 8_000)?.name, "outro");
  assert.equal(phraseAt(phrases, 16_000)?.name, "chorus");
});

test("phrase sync sits the incoming on the same bar of its section", () => {
  const beats = Array.from({ length: 40 }, (_, index) => downbeat(index * 2_000));
  const outgoing = [phrase("outro", 0, 16_000)];
  const incoming = [phrase("intro", 0, 16_000)];
  const synced = phraseSyncAnchors({
    outgoingPhrases: outgoing,
    incomingPhrases: incoming,
    outgoingStartMs: 8_000,
    incomingCueMs: 0,
    outgoingBeats: beats,
    incomingBeats: beats,
    outgoingBpm: 120,
    incomingBpm: 120,
  });
  assert.equal(synced.outStartMs, 8_000);
  assert.ok(Math.abs(synced.inStartMs - 8_000) < 1);
  assert.equal(synced.phase, true);
  const chorus = phraseSyncAnchors({
    outgoingPhrases: [phrase("chorus", 0, 16_000)],
    incomingPhrases: [phrase("chorus", 0, 16_000)],
    outgoingStartMs: 8_000,
    incomingCueMs: 0,
    outgoingBeats: beats,
    incomingBeats: beats,
    outgoingBpm: 120,
    incomingBpm: 120,
  });
  assert.equal(chorus.outStartMs, 8_000);
  assert.ok(Math.abs(chorus.inStartMs - 8_000) < 1);
  assert.equal(chorus.phase, true);
});

test("phrase lock sits the incoming intro on the outgoing outro", () => {
  const beats = Array.from({ length: 40 }, (_, index) => downbeat(index * 2_000));
  const outgoing = [phrase("outro", 0, 80_000)];
  const incoming = [phrase("intro", 0, 16_000), phrase("chorus", 16_000, 32_000)];
  const aligned = phraseAlignedStartMs(0, 8_000, beats, beats, 120, 120, outgoing, incoming);
  assert.equal(aligned.phase, true);
  assert.ok(Math.abs(aligned.startMs - 8_000) < 1);
  const plan = joinPlan({
    outgoingDurationMs: 80_000,
    overlapMs: 16_000,
    incomingCueMs: 0,
    outgoingAnchorMs: 8_000,
    outgoingBpm: 120,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: true,
    incomingLocked: false,
    outgoingBeats: beats,
    incomingBeats: beats,
    outgoingPhrases: outgoing,
    incomingPhrases: incoming,
  });
  assert.equal(plan.phase, true);
  assert.ok(Math.abs(plan.inStartMs - 8_000) < 1);
});

test("a phrase bar is the grid downbeat spacing", () => {
  const beats = [downbeat(0), downbeat(2_000), downbeat(4_000)];
  assert.equal(phraseBarMs(beats, 1_000, 120), 2_000);
  assert.equal(phraseBarMs(null, 0, 120), 2_000);
});

test("phrase offset keeps the same bar when the incoming section is long enough", () => {
  assert.equal(
    phraseBarOffset({
      outgoingStartMs: 8_000,
      outPhrase: { timeMs: 0, endMs: 16_000 },
      inPhrase: { timeMs: 0, endMs: 16_000 },
      outBar: 2_000,
      inBar: 2_000,
    }),
    4,
  );
});

test("phrase offset stays inside a shorter incoming drop so both still end together", () => {
  // 48-bar drop at bar 40 (8 bars left) vs 24-bar drop → sit 8 bars before its end.
  assert.equal(
    phraseBarOffset({
      outgoingStartMs: 80_000,
      outPhrase: { timeMs: 0, endMs: 96_000 },
      inPhrase: { timeMs: 0, endMs: 48_000 },
      outBar: 2_000,
      inBar: 2_000,
    }),
    16,
  );
});

test("phrase lock does not overshoot a short incoming section to the file end", () => {
  const beats = Array.from({ length: 80 }, (_, index) => downbeat(index * 2_000));
  const outgoing = [phrase("chorus", 0, 96_000)];
  const incoming = [phrase("chorus", 0, 48_000), phrase("outro", 48_000, 64_000)];
  const aligned = phraseAlignedStartMs(0, 80_000, beats, beats, 120, 120, outgoing, incoming);
  assert.equal(aligned.phase, true);
  assert.ok(aligned.startMs < 48_000);
  assert.ok(Math.abs(aligned.startMs - 32_000) < 1);
});

test("the heard join lasts at least the configured overlap", () => {
  assert.equal(joinPlayMs(31_000, 80_000, 50_000, false), 31_000);
  assert.equal(joinPlayMs(31_000, 80_000, 48_000, false), 32_000);
  assert.equal(joinPlayMs(31_000, 80_000, 40_000, true), 31_000);
  assert.equal(joinPlayMs(120_000, 80_000, 0, false), 120_000);
  const bars = (offset: number) =>
    Array.from({ length: 50 }, (_, index) => downbeat(offset + index * 2_000));
  const plan = joinPlan({
    outgoingDurationMs: 80_000,
    overlapMs: 31_000,
    incomingCueMs: 0,
    outgoingBpm: 120,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: bars(0),
    incomingBeats: bars(79),
  });
  assert.equal(plan.outStartMs, 50_000);
  assert.ok(plan.outViewEndMs - plan.outStartMs >= 31_000);
  const late = joinPlan({
    outgoingDurationMs: 80_000,
    overlapMs: 31_000,
    incomingCueMs: 0,
    outgoingAnchorMs: 70_000,
    outgoingBpm: 120,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: false,
    outgoingBeats: null,
    incomingBeats: null,
  });
  assert.equal(late.outStartMs, 70_000);
  assert.equal(late.outViewEndMs - late.outStartMs, 31_000);
});

test("the join clock keeps running after the outgoing file ends", () => {
  assert.equal(
    joinElapsedWallMs({
      outgoingNowMs: 10_000,
      outStartMs: 0,
      outRate: 1,
      outgoingDurationMs: 30_000,
      ended: false,
      endedAgoMs: 0,
    }),
    10_000,
  );
  assert.equal(
    joinElapsedWallMs({
      outgoingNowMs: 30_000,
      outStartMs: 0,
      outRate: 1,
      outgoingDurationMs: 30_000,
      ended: true,
      endedAgoMs: 1_000,
    }),
    31_000,
  );
});

test("outgoing loop slip past the file end still advances mix elapsed", () => {
  assert.equal(
    joinElapsedWallMs({
      outgoingNowMs: 34_000,
      outStartMs: 20_000,
      outRate: 1,
      outgoingDurationMs: 30_000,
      ended: false,
      endedAgoMs: 0,
    }),
    14_000,
  );
  const plan = {
    outStartMs: 20_000,
    inStartMs: 4_000,
    outRate: 1,
    inRate: 1,
  };
  assert.equal(resyncIncomingMs(plan, 34_000), 18_000);
});

test("leaving an outgoing slip loop resumes at the mix clock", () => {
  assert.equal(slipResumeMs(12_000, 8_000, 180_000), 20_000);
  assert.equal(slipResumeMs(12_000, 0, 180_000), 12_000);
  assert.equal(slipResumeMs(170_000, 20_000, 180_000), 180_000);
});

test("resync seeks the incoming deck onto the outgoing playhead", () => {
  const plan = joinPlan({
    outgoingDurationMs: 180_000,
    overlapMs: 30_000,
    incomingCueMs: 12_000,
    outgoingAnchorMs: 40_000,
    incomingLocked: true,
    outgoingBpm: 120,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: null,
    incomingBeats: null,
  });
  assert.equal(resyncIncomingMs(plan, plan.outStartMs), plan.inStartMs);
  assert.equal(resyncIncomingMs(plan, plan.outStartMs + 5_000), plan.inStartMs + 5_000);
});

test("after an outgoing loop wrap, mix clock keeps incoming advancing", () => {
  const plan = {
    outStartMs: 50_000,
    inStartMs: 10_000,
    outRate: 1,
    inRate: 1,
  };
  const wrappedFileMs = 50_000;
  const slipMs = 2_000;
  const mixNow = mixPlayheadMs(wrappedFileMs, slipMs);
  assert.equal(mixNow, 52_000);
  assert.equal(resyncIncomingMs(plan, mixNow), 12_000);
  assert.equal(expectedIncomingMs(plan.inStartMs, mixNow - plan.outStartMs, plan.inRate), 12_000);
  assert.equal(resyncIncomingMs(plan, wrappedFileMs), 10_000);
});

test("playing resync uses one plan's paired starts, not a running origin with a new inStart", () => {
  const next = joinPlan({
    outgoingDurationMs: 180_000,
    overlapMs: 30_000,
    incomingCueMs: 12_000,
    outgoingAnchorMs: 40_000,
    incomingLocked: true,
    outgoingBpm: 120,
    incomingBpm: 120,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: null,
    incomingBeats: null,
  });
  const runningOutStart = 50_000;
  const mixNow = 55_000;
  const paired = resyncIncomingMs(next, mixNow);
  const mismatched = resyncIncomingMs({ ...next, outStartMs: runningOutStart }, mixNow);
  assert.equal(paired, next.inStartMs + (mixNow - next.outStartMs));
  assert.notEqual(paired, mismatched);
  assert.equal(resyncIncomingMs(next, runningOutStart), next.inStartMs + (runningOutStart - next.outStartMs));
});

test("incoming loop EXIT clears the Sync hold so PLL can close without a file jump", () => {
  assert.equal(incomingLoopHold(true), "loop");
  assert.equal(incomingLoopHold(false), null);
});

test("a looping deck follows file time even when Sync is on", () => {
  assert.equal(joinViewClock({ sync: true, looping: true, fileMs: 40_100, mixMs: 45_000 }), 40_100);
  assert.equal(joinViewClock({ sync: false, looping: true, fileMs: 40_100, mixMs: 45_000 }), 40_100);
});

test("a synced deck without a loop follows the mix clock", () => {
  assert.equal(joinViewClock({ sync: true, looping: false, fileMs: 40_100, mixMs: 45_000 }), 45_000);
});

test("without Sync the view stays on the file", () => {
  assert.equal(joinViewClock({ sync: false, looping: false, fileMs: 40_100, mixMs: 45_000 }), 40_100);
});

test("sync zoom windows follow one mix clock so both playheads stay on JOIN_PLAYHEAD", () => {
  const fraction = (time: number, view: { startMs: number; endMs: number }) =>
    (time - view.startMs) / (view.endMs - view.startMs);
  const plan = joinPlan({
    outgoingDurationMs: 180_000,
    overlapMs: 30_000,
    incomingCueMs: 10_000,
    outgoingAnchorMs: 40_000,
    outgoingBpm: 120,
    incomingBpm: 124,
    pitchPercent: 0,
    sync: true,
    outgoingBeats: null,
    incomingBeats: null,
  });
  const outNow = 48_000;
  const inNow = resyncIncomingMs(plan, outNow);
  const out = sharedJoinView(outNow, plan.outRate, 30_000, 2);
  const inn = sharedJoinView(inNow, plan.inRate, 30_000, 2);
  assert.ok(Math.abs(fraction(outNow, out) - JOIN_PLAYHEAD) < 1e-6);
  assert.ok(Math.abs(fraction(inNow, inn) - JOIN_PLAYHEAD) < 1e-6);
  assert.ok(Math.abs(fraction(40_500, out) - JOIN_PLAYHEAD) > 0.2);
});
