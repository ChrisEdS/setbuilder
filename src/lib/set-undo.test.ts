import assert from "node:assert/strict";
import test from "node:test";
import { stackedSetUndoBanners, undoBannersAfterReload } from "./set-undo.ts";

test("undo banners stack in replace, automation, sort, trim order", () => {
  assert.deepEqual(
    stackedSetUndoBanners({
      replace: true,
      automation: true,
      sort: true,
      trim: true,
    }),
    ["replace", "automation", "sort", "trim"],
  );
});

test("a single live undo shows only that banner", () => {
  assert.deepEqual(
    stackedSetUndoBanners({
      replace: false,
      automation: false,
      sort: true,
      trim: false,
    }),
    ["sort"],
  );
  assert.deepEqual(
    stackedSetUndoBanners({
      replace: true,
      automation: false,
      sort: false,
      trim: false,
    }),
    ["replace"],
  );
});

test("fit undo stays hidden when neither trim nor fill rows are live", () => {
  assert.deepEqual(
    stackedSetUndoBanners({
      replace: false,
      automation: true,
      sort: false,
      trim: false,
    }),
    ["automation"],
  );
});

test("reload drops every undo banner", () => {
  assert.deepEqual(undoBannersAfterReload(), []);
});
