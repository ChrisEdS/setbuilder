import assert from "node:assert/strict";
import test from "node:test";
import { LocalizedError } from "./i18n/error.ts";
import { tDe, tEn } from "./i18n/core.ts";
import {
  classifyStickWriteError,
  energyScanFailure,
  energyWriteReason,
  isUselessWriteDetail,
  tagWriteStatus,
} from "./stick-write-error.ts";

test("token write details are not shown as a reason", () => {
  assert.equal(isUselessWriteDetail("write"), true);
  assert.equal(isUselessWriteDetail("NotAllowedError"), true);
  assert.equal(isUselessWriteDetail("volume"), true);
  assert.equal(isUselessWriteDetail(""), true);
  assert.equal(isUselessWriteDetail("The stick could not be read or written."), false);
});

test("a bare write error is a refused stick write, not a truncated reason", () => {
  const error = new Error("write");
  assert.equal(classifyStickWriteError(error), "refused");
  assert.equal(
    tagWriteStatus("Gilsa - Überhaupt & Außerdem Remix", error, tEn),
    'Could not write tags for “Gilsa - Überhaupt & Außerdem Remix” — the stick refused the write. Close the file in rekordbox, grant write access, and try again.',
  );
  assert.match(
    tagWriteStatus("Gilsa", error, tDe),
    /Gilsa/,
  );
  assert.doesNotMatch(tagWriteStatus("Gilsa", error, tEn), /: write$/);
  assert.doesNotMatch(tagWriteStatus("Gilsa", error, tDe), /: write$/);
});

test("NotAllowedError asks to grant write instead of calling the file locked", () => {
  const error = new Error("The request is not allowed.");
  error.name = "NotAllowedError";
  assert.equal(classifyStickWriteError(error), "permission");
  assert.match(tagWriteStatus("Night", error, tEn), /no write access/i);
  assert.match(tagWriteStatus("Night", error, tDe), /kein Schreibzugriff/);
  assert.equal(energyWriteReason(error, tEn), tEn("builder.energy.denied"));
});

test("a locked file keeps the stop-and-retry copy", () => {
  const error = new Error("EBUSY: resource busy or locked");
  error.name = "Error";
  assert.equal(classifyStickWriteError(error), "locked");
  assert.match(tagWriteStatus("Night", error, tEn), /locked/i);
});

test("energy scan failures never surface a bare write token", () => {
  assert.equal(
    energyScanFailure(new Error("write"), tEn),
    tEn("builder.energy.writeFailed"),
  );
  assert.equal(
    energyScanFailure(new LocalizedError("builder.energy.measureFailed"), tDe),
    tDe("builder.energy.measureFailed"),
  );
  assert.equal(energyScanFailure(new Error(""), tEn), tEn("builder.energy.measureFailed"));
  assert.match(energyScanFailure(new Error("ID3 tag is larger than the file"), tEn), /ID3/);
});
