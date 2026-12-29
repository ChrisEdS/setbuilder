import assert from "node:assert/strict";
import test from "node:test";
import { volumePath } from "./stick-eject.ts";
import {
  artworkContentType,
  cachedPdbCounts,
  confineToVolume,
  isSafeVolumeName,
  listPioneerVolumes,
  resolveUnderVolume,
  stickArtworkCandidates,
  desktopVolumeUnmounted,
  desktopStickToOpen,
  stickVolumeFlag,
  stickVolumeName,
  volumeArtworkUrl,
  PDB_PARSE_LIMIT,
  pdbTooLargeToParse,
} from "./stick-volumes.ts";

test("volume names match the eject allow-list and skip the Mac disk", () => {
  const names = ["ChrisleBeat", "LE_BACKUP", "Stick Name", "Macintosh HD", "Macintosh HD - Data", "../etc", "a/b", "", "D:"];
  for (const name of names) {
    assert.equal(
      isSafeVolumeName(name),
      volumePath(name, "darwin") !== null,
      name,
    );
  }
});

test("a loaded desktop volume is unmounted when it is missing from the live list", () => {
  assert.equal(desktopVolumeUnmounted("LE_BACKUP", []), true);
  assert.equal(desktopVolumeUnmounted("LE_BACKUP", [{ name: "LE_BACKUP" }]), false);
  assert.equal(desktopVolumeUnmounted("LE_BACKUP", [{ name: "ChrisleBeat" }]), true);
  assert.equal(desktopVolumeUnmounted("LE_BACKUP", null), false);
  assert.equal(desktopVolumeUnmounted(null, []), false);
  assert.equal(desktopVolumeUnmounted("", []), false);
});

test("a dropped saved stick is not replaced by the other mounted volume", () => {
  assert.equal(
    desktopStickToOpen({
      volumes: [{ name: "DR-05X" }],
      saved: "LE_BACKUP",
      ejected: null,
      loaded: false,
    }),
    null,
  );
  assert.equal(
    desktopStickToOpen({
      volumes: [{ name: "DR-05X" }, { name: "LE_BACKUP" }],
      saved: "LE_BACKUP",
      ejected: null,
      loaded: false,
    }),
    "LE_BACKUP",
  );
  assert.equal(
    desktopStickToOpen({
      volumes: [{ name: "LE_BACKUP" }],
      saved: null,
      ejected: null,
      loaded: false,
    }),
    "LE_BACKUP",
  );
  assert.equal(
    desktopStickToOpen({
      volumes: [{ name: "LE_BACKUP" }],
      saved: "LE_BACKUP",
      ejected: "LE_BACKUP",
      loaded: false,
    }),
    null,
  );
  assert.equal(
    desktopStickToOpen({
      volumes: [{ name: "LE_BACKUP" }],
      saved: "LE_BACKUP",
      ejected: null,
      loaded: true,
    }),
    null,
  );
});

test("the volume chip is Reading while the PDB applies, not Connect", () => {
  assert.equal(stickVolumeFlag({ current: true, reading: true }), "current");
  assert.equal(stickVolumeFlag({ current: false, reading: true }), "reading");
  assert.equal(stickVolumeFlag({ current: false, reading: false }), "connect");
});

test("the stick name is the volume, not the export.pdb path", () => {
  const found = "ChrisleBeat/PIONEER/rekordbox/export.pdb";
  assert.equal(stickVolumeName("ChrisleBeat", found), "ChrisleBeat");
  assert.equal(stickVolumeName("PIONEER", found), "ChrisleBeat");
  assert.equal(stickVolumeName(".PIONEER", found), "ChrisleBeat");
  assert.equal(stickVolumeName(null, found), "ChrisleBeat");
  assert.equal(stickVolumeName("LE_BACKUP", null), "LE_BACKUP");
  assert.equal(stickVolumeName(null, "export.pdb"), null);
  assert.equal(stickVolumeName("rekordbox", "rekordbox/export.pdb"), null);
});

test("paths stay under the volume and reject ..", () => {
  const root = "/Volumes/ChrisleBeat";
  assert.equal(
    resolveUnderVolume(root, "PIONEER/rekordbox/export.pdb"),
    "/Volumes/ChrisleBeat/PIONEER/rekordbox/export.pdb",
  );
  assert.equal(resolveUnderVolume(root, ".PIONEER/rekordbox/export.pdb"), "/Volumes/ChrisleBeat/.PIONEER/rekordbox/export.pdb");
  assert.equal(resolveUnderVolume(root, ""), root);
  assert.equal(resolveUnderVolume(root, "../LE_BACKUP/export.pdb"), null);
  assert.equal(resolveUnderVolume(root, "PIONEER/../../etc/passwd"), null);
  assert.equal(resolveUnderVolume(root, "/etc/passwd"), null);
  assert.equal(resolveUnderVolume(root, "PIONEER/./export.pdb"), null);
  assert.equal(resolveUnderVolume(root, "PIONEER\\rekordbox\\export.pdb"), "/Volumes/ChrisleBeat/PIONEER/rekordbox/export.pdb");
  assert.equal(resolveUnderVolume(root, "bad\0name"), null);
});

