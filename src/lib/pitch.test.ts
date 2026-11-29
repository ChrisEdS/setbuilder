import assert from "node:assert/strict";
import test from "node:test";
import {
  formatPitchPercent,
  nudgePitchPosition,
  parseBpmInput,
  percentForPlayedBpm,
  pitchPercent,
  pitchRate,
  playedBpm,
  positionForPercent,
  positionForPlayedBpm,
  togglePitchRange,
} from "./pitch.ts";

test("the fader throw stays and the percent scales with the range", () => {
  const position = positionForPercent(6, 10);
  assert.equal(pitchPercent(position, 10), 6);
  assert.equal(pitchPercent(position, 25), 15);
  assert.equal(togglePitchRange(10), 25);
  assert.equal(togglePitchRange(25), 10);
});

test("percent becomes the playback rate and the played BPM", () => {
  assert.equal(pitchRate(0), 1);
  assert.equal(pitchRate(6), 1.06);
  assert.equal(pitchRate(-10), 0.9);
  assert.equal(playedBpm(128, 10), 140.8);
  assert.equal(playedBpm(128, -10), 115.2);
  assert.equal(playedBpm(0, 10), null);
});

test("a fine step stays inside the selected range", () => {
  assert.equal(nudgePitchPosition(1, 10, 0.1), 1);
  assert.equal(nudgePitchPosition(-1, 25, -0.1), -1);
  assert.equal(pitchPercent(nudgePitchPosition(0, 10, 0.1), 10), 0.1);
  assert.equal(formatPitchPercent(6), "+6.0");
  assert.equal(formatPitchPercent(-1.24), "-1.2");
  assert.equal(formatPitchPercent(0), "0.0");
});

test("a typed BPM uses the played BPM pitch and clamps to the range", () => {
  assert.equal(parseBpmInput("108,1"), 108.1);
  assert.equal(parseBpmInput("108.1"), 108.1);
  assert.equal(parseBpmInput("108."), 108);
  assert.equal(parseBpmInput("  "), null);
  assert.equal(parseBpmInput("nope"), null);
  assert.equal(parseBpmInput("0"), null);
  assert.equal(parseBpmInput("-4"), null);
  assert.equal(percentForPlayedBpm(0, 120), null);

  for (const file of [96, 108.1, 116, 128, 140.5, 174]) {
    for (const range of [10, 25] as const) {
      const low = playedBpm(file, -range);
      const high = playedBpm(file, range);
      assert.ok(low != null && high != null);
      for (let target = low; target <= high + 0.001; target = Math.round((target + 0.7) * 10) / 10) {
        const position = positionForPlayedBpm(file, target, range);
        assert.ok(position != null);
        const got = playedBpm(file, pitchPercent(position, range));
        assert.equal(got, target, `${file} ±${range} ${target} -> ${got}`);
      }
      const tooFast = positionForPlayedBpm(file, high + 40, range);
      const tooSlow = positionForPlayedBpm(file, 1, range);
      assert.equal(pitchPercent(tooFast ?? 0, range), range);
      assert.equal(pitchPercent(tooSlow ?? 0, range), -range);
      assert.equal(playedBpm(file, pitchPercent(tooFast ?? 0, range)), high);
      assert.equal(playedBpm(file, pitchPercent(tooSlow ?? 0, range)), low);
    }
  }
});
