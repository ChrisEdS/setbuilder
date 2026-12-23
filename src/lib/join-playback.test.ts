import assert from "node:assert/strict";
import test from "node:test";
import { startJoinPlayback } from "./join-playback.ts";

function deck() {
  return {
    ended: false,
    paused: true,
    async play() { this.paused = false; },
    pause() { this.paused = true; },
  };
}

const prepare = () => {};
const current = () => true;

for (const failing of ["incoming", "outgoing"]) {
  test(`a rejected ${failing} start also stops the other deck`, async () => {
    const out = deck();
    const inn = deck();
    const bad = failing === "incoming" ? inn : out;
    bad.play = async () => { throw new Error("decode failed"); };
    const started = startJoinPlayback(out, inn, undefined, prepare, current);
    assert.equal((bad === inn ? out : inn).paused, false);
    assert.equal(await started, false);
    assert.ok(out.paused && inn.paused);
  });
}

test("cancelling during context resume never seeks or starts either deck", async () => {
  const out = deck();
  const inn = deck();
  let active = true;
  let prepared = false;
  const started = startJoinPlayback(out, inn, {
    state: "suspended", resume: async () => {},
  }, () => { prepared = true; }, () => active);
  active = false;
  assert.equal(await started, false);
  assert.equal(prepared, false);
  assert.ok(out.paused && inn.paused);
});

test("a failed context resume is a failed start", async () => {
  const out = deck();
  const inn = deck();
  assert.equal(await startJoinPlayback(out, inn, {
    state: "suspended", resume: async () => { throw new Error("closed"); },
  }, prepare, current), false);
  assert.ok(out.paused && inn.paused);
});

test("a late play rejection cannot stop a successful retry", async () => {
  const out = deck();
  const inn = deck();
  const first = Promise.withResolvers<void>();
  let active = true;
  const play = inn.play;
  inn.play = () => first.promise;
  const stale = startJoinPlayback(out, inn, undefined, prepare, () => active);
  active = false;
  out.pause();
  inn.pause();
  inn.play = play;
  assert.equal(await startJoinPlayback(out, inn, undefined, prepare, current), true);
  first.reject(new Error("interrupted"));
  assert.equal(await stale, false);
  assert.ok(!out.paused && !inn.paused);
});

test("resuming the tail plays only the incoming deck", async () => {
  const out = deck();
  const inn = deck();
  out.ended = true;
  assert.equal(await startJoinPlayback(out, inn, undefined, prepare, current), true);
  assert.ok(out.paused && !inn.paused);
});
