import assert from "node:assert/strict";
import test from "node:test";
import {
  confineLocalLibraryPath,
  defaultRekordboxShare,
  fileNameOf,
  isLocalMusicPath,
  stickContentsPath,
} from "./local-library.ts";

const grant = {
  files: ["/Users/dj/Music/Night Drive.mp3"],
  roots: ["/Users/dj/Library/Pioneer/rekordbox/share"],
};

test("XML file paths and Pioneer share are allowed; master.db is not", () => {
  assert.equal(
    confineLocalLibraryPath("/Users/dj/Music/Night Drive.mp3", grant),
    "/Users/dj/Music/Night Drive.mp3",
  );
  assert.equal(
    confineLocalLibraryPath("/Users/dj/Library/Pioneer/rekordbox/share/PIONEER/USBANLZ/a/b/ANLZ0000.DAT", grant),
    "/Users/dj/Library/Pioneer/rekordbox/share/PIONEER/USBANLZ/a/b/ANLZ0000.DAT",
  );
  assert.equal(confineLocalLibraryPath("/etc/passwd", grant), null);
  assert.equal(
    confineLocalLibraryPath("/Users/dj/Library/Pioneer/rekordbox/share/../master.db", grant),
    null,
  );
  assert.equal(
    confineLocalLibraryPath("/Users/dj/Library/Pioneer/rekordbox/share/master.db", grant),
    null,
  );
});

test("stick Contents path uses artist, album and file name", () => {
  assert.equal(
    stickContentsPath("Ada", "Floor", "Night Drive.mp3"),
    "/Contents/Ada/Floor/Night Drive.mp3",
  );
  assert.equal(fileNameOf("/Users/dj/Music/Night Drive.mp3"), "Night Drive.mp3");
});

test("default rekordbox share sits under Library/Pioneer on macOS", () => {
  assert.equal(
    defaultRekordboxShare("/Users/dj", "darwin"),
    "/Users/dj/Library/Pioneer/rekordbox/share",
  );
});

test("local music paths are absolute files outside the stick Contents folder", () => {
  assert.equal(isLocalMusicPath("/Users/dj/Music/Late Ride.mp3"), true);
  assert.equal(isLocalMusicPath("/Night Drive.mp3"), false);
  assert.equal(isLocalMusicPath("/Contents/Ada/Floor/Late Ride.mp3"), false);
  assert.equal(isLocalMusicPath("spotify:abc"), false);
});
