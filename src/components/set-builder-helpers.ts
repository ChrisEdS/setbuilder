import type { LibraryRow } from "@/components/LibraryPanel";
import type { PoolOffer } from "@/components/SetTakeaway";
import type { Translate } from "@/lib/i18n";
import type { RekordboxStickSet } from "@/lib/rekordbox-stick";
import {
  LIST_DENSITY_KEY,
  LIST_DENSITY_KEY_LEGACY,
  readLocal,
} from "@/lib/storage-keys";
import { MAX_DURATION, MIN_DURATION, type SetTrack } from "@/lib/set";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

export type ListDensity = "comfortable" | "compact";

export type SearchTrack = {
  id: string;
  name: string;
  uri: string;
  durationMs: number;
  artists: string[];
  album: string;
  imageUrl: string | null;
  externalUrl: string;
  source?: "spotify" | "tidal" | "soundcloud" | "beatport" | "manual";
};

/** Brief duration in minutes: a short warm-up up to an all-nighter. */
export { MIN_DURATION, MAX_DURATION };

export type NoticeScope =
  | "connect"
  | "settings"
  | "library"
  | "crate"
  | "playlist"
  | "beatport"
  | "export";

export type AuthNote = {
  status: "ok" | "error";
  code: string;
  provider?: "spotify" | "tidal";
};

// Only the raw result of the OAuth return is cached; the text is made at render time in the current language.
let authNoteCache: AuthNote | null | undefined;

export function storedListDensity(): ListDensity {
  return readLocal(LIST_DENSITY_KEY, LIST_DENSITY_KEY_LEGACY) === "compact"
    ? "compact"
    : "comfortable";
}

export function subscribeListDensity(onChange: () => void) {
  window.addEventListener("setbuilder-list-density", onChange);
  return () => window.removeEventListener("setbuilder-list-density", onChange);
}

/** Title, artist, key, and BPM. Same idea as the key-path card filter. */
export function setlistMatch(track: SetTrack, needle: string): boolean {
  const bpm = (track.bpm ?? "").trim();
  return [track.name, track.artists.join(" "), track.keyCamelot, bpm, bpm ? `${bpm} bpm` : ""]
    .join(" ")
    .toLocaleLowerCase()
    .includes(needle);
}

export function readAuthNote(): AuthNote | null {
  if (authNoteCache !== undefined) return authNoteCache;
  const params = new URLSearchParams(window.location.search);
  const auth = params.get("auth");
  const provider = params.get("provider") === "tidal" ? "tidal" : "spotify";
  if (auth === "ok") {
    authNoteCache = { status: "ok", code: "", provider };
  } else if (auth === "error") {
    authNoteCache = {
      status: "error",
      code: params.get("message") || "",
      provider,
    };
  } else {
    authNoteCache = null;
  }
  return authNoteCache;
}

export function authFailureText(code: string, t: Translate): string {
  if (!code) return t("builder.auth.spotifyFailed", { message: t("common.unknown") });
  if (code === "invalid_state") return t("builder.auth.invalidState");
  if (code === "tidal_state") return t("builder.auth.tidalState");
  if (code.startsWith("tidal_")) {
    return t("builder.auth.tidalFailed", { error: code.slice("tidal_".length) });
  }
  return t("builder.auth.spotifyFailed", { message: code });
}

export function authNoteText(note: AuthNote, t: Translate): string {
  if (note.status === "ok") {
    return t(note.provider === "tidal" ? "builder.auth.tidalOk" : "builder.auth.ok");
  }
  return authFailureText(note.code, t);
}

/** Skip status paints that would redraw the whole page on every file. */
export function shouldPaint(stamp: { at: number }, final: boolean): boolean {
  const now = Date.now();
  if (!final && now - stamp.at < 400) return false;
  stamp.at = now;
  return true;
}

export function historyLibraryRows(sets: RekordboxStickSet[]): LibraryRow[] {
  const rows: LibraryRow[] = [];
  for (const set of sets) {
    if (set.kind !== "history") continue;
    for (const track of set.tracks) {
      rows.push({
        artist: track.artist,
        title: track.title,
        key: track.keyCamelot || track.keyRaw,
        bpm: track.bpm,
        energy: track.energyLevel,
        rating: track.rating,
        color: track.color,
        genre: track.genre,
        comment: track.comment,
        stick: track,
      });
    }
  }
  return rows;
}

export function poolOffer(count: number, performanceCount: number): PoolOffer {
  if (count < 2) return { ready: false, reason: "missing" };
  if (count <= performanceCount) return { ready: false, reason: "small" };
  return { ready: true, count };
}

export function moveTab<T extends string>(
  event: ReactKeyboardEvent<HTMLElement>,
  ids: readonly T[],
  current: T,
  select: (id: T) => void,
) {
  const key = event.key;
  if (key !== "ArrowRight" && key !== "ArrowLeft" && key !== "Home" && key !== "End") {
    return;
  }
  event.preventDefault();
  const index = Math.max(0, ids.indexOf(current));
  const nextIndex =
    key === "Home"
      ? 0
      : key === "End"
        ? ids.length - 1
        : key === "ArrowRight"
          ? (index + 1) % ids.length
          : (index - 1 + ids.length) % ids.length;
  select(ids[nextIndex]);
  const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  buttons[nextIndex]?.focus();
}
