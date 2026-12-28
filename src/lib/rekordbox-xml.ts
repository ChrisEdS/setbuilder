/**
 * rekordbox collection XML (File → Export Collection in XML).
 * Playlists, file paths and the full COLLECTION — not only key/BPM rows.
 */

import { energyFromRekordboxTags } from "@/lib/energy";
import { LocalizedError } from "@/lib/i18n/error";
import { parseKeyValue } from "@/lib/key-import";
import { rekordboxColorFromAttribute, rekordboxStarsFromAttribute } from "@/lib/rekordbox-pdb";
import type { RekordboxStickSet, StickTrack } from "@/lib/rekordbox-stick";
import {
  decodeXmlLocation,
  isRekordboxFileLocation,
  locationKey,
} from "@/lib/rekordbox-xml-location";

export { decodeXmlLocation, encodeXmlLocation } from "@/lib/rekordbox-xml-location";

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

export function xmlAttrs(openTag: string): Record<string, string> {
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
export function topLevelTags(xml: string, tag: string): string[] {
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

function invalidXml(): never {
  throw new LocalizedError("exports.xml.invalid", undefined, "Ungültiges rekordbox-XML.");
}

function parseEntries(raw: string | undefined, fallbackMessage: () => never): number {
  if (raw == null || raw === "") fallbackMessage();
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) fallbackMessage();
  return value;
}

function trackFromAttrs(attrs: Record<string, string>): StickTrack | null {
  const id = attrs.TrackID || attrs.TrackId || "";
  const title = attrs.Name || "";
  if (!id || !title) return null;
  const location = attrs.Location || "";
  if (!location) {
    throw new LocalizedError(
      "exports.xml.missingLocation",
      { track: title },
      `Track ${title} hat keine Datei-Location.`,
    );
  }
  if (!isRekordboxFileLocation(location)) {
    throw new LocalizedError(
      "exports.xml.badLocation",
      { location },
      `Ungültige Location-URI: ${location}`,
    );
  }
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
    filePath: decodeXmlLocation(location),
    artworkPath: attrs.ImagePath ? decodeXmlLocation(attrs.ImagePath) || undefined : undefined,
    rating: rekordboxStarsFromAttribute(attrs.Rating),
    color: rekordboxColorFromAttribute(attrs.Colour ?? attrs.Color),
    genre: attrs.Genre || "",
  };
}

type CollectionIndex = {
  byId: Map<string, StickTrack>;
  byLocation: Map<string, StickTrack[]>;
};

function resolvePlaylistTrack(
  key: string,
  keyType: string,
  playlist: string,
  index: CollectionIndex,
): StickTrack {
  if (keyType === "1") {
    const hits = index.byLocation.get(locationKey(key)) ?? [];
    if (hits.length !== 1) {
      throw new LocalizedError(
        "exports.xml.unresolvedKey",
        { playlist, key },
        `Playlist „${playlist}“: Key ${key} zeigt auf keinen Track.`,
      );
    }
    return hits[0]!;
  }
  const track = index.byId.get(key);
  if (!track) {
    throw new LocalizedError(
      "exports.xml.unresolvedKey",
      { playlist, key },
      `Playlist „${playlist}“: Key ${key} zeigt auf keinen Track.`,
    );
  }
  return track;
}

