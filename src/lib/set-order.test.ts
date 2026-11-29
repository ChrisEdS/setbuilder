import assert from "node:assert/strict";
import test from "node:test";
import { insertAtPerformanceSlot, reorderAmongVisible } from "./set-order.ts";

const row = (id: string, role: "groove" | "safety" = "groove") => ({ id, role });

test("reorderAmongVisible swaps shown neighbours and leaves hidden tracks in place", () => {
  const tracks = ["a", "b", "c", "d"].map((id) => ({ id }));
  // Filter hides b. Down on A must swap with C, not leapfrog over B.
  const downA = reorderAmongVisible(tracks, ["a", "c", "d"], "a", "c");
  assert.deepEqual(
    downA.map((item) => item.id),
    ["c", "b", "a", "d"],
  );

  const dragAOntoD = reorderAmongVisible(tracks, ["a", "c", "d"], "a", "d");
  assert.deepEqual(
    dragAOntoD.map((item) => item.id),
    ["c", "b", "d", "a"],
  );
});

test("reorderAmongVisible without a filter is a normal splice among those ids", () => {
  const tracks = ["a", "b", "c"].map((id) => ({ id }));
  const next = reorderAmongVisible(tracks, ["a", "b", "c"], "a", "c");
  assert.deepEqual(
    next.map((item) => item.id),
    ["b", "c", "a"],
  );
});

test("insertAtPerformanceSlot puts a performance track at the 1-based slot", () => {
  const tracks = [row("a"), row("b"), row("c")];
  const at3 = insertAtPerformanceSlot(tracks, [row("x")], 3);
  assert.deepEqual(
    at3.map((item) => item.id),
    ["a", "b", "x", "c"],
  );
  const atStart = insertAtPerformanceSlot(tracks, [row("x")], 1);
  assert.deepEqual(
    atStart.map((item) => item.id),
    ["x", "a", "b", "c"],
  );
});

test("insertAtPerformanceSlot does not give an Alternative a performance slot", () => {
  const tracks = [row("a"), row("b"), row("c"), row("alt", "safety")];
  const next = insertAtPerformanceSlot(tracks, [row("new", "safety")], 3);
  assert.deepEqual(
    next.map((item) => item.id),
    ["a", "b", "c", "alt", "new"],
  );
  assert.equal(
    next.filter((item) => item.role !== "safety").findIndex((item) => item.id === "new"),
    -1,
  );
});
