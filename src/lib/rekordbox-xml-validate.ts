/**
 * Pre-flight and self-check for rekordbox collection XML.
 * A broken set never becomes a download or a sidecar file.
 */

import { buildRekordboxXml, trackFilePath } from "@/lib/export-booth";
import { LocalizedError } from "@/lib/i18n/error";
import { tDe, type Translate } from "@/lib/i18n/core";
import { parseRekordboxCollectionXml } from "@/lib/rekordbox-xml";
import {
  decodeXmlLocation,
  encodeXmlLocation,
  isRekordboxFileLocation,
} from "@/lib/rekordbox-xml-location";
import type { SetDraft, SetTrack } from "@/lib/set";

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

function exportedTracks(draft: SetDraft): SetTrack[] {
  const main = draft.tracks.filter((track) => track.role !== "safety");
  const safety = draft.tracks.filter((track) => track.role === "safety");
  return [...main, ...safety];
}

function rejectControl(track: SetTrack): void {
  const fields = [track.name, track.artists.join(", "), track.album || "", trackFilePath(track)];
  if (fields.some((value) => CONTROL.test(value))) {
    throw new LocalizedError(
      "exports.xml.controlChar",
      { track: track.name || track.id },
      `Track ${track.name || track.id} enthält ein ungültiges Steuerzeichen.`,
    );
  }
}

function expectedPath(track: SetTrack): string {
  return decodeXmlLocation(encodeXmlLocation(trackFilePath(track)));
}

/** Refuse a set that cannot become valid rekordbox XML. */
export function assertExportable(draft: SetDraft): void {
  const tracks = exportedTracks(draft);
  if (!tracks.length) {
    throw new LocalizedError(
      "exports.xml.emptySet",
      undefined,
      "Das Set ist leer. Titel ins Set legen und XML für rekordbox erneut wählen.",
    );
  }
  for (const track of tracks) {
    rejectControl(track);
    const path = trackFilePath(track);
    if (!path) {
      if (track.externalUrl?.startsWith("http")) {
        throw new LocalizedError(
          "exports.xml.httpLocation",
          { track: track.name },
          `Track ${track.name} hat eine Stream-URL statt eines Dateipfads.`,
        );
      }
      throw new LocalizedError(
        "exports.xml.missingLocation",
        { track: track.name },
        `Track ${track.name} hat keine Datei-Location.`,
      );
    }
    if (/^https?:\/\//i.test(path)) {
      throw new LocalizedError(
        "exports.xml.httpLocation",
        { track: track.name },
        `Track ${track.name} hat eine Stream-URL statt eines Dateipfads.`,
      );
    }
    const location = encodeXmlLocation(path);
    if (!isRekordboxFileLocation(location)) {
      throw new LocalizedError(
        "exports.xml.badLocation",
        { location: path },
        `Ungültige Location-URI: ${path}`,
      );
    }
  }
}

/** Parse `xml` and refuse counter, Location, and playlist-ref errors. */
export function validateRekordboxXml(xml: string): void {
  parseRekordboxCollectionXml(xml);
}

function sameOrder(draft: SetDraft, xml: string): void {
  const parsed = parseRekordboxCollectionXml(xml);
  const main = draft.tracks.filter((track) => track.role !== "safety");
  const safety = draft.tracks.filter((track) => track.role === "safety");
  const expected = [...main, ...safety];
  if (parsed.library.length !== expected.length) {
    throw new LocalizedError(
      "exports.xml.selfCheck",
      undefined,
      "Die geschriebene XML stimmt nicht mit dem Set überein.",
    );
  }
  for (let i = 0; i < expected.length; i++) {
    const track = expected[i]!;
    const row = parsed.library[i]!;
    if (row.title !== track.name || row.filePath !== expectedPath(track)) {
      throw new LocalizedError(
        "exports.xml.selfCheck",
        undefined,
        "Die geschriebene XML stimmt nicht mit dem Set überein.",
      );
    }
  }
  const mainIds = main.map((_, index) => String(index + 1)).join();
  if (!parsed.sets[0] || parsed.sets[0].tracks.map((track) => track.id).join() !== mainIds) {
    throw new LocalizedError(
      "exports.xml.selfCheck",
      undefined,
      "Die geschriebene XML stimmt nicht mit dem Set überein.",
    );
  }
}

/** Build XML only after pre-flight, then parse it back against the set. */
export function buildRekordboxXmlChecked(draft: SetDraft, t: Translate = tDe): string {
  assertExportable(draft);
  const xml = buildRekordboxXml(draft, t);
  validateRekordboxXml(xml);
  sameOrder(draft, xml);
  return xml;
}