function walkPlaylist(
  nodeXml: string,
  folder: string,
  index: CollectionIndex,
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
      walkPlaylist(child, next, index, sets);
    }
    return;
  }
  if (type !== "1") return;
  const keyType = attrs.KeyType ?? "";
  if (keyType !== "0" && keyType !== "1") {
    throw new LocalizedError(
      "exports.xml.badKeyType",
      { playlist: name, keyType: keyType || "(fehlt)" },
      `Playlist „${name}“ hat KeyType ${keyType || "(fehlt)"}.`,
    );
  }
  const tracks: StickTrack[] = [];
  const inner = open[2] === "/" ? "" : nodeXml.slice(open[0].length);
  const trackRe = /<TRACK\b([^>]*)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = trackRe.exec(inner))) {
    const key = xmlAttrs(match[0]).Key || "";
    tracks.push(resolvePlaylistTrack(key, keyType, name, index));
  }
  const entries = parseEntries(attrs.Entries, () => {
    throw new LocalizedError(
      "exports.xml.playlistEntries",
      { playlist: name, entries: attrs.Entries ?? "", count: tracks.length },
      `Playlist „${name}“: Entries=${attrs.Entries ?? ""} passt nicht zu ${tracks.length} TRACK-Referenzen.`,
    );
  });
  if (entries !== tracks.length) {
    throw new LocalizedError(
      "exports.xml.playlistEntries",
      { playlist: name, entries, count: tracks.length },
      `Playlist „${name}“: Entries=${entries} passt nicht zu ${tracks.length} TRACK-Referenzen.`,
    );
  }
  sets.push({
    id: `xml:${sets.length}:${name}`,
    name,
    path: folder ? `${folder} / ${name}` : name,
    kind: "playlist",
    missing: 0,
    tracks,
  });
}

/** Full collection plus playlist tree from a rekordbox XML export. */
export function parseRekordboxCollectionXml(xml: string): RekordboxCollectionXml {
  const text = xml.replace(/^\uFEFF/, "");
  if (/<parsererror/i.test(text) || !/<DJ_PLAYLISTS\b/i.test(text)) {
    throw new LocalizedError("exports.stick.invalidXml", undefined, "Ungültiges XML.");
  }
  const collectionOpen = /<COLLECTION\b[^>]*>/i.exec(text);
  if (!collectionOpen) invalidXml();
  const collectionXml = innerXml(text, "COLLECTION");
  const library: StickTrack[] = [];
  const byId = new Map<string, StickTrack>();
  const byLocation = new Map<string, StickTrack[]>();
  const trackBlocks = topLevelTags(collectionXml, "TRACK");
  const declared = parseEntries(xmlAttrs(collectionOpen[0]).Entries, () => {
    throw new LocalizedError(
      "exports.xml.collectionEntries",
      { entries: xmlAttrs(collectionOpen[0]).Entries ?? "", count: trackBlocks.length },
      `COLLECTION Entries=${xmlAttrs(collectionOpen[0]).Entries ?? ""} passt nicht zu ${trackBlocks.length} TRACK-Knoten.`,
    );
  });
  if (declared !== trackBlocks.length) {
    throw new LocalizedError(
      "exports.xml.collectionEntries",
      { entries: declared, count: trackBlocks.length },
      `COLLECTION Entries=${declared} passt nicht zu ${trackBlocks.length} TRACK-Knoten.`,
    );
  }
  for (const block of trackBlocks) {
    const open = /^<TRACK\b[^>]*\/?>/i.exec(block);
    if (!open) invalidXml();
    const track = trackFromAttrs(xmlAttrs(open[0]));
    if (!track) invalidXml();
    if (byId.has(track.id)) {
      throw new LocalizedError(
        "exports.xml.duplicateTrackId",
        { id: track.id },
        `TrackID ${track.id} kommt in der COLLECTION mehrfach vor.`,
      );
    }
    library.push(track);
    byId.set(track.id, track);
    const key = locationKey(xmlAttrs(open[0]).Location || "");
    const list = byLocation.get(key);
    if (list) list.push(track);
    else byLocation.set(key, [track]);
  }
  const sets: RekordboxStickSet[] = [];
  const playlistsXml = innerXml(text, "PLAYLISTS");
  if (!/<PLAYLISTS\b/i.test(text)) invalidXml();
  for (const node of topLevelTags(playlistsXml, "NODE")) {
    walkPlaylist(node, "", { byId, byLocation }, sets);
  }
  return { library, sets };
}