test("a symlink that leaves the volume is not a stick path", () => {
  const root = "/Volumes/ChrisleBeat";
  const calls: string[] = [];
  const realpath = (absolute: string) => {
    calls.push(absolute);
    if (absolute === root) return root;
    if (absolute === `${root}/leak`) return "/etc/passwd";
    if (absolute.startsWith(`${root}/`)) return absolute;
    return null;
  };
  assert.equal(confineToVolume(root, "../LE_BACKUP/export.pdb", realpath), null);
  assert.deepEqual(calls, []);
  assert.equal(confineToVolume(root, "leak", realpath), null);
  assert.equal(
    confineToVolume(root, "PIONEER/rekordbox/export.pdb", realpath),
    "/Volumes/ChrisleBeat/PIONEER/rekordbox/export.pdb",
  );
  assert.equal(
    confineToVolume(root, "PIONEER/new.pdb", (absolute) =>
      absolute.endsWith("new.pdb") ? null : absolute,
    ),
    "/Volumes/ChrisleBeat/PIONEER/new.pdb",
  );
});

test("listing keeps both Pioneer sticks and skips Macintosh HD", () => {
  const seen: string[] = [];
  const listed = listPioneerVolumes({
    names: ["Macintosh HD", "LE_BACKUP", "ChrisleBeat", "../etc", "Empty"],
    volumePath,
    exists(file) {
      seen.push(file);
      return file.startsWith("/Volumes/ChrisleBeat") || file.startsWith("/Volumes/LE_BACKUP");
    },
    stat(file) {
      if (!file.endsWith("export.pdb")) return null;
      return {
        size: file.includes("LE_BACKUP") ? 5_500_000 : 15_600_000,
        mtimeMs: 1_700_000_000_000,
      };
    },
    freeBytes(dir) {
      return dir.endsWith("LE_BACKUP") ? 41 * 1024 ** 3 : 44 * 1024 ** 3;
    },
  });
  assert.deepEqual(
    listed.map((volume) => volume.name),
    ["ChrisleBeat", "LE_BACKUP"],
  );
  assert.equal(listed[0]?.pdbBytes, 15_600_000);
  assert.equal(listed[1]?.pdbBytes, 5_500_000);
  assert.equal(listed[0]?.freeBytes, 44 * 1024 ** 3);
  assert.equal(listed[0]?.pdbRelative, "PIONEER/rekordbox/export.pdb");
  assert.equal(seen.some((file) => file.includes("..") || file.includes("Macintosh")), false);
});

test("playlist counts are not parsed again when mtime and size match", () => {
  const cache = new Map();
  let reads = 0;
  const load = () => {
    reads += 1;
    return { tracks: 10, playlists: 2 };
  };
  assert.deepEqual(cachedPdbCounts(cache, "ChrisleBeat", 100, 5, load), { tracks: 10, playlists: 2 });
  assert.deepEqual(cachedPdbCounts(cache, "ChrisleBeat", 100, 5, load), { tracks: 10, playlists: 2 });
  assert.equal(reads, 1);
  assert.deepEqual(cachedPdbCounts(cache, "ChrisleBeat", 101, 5, load), { tracks: 10, playlists: 2 });
  assert.equal(reads, 2);
});

test("artwork URLs drop the device slash and try the larger sibling first", () => {
  assert.deepEqual(stickArtworkCandidates("/PIONEER/Artwork/00227/a4531.jpg"), [
    "PIONEER/Artwork/00227/a4531_m.jpg",
    "PIONEER/Artwork/00227/a4531.jpg",
  ]);
  assert.deepEqual(stickArtworkCandidates("PIONEER/Artwork/00227/a4531_m.jpg"), [
    "PIONEER/Artwork/00227/a4531_m.jpg",
  ]);
  assert.deepEqual(stickArtworkCandidates("/Contents/Song.mp3"), []);
  assert.deepEqual(stickArtworkCandidates("/PIONEER/../Artwork/a.jpg"), []);
  assert.equal(artworkContentType("PIONEER/Artwork/00227/a4531_m.jpg"), "image/jpeg");
  assert.equal(
    volumeArtworkUrl("LE_BACKUP", "/PIONEER/Artwork/00227/a4531.jpg"),
    "/api/desktop/artwork?name=LE_BACKUP&path=PIONEER%2FArtwork%2F00227%2Fa4531.jpg",
  );
  assert.equal(volumeArtworkUrl("../etc", "/PIONEER/Artwork/a.jpg"), null);
  assert.equal(volumeArtworkUrl("LE_BACKUP", "/Contents/Song.mp3"), null);
});

test("export.pdb over 32 MiB is too large for the desktop parse", () => {
  assert.equal(pdbTooLargeToParse(PDB_PARSE_LIMIT), false);
  assert.equal(pdbTooLargeToParse(PDB_PARSE_LIMIT + 1), true);
});
