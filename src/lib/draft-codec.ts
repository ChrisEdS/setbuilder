import { isGeneratedNote } from "@/lib/i18n";
import {
  applySetAnchors,
  normalizeExcludedIds,
  normalizeKeptIds,
  normalizeUnsortedIds,
  pruneDeadAnchors,
  withoutEndPins,
  withoutKeepPins,
} from "@/lib/set-anchors";
import { hasKnownEnergy, isMetadataComment, parseEnergyLevel, settledEnergy } from "@/lib/energy";
import { sanitizeDraftImages } from "@/lib/media";
import {
  blendMsOf,
  clampSlotMinutes,
  DEFAULT_SET,
  explicitOverlapMs,
  normalizeCues,
  normalizeMemoryCues,
  type SetDraft,
  type SetPhaseId,
  type SetSlotKind,
  type SetTrack,
  type SourcePoolTrack,
  type TrackRole,
  type TrackSource,
  type TransitionVerb,
} from "@/lib/set";

export const DRAFT_SCHEMA_VERSION = 1;

const phases = new Set<SetPhaseId>(["open", "lift", "rise", "peak", "release"]);
const roles = new Set<TrackRole>(["anchor", "bridge", "groove", "safety"]);
const transitions = new Set<TransitionVerb>([
  "cut",
  "short-blend",
  "long-blend",
  "eq-swap",
  "echo-out",
  "delay-throw",
  "filter-out",
  "loop-filter",
  "break-to-drop",
  "double-drop",
  "stem-vocal",
  "backspin",
  "power-reset",
  "unset",
]);
const slots = new Set<SetSlotKind>(["warmup", "support", "peaktime", "closing"]);

/** Shipped brief samples (DE/EN) before examples moved to input placeholders. */
const LEGACY_BRIEF_SAMPLES = {
  title: new Set(["Nachtlinie 01", "Nightline 01"]),
  vibe: new Set(["Tech House → Melodic Peak", "Tech house → melodic peak"]),
  venue: new Set(["Club, mid-size, guter PA", "Club, mid-size, good PA"]),
  audience: new Set([
    "Locals, dancefloor schon warm",
    "Locals, floor already warm",
  ]),
  gear: new Set(["CDJs / USB"]),
  slot: new Set(["Peak Time · 60 Min", "Peak time · 60 min"]),
} as const;

function clearLegacyBriefSample(
  field: keyof typeof LEGACY_BRIEF_SAMPLES,
  value: string,
): string {
  const trimmed = value.trim();
  if (!trimmed || !LEGACY_BRIEF_SAMPLES[field].has(trimmed)) return value;
  return "";
}

function clearLegacyDefaultSlotKind(
  raw: Record<string, unknown>,
  slot: string,
  slotKind: SetSlotKind | undefined,
): SetSlotKind | undefined {
  if (slotKind !== "peaktime") return slotKind;
  if (LEGACY_BRIEF_SAMPLES.slot.has(slot.trim())) return undefined;
  const fields = ["vibe", "venue", "audience", "gear"] as const;
  const pristineSample = fields.every((field) => {
    const stored = text(raw[field]).trim();
    return stored && LEGACY_BRIEF_SAMPLES[field].has(stored);
  });
  return pristineSample ? undefined : slotKind;
}

const sources = new Set<TrackSource>([
  "spotify",
  "tidal",
  "soundcloud",
  "beatport",
  "rekordbox",
  "manual",
]);

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : [];
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Keeps a non-empty purpose line per known phase. Anything else is dropped. */
function storedId(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function storedPins(
  value: unknown,
  openerId: string | null,
  closerId: string | null,
): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return withoutEndPins(
    value.filter((item): item is string => typeof item === "string"),
    openerId,
    closerId,
  );
}

function storedKept(
  value: unknown,
  drop: Set<string>,
): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return normalizeKeptIds(
    value
      .filter((item): item is string => typeof item === "string")
      .filter((item) => !drop.has(item.trim())),
  );
}

function storedExcluded(
  value: unknown,
  draft: Pick<SetDraft, "openerId" | "closerId" | "pinnedIds" | "keptIds">,
): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return withoutKeepPins(
    normalizeExcludedIds(
      value.filter((item): item is string => typeof item === "string"),
    ),
    draft,
  );
}

function storedUnsorted(
  value: unknown,
  drop: Set<string>,
): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return normalizeUnsortedIds(
    value
      .filter((item): item is string => typeof item === "string")
      .filter((item) => !drop.has(item.trim())),
  );
}

function phaseNotes(value: unknown): SetDraft["phaseNote"] {
  const raw = object(value);
  if (!raw) return undefined;
  const notes: Partial<Record<SetPhaseId, string>> = {};
  for (const id of phases) {
    const line = text(raw[id]);
    if (line.trim()) notes[id] = line;
  }
  return Object.keys(notes).length ? notes : undefined;
}

