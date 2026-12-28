import assert from "node:assert/strict";
import test from "node:test";
import { tDe, tEn } from "./i18n/core.ts";
import { authNoteText } from "../components/set-builder-helpers.ts";

test("OAuth success copy names Spotify or Tidal", () => {
  assert.match(authNoteText({ status: "ok", code: "", provider: "spotify" }, tDe), /Spotify/);
  assert.match(authNoteText({ status: "ok", code: "", provider: "tidal" }, tDe), /Tidal/);
  assert.match(authNoteText({ status: "ok", code: "", provider: "spotify" }, tEn), /Spotify/);
  assert.match(authNoteText({ status: "ok", code: "", provider: "tidal" }, tEn), /Tidal/);
});

test("OAuth abort and deny stay as errors, not connected", () => {
  assert.match(
    authNoteText({ status: "error", code: "invalid_state" }, tEn),
    /didn.t come back|Reconnect/i,
  );
  assert.match(authNoteText({ status: "error", code: "access_denied" }, tEn), /Spotify/);
  assert.match(authNoteText({ status: "error", code: "tidal_access_denied" }, tEn), /Tidal/);
});
