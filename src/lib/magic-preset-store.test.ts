import assert from "node:assert/strict";
import test from "node:test";
import {
  getLearnedMagicCount,
  getLearnedMagicRules,
  setLearnedMagicRules,
  subscribeLearnedMagic,
} from "./magic-preset-store.ts";

test("learned Magic rules notify subscribers and clear", () => {
  const rules = [{ pad: 0, kind: "section" as const, role: "intro" as const, occurrence: 1, offsetBars: 0 }];
  let ticks = 0;
  const stop = subscribeLearnedMagic(() => {
    ticks += 1;
  });
  setLearnedMagicRules(rules, 3);
  assert.equal(getLearnedMagicCount(), 3);
  assert.equal(getLearnedMagicRules()?.[0]?.pad, 0);
  setLearnedMagicRules(null);
  assert.equal(getLearnedMagicRules(), null);
  assert.equal(getLearnedMagicCount(), 0);
  assert.equal(ticks, 2);
  stop();
});