/** Normalizes one performance track from any supported stored-draft version. */
export function normalizeDraftTrack(value: unknown): SetTrack | null {
  const raw = object(value);
  if (!raw || typeof raw.name !== "string") return null;
  const rawComment = text(raw.comment);
  const rawNote = text(raw.note);
  const generatedNote = isGeneratedNote(rawNote);
  const legacyPath =
    raw.source === "rekordbox" && rawNote.includes("/") && !generatedNote
      ? rawNote.trim()
      : "";
  const userNote = !generatedNote && !legacyPath ? rawNote : "";
  const canonicalComment = isMetadataComment(rawComment)
    ? userNote
    : rawComment || userNote;
  const energyLevel = finite(raw.energyLevel, Number.NaN);
  const base = {
    ...raw,
    id: text(raw.id),
    name: raw.name,
    artists: strings(raw.artists),
    album: text(raw.album),
    genre: typeof raw.genre === "string" ? raw.genre : undefined,
    rating:
      typeof raw.rating === "number" && Number.isFinite(raw.rating)
        ? raw.rating
        : undefined,
    color:
      typeof raw.color === "number" && Number.isFinite(raw.color)
        ? raw.color
        : undefined,
    durationMs: finite(raw.durationMs),
    uri: text(raw.uri),
    externalUrl: text(raw.externalUrl),
    imageUrl: typeof raw.imageUrl === "string" ? raw.imageUrl : null,
    phase: phases.has(raw.phase as SetPhaseId) ? (raw.phase as SetPhaseId) : "open",
    role: roles.has(raw.role as TrackRole) ? (raw.role as TrackRole) : "groove",
    transition: transitions.has(raw.transition as TransitionVerb)
      ? (raw.transition as TransitionVerb)
      : "unset",
    bpm: text(raw.bpm),
    keyCamelot: text(raw.keyCamelot),
    // `comment` is the only set-only user note. `note` remains empty after migration.
    note: "",
    comment: canonicalComment,
    filePath: text(raw.filePath) || legacyPath || undefined,
    safetyAlt: text(raw.safetyAlt),
    source: sources.has(raw.source as TrackSource) ? (raw.source as TrackSource) : "spotify",
    energyLevel: Number.isFinite(energyLevel) ? energyLevel : undefined,
    energySource: raw.energySource,
  } as SetTrack;
  const fromComment = parseEnergyLevel(rawComment);
  const tagged =
    fromComment != null && !hasKnownEnergy(base)
      ? { ...base, energyLevel: fromComment, energySource: "tag" as const }
      : base;
  const settled = settledEnergy(tagged);
  const overlapMs = explicitOverlapMs(raw.overlapMs);
  const track: SetTrack = {
    ...tagged,
    energyLevel: settled.energyLevel,
    energySource: settled.energySource,
  };
  if (overlapMs === undefined) delete track.overlapMs;
  else track.overlapMs = overlapMs;
  const cues = normalizeCues(raw.cues);
  if (cues) track.cues = cues;
  else delete track.cues;
  const memoryCues = normalizeMemoryCues(raw.memoryCues);
  if (memoryCues) track.memoryCues = memoryCues;
  else delete track.memoryCues;
  return track;
}

/** Normalizes a bulk import and rejects duplicates both existing and earlier in the same batch. */
export function uniqueIncomingDraftTracks(
  existing: Iterable<string>,
  incoming: readonly unknown[],
): SetTrack[] {
  const seen = new Set(existing);
  const fresh: SetTrack[] = [];
  for (const value of incoming) {
    const track = normalizeDraftTrack(value);
    if (!track || seen.has(track.id)) continue;
    seen.add(track.id);
    fresh.push(track);
  }
  return fresh;
}

function normalizePoolTrack(value: unknown): SourcePoolTrack | null {
  const raw = object(value);
  if (!raw || typeof raw.name !== "string") return null;
  const track = {
    ...raw,
    id: text(raw.id),
    name: raw.name,
    artists: strings(raw.artists),
    album: text(raw.album),
    genre: typeof raw.genre === "string" ? raw.genre : undefined,
    rating:
      typeof raw.rating === "number" && Number.isFinite(raw.rating)
        ? raw.rating
        : undefined,
    color:
      typeof raw.color === "number" && Number.isFinite(raw.color)
        ? raw.color
        : undefined,
    durationMs: finite(raw.durationMs),
    uri: text(raw.uri),
    externalUrl: text(raw.externalUrl),
    imageUrl: typeof raw.imageUrl === "string" ? raw.imageUrl : null,
    bpm: typeof raw.bpm === "string" ? raw.bpm : undefined,
    keyCamelot: typeof raw.keyCamelot === "string" ? raw.keyCamelot : undefined,
    energy: typeof raw.energy === "number" && Number.isFinite(raw.energy) ? raw.energy : undefined,
    energyLevel:
      typeof raw.energyLevel === "number" && Number.isFinite(raw.energyLevel)
        ? raw.energyLevel
        : undefined,
    source: sources.has(raw.source as TrackSource) ? (raw.source as TrackSource) : undefined,
  } as SourcePoolTrack;
  const settled = settledEnergy(track);
  return {
    ...track,
    energyLevel: settled.energyLevel,
    energySource: settled.energySource,
  };
}

