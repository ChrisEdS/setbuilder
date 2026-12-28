import { parseBpm } from "./harmonic";
import { tDe, type Translate } from "./i18n/core";
import { LocalizedError } from "./i18n/error";
import { isGeneratedNote } from "./i18n/stored";
import { encodeXmlLocation } from "./rekordbox-xml-location";
import type { SetDraft, SetTrack } from "./set";
import { stickAlternativesPlaylistName } from "./stick-names";

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

function escapeXml(value: string): string {
  if (CONTROL.test(value)) {
    throw new LocalizedError(
      "exports.xml.controlChar",
      { track: value },
      "Ein Feld enthält ein ungültiges Steuerzeichen.",
    );
  }
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function trackFilePath(track: {
  filePath?: string;
  source?: SetTrack["source"];
  note?: string;
  uri?: string;
}): string {
  if (track.filePath?.trim()) return track.filePath.trim();
  // Early stick imports kept the file path in the note.
  if (
    track.source === "rekordbox" &&
    track.note?.includes("/") &&
    !isGeneratedNote(track.note)
  ) {
    return track.note.trim();
  }
  if (track.uri?.startsWith("/")) return track.uri.trim();
  return "";
}

function locationFor(track: SetTrack): string {
  const path = trackFilePath(track);
  if (!path || /^https?:\/\//i.test(path)) return "";
  return encodeXmlLocation(path);
}

function performance(tracks: SetTrack[]): SetTrack[] {
  return tracks.filter((track) => track.role !== "safety");
}

function xmlTrack(track: SetTrack, id: number): string {
  const seconds = track.durationMs ? Math.round(track.durationMs / 1000) : 0;
  // "122,5" from a German keyboard must not become AverageBpm="NaN".
  const bpmValue = parseBpm(track.bpm);
  const bpm = bpmValue == null ? "" : bpmValue.toFixed(2);
  const location = locationFor(track);
  if (!location) {
    throw new LocalizedError(
      "exports.xml.missingLocation",
      { track: track.name },
      `Track ${track.name} hat keine Datei-Location.`,
    );
  }
  // Set notes are booth-only and must never overwrite rekordbox/MP3 Comments.
  const attrs = [
    `TrackID="${id}"`,
    `Name="${escapeXml(track.name)}"`,
    `Artist="${escapeXml(track.artists.join(", "))}"`,
    `Album="${escapeXml(track.album || "")}"`,
    `TotalTime="${seconds}"`,
    bpm ? `AverageBpm="${bpm}"` : "",
    track.keyCamelot ? `Tonality="${escapeXml(track.keyCamelot)}"` : "",
    `Location="${escapeXml(location)}"`,
  ].filter(Boolean);
  return `<TRACK ${attrs.join(" ")} />`;
}

/** rekordbox collection XML: performance order, plus Alternativen as a second playlist. */
export function buildRekordboxXml(draft: SetDraft, t: Translate = tDe): string {
  const main = performance(draft.tracks);
  const safety = draft.tracks.filter((track) => track.role === "safety");
  const ordered = [...main, ...safety];
  if (!ordered.length) {
    throw new LocalizedError(
      "exports.xml.emptySet",
      undefined,
      "Das Set ist leer. Titel ins Set legen und XML für rekordbox erneut wählen.",
    );
  }
  const collection = ordered
    .map((track, index) => xmlTrack(track, index + 1))
    .join("\n");
  const mainKeys = main.map((_, index) => `<TRACK Key="${index + 1}" />`).join("");
  const safetyKeys = safety
    .map((_, index) => `<TRACK Key="${main.length + index + 1}" />`)
    .join("");
  const folders = [
    `<NODE Name="${escapeXml(draft.title || "SETBUILDER")}" Type="1" KeyType="0" Entries="${main.length}">${mainKeys}</NODE>`,
  ];
  if (safety.length) {
    folders.push(
      `<NODE Name="${escapeXml(t("exports.booth.alternativesPlaylist", { title: draft.title || "SETBUILDER" }))}" Type="1" KeyType="0" Entries="${safety.length}">${safetyKeys}</NODE>`,
    );
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<DJ_PLAYLISTS Version="1.0.0">
  <PRODUCT Name="SETBUILDER" Version="0.1.0" Company="SETBUILDER"/>
  <COLLECTION Entries="${ordered.length}">
${collection}
  </COLLECTION>
  <PLAYLISTS>
    <NODE Type="0" Name="ROOT" Count="${folders.length}">
      ${folders.join("\n      ")}
    </NODE>
  </PLAYLISTS>
</DJ_PLAYLISTS>
`;
}

function m3uBody(tracks: SetTrack[]): string[] {
  const lines: string[] = [];
  for (const track of tracks) {
    const seconds = track.durationMs ? Math.max(0, Math.round(track.durationMs / 1000)) : -1;
    const artist = track.artists.filter((name) => name && name !== "Unknown").join(", ");
    const label = artist ? `${artist} - ${track.name}` : track.name;
    lines.push(`#EXTINF:${seconds},${label}`);
    lines.push(locationFor(track) || `# ${track.name}`);
  }
  return lines;
}

export function buildM3u(draft: SetDraft, t: Translate = tDe): string {
  const alternatives = draft.tracks.filter((track) => track.role === "safety");
  const lines = ["#EXTM3U"];
  if (alternatives.length) {
    lines.push(
      `# ${t("exports.pdf.alternativesWhere", {
        name: stickAlternativesPlaylistName(draft.title, t("exports.pdf.alternatives")),
      })}`,
    );
  }
  lines.push(...m3uBody(performance(draft.tracks)));
  return `${lines.join("\n")}\n`;
}

export function buildM3uAlternatives(draft: SetDraft, t: Translate = tDe): string {
  const alternatives = draft.tracks.filter((track) => track.role === "safety");
  return `#EXTM3U\n# ${t("exports.pdf.alternatives")}\n${m3uBody(alternatives).join("\n")}\n`;
}

export function boothFileName(title: string, extension: "m3u" | "xml" | "txt"): string {
  const slug = (title || "setbuilder-set")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "setbuilder-set"}.${extension}`;
}

export function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
