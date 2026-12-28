import assert from "node:assert/strict";
import test from "node:test";
import { resetStickWriteLockForTests, withStickWriteLock } from "./stick-write-lock.ts";

test("withStickWriteLock runs one mutation at a time", async () => {
  resetStickWriteLockForTests();
  const order: number[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = withStickWriteLock(async () => {
    order.push(1);
    await gate;
    order.push(2);
  });
  const second = withStickWriteLock(async () => {
    order.push(3);
  });
  await Promise.resolve();
  assert.deepEqual(order, [1]);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, [1, 2, 3]);
});

test("withStickWriteLock queues a second write that starts while the first is waiting", async () => {
  resetStickWriteLockForTests();
  const order: number[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = withStickWriteLock(async () => {
    order.push(1);
    await gate;
    order.push(2);
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(order, [1]);
  const second = withStickWriteLock(async () => {
    order.push(3);
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(order, [1]);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, [1, 2, 3]);
});