function repairIds<T extends { id: string }>(
  items: T[],
  kind: string,
  seen: Set<string>,
): T[] {
  return items.map((item, index) => {
    const base = item.id || `${kind}-${index + 1}`;
    let id = base;
    for (let suffix = 2; seen.has(id); suffix++) id = `${base}-${suffix}`;
    seen.add(id);
    return id === item.id ? item : { ...item, id };
  });
}

/**
 * Validates, migrates and normalizes stored JSON. Returns null when the outer
 * shape is not trustworthy enough to recover. User-authored text is not trimmed.
 */
export function normalizeStoredDraft(value: unknown): SetDraft | null {
  const raw = object(value);
  if (!raw || typeof raw.title !== "string" || !Array.isArray(raw.tracks)) return null;
  const normalizedTracks = raw.tracks.map(normalizeDraftTrack);
  if (normalizedTracks.some((track) => track === null)) return null;
  const normalizedPool = Array.isArray(raw.sourcePool)
    ? raw.sourcePool.map(normalizePoolTrack)
    : undefined;
  if (normalizedPool?.some((track) => track === null)) return null;

  const seen = new Set<string>();
  const tracks = repairIds(normalizedTracks as SetTrack[], "track", seen);
  const sourcePool = normalizedPool
    ? repairIds(normalizedPool as SourcePoolTrack[], "pool", seen)
    : undefined;
  const openerId = storedId(raw.openerId);
  const closerId = storedId(raw.closerId);
  const pinnedIds = storedPins(raw.pinnedIds, openerId, closerId);
  const keptDrop = new Set<string>([
    ...(openerId ? [openerId] : []),
    ...(closerId ? [closerId] : []),
    ...(pinnedIds ?? []),
  ]);
  const keptIds = storedKept(raw.keptIds, keptDrop);
  const excludedIds = storedExcluded(raw.excludedIds, {
    openerId,
    closerId,
    pinnedIds,
    keptIds,
  });
  const taken = new Set<string>([
    ...(openerId ? [openerId] : []),
    ...(closerId ? [closerId] : []),
    ...(pinnedIds ?? []),
    ...(keptIds ?? []),
    ...(excludedIds ?? []),
  ]);
  const title = clearLegacyBriefSample("title", raw.title);
  const vibe = clearLegacyBriefSample("vibe", text(raw.vibe, DEFAULT_SET.vibe));
  const venue = clearLegacyBriefSample("venue", text(raw.venue, DEFAULT_SET.venue));
  const slot = clearLegacyBriefSample("slot", text(raw.slot, DEFAULT_SET.slot));
  const audience = clearLegacyBriefSample(
    "audience",
    text(raw.audience, DEFAULT_SET.audience),
  );
  const gear = clearLegacyBriefSample("gear", text(raw.gear, DEFAULT_SET.gear));
  const slotKind = clearLegacyDefaultSlotKind(
    raw,
    slot,
    slots.has(raw.slotKind as SetSlotKind)
      ? (raw.slotKind as SetSlotKind)
      : undefined,
  );
  const draft: SetDraft = {
    ...DEFAULT_SET,
    ...raw,
    schemaVersion: DRAFT_SCHEMA_VERSION,
    title,
    vibe,
    venue,
    slot,
    slotKind,
    audience,
    gear,
    notes: text(raw.notes),
    phaseNote: phaseNotes(raw.phaseNote),
    openerId,
    closerId,
    pinnedIds,
    keptIds,
    excludedIds,
    unsortedIds: storedUnsorted(raw.unsortedIds, taken),
    durationMinutes: clampSlotMinutes(raw.durationMinutes, DEFAULT_SET.durationMinutes),
    blendMs: blendMsOf(raw.blendMs),
    tracks,
    ...(sourcePool ? { sourcePool } : { sourcePool: undefined }),
  };
  return applySetAnchors(pruneDeadAnchors(sanitizeDraftImages(draft)));
}

export function decodeStoredDraft(raw: string): SetDraft | null {
  try {
    return normalizeStoredDraft(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function encodeStoredDraft(draft: SetDraft): string {
  return JSON.stringify(
    sanitizeDraftImages({
      ...draft,
      schemaVersion: DRAFT_SCHEMA_VERSION,
      durationMinutes: clampSlotMinutes(draft.durationMinutes),
    }),
  );
}
