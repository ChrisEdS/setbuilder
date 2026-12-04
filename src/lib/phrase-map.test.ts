import assert from "node:assert/strict";
import test from "node:test";
import { beatsFromBpm, type AnlzPhrase, type PhraseName } from "./anlz-cues.ts";
import {
  bandAt,
  barsRemaining,
  collapsePhraseBands,
  countBars,
  offsetTimeMs,
  phraseBoxStyle,
  phraseDisplayRole,
  phraseProgress,
} from "./phrase-map.ts";

function phrase(name: PhraseName, timeMs: number, endMs: number): AnlzPhrase {
  return { beat: 1, endBeat: 2, timeMs, endMs, name };
}

test("consecutive verses collapse into one groove band with the combined bars", () => {
  const beats = beatsFromBpm(120, 32_000);
  const bands = collapsePhraseBands(
    [phrase("intro", 0, 8000), phrase("verse1", 8000, 16_000), phrase("verse2", 16_000, 24_000), phrase("chorus", 24_000, 32_000)],
    beats,
  );
  assert.equal(bands.length, 3);
  assert.equal(bands[0]?.role, "intro");
  assert.equal(bands[1]?.role, "verse");
  assert.equal(bands[1]?.bars, 8);
  assert.equal(bands[2]?.role, "chorus");
  assert.equal(bandAt(bands, 20_000)?.role, "verse");
});

test("bar counts and remaining bars follow the 120 BPM grid", () => {
  const beats = beatsFromBpm(120, 16_000);
  assert.equal(countBars(0, 8000, beats), 4);
  assert.equal(barsRemaining(8000, 0, beats), 4);
  assert.equal(barsRemaining(8000, 6000, beats), 1);
  assert.equal(offsetTimeMs(8000, -2, beats), 4000);
  assert.equal(phraseProgress(4000, 0, 8000), 0.5);
});

test("overview boxes stay inside the file and skip empty spans", () => {
  assert.deepEqual(phraseBoxStyle(0, 4000, 8000), { left: "0%", width: "50%" });
  assert.equal(phraseBoxStyle(4000, 4000, 8000), null);
  assert.equal(phraseBoxStyle(0, 4000, 0), null);
});

test("phrase roles map rekordbox names onto djay-style sections", () => {
  assert.equal(phraseDisplayRole("intro2"), "intro");
  assert.equal(phraseDisplayRole("verse4"), "verse");
  assert.equal(phraseDisplayRole("up3"), "up");
  assert.equal(phraseDisplayRole("chorus1"), "chorus");
  assert.equal(phraseDisplayRole("down"), "down");
  assert.equal(phraseDisplayRole("bridge"), "bridge");
});
