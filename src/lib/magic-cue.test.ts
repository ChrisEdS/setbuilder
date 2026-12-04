import assert from "node:assert/strict";
import test from "node:test";
import { beatsFromBpm, type AnlzPhrase, type PhraseName } from "./anlz-cues.ts";
import {
  learnMagicRules,
  learnedPreset,
  magicCues,
  magicToTrackCues,
  type MagicRule,
} from "./magic-cue.ts";

function phrase(name: PhraseName, timeMs: number, endMs: number): AnlzPhrase {
  return { beat: 1, endBeat: 2, timeMs, endMs, name };
}

const song = [
  phrase("intro", 0, 8000),
  phrase("verse1", 8000, 16_000),
  phrase("chorus", 16_000, 24_000),
  phrase("outro", 24_000, 32_000),
];

test("the Mix preset lands mix-in and drop without requiring a user cue write", () => {
  const beats = beatsFromBpm(120, 32_000);
  const cues = magicCues(song, beats, true, { id: "mix", pass: "play" });
  assert.ok(cues.length > 0);
  assert.equal(cues[0]?.timeMs, 0);
  assert.equal(cues.find((cue) => cue.label === "entry")?.timeMs, 8000);
  assert.equal(cues.find((cue) => cue.label === "drop")?.timeMs, 16_000);
  assert.equal(cues[cues.length - 1]?.label, "outro");
});

test("a global offset moves every Magic Cue by whole bars", () => {
  const beats = beatsFromBpm(120, 32_000);
  const cues = magicCues(song, beats, true, { id: "mix", pass: "play" }, -4);
  assert.equal(cues.find((cue) => cue.label === "drop")?.timeMs, 8000);
});

test("custom pad rules honor section occurrence, offset, and mix-in", () => {
  const beats = beatsFromBpm(120, 32_000);
  const rules: MagicRule[] = [
    { pad: 0, kind: "audioStart" },
    { pad: 1, kind: "mixIn" },
    { pad: 2, kind: "section", role: "chorus", occurrence: 1, offsetBars: -4 },
    { pad: 3, kind: "mixOut" },
  ];
  const cues = magicCues(song, beats, true, learnedPreset(rules));
  assert.equal(cues.find((cue) => cue.slot === 0)?.timeMs, 0);
  assert.equal(cues.find((cue) => cue.slot === 1)?.timeMs, 8000);
  assert.equal(cues.find((cue) => cue.slot === 2)?.timeMs, 8000);
  assert.equal(cues.find((cue) => cue.slot === 3)?.label, "mixOut");
});

test("learn from a playlist copies the most common pad-to-section pattern", () => {
  const beats = beatsFromBpm(120, 32_000);
  const rules = learnMagicRules([
    { cues: [{ slot: 0, timeMs: 0, name: "A" }, { slot: 1, timeMs: 8000, name: "B" }], phrases: song, beats },
    { cues: [{ slot: 0, timeMs: 0, name: "A" }, { slot: 1, timeMs: 8000, name: "B" }], phrases: song, beats },
    { cues: [{ slot: 0, timeMs: 16_000, name: "A" }], phrases: song, beats },
  ]);
  assert.equal(rules.find((rule) => rule.pad === 0)?.role, "intro");
  assert.equal(rules.find((rule) => rule.pad === 1)?.role, "verse");
  const named = magicToTrackCues(magicCues(song, beats, true, learnedPreset(rules)), (key) => key);
  assert.equal(named[0]?.slot, 0);
  assert.ok(named[0]?.name);
});

test("missing phrases yield no Magic Cues", () => {
  const beats = beatsFromBpm(120, 8000);
  assert.deepEqual(magicCues(null, beats, true, { id: "mix", pass: "play" }), []);
  assert.deepEqual(magicCues(song, [], true, { id: "mix", pass: "play" }), []);
});
