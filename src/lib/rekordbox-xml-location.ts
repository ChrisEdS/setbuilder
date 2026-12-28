/**
 * rekordbox Location URIs: file://localhost/ plus a percent-encoded absolute path.
 * `#` and `+` stay in the path; they are not URL fragment or space.
 */

import { LocalizedError } from "@/lib/i18n/error";

const PREFIX = "file://localhost";

function normalizeFsPath(path: string): string {
  const trimmed = path.trim().replaceAll("\\", "/");
  if (/^[A-Za-z]:\//.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/")) return trimmed;
  return `/${trimmed}`;
}

function encodePath(path: string): string {
  let out = "";
  for (const char of path) {
    if (char === "/" || char === ":") {
      out += char;
      continue;
    }
    const code = char.charCodeAt(0);
    const unreserved =
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      (code >= 0x30 && code <= 0x39) ||
      char === "-" ||
      char === "." ||
      char === "_" ||
      char === "~";
    if (unreserved) {
      out += char;
      continue;
    }
    for (const byte of new TextEncoder().encode(char)) {
      out += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }
  return out;
}

/** True when `location` is a rekordbox file URI, not an HTTP stream. */
export function isRekordboxFileLocation(location: string): boolean {
  return /^file:\/\/localhost\//i.test(location.trim());
}

/** Encode a local path as `file://localhost/…`. Empty input stays empty. */
export function encodeXmlLocation(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return "";
  const normalized = normalizeFsPath(trimmed);
  const encoded = encodePath(normalized);
  return normalized.startsWith("/") ? `${PREFIX}${encoded}` : `${PREFIX}/${encoded}`;
}

/**
 * Decode a rekordbox Location into a local path.
 * Does not use `URL`, so `#` in the file name stays in the path.
 */
export function decodeXmlLocation(location: string): string {
  if (!location) return "";
  let raw = location.trim();
  if (/^file:\/\/localhost/i.test(raw)) raw = raw.replace(/^file:\/\/localhost/i, "");
  else if (/^file:\/\//i.test(raw)) raw = raw.replace(/^file:\/\//i, "");
  try {
    raw = decodeURIComponent(raw);
  } catch {
    throw new LocalizedError(
      "exports.xml.badLocation",
      { location },
      `Ungültige Location-URI: ${location}`,
    );
  }
  raw = raw.replaceAll("\\", "/");
  return raw.replace(/^\/([A-Za-z]:\/)/, "$1");
}

/** Canonical decoded path for playlist KeyType 1 lookups. */
export function locationKey(location: string): string {
  return decodeXmlLocation(location).replace(/\/+$/, "");
}
