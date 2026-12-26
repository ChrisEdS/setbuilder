/**
 * rekordbox collection XML (File → Export Collection in XML).
 * Playlists, file paths and the full COLLECTION — not only key/BPM rows.
 */

import { energyFromRekordboxTags } from "@/lib/energy";
import { LocalizedError } from "@/lib/i18n/error";
import { parseKeyValue } from "@/lib/key-import";
import { rekordboxColorFromAttribute, rekordboxStarsFromAttribute } from "@/lib/rekordbox-pdb";
import type { RekordboxStickSet, StickTrack } from "@/lib/rekordbox-stick";

export type RekordboxCollectionXml = {
  library: StickTrack[];
  sets: RekordboxStickSet[];
};

function decodeEntities(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
}

function xmlAttrs(openTag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*"([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(openTag))) {
    attrs[match[1]!] = decodeEntities(match[2] ?? "");
  }
  return attrs;
}

function innerXml(xml: string, tag: string): string {
  const open = new RegExp(`<${tag}\\b[^>]*>`, "i").exec(xml);
  if (!open) return "";
  const closeTag = `</${tag}>`;
  const close = xml.toLowerCase().lastIndexOf(closeTag.toLowerCase());
  if (close < open.index) return "";
  return xml.slice(open.index + open[0].length, close);
}

/** Top-level tags of one name, including nested copies of the same tag. */
function topLevelTags(xml: string, tag: string): string[] {
  const out: string[] = [];
  const openRe = new RegExp(`<${tag}\\b([^>]*?)(/)?>`, "gi");
  let match: RegExpExecArray | null;
  while ((match = openRe.exec(xml))) {
    const start = match.index;
    if (match[2] === "/") {
      out.push(xml.slice(start, start + match[0].length));
      continue;
    }
    const finder = new RegExp(`<${tag}\\b[^>]*?(/)?>|</${tag}>`, "gi");
    finder.lastIndex = start + match[0].length;
    let depth = 1;
    let next: RegExpExecArray | null;
    while ((next = finder.exec(xml))) {
      const selfClosing = Boolean(next[1]);
      if (next[0].startsWith("</")) depth -= 1;
      else if (!selfClosing) depth += 1;
      if (depth !== 0) continue;
      out.push(xml.slice(start, next.index + next[0].length));
      openRe.lastIndex = next.index + next[0].length;
      break;
    }
  }
  return out;
}

export function decodeXmlLocation(location: string): string {
  if (!location) return "";
  try {
    const url = new URL(location);
    const path = decodeURIComponent(url.pathname || "");
    return path.replace(/^\/([A-Za-z]:\/)/, "$1");
  } catch {
    return location.replace(/^file:\/\/localhost/i, "").replace(/^file:\/\//i, "");
  }
}

function trackFromAttrs(attrs: Record<string, string>): StickTrack | null {
  const id = attrs.TrackID || attrs.TrackId || "";
  const title = attrs.Name || "";
  if (!id || !title) return null;
  const keyRaw = attrs.Tonality || attrs.Key || "";
  const bpmRaw = attrs.AverageBpm || attrs.Bpm || "";
  const bpmNum = Number(bpmRaw);
  const seconds = Number(attrs.TotalTime || 0);
  const energyLevel = energyFromRekordboxTags({
    comment: attrs.Comments,
    grouping: attrs.Grouping,
    label: attrs.Label,
    remixer: attrs.Remixer,
  });
  return {
    id,
    title,
    artist: attrs.Artist || "",
    album: attrs.Album || "",
    bpm: bpmRaw && Number.isFinite(bpmNum) ? String(Math.round(bpmNum)) : "",
    keyRaw,
    keyCamelot: parseKeyValue(keyRaw) || "",
    durationMs: Number.isFinite(seconds) ? seconds * 1000 : 0,
    comment: attrs.Comments || "",
    energyLevel,
    energySource: energyLevel != null ? "tag" : undefined,
    filePath: decodeXmlLocation(attrs.Location || ""),
    artworkPath: decodeXmlLocation(attrs.ImagePath || "") || undefined,
    rating: rekordboxStarsFromAttribute(attrs.Rating),
    color: rekordboxColorFromAttribute(attrs.Colour ?? attrs.Color),
    genre: attrs.Genre || "",
  };
}

function walkPlaylist(
  nodeXml: string,
  folder: string,
  collection: Map<string, StickTrack>,
  sets: RekordboxStickSet[],
) {
  const open = /^<NODE\b([^>]*)(\/)?>/i.exec(nodeXml);
  if (!open) return;
  const attrs = xmlAttrs(open[0]);
  const type = attrs.Type;
  const name = attrs.Name || "Playlist";
  if (type === "0") {
    const next =
      name && name.toUpperCase() !== "ROOT"
        ? folder
          ? `${folder} / ${name}`
          : name
        : folder;
    const inner = open[2] === "/" ? "" : nodeXml.slice(open[0].length, nodeXml.lastIndexOf("</"));
    for (const child of topLevelTags(inner, "NODE")) {
      walkPlaylist(child, next, collection, sets);
    }
    return;
  }
  if (type !== "1") return;
  let missing = 0;
  const tracks: StickTrack[] = [];
  const inner = open[2] === "/" ? "" : nodeXml.slice(open[0].length);
  const trackRe = /<TRACK\b([^>]*)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = trackRe.exec(inner))) {
    const key = xmlAttrs(match[0]).Key || "";
    const track = collection.get(key);
    if (!track) {
      missing += 1;
      continue;
    }
    tracks.push(track);
  }
  sets.push({
    id: `xml:${sets.length}:${name}`,
    name,
    path: folder ? `${folder} / ${name}` : name,
    kind: "playlist",
    missing,
    tracks,
  });
}

/** Full collection plus playlist tree from a rekordbox XML export. */
export function parseRekordboxCollectionXml(xml: string): RekordboxCollectionXml {
  if (/<parsererror/i.test(xml) || !/<DJ_PLAYLISTS\b/i.test(xml)) {
    throw new LocalizedError("exports.stick.invalidXml", undefined, "Ungültiges XML.");
  }
  const collectionXml = innerXml(xml, "COLLECTION");
  const library: StickTrack[] = [];
  const byId = new Map<string, StickTrack>();
  for (const block of topLevelTags(collectionXml, "TRACK")) {
    const open = /^<TRACK\b[^>]*\/?>/i.exec(block);
    if (!open) continue;
    const track = trackFromAttrs(xmlAttrs(open[0]));
    if (!track) continue;
    library.push(track);
    byId.set(track.id, track);
  }
  const sets: RekordboxStickSet[] = [];
  const playlistsXml = innerXml(xml, "PLAYLISTS");
  for (const node of topLevelTags(playlistsXml, "NODE")) {
    walkPlaylist(node, "", byId, sets);
  }
  return { library, sets };
}
