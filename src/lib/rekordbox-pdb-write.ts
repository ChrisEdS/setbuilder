/**
 * Adds ONE playlist to a rekordbox stick database (`PIONEER/rekordbox/export.pdb`).
 *
 * Safety model, because a broken stick database makes the stick unreadable:
 *  - New rows go into free space of the two playlist tables (tree = table 7, entries = table 8).
 *    When a table is full, ONE new page is taken the way rekordbox does it: the table's
 *    reserved "empty candidate" page, if that page is blank. Pioneer often leaves leftover
 *    bytes there — then a fresh blank page is appended instead, and the dirty page is left
 *    untouched. Another table's empty candidate is never stolen.
 *  - Deletes clear present bits, then compact each touched page so deleted DeviceSQL name
 *    bytes cannot linger and splice into a later playlist write (garbled "SETyhris" / "BUI").
 *  - A page is only written to when its header agrees with its content (row counts, used and
 *    free bytes, row ends). Anything unexpected makes the writer refuse instead of guess.
 *  - All work happens on a copy. The input is never modified, errors leave nothing behind.
 *  - `verifyPdbUpdate` / `verifyPdbDeletion` re-check the result before the caller writes.
 *  - The caller keeps a backup and restores it when verification fails (see rekordbox-stick-write).
 *
 * Layout (crate-digger rekordbox_pdb, checked against real exports): 0x28 byte page header,
 * row heap growing up from 0x28, row index growing down from the page end in groups of 16
 * slots (16 offsets, then present flags and transaction flags, 0x24 bytes for a full group).
 * `free_size = page - 0x28 - used_size - (2 * slots + 4 * groups)`.
 */

import { LocalizedError } from "@/lib/i18n/error";
import { parseRekordboxPdb, type PdbLibrary } from "@/lib/rekordbox-pdb";

const HEAP = 0x28;
const GROUP = 0x24;
const TRACKS = 0;
const GENRES = 1;
const ARTISTS = 2;
const ALBUMS = 3;
const KEYS = 5;
const TREE = 7;
const ENTRIES = 8;
const HISTORY = 11;
const HISTORY_ENTRIES = 12;
const ARTWORK = 13;
const TRACK_STRINGS = 21;

function isIndexPage(view: DataView, start: number): boolean {
  return (view.getUint8(start + 27) & 0x40) !== 0;
}

export class PdbWriteError extends LocalizedError {}

export type AddPlaylistInput = {
  name: string;
  trackIds: number[];
};

export type Allocation = {
  /** Table type that took a new page. */
  table: number;
  page: number;
};

export type AddPlaylistResult = {
  buffer: ArrayBuffer;
  playlistId: number;
  /** Name as written (made unique among the playlists at the root). */
  name: string;
  changedPages: number[];
  allocated: Allocation[];
};

export type ReplacePlaylistResult = AddPlaylistResult;

type TableRef = { type: number; first: number; last: number; empty: number; at: number };

type PageState = {
  index: number;
  start: number;
  rows: number;
  slots: number;
  used: number;
  free: number;
  sequence: number;
};

function unsupported(detail = ""): PdbWriteError {
  const extra = detail ? ` (${detail})` : "";
  return new PdbWriteError(
    "exports.pdbWrite.unsupported",
    { detail: extra },
    `Diese Stick-Datenbank lässt sich gerade nicht sicher beschreiben — nichts wurde verändert${extra}.`,
  );
}

function noRoom(): PdbWriteError {
  return new PdbWriteError(
    "exports.pdbWrite.noRoom",
    undefined,
    "In der Stick-Datenbank ist kein Platz mehr für eine weitere Playlist. Es wurde nichts verändert.",
  );
}

function readHeader(view: DataView) {
  if (view.byteLength < 64) throw unsupported();
  const pageLen = view.getUint32(4, true);
  const tableCount = view.getUint32(8, true);
  if (
    pageLen < 512 ||
    pageLen > 65536 ||
    pageLen % 16 !== 0 ||
    view.byteLength % pageLen !== 0 ||
    tableCount < 1 ||
    tableCount > 64 ||
    28 + tableCount * 16 > pageLen
  ) {
    throw unsupported();
  }
  const tables = new Map<number, TableRef>();
  for (let i = 0; i < tableCount; i++) {
    const at = 28 + i * 16;
    const type = view.getUint32(at, true);
    tables.set(type, {
      type,
      empty: view.getUint32(at + 4, true),
      first: view.getUint32(at + 8, true),
      last: view.getUint32(at + 12, true),
      at,
    });
  }
  return { pageLen, tables, pages: view.byteLength / pageLen };
}

function slotAddress(pageLen: number, start: number, slot: number): number {
  const base = pageLen - Math.floor(slot / 16) * GROUP;
  return start + base - 6 - 2 * (slot % 16);
}

function presentAddress(pageLen: number, start: number, group: number): number {
  return start + pageLen - group * GROUP - 4;
}

function groupsFor(slots: number): number {
  return Math.ceil(slots / 16);
}

/** Bytes the row index takes at the page end. A partial last group is only as big as it is full. */
function indexBytes(slots: number): number {
  return 2 * slots + 4 * groupsFor(slots);
}

function align4(value: number): number {
  return (value + 3) & ~3;
}

function deviceStringBytes(view: DataView, pos: number, limit: number): number {
  if (pos < 0 || pos >= limit) return 0;
  const kind = view.getUint8(pos);
  if (kind & 1) return kind >> 1;
  if (pos + 3 > limit) return 0;
  return view.getUint16(pos + 1, true);
}

function stringEnd(view: DataView, row: number, ofs: number, limit: number): number {
  if (!ofs) return 0;
  const size = deviceStringBytes(view, row + ofs, limit);
  return size ? ofs + size : 0;
}

function trackRowPayloadBytes(view: DataView, row: number, limit: number): number {
  if (row + 136 > limit) return 0;
  let end = 136;
  for (let i = 0; i < TRACK_STRINGS; i++) {
    const ofs = view.getUint16(row + 94 + i * 2, true);
    end = Math.max(end, stringEnd(view, row, ofs, limit));
  }
  return end;
}

function artistRowPayloadBytes(view: DataView, row: number, limit: number): number {
  if (row + 10 > limit) return 0;
  const subtype = view.getUint16(row, true);
  const far = (subtype & 0x04) === 0x04;
  const ofs = far ? view.getUint16(row + 0x0a, true) : view.getUint8(row + 9);
  return Math.max(10, stringEnd(view, row, ofs, limit));
}

function albumRowPayloadBytes(view: DataView, row: number, limit: number): number {
  if (row + 22 > limit) return 0;
  const subtype = view.getUint16(row, true);
  const far = (subtype & 0x04) === 0x04;
  const ofs = far ? view.getUint16(row + 0x16, true) : view.getUint8(row + 21);
  return Math.max(22, stringEnd(view, row, ofs, limit));
}

/** Bytes of one present row, from the page start. History rows are shorter than playlist rows. */
function rowPayloadBytes(
  view: DataView,
  pageStart: number,
  rowOffset: number,
  pageLen: number,
  type: number,
): number {
  const at = pageStart + rowOffset;
  const limit = pageStart + pageLen;
  if (type === ENTRIES || type === HISTORY_ENTRIES) return 12;
  if (type === HISTORY) return 4 + deviceStringBytes(view, at + 4, limit);
  if (type === TRACKS) return trackRowPayloadBytes(view, at, limit);
  if (type === GENRES || type === ARTWORK) return 4 + deviceStringBytes(view, at + 4, limit);
  if (type === KEYS) return 8 + deviceStringBytes(view, at + 8, limit);
  if (type === ARTISTS) return artistRowPayloadBytes(view, at, limit);
  if (type === ALBUMS) return albumRowPayloadBytes(view, at, limit);
  return 20 + deviceStringBytes(view, at + 20, limit);
}

/** Page indexes of a table in chain order. Index pages (flag 0x40) stay in the list. */
function tableChain(view: DataView, pageLen: number, table: TableRef): number[] {
  const chain: number[] = [];
  const seen = new Set<number>();
  let index = table.first;
  while (
    index > 0 &&
    index < 1_000_000 &&
    index * pageLen + pageLen <= view.byteLength &&
    !seen.has(index)
  ) {
    seen.add(index);
    chain.push(index);
    if (index === table.last) break;
    const next = view.getUint32(index * pageLen + 12, true);
    if (!next || next === index) break;
    if (next * pageLen + pageLen <= view.byteLength) {
      const nextStart = next * pageLen;
      if (
        !isIndexPage(view, nextStart) &&
        view.getUint32(nextStart + 8, true) !== table.type
      ) {
        break;
      }
    }
    index = next;
  }
  return chain;
}

/** Player-visible high-water: rows − 1, and 0x1fff only on an empty page. */
function rowHighWater(rows: number): number {
  return rows > 0 ? rows - 1 : 0x1fff;
}

function setRowHighWater(view: DataView, start: number, rows: number) {
  view.setUint16(start + 0x22, rowHighWater(rows), true);
}

function pageRowCount(view: DataView, start: number): number {
  const bitfield =
    view.getUint8(start + 24) | (view.getUint8(start + 25) << 8) | (view.getUint8(start + 26) << 16);
  return (bitfield >> 13) & 0x7ff;
}

function assertRowHighWater(view: DataView, start: number, detail: string) {
  const rows = pageRowCount(view, start);
  const high = view.getUint16(start + 0x22, true);
  const type = view.getUint32(start + 8, true);
  if (type === TREE || type === ENTRIES) {
    const rekordbox = rows <= 255 ? 0 : rowHighWater(rows);
    if (high === rekordbox || high === rowHighWater(rows) || high === 0x1fff) return;
    throw failed(detail);
  }
  if (high !== rowHighWater(rows)) throw failed(detail);
}

const PLAYLIST_TABLES = new Set([TREE, ENTRIES]);

/**
 * Playlist table chains must be a simple walk: no cycles, data pages keep the
 * table type. The last page may point at the empty candidate (rekordbox) or 0
 * (typical Pioneer export). A self-pointer or a jump back into the chain is
 * what froze players — that still refuses the write.
 *
 * Track/artist tables are not checked. Pioneer interleaves index pages there
 * and often leaves last.next = 0 while empty_candidate is set; blocking those
 * made every “Update” on a real stick fail with pdbWrite.unsupported.
 */
function assertTableChains(view: DataView): void {
  const { pageLen, tables, pages } = readHeader(view);
  for (const table of tables.values()) {
    if (!PLAYLIST_TABLES.has(table.type) || !table.first) continue;
    const seen = new Set<number>();
    let index = table.first;
    let steps = 0;
    while (index > 0 && index < pages) {
      if (seen.has(index)) throw unsupported("playlist chain");
      seen.add(index);
      const start = index * pageLen;
      if (!isIndexPage(view, start) && view.getUint32(start + 8, true) !== table.type) {
        throw unsupported("playlist chain");
      }
      const next = view.getUint32(start + 12, true);
      if (index === table.last) {
        if (next === index) throw unsupported("playlist chain");
        if (next > 0 && next < pages && seen.has(next)) throw unsupported("playlist chain");
        break;
      }
      if (!next || next === index || seen.has(next) || next === table.empty) {
        throw unsupported("playlist chain");
      }
      if (next >= pages) throw unsupported("playlist chain");
      const nextStart = next * pageLen;
      if (
        !isIndexPage(view, nextStart) &&
        view.getUint32(nextStart + 8, true) !== table.type
      ) {
        throw unsupported("playlist chain");
      }
      index = next;
      if (++steps > pages) throw unsupported("playlist chain");
    }
    if (table.last && !seen.has(table.last)) throw unsupported("playlist chain");
  }
}

/** DeviceSQL (and fixed) payloads must end before the next present row on that page. */
function assertStringsStayInRows(view: DataView, pageLen: number, page: PageState, type: number) {
  const start = page.start;
  const offsets: number[] = [];
  for (let slot = 0; slot < page.slots; slot++) {
    const group = Math.floor(slot / 16);
    const bit = 1 << (slot % 16);
    if ((view.getUint16(presentAddress(pageLen, start, group), true) & bit) === 0) continue;
    offsets.push(view.getUint16(slotAddress(pageLen, start, slot), true));
  }
  offsets.sort((a, b) => a - b);
  for (let i = 0; i < offsets.length; i++) {
    const offset = offsets[i]!;
    const size = rowPayloadBytes(view, start, HEAP + offset, pageLen, type);
    if (size < 1) throw unsupported();
    const limit = i + 1 < offsets.length ? offsets[i + 1]! : page.used;
    if (offset + size > limit) throw unsupported();
  }
}

/**
 * Refuse the write when a playlist table chain would loop. Pre-existing name
 * overlap on pages this write does not touch is left as it is — blocking the
 * whole file made “Update” impossible on real Pioneer sticks.
 */
function assertSafeToWrite(view: DataView): void {
  assertTableChains(view);
}

const INDEX_MAGIC = 0x03ec;
const INDEX_EMPTY_SLOT = 0x1ffffff8;
const INDEX_NO_PAGE = 0x03ffffff;
const INDEX_HEADER = 0x3c;

function indexCapacity(pageLen: number): number {
  return Math.min(INDEX_MAGIC, Math.floor((pageLen - INDEX_HEADER) / 4));
}

function dataPageNeedsIndex(view: DataView, pageLen: number, pageIndex: number): boolean {
  const start = pageIndex * pageLen;
  if (isIndexPage(view, start)) return false;
  const flags = view.getUint8(start + 27);
  if ((flags & 0x10) !== 0) return true;
  const bitfield =
    view.getUint8(start + 24) | (view.getUint8(start + 25) << 8) | (view.getUint8(start + 26) << 16);
  const slots = bitfield & 0x1fff;
  const rows = (bitfield >> 13) & 0x7ff;
  return slots > rows;
}

/** Dirty bits rekordbox walks before TE_MPHashIndexDelete / row edits. */
function setPlaylistPageMeta(work: Work, pageIndex: number): void {
  const { view, pageLen } = work;
  const start = pageIndex * pageLen;
  if (isIndexPage(view, start)) return;
  const type = view.getUint32(start + 8, true);
  if (type !== TREE && type !== ENTRIES) return;
  const bitfield =
    view.getUint8(start + 24) | (view.getUint8(start + 25) << 8) | (view.getUint8(start + 26) << 16);
  const slots = bitfield & 0x1fff;
  const rows = (bitfield >> 13) & 0x7ff;
  view.setUint8(start + 27, slots > rows ? 0x34 : 0x24);
  if (rows <= 255) {
    view.setUint16(start + 0x20, rows, true);
    view.setUint16(start + 0x22, 0, true);
    for (let group = 0; group < groupsFor(slots); group++) {
      const present = view.getUint16(presentAddress(pageLen, start, group), true);
      view.setUint16(presentAddress(pageLen, start, group) + 2, present, true);
    }
    return;
  }
  view.setUint16(start + 0x20, 1, true);
  view.setUint16(start + 0x22, rows > 0 ? rows - 1 : 0x1fff, true);
  for (let group = 0; group < groupsFor(slots); group++) {
    view.setUint16(presentAddress(pageLen, start, group) + 2, 0, true);
  }
  if (rows > 0) {
    const last = rows - 1;
    const group = Math.floor(last / 16);
    view.setUint16(presentAddress(pageLen, start, group) + 2, 1 << (last % 16), true);
  }
}

function rebuildTableIndex(work: Work, table: TableRef): void {
  const { view, pageLen } = work;
  const start = table.first * pageLen;
  if (start + pageLen > work.bytes.length) throw unsupported("playlist index");
  if (!isIndexPage(view, start)) return;
  if (view.getUint16(start + 0x24, true) !== INDEX_MAGIC) throw unsupported("playlist index");
  const chain = tableChain(view, pageLen, table);
  const data = chain.filter((index) => !isIndexPage(view, index * pageLen));
  const firstData = data[0] ?? INDEX_NO_PAGE;
  const listed = data.filter((index) => dataPageNeedsIndex(view, pageLen, index));
  const capacity = indexCapacity(pageLen);
  if (listed.length > capacity) throw unsupported("playlist index");

  view.setUint32(start + 4, table.first, true);
  view.setUint32(start + 8, table.type, true);
  view.setUint32(start + 12, firstData === INDEX_NO_PAGE ? table.empty : firstData, true);
  view.setUint32(start + 0x10, work.sequence, true);
  view.setUint8(start + 24, 0);
  view.setUint8(start + 25, 0);
  view.setUint8(start + 26, 0);
  view.setUint8(start + 27, 0x64);
  view.setUint16(start + 0x1c, 0, true);
  view.setUint16(start + 0x1e, 0, true);
  view.setUint16(start + 0x20, 0x1fff, true);
  view.setUint16(start + 0x22, 0x1fff, true);
  view.setUint16(start + 0x24, INDEX_MAGIC, true);
  view.setUint16(start + 0x26, listed.length, true);
  view.setUint32(start + 0x28, table.first, true);
  view.setUint32(start + 0x2c, firstData, true);
  view.setUint32(start + 0x30, INDEX_NO_PAGE, true);
  view.setUint32(start + 0x34, 0, true);
  view.setUint16(start + 0x38, listed.length, true);
  view.setUint16(start + 0x3a, 0x1fff, true);
  for (let i = 0; i < capacity; i++) {
    const value = i < listed.length ? listed[i]! << 3 : INDEX_EMPTY_SLOT;
    view.setUint32(start + INDEX_HEADER + i * 4, value, true);
  }
  work.changed.add(table.first);
}

function finishPlaylistWrite(work: Work): void {
  const { tables } = readHeader(work.view);
  let playlistTouched = false;
  for (const type of [TREE, ENTRIES]) {
    const table = tables.get(type);
    if (!table) continue;
    const chain = new Set(tableChain(work.view, work.pageLen, table));
    const touched = [...work.changed].some((page) => chain.has(page) && !isIndexPage(work.view, page * work.pageLen));
    if (touched) {
      rebuildTableIndex(work, table);
      playlistTouched = true;
    }
  }
  assertSafeToWrite(work.view);
  if (!playlistTouched) return;
  assertPlaylistIndexes(work.view);
}

function readIndexEntries(view: DataView, pageLen: number, pageIndex: number): number[] {
  const start = pageIndex * pageLen;
  if (!isIndexPage(view, start) || view.getUint16(start + 0x24, true) !== INDEX_MAGIC) {
    return [];
  }
  const count = view.getUint16(start + 0x38, true);
  const cap = indexCapacity(pageLen);
  if (count > cap) throw unsupported("playlist index");
  const pages: number[] = [];
  for (let i = 0; i < count; i++) {
    const raw = view.getUint32(start + INDEX_HEADER + i * 4, true);
    if (raw === INDEX_EMPTY_SLOT) continue;
    pages.push(raw >>> 3);
  }
  return pages;
}

/** Rekordbox 7.3 walks these pages in TE_MPHashIndexDelete. Stale lists crash. */
export function assertPlaylistIndexes(view: DataView): void {
  const { pageLen, tables } = readHeader(view);
  for (const type of [TREE, ENTRIES]) {
    const table = tables.get(type);
    if (!table) continue;
    if (!isIndexPage(view, table.first * pageLen)) continue;
    const listed = readIndexEntries(view, pageLen, table.first).slice().sort((a, b) => a - b);
    const needed = tableChain(view, pageLen, table)
      .filter((index) => dataPageNeedsIndex(view, pageLen, index))
      .sort((a, b) => a - b);
    if (listed.length !== needed.length || listed.some((page, i) => page !== needed[i])) {
      throw unsupported("playlist index");
    }
  }
}

function playlistEntryRows(
  view: DataView,
  pageLen: number,
  table: TableRef,
  playlistId: number,
): Array<{ index: number; trackId: number }> {
  const rows: Array<{ index: number; trackId: number }> = [];
  for (const pageIndex of tableChain(view, pageLen, table)) {
    const start = pageIndex * pageLen;
    for (const row of presentRows(view, pageLen, pageIndex)) {
      if (row + 12 > start + pageLen) continue;
      if (view.getUint32(row + 8, true) !== playlistId) continue;
      rows.push({
        index: view.getUint32(row, true),
        trackId: view.getUint32(row + 4, true),
      });
    }
  }
  rows.sort((a, b) => a.index - b.index);
  return rows;
}

function assertDensePlaylistEntries(
  view: DataView,
  playlistId: number,
  trackIds: number[],
): void {
  const { pageLen, tables } = readHeader(view);
  const entries = tables.get(ENTRIES);
  if (!entries) throw unsupported();
  const rows = playlistEntryRows(view, pageLen, entries, playlistId);
  if (
    rows.length !== trackIds.length ||
    rows.some((row, i) => row.index !== i + 1 || row.trackId !== trackIds[i])
  ) {
    throw unsupported();
  }
}

/** Present rows of a page, read-only and forgiving: used to collect ids. */
function presentRows(view: DataView, pageLen: number, pageIndex: number): number[] {
  const start = pageIndex * pageLen;
  const flags = view.getUint8(start + 27);
  if ((flags & 0x40) !== 0) return [];
  const slots =
    (view.getUint8(start + 24) | (view.getUint8(start + 25) << 8) | (view.getUint8(start + 26) << 16)) &
    0x1fff;
  const rows: number[] = [];
  for (let group = 0; group < groupsFor(slots); group++) {
    const present = view.getUint16(presentAddress(pageLen, start, group), true);
    for (let i = 0; i < 16 && group * 16 + i < slots; i++) {
      if (((present >> i) & 1) === 0) continue;
      const ofs = view.getUint16(slotAddress(pageLen, start, group * 16 + i), true);
      const row = start + HEAP + ofs;
      if (row + 20 > start + pageLen) continue;
      rows.push(row);
    }
  }
  return rows;
}

/**
 * Reads the page header and checks it against the page content.
 * Returns null when the page is not safe to append to.
 */
function readPage(
  view: DataView,
  pageLen: number,
  pageIndex: number,
  type: number,
): PageState | null {
  const start = pageIndex * pageLen;
  if (start + pageLen > view.byteLength) return null;
  if (view.getUint32(start + 4, true) !== pageIndex) return null;
  if (view.getUint32(start + 8, true) !== type) return null;
  if ((view.getUint8(start + 27) & 0x40) !== 0) return null; // not a data page

  const bitfield =
    view.getUint8(start + 24) |
    (view.getUint8(start + 25) << 8) |
    (view.getUint8(start + 26) << 16);
  const slots = bitfield & 0x1fff;
  const rows = (bitfield >> 13) & 0x7ff;
  const free = view.getUint16(start + 0x1c, true);
  const used = view.getUint16(start + 0x1e, true);
  const large = view.getUint16(start + 0x22, true);
  if (rows > slots) return null;
  // 0x22 is often "rows − 1" on pristine pages. After deletions rekordbox leaves a
  // stale high-water mark (commonly slots − 1). 0x1fff means unused. Present-bit
  // counting below already validates `rows` — do not refuse writable pages for a
  // lagging 0x22 (that blocked rewrite on real SanDisk sticks).
  if (large !== 0x1fff && large > slots) return null;

  const heapEnd = HEAP + used;
  if (heapEnd + indexBytes(slots) !== pageLen - free) return null;

  // Every present row must start and end inside the heap that `used` claims.
  let present = 0;
  for (let group = 0; group < groupsFor(slots); group++) {
    const flagsAt = view.getUint16(presentAddress(pageLen, start, group), true);
    for (let i = 0; i < 16 && group * 16 + i < slots; i++) {
      if (((flagsAt >> i) & 1) === 0) continue;
      present += 1;
      const ofs = view.getUint16(slotAddress(pageLen, start, group * 16 + i), true);
      const row = HEAP + ofs;
      if (row >= heapEnd) return null;
      const size = rowPayloadBytes(view, start, row, pageLen, type);
      if ((type === TREE && size <= 20) || row + size > heapEnd) return null;
    }
  }
  if (present !== rows) return null;
  return {
    index: pageIndex,
    start,
    rows,
    slots,
    used,
    free,
    sequence: view.getUint32(start + 0x10, true),
  };
}

/**
 * Same rows the player walks, even when free/used drifted. Replace uses this
 * to compact; append still goes through `readPage` so a broken header is skipped.
 */
function readPageLenient(
  view: DataView,
  pageLen: number,
  pageIndex: number,
  type: number,
): PageState | null {
  const strict = readPage(view, pageLen, pageIndex, type);
  if (strict) return strict;
  const start = pageIndex * pageLen;
  if (start + pageLen > view.byteLength) return null;
  if (view.getUint32(start + 4, true) !== pageIndex) return null;
  if (view.getUint32(start + 8, true) !== type) return null;
  if ((view.getUint8(start + 27) & 0x40) !== 0) return null;
  const bitfield =
    view.getUint8(start + 24) |
    (view.getUint8(start + 25) << 8) |
    (view.getUint8(start + 26) << 16);
  const slots = bitfield & 0x1fff;
  const rows = (bitfield >> 13) & 0x7ff;
  if (rows > slots) return null;
  let present = 0;
  let maxEnd = 0;
  for (let group = 0; group < groupsFor(slots); group++) {
    const flagsAt = view.getUint16(presentAddress(pageLen, start, group), true);
    for (let i = 0; i < 16 && group * 16 + i < slots; i++) {
      if (((flagsAt >> i) & 1) === 0) continue;
      present += 1;
      const ofs = view.getUint16(slotAddress(pageLen, start, group * 16 + i), true);
      const row = HEAP + ofs;
      if (row >= pageLen) return null;
      const size = rowPayloadBytes(view, start, row, pageLen, type);
      if (size < 1 || row + size > pageLen) return null;
      maxEnd = Math.max(maxEnd, ofs + size);
    }
  }
  if (present < 1) return null;
  const used = align4(maxEnd);
  return {
    index: pageIndex,
    start,
    rows: present,
    slots,
    used,
    free: Math.max(0, pageLen - HEAP - used - indexBytes(slots)),
    sequence: view.getUint32(start + 0x10, true),
  };
}

function consumption(page: PageState, rowBytes: number): number {
  return align4(page.used) - page.used + rowBytes + 2 + (page.slots % 16 === 0 ? 4 : 0);
}

function fits(page: PageState, rowBytes: number): boolean {
  return page.slots < 0x1fff && page.rows < 0x7ff && consumption(page, rowBytes) <= page.free;
}

function deviceString(text: string): Uint8Array {
  const ascii = /^[\x20-\x7e]*$/.test(text);
  if (ascii && text.length <= 126) {
    const bytes = new Uint8Array(1 + text.length);
    bytes[0] = ((text.length + 1) << 1) | 1;
    for (let i = 0; i < text.length; i++) bytes[i + 1] = text.charCodeAt(i);
    return bytes;
  }
  const bytes = new Uint8Array(4 + text.length * 2);
  bytes[0] = 0x90;
  bytes[1] = bytes.length & 0xff;
  bytes[2] = (bytes.length >> 8) & 0xff;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    bytes[4 + i * 2] = code & 0xff;
    bytes[4 + i * 2 + 1] = code >> 8;
  }
  return bytes;
}

function padded(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(align4(bytes.length));
  out.set(bytes);
  return out;
}

type TreeRow = { id: number; parentId: number; sort: number; name: string };

function readTreeRows(view: DataView, pageLen: number, chain: number[]): TreeRow[] {
  const rows: TreeRow[] = [];
  for (const pageIndex of chain) {
    const limit = pageIndex * pageLen + pageLen;
    for (const row of presentRows(view, pageLen, pageIndex)) {
      rows.push({
        parentId: view.getUint32(row, true),
        sort: view.getUint32(row + 8, true),
        id: view.getUint32(row + 12, true),
        name: readName(view, row + 20, limit),
      });
    }
  }
  return rows;
}

function readName(view: DataView, pos: number, limit: number): string {
  if (pos >= limit) return "";
  const kind = view.getUint8(pos);
  if (kind & 1) {
    let text = "";
    for (let i = 1; i < (kind >> 1) && pos + i < limit; i++) {
      text += String.fromCharCode(view.getUint8(pos + i));
    }
    return text.replace(/\u0000+$/g, "");
  }
  const length = view.getUint16(pos + 1, true);
  let text = "";
  for (let i = 4; i + 1 < length && pos + i + 1 < limit; i += 2) {
    text += String.fromCharCode(view.getUint16(pos + i, true));
  }
  return text.replace(/\u0000+$/g, "");
}

/** The name as it is stored: no control characters, trimmed, not absurdly long. */
export function cleanPlaylistName(raw: string): string {
  const name = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return (name || "SETBUILDER").slice(0, 80);
}

function uniqueName(wanted: string, taken: Set<string>): string {
  if (!taken.has(wanted.toLowerCase())) return wanted;
  for (let n = 2; n < 1000; n++) {
    const suffix = ` (${n})`;
    const next = wanted.slice(0, 80 - suffix.length) + suffix;
    if (!taken.has(next.toLowerCase())) return next;
  }
  return `${wanted.slice(0, 70)} ${Date.now()}`;
}

/** All the state one write touches. Works on its own copy of the file. */
class Work {
  bytes: Uint8Array;
  view: DataView;
  readonly pageLen: number;
  readonly headerSequence: number;
  readonly sequence: number;
  readonly changed = new Set<number>();
  readonly allocated: Allocation[] = [];

  constructor(source: ArrayBuffer) {
    this.bytes = new Uint8Array(source.byteLength);
    this.bytes.set(new Uint8Array(source));
    this.view = new DataView(this.bytes.buffer);
    this.pageLen = readHeader(this.view).pageLen;
    this.headerSequence = this.view.getUint32(0x14, true);
    this.sequence = this.headerSequence + 1;
  }

  get pages(): number {
    return this.bytes.length / this.pageLen;
  }

  insert(page: PageState, row: Uint8Array) {
    const { view, bytes, pageLen } = this;
    const start = page.start;
    const at = align4(page.used);
    const slot = page.slots;
    const group = Math.floor(slot / 16);
    const flagsAt = presentAddress(pageLen, start, group);
    const bit = 1 << (slot % 16);

    // A new group of 16 slots starts with clean flags.
    if (slot % 16 === 0) {
      view.setUint16(flagsAt, 0, true);
      view.setUint16(flagsAt + 2, 0, true);
    }

    bytes.set(row, start + HEAP + at);
    view.setUint16(slotAddress(pageLen, start, slot), at, true);
    view.setUint16(flagsAt, view.getUint16(flagsAt, true) | bit, true);
    // rekordbox marks the rows written by the latest transaction.
    view.setUint16(flagsAt + 2, view.getUint16(flagsAt + 2, true) | bit, true);

    const used = at + row.length;
    const free = page.free - consumption(page, row.length);
    view.setUint16(start + 0x1c, free, true);
    view.setUint16(start + 0x1e, used, true);

    const rows = page.rows + 1;
    const bitfield = (slot + 1) | (rows << 13);
    view.setUint8(start + 24, bitfield & 0xff);
    view.setUint8(start + 25, (bitfield >> 8) & 0xff);
    view.setUint8(start + 26, (bitfield >> 16) & 0xff);
    setRowHighWater(view, start, rows);
    if (page.sequence <= this.headerSequence) {
      view.setUint32(start + 0x10, this.sequence, true);
    }

    page.used = used;
    page.free = free;
    page.slots = slot + 1;
    page.rows = rows;
    page.sequence = Math.max(page.sequence, this.sequence);
    this.changed.add(page.index);
    setPlaylistPageMeta(this, page.index);
  }

  markAbsent(page: PageState, slot: number) {
    const group = Math.floor(slot / 16);
    const bit = 1 << (slot % 16);
    const flagsAt = presentAddress(this.pageLen, page.start, group);
    if ((this.view.getUint16(flagsAt, true) & bit) === 0 || page.rows < 1) {
      throw unsupported();
    }
    this.view.setUint16(flagsAt, this.view.getUint16(flagsAt, true) & ~bit, true);
    this.view.setUint16(flagsAt + 2, this.view.getUint16(flagsAt + 2, true) | bit, true);
    const rows = page.rows - 1;
    const bitfield = page.slots | (rows << 13);
    this.view.setUint8(page.start + 24, bitfield & 0xff);
    this.view.setUint8(page.start + 25, (bitfield >> 8) & 0xff);
    this.view.setUint8(page.start + 26, (bitfield >> 16) & 0xff);
    setRowHighWater(this.view, page.start, rows);
    if (page.sequence <= this.headerSequence) {
      this.view.setUint32(page.start + 0x10, this.sequence, true);
    }
    page.rows = rows;
    page.sequence = Math.max(page.sequence, this.sequence);
    this.changed.add(page.index);
  }

  /**
   * Packs only the rows that are still present, from the start of the heap.
   * Soft-delete alone leaves dead name bytes in place; a later append can then
   * grow into a stale `used` gap and splice fragments of "SETBUILDER" / "Chris"
   * into neighbouring playlist names. Compacting after delete removes those
   * leftovers and restores free space the way rekordbox expects.
   */
  compactPage(page: PageState, type: number) {
    const { view, bytes, pageLen } = this;
    const start = page.start;
    const kept: Uint8Array[] = [];
    const present: Array<{ offset: number }> = [];
    for (let slot = 0; slot < page.slots; slot++) {
      const group = Math.floor(slot / 16);
      const bit = 1 << (slot % 16);
      if ((view.getUint16(presentAddress(pageLen, start, group), true) & bit) === 0) continue;
      present.push({
        offset: view.getUint16(slotAddress(pageLen, start, slot), true),
      });
    }
    present.sort((a, b) => a.offset - b.offset);
    for (let i = 0; i < present.length; i++) {
      const offset = present[i].offset;
      const unpadded = rowPayloadBytes(view, start, HEAP + offset, pageLen, type);
      if (unpadded < 1 || offset + unpadded > page.used) throw unsupported();
      const next = i + 1 < present.length ? present[i + 1].offset : page.used;
      if (next < offset + unpadded) throw unsupported();
      const copy = bytes.subarray(start + HEAP + offset, start + HEAP + offset + unpadded);
      kept.push(padded(copy));
    }

    bytes.fill(0, start + HEAP, start + pageLen);
    view.setUint16(start + 0x1c, pageLen - HEAP, true);
    view.setUint16(start + 0x1e, 0, true);
    view.setUint8(start + 24, 0);
    view.setUint8(start + 25, 0);
    view.setUint8(start + 26, 0);
    view.setUint16(start + 0x22, 0x1fff, true);
    page.used = 0;
    page.free = pageLen - HEAP;
    page.slots = 0;
    page.rows = 0;
    for (const row of kept) this.insert(page, row);
    setPlaylistPageMeta(this, page.index);
    if (!readPage(view, pageLen, page.index, type)) throw unsupported();
  }

  /** Exact ArrayBuffer for this work copy — never a larger pooled backing store. */
  toBuffer(): ArrayBuffer {
    return this.bytes.buffer.slice(
      this.bytes.byteOffset,
      this.bytes.byteOffset + this.bytes.byteLength,
    ) as ArrayBuffer;
  }

  pageIsBlank(index: number): boolean {
    if (index < 0 || index >= this.pages) return false;
    const from = index * this.pageLen;
    for (let i = 0; i < this.pageLen; i++) if (this.bytes[from + i] !== 0) return false;
    return true;
  }

  growOnePage(): number {
    const index = this.pages;
    const grown = new Uint8Array(this.bytes.length + this.pageLen);
    grown.set(this.bytes);
    this.bytes = grown;
    this.view = new DataView(grown.buffer);
    return index;
  }

  /**
   * A page at or past EOF that is not another table's empty candidate.
   * Pioneer dirty reserved pages stay in the file; we never overwrite them.
   */
  growPastDirtyReserved(table: TableRef): number {
    const held = new Set<number>();
    for (const other of readHeader(this.view).tables.values()) {
      if (other.type === table.type || !other.empty) continue;
      held.add(other.empty);
    }
    let take = this.pages;
    const nextUnused = this.view.getUint32(0x0c, true);
    if (nextUnused > take) take = nextUnused;
    let hops = 0;
    while (held.has(take)) {
      take += 1;
      if (++hops > 64) throw unsupported("reserved page");
    }
    while (this.pages <= take) this.growOnePage();
    return take;
  }

  /**
   * Takes the table's reserved empty page, the way rekordbox grows a table:
   * the last page already points to it; it becomes the new last page and a fresh
   * page number is reserved as the next empty candidate.
   *
   * If that reserved page is already dirty (typical Pioneer export), append a
   * blank page instead and retarget last.next. The dirty bytes are not touched.
   */
  allocate(table: TableRef): PageState {
    const pageLen = this.pageLen;
    const reserved = table.empty;
    const lastStart = table.last * pageLen;
    if (table.last * pageLen + pageLen > this.bytes.length) {
      throw unsupported("no reserved page");
    }
    const lastNext = this.view.getUint32(lastStart + 12, true);
    // Pioneer often leaves last.next = 0 while empty_candidate is already reserved.
    if (reserved && lastNext !== reserved && lastNext !== 0) {
      throw unsupported("no reserved page");
    }
    if (!reserved && lastNext !== 0) {
      throw unsupported("no reserved page");
    }

    let take: number;
    if (!reserved) {
      take = this.growPastDirtyReserved(table);
    } else if (reserved < this.pages && this.pageIsBlank(reserved)) {
      take = reserved;
    } else if (reserved === this.pages) {
      take = this.growOnePage();
    } else {
      take = this.growPastDirtyReserved(table);
    }

    if (lastNext !== take) {
      this.view.setUint32(lastStart + 12, take, true);
      this.changed.add(table.last);
    }

    let nextUnused = this.view.getUint32(0x0c, true);
    if (nextUnused <= take) nextUnused = take + 1;
    if (nextUnused < this.pages) nextUnused = this.pages;
    const v = this.view;
    v.setUint32(0x0c, nextUnused + 1, true);

    const start = take * pageLen;
    v.setUint32(start + 4, take, true);
    v.setUint32(start + 8, table.type, true);
    v.setUint32(start + 12, nextUnused, true);
    v.setUint32(start + 0x10, this.sequence, true);
    this.bytes[start + 27] = 0x24;
    v.setUint16(start + 0x1c, pageLen - HEAP, true);
    setRowHighWater(v, start, 0);

    v.setUint32(table.at + 12, take, true);
    v.setUint32(table.at + 4, nextUnused, true);
    table.last = take;
    table.empty = nextUnused;

    this.changed.add(take);
    this.allocated.push({ table: table.type, page: take });
    const state = readPage(v, pageLen, take, table.type);
    if (!state) throw unsupported("reserved page");
    return state;
  }
}

/** Puts rows into the table: free space first (last page first), then a new page. */
function place(
  work: Work,
  table: TableRef,
  chain: PageState[],
  rows: Uint8Array[],
) {
  for (const row of rows) {
    let target = chain.find((page) => fits(page, row.length));
    if (!target) {
      target = work.allocate(table);
      chain.unshift(target);
      if (!fits(target, row.length)) throw noRoom();
    }
    work.insert(target, row);
  }
}

function writablePages(work: Work, table: TableRef, type: number): PageState[] {
  return tableChain(work.view, work.pageLen, table)
    .map((index) => readPage(work.view, work.pageLen, index, type))
    .filter((page): page is PageState => page !== null)
    .reverse();
}

function namedRows(
  view: DataView,
  pageLen: number,
  table: TableRef | undefined,
  read: (view: DataView, row: number, pageEnd: number) => { id: number; name: string } | null,
): { byName: Map<string, number>; max: number } {
  const byName = new Map<string, number>();
  let max = 0;
  if (!table) return { byName, max };
  for (const page of tableChain(view, pageLen, table)) {
    const pageEnd = page * pageLen + pageLen;
    for (const row of presentRows(view, pageLen, page)) {
      const item = read(view, row, pageEnd);
      if (!item?.id) continue;
      max = Math.max(max, item.id);
      if (item.name) byName.set(item.name.toLowerCase(), item.id);
    }
  }
  return { byName, max };
}

function namedIdAt(
  view: DataView,
  row: number,
  pageEnd: number,
  idAt: number,
  nameAt: number,
): { id: number; name: string } | null {
  if (row + Math.max(idAt + 4, nameAt + 1) > pageEnd) return null;
  const id = view.getUint32(row + idAt, true);
  const name = readName(view, row + nameAt, pageEnd);
  return id ? { id, name } : null;
}

function artistNamed(view: DataView, row: number, pageEnd: number) {
  if (row + 10 > pageEnd) return null;
  const subtype = view.getUint16(row, true);
  const id = view.getUint32(row + 4, true);
  const far = (subtype & 0x04) === 0x04;
  const ofs = far ? view.getUint16(row + 0x0a, true) : view.getUint8(row + 9);
  return id ? { id, name: ofs ? readName(view, row + ofs, pageEnd) : "" } : null;
}

function albumNamed(view: DataView, row: number, pageEnd: number) {
  if (row + 22 > pageEnd) return null;
  const subtype = view.getUint16(row, true);
  const id = view.getUint32(row + 12, true);
  const far = (subtype & 0x04) === 0x04;
  const ofs = far ? view.getUint16(row + 0x16, true) : view.getUint8(row + 21);
  return id ? { id, name: ofs ? readName(view, row + ofs, pageEnd) : "" } : null;
}

function buildArtistRow(id: number, name: string): Uint8Array {
  const label = deviceString(name);
  const row = new Uint8Array(10 + label.length);
  const view = new DataView(row.buffer);
  view.setUint16(0, 0x60, true);
  view.setUint32(4, id, true);
  row[8] = 0x03;
  row[9] = 10;
  row.set(label, 10);
  return padded(row);
}

function buildAlbumRow(id: number, name: string): Uint8Array {
  const label = deviceString(name);
  const row = new Uint8Array(22 + label.length);
  const view = new DataView(row.buffer);
  view.setUint16(0, 0x80, true);
  view.setUint32(8, 1, true);
  view.setUint32(12, id, true);
  row[20] = 0x03;
  row[21] = 22;
  row.set(label, 22);
  return padded(row);
}

function buildKeyRow(id: number, name: string): Uint8Array {
  const label = deviceString(name);
  const row = new Uint8Array(8 + label.length);
  const view = new DataView(row.buffer);
  view.setUint32(0, id, true);
  view.setUint32(4, id, true);
  row.set(label, 8);
  return padded(row);
}

function buildNamedIdRow(id: number, name: string): Uint8Array {
  const label = deviceString(name);
  const row = new Uint8Array(4 + label.length);
  new DataView(row.buffer).setUint32(0, id, true);
  row.set(label, 4);
  return padded(row);
}

function buildTrackRow(
  id: number,
  input: PdbTrackInput,
  ids: { artist: number; album: number; key: number; genre: number; artwork: number },
): Uint8Array {
  const title = deviceString(input.title);
  const comment = deviceString(input.comment);
  const mixName = deviceString(input.mixName ?? "");
  const filename = deviceString(input.filename);
  const filePath = deviceString(input.filePath);
  const row = new Uint8Array(136 + title.length + comment.length + mixName.length + filename.length + filePath.length);
  const view = new DataView(row.buffer);
  view.setUint16(0, 0x24, true);
  view.setUint32(28, ids.artwork, true);
  view.setUint32(32, ids.key, true);
  const bpm = Number(input.bpm);
  view.setUint32(56, Number.isFinite(bpm) ? Math.round(bpm * 100) : 0, true);
  view.setUint32(60, ids.genre, true);
  view.setUint32(64, ids.album, true);
  view.setUint32(68, ids.artist, true);
  view.setUint32(72, id, true);
  view.setUint16(84, Math.max(0, Math.round(input.durationMs / 1000)), true);
  view.setUint8(88, input.color && input.color >= 1 && input.color <= 8 ? input.color : 0);
  view.setUint8(89, input.rating && input.rating >= 1 && input.rating <= 5 ? input.rating : 0);
  let cursor = 136;
  const put = (index: number, bytes: Uint8Array) => {
    if (!bytes.length) return;
    view.setUint16(94 + index * 2, cursor, true);
    row.set(bytes, cursor);
    cursor += bytes.length;
  };
  put(12, mixName);
  put(16, comment);
  put(17, title);
  put(19, filename);
  put(20, filePath);
  return padded(row);
}

export type PdbTrackInput = {
  title: string;
  artist: string;
  album: string;
  key: string;
  bpm: string;
  durationMs: number;
  comment: string;
  mixName?: string;
  filePath: string;
  filename: string;
  artworkPath?: string;
  rating?: number;
  color?: number;
  genre?: string;
};

export type AddTracksResult = {
  buffer: ArrayBuffer;
  tracks: { id: number; filePath: string }[];
  changedPages: number[];
  allocated: Allocation[];
};

function ensureNamed(
  work: Work,
  table: TableRef | undefined,
  type: number,
  name: string,
  existing: { byName: Map<string, number>; max: number },
  build: (id: number, name: string) => Uint8Array,
): number {
  const key = name.trim().toLowerCase();
  if (!key) return 0;
  const have = existing.byName.get(key);
  if (have) return have;
  if (!table) throw unsupported("lookup table");
  const id = existing.max + 1;
  place(work, table, writablePages(work, table, type), [build(id, name.trim())]);
  existing.byName.set(key, id);
  existing.max = id;
  return id;
}

/**
 * Appends tracks (and missing artist/album/key/genre/artwork names) to export.pdb.
 * Existing rows stay. Playlists stay. New ids continue from the live high-water.
 */
export function addTracksToPdb(source: ArrayBuffer, tracks: PdbTrackInput[]): AddTracksResult {
  if (!tracks.length) {
    throw new PdbWriteError(
      "exports.pdbWrite.unknownTracks",
      undefined,
      "Ein Titel des Sets liegt nicht in dieser Stick-Datenbank.",
    );
  }
  assertSafeToWrite(new DataView(source));
  const work = new Work(source);
  const { pageLen, tables } = readHeader(work.view);
  const trackTable = tables.get(TRACKS);
  if (!trackTable) throw unsupported("track table");

  const library = parseRekordboxPdb(source.slice(0));
  let nextTrackId = library.tracks.reduce((max, track) => Math.max(max, track.id), 0) + 1;
  const artists = namedRows(work.view, pageLen, tables.get(ARTISTS), artistNamed);
  const albums = namedRows(work.view, pageLen, tables.get(ALBUMS), albumNamed);
  const keys = namedRows(work.view, pageLen, tables.get(KEYS), (tableView, row, end) =>
    namedIdAt(tableView, row, end, 0, 8),
  );
  const genres = namedRows(work.view, pageLen, tables.get(GENRES), (tableView, row, end) =>
    namedIdAt(tableView, row, end, 0, 4),
  );
  const artwork = namedRows(work.view, pageLen, tables.get(ARTWORK), (tableView, row, end) =>
    namedIdAt(tableView, row, end, 0, 4),
  );

  const added: { id: number; filePath: string }[] = [];
  const trackRows: Uint8Array[] = [];
  for (const input of tracks) {
    const title = input.title.trim();
    const filePath = input.filePath.trim();
    if (!title || !filePath) throw unsupported("track");
    const artistId = ensureNamed(
      work,
      tables.get(ARTISTS),
      ARTISTS,
      input.artist,
      artists,
      buildArtistRow,
    );
    const albumId = ensureNamed(work, tables.get(ALBUMS), ALBUMS, input.album, albums, buildAlbumRow);
    const keyId = ensureNamed(work, tables.get(KEYS), KEYS, input.key, keys, buildKeyRow);
    const genreTable = tables.get(GENRES);
    const genreId =
      input.genre && genreTable
        ? ensureNamed(work, genreTable, GENRES, input.genre, genres, buildNamedIdRow)
        : 0;
    const artworkTable = tables.get(ARTWORK);
    const artworkId =
      input.artworkPath && artworkTable
        ? ensureNamed(work, artworkTable, ARTWORK, input.artworkPath, artwork, buildNamedIdRow)
        : 0;
    const id = nextTrackId;
    nextTrackId += 1;
    trackRows.push(
      buildTrackRow(id, { ...input, title, filePath, filename: input.filename || title }, {
        artist: artistId,
        album: albumId,
        key: keyId,
        genre: genreId,
        artwork: artworkId,
      }),
    );
    added.push({ id, filePath });
  }
  place(work, trackTable, writablePages(work, trackTable, TRACKS), trackRows);
  work.view.setUint32(0x14, work.sequence, true);
  assertSafeToWrite(work.view);

  const result: AddTracksResult = {
    buffer: work.toBuffer(),
    tracks: added,
    changedPages: [...work.changed].sort((a, b) => a - b),
    allocated: work.allocated,
  };
  verifyPdbTrackUpdate(source, result.buffer, {
    tracks: added,
    changedPages: result.changedPages,
    allocated: work.allocated,
  });
  return result;
}

export function addPlaylistToPdb(source: ArrayBuffer, input: AddPlaylistInput): AddPlaylistResult {
  assertSafeToWrite(new DataView(source));
  const work = new Work(source);
  const { pageLen } = work;
  const { tables } = readHeader(work.view);

  const tree = tables.get(TREE);
  const entries = tables.get(ENTRIES);
  if (!tree || !entries) throw unsupported("playlist tables");

  const library = parseRekordboxPdb(source.slice(0));
  const known = new Set(library.tracks.map((track) => track.id));
  const trackIds = input.trackIds;
  if (!trackIds.length || trackIds.some((id) => !known.has(id))) {
    throw new PdbWriteError(
      "exports.pdbWrite.unknownTracks",
      undefined,
      "Ein Titel des Sets liegt nicht in dieser Stick-Datenbank.",
    );
  }

  const treeChain = tableChain(work.view, pageLen, tree);
  const entryChain = tableChain(work.view, pageLen, entries);
  if (!treeChain.length || !entryChain.length) throw unsupported("playlist chain");

  const treeRows = readTreeRows(work.view, pageLen, treeChain);
  const rootNames = new Set(
    treeRows.filter((row) => row.parentId === 0).map((row) => row.name.toLowerCase()),
  );
  const name = uniqueName(cleanPlaylistName(input.name), rootNames);
  const playlistId = treeRows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
  const sort =
    treeRows.filter((row) => row.parentId === 0).reduce((max, row) => Math.max(max, row.sort), 0) +
    1;

  const nameBytes = deviceString(name);
  const treeBytes = new Uint8Array(20 + nameBytes.length);
  const treeView = new DataView(treeBytes.buffer);
  treeView.setUint32(8, sort, true);
  treeView.setUint32(12, playlistId, true);
  treeBytes.set(nameBytes, 20);

  const entryRows = trackIds.map((trackId, index) => {
    const row = new Uint8Array(12);
    const rowView = new DataView(row.buffer);
    rowView.setUint32(0, index + 1, true);
    rowView.setUint32(4, trackId, true);
    rowView.setUint32(8, playlistId, true);
    return row;
  });

  // Last page first. Pages that do not pass the header check are never written to.
  const states = (chain: number[], type: number) =>
    chain
      .map((index) => readPage(work.view, pageLen, index, type))
      .filter((page): page is PageState => page !== null)
      .reverse();

  place(work, tree, states(treeChain, TREE), [padded(treeBytes)]);
  place(work, entries, states(entryChain, ENTRIES), entryRows);
  work.view.setUint32(0x14, work.sequence, true);
  finishPlaylistWrite(work);
  assertDensePlaylistEntries(work.view, playlistId, trackIds);

  const changedPages = [...work.changed].sort((a, b) => a - b);
  const result: AddPlaylistResult = {
    buffer: work.toBuffer(),
    playlistId,
    name,
    changedPages,
    allocated: work.allocated,
  };
  verifyPdbUpdate(source, result.buffer, {
    playlistId,
    name,
    trackIds,
    changedPages,
    allocated: work.allocated,
  });
  return result;
}

/**
 * Replaces only the entry rows of an existing playlist. The tree row (name,
 * path and id), tracks, and every unrelated playlist remain unchanged.
 */
export function replacePlaylistInPdb(
  source: ArrayBuffer,
  input: { playlistId: number; trackIds: number[] },
): ReplacePlaylistResult {
  assertSafeToWrite(new DataView(source));
  const library = parseRekordboxPdb(source.slice(0));
  const playlist = library.playlists.find(
    (item) => item.kind === "playlist" && item.id === input.playlistId,
  );
  const known = new Set(library.tracks.map((track) => track.id));
  if (
    !playlist ||
    !input.trackIds.length ||
    input.trackIds.some((trackId) => !known.has(trackId))
  ) {
    throw new PdbWriteError(
      "exports.pdbWrite.unknownTracks",
      undefined,
      "Die Playlist oder ein Titel liegt nicht in dieser Stick-Datenbank.",
    );
  }

  const work = new Work(source);
  const { pageLen, tables } = readHeader(work.view);
  const entries = tables.get(ENTRIES);
  if (!entries) throw unsupported();
  const entryChain = tableChain(work.view, pageLen, entries);
  if (!entryChain.length) throw unsupported();
  // Index pages (flag 0x40) sit in the chain on real sticks — skip them like addPlaylist does.
  // Lenient read: Pioneer free/used often drifts. Compact restores a strict header.
  const states = entryChain
    .map((index) => readPageLenient(work.view, pageLen, index, ENTRIES))
    .filter((page): page is PageState => page !== null);
  if (!states.length) throw unsupported();

  const touched: PageState[] = [];
  for (const page of states) {
    let hit = false;
    for (let slot = 0; slot < page.slots; slot++) {
      const group = Math.floor(slot / 16);
      const bit = 1 << (slot % 16);
      if ((work.view.getUint16(presentAddress(pageLen, page.start, group), true) & bit) === 0) {
        continue;
      }
      const offset = work.view.getUint16(slotAddress(pageLen, page.start, slot), true);
      const row = page.start + HEAP + offset;
      if (work.view.getUint32(row + 8, true) === input.playlistId) {
        work.markAbsent(page, slot);
        hit = true;
      }
    }
    if (hit) touched.push(page);
  }
  for (const page of touched) work.compactPage(page, ENTRIES);

  const rows = input.trackIds.map((trackId, index) => {
    const row = new Uint8Array(12);
    const view = new DataView(row.buffer);
    view.setUint32(0, index + 1, true);
    view.setUint32(4, trackId, true);
    view.setUint32(8, input.playlistId, true);
    return row;
  });
  const writableStates = states.slice().reverse();
  place(work, entries, writableStates, rows);
  work.view.setUint32(0x14, work.sequence, true);
  finishPlaylistWrite(work);
  assertDensePlaylistEntries(work.view, input.playlistId, input.trackIds);
  const result: ReplacePlaylistResult = {
    buffer: work.toBuffer(),
    playlistId: input.playlistId,
    name: playlist.name,
    changedPages: [...work.changed].sort((a, b) => a - b),
    allocated: work.allocated,
  };
  verifyPdbReplacement(source, result.buffer, {
    playlistId: input.playlistId,
    name: playlist.name,
    trackIds: input.trackIds,
  });
  return result;
}

export type DeletePlaylistInput = {
  playlistId: number;
  kind: "playlist" | "history";
};

export type DeletePlaylistResult = {
  buffer: ArrayBuffer;
  playlistId: number;
  name: string;
  kind: "playlist" | "history";
  changedPages: number[];
};

type Drop = { state: PageState; slots: number[]; role: "owner" | "entries" };

function rowMatches(
  view: DataView,
  row: number,
  limit: number,
  type: number,
  input: DeletePlaylistInput,
): boolean {
  const { kind, playlistId } = input;
  if (kind === "playlist" && type === TREE) {
    if (row + 20 > limit) return false;
    return view.getUint32(row + 12, true) === playlistId && view.getUint32(row + 16, true) === 0;
  }
  if (kind === "playlist" && type === ENTRIES) {
    if (row + 12 > limit) return false;
    return view.getUint32(row + 8, true) === playlistId;
  }
  if (kind === "history" && type === HISTORY) {
    if (row + 4 > limit) return false;
    return view.getUint32(row, true) === playlistId;
  }
  if (kind === "history" && type === HISTORY_ENTRIES) {
    if (row + 8 > limit) return false;
    return view.getUint32(row + 4, true) === playlistId;
  }
  return false;
}

function slotsMatching(work: Work, page: PageState, type: number, input: DeletePlaylistInput): number[] {
  const slots: number[] = [];
  const limit = page.start + work.pageLen;
  for (let slot = 0; slot < page.slots; slot++) {
    const group = Math.floor(slot / 16);
    const bit = 1 << (slot % 16);
    if ((work.view.getUint16(presentAddress(work.pageLen, page.start, group), true) & bit) === 0) {
      continue;
    }
    const offset = work.view.getUint16(slotAddress(work.pageLen, page.start, slot), true);
    const row = page.start + HEAP + offset;
    if (rowMatches(work.view, row, limit, type, input)) slots.push(slot);
  }
  return slots;
}

/**
 * Removes one playlist or history list from the database.
 * Present bits are cleared, then each touched page is compacted so deleted
 * name bytes cannot linger in the heap and corrupt a later write.
 * Tracks, audio paths, and every other playlist stay. The input is not modified.
 */
export function deletePlaylistFromPdb(
  source: ArrayBuffer,
  input: DeletePlaylistInput,
): DeletePlaylistResult {
  assertSafeToWrite(new DataView(source));
  const library = parseRekordboxPdb(source.slice(0));
  const matches = library.playlists.filter(
    (item) => item.kind === input.kind && item.id === input.playlistId,
  );
  if (matches.length > 1) {
    throw new PdbWriteError(
      "exports.stickWrite.playlistAmbiguous",
      undefined,
      "Dieser Eintrag ist in der Stick-Datenbank nicht eindeutig. Es wurde nichts verändert.",
    );
  }
  if (matches.length !== 1) {
    throw new PdbWriteError(
      "exports.stickWrite.playlistMissing",
      undefined,
      "Dieser Eintrag steht nicht in der Stick-Datenbank. Es wurde nichts verändert.",
    );
  }
  const target = matches[0];
  const work = new Work(source);
  const { pageLen, tables } = readHeader(work.view);
  const wanted =
    input.kind === "playlist"
      ? [
          { table: tables.get(TREE), type: TREE, role: "owner" as const },
          { table: tables.get(ENTRIES), type: ENTRIES, role: "entries" as const },
        ]
      : [
          { table: tables.get(HISTORY), type: HISTORY, role: "owner" as const },
          { table: tables.get(HISTORY_ENTRIES), type: HISTORY_ENTRIES, role: "entries" as const },
        ];
  if (wanted.some((item) => !item.table)) throw unsupported();

  const drops: Drop[] = [];
  for (const item of wanted) {
    const table = item.table;
    if (!table) throw unsupported();
    const chain = tableChain(work.view, pageLen, table);
    if (!chain.length || chain.at(-1) !== table.last) throw unsupported();
    for (const index of chain) {
      const state = readPage(work.view, pageLen, index, item.type);
      if (!state) {
        const limit = index * pageLen + pageLen;
        const hit = presentRows(work.view, pageLen, index).some((row) =>
          rowMatches(work.view, row, limit, item.type, input),
        );
        if (hit) throw unsupported();
        continue;
      }
      const slots = slotsMatching(work, state, item.type, input);
      if (slots.length) drops.push({ state, slots, role: item.role });
    }
  }
  const owners = drops
    .filter((drop) => drop.role === "owner")
    .reduce((sum, drop) => sum + drop.slots.length, 0);
  if (owners < 1) throw unsupported();
  for (const drop of drops) {
    for (const slot of drop.slots) work.markAbsent(drop.state, slot);
  }
  const compacted = new Map<number, number>();
  for (const drop of drops) {
    if (compacted.has(drop.state.index)) continue;
    const type =
      drop.role === "owner"
        ? input.kind === "playlist"
          ? TREE
          : HISTORY
        : input.kind === "playlist"
          ? ENTRIES
          : HISTORY_ENTRIES;
    work.compactPage(drop.state, type);
    compacted.set(drop.state.index, type);
  }
  work.view.setUint32(0x14, work.sequence, true);
  finishPlaylistWrite(work);
  const result: DeletePlaylistResult = {
    buffer: work.toBuffer(),
    playlistId: target.id,
    name: target.name,
    kind: target.kind,
    changedPages: [...work.changed].sort((a, b) => a - b),
  };
  verifyPdbDeletion(source, result.buffer, {
    playlistId: target.id,
    kind: target.kind,
    name: target.name,
    changedPages: result.changedPages,
  });
  return result;
}

export type ExpectedUpdate = {
  playlistId: number;
  name: string;
  trackIds: number[];
  changedPages: number[];
  allocated: Allocation[];
};

function changedPageIndexes(before: Uint8Array, after: Uint8Array, pageLen: number): number[] {
  const shared = Math.min(before.length, after.length) / pageLen;
  const found: number[] = [];
  for (let page = 1; page < shared; page++) {
    const from = page * pageLen;
    for (let i = 0; i < pageLen; i++) {
      if (before[from + i] !== after[from + i]) {
        found.push(page);
        break;
      }
    }
  }
  for (let page = shared; page < after.length / pageLen; page++) found.push(page);
  return found;
}

function failed(detail: string): PdbWriteError {
  return new PdbWriteError(
    "exports.pdbWrite.verifyFailed",
    { detail },
    `Die Prüfung der neuen Stick-Datenbank ist fehlgeschlagen (${detail}).`,
  );
}

/**
 * Playlist data pages the writer touched must agree with themselves: page number,
 * row groups of 16, presence bits, and the heap the header claims.
 * A page that was already inconsistent and was not written is left for the player
 * as it was; a page this write changed has to pass or the write is refused.
 */
const WRITABLE_PAGE_TYPES = new Set([
  TRACKS,
  GENRES,
  ARTISTS,
  ALBUMS,
  KEYS,
  TREE,
  ENTRIES,
  ARTWORK,
]);

export function auditPdbPlaylistPages(buffer: ArrayBuffer, pageIndexes: number[]): void {
  auditPdbWrittenPages(buffer, pageIndexes, new Set([TREE, ENTRIES]));
}

function auditPdbWrittenPages(
  buffer: ArrayBuffer,
  pageIndexes: number[],
  allowed = WRITABLE_PAGE_TYPES,
): void {
  const view = new DataView(buffer);
  const { pageLen } = readHeader(view);
  if (pageLen < 0x40 || buffer.byteLength % pageLen !== 0) throw failed("page length");
  const pages = buffer.byteLength / pageLen;
  for (const page of pageIndexes) {
    if (page <= 0 || page >= pages) throw failed("page header");
    const start = page * pageLen;
    const type = view.getUint32(start + 8, true);
    if (!allowed.has(type)) throw failed("page type");
    if ((view.getUint8(start + 27) & 0x40) !== 0) continue;
    const state = readPage(view, pageLen, page, type);
    if (!state) throw failed("page header");
    assertRowHighWater(view, start, "page header");
    try {
      assertStringsStayInRows(view, pageLen, state, type);
    } catch {
      throw failed("page header");
    }
  }
}

export function verifyPdbReplacement(
  before: ArrayBuffer,
  after: ArrayBuffer,
  expected: Pick<ExpectedUpdate, "playlistId" | "name" | "trackIds">,
): void {
  const headerBefore = readHeader(new DataView(before));
  const headerAfter = readHeader(new DataView(after));
  if (headerBefore.pageLen !== headerAfter.pageLen || after.byteLength < before.byteLength) {
    throw failed("size");
  }
  const libBefore = parseRekordboxPdb(before.slice(0));
  const libAfter = parseRekordboxPdb(after.slice(0));
  if (JSON.stringify(libBefore.tracks) !== JSON.stringify(libAfter.tracks)) throw failed("tracks");
  if (libBefore.playlists.length !== libAfter.playlists.length) throw failed("playlist count");

  for (const old of libBefore.playlists) {
    const current = libAfter.playlists.find(
      (item) => item.kind === old.kind && item.id === old.id,
    );
    if (!current) throw failed("playlist identity");
    if (old.kind === "playlist" && old.id === expected.playlistId) {
      if (
        current.name !== expected.name ||
        current.path !== old.path ||
        current.trackIds.length !== expected.trackIds.length ||
        current.trackIds.some((id, index) => id !== expected.trackIds[index])
      ) {
        throw failed("replacement playlist");
      }
    } else if (JSON.stringify(current) !== JSON.stringify(old)) {
      throw failed("unrelated playlist");
    }
  }
  const sameNameBefore = libBefore.playlists.filter(
    (item) => item.kind === "playlist" && item.name === expected.name,
  ).length;
  const sameNameAfter = libAfter.playlists.filter(
    (item) => item.kind === "playlist" && item.name === expected.name,
  ).length;
  if (sameNameAfter !== sameNameBefore) throw failed("duplicate playlist");
  auditPdbPlaylistPages(after, changedPageIndexes(new Uint8Array(before), new Uint8Array(after), headerAfter.pageLen));
  try {
    assertDensePlaylistEntries(new DataView(after), expected.playlistId, expected.trackIds);
    assertPlaylistIndexes(new DataView(after));
  } catch {
    throw failed("replacement playlist");
  }
}

export type ExpectedDeletion = {
  playlistId: number;
  kind: "playlist" | "history";
  name: string;
  changedPages: number[];
};

/**
 * Throws unless `after` is `before` with one playlist or history list removed
 * and its pages compacted. Tracks and every other playlist stay. The file does
 * not shrink.
 */
export function verifyPdbDeletion(before: ArrayBuffer, after: ArrayBuffer, expected: ExpectedDeletion): void {
  if (before.byteLength !== after.byteLength) throw failed("size");
  const viewBefore = new DataView(before);
  const viewAfter = new DataView(after);
  const headerBefore = readHeader(viewBefore);
  const headerAfter = readHeader(viewAfter);
  if (headerBefore.pageLen !== headerAfter.pageLen) throw failed("page size");
  const pageLen = headerBefore.pageLen;
  const a = new Uint8Array(before);
  const b = new Uint8Array(after);
  for (let i = 0; i < pageLen; i++) {
    if (i >= 0x14 && i < 0x18) continue;
    if (a[i] !== b[i]) throw failed("header");
  }
  if (viewAfter.getUint32(0x14, true) <= viewBefore.getUint32(0x14, true)) throw failed("sequence");

  const actual = changedPageIndexes(a, b, pageLen);
  if (
    actual.length !== expected.changedPages.length ||
    actual.some((page, index) => page !== expected.changedPages[index])
  ) {
    throw failed("changed pages");
  }
  for (const page of expected.changedPages) verifyCompactedDeletePage(a, b, pageLen, page);

  const libBefore = parseRekordboxPdb(before.slice(0));
  const libAfter = parseRekordboxPdb(after.slice(0));
  if (JSON.stringify(libBefore.tracks) !== JSON.stringify(libAfter.tracks)) throw failed("tracks");
  if (libAfter.playlists.some((item) => item.kind === expected.kind && item.id === expected.playlistId)) {
    throw failed("still present");
  }
  if (libAfter.playlists.length !== libBefore.playlists.length - 1) throw failed("playlist count");
  for (const old of libBefore.playlists) {
    if (old.kind === expected.kind && old.id === expected.playlistId) {
      if (old.name !== expected.name) throw failed("name");
      continue;
    }
    const now = libAfter.playlists.find((item) => item.kind === old.kind && item.id === old.id);
    if (!now || JSON.stringify(now) !== JSON.stringify(old)) throw failed("unrelated playlist");
  }
  try {
    assertPlaylistIndexes(viewAfter);
  } catch {
    throw failed("playlist index");
  }
}

/** After compact-on-delete: fewer rows, packed heap, page still self-consistent. */
function verifyCompactedDeletePage(a: Uint8Array, b: Uint8Array, pageLen: number, page: number) {
  const start = page * pageLen;
  const viewA = new DataView(a.buffer, a.byteOffset, a.byteLength);
  const viewB = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (isIndexPage(viewB, start)) return;
  for (let i = 0; i < 0x10; i++) {
    if (a[start + i] !== b[start + i]) throw failed(`page ${page} header`);
  }
  const flagsA = a[start + 27] ?? 0;
  const flagsB = b[start + 27] ?? 0;
  if (flagsA !== flagsB && !((flagsA === 0x24 || flagsA === 0x34) && (flagsB === 0x24 || flagsB === 0x34))) {
    throw failed(`page ${page} flags`);
  }
  const packed = (view: DataView) =>
    view.getUint8(start + 24) | (view.getUint8(start + 25) << 8) | (view.getUint8(start + 26) << 16);
  const slotsOf = (view: DataView) => packed(view) & 0x1fff;
  const rowsOf = (view: DataView) => (packed(view) >> 13) & 0x7ff;
  if (rowsOf(viewB) >= rowsOf(viewA)) throw failed(`page ${page} rows`);
  if (slotsOf(viewB) !== rowsOf(viewB)) throw failed(`page ${page} slots`);
  if (viewB.getUint16(start + 0x1e, true) > viewA.getUint16(start + 0x1e, true)) {
    throw failed(`page ${page} heap`);
  }
  if (viewB.getUint16(start + 0x1c, true) < viewA.getUint16(start + 0x1c, true)) {
    throw failed(`page ${page} free`);
  }
  const type = viewB.getUint32(start + 8, true);
  if (!readPage(viewB, pageLen, page, type)) throw failed(`page ${page} consistency`);
  assertRowHighWater(viewB, start, `page ${page} rows`);
}

/**
 * Throws unless `after` is exactly `before` plus the one new playlist.
 * Pure, so the same check runs on the bytes read back from the stick.
 */
export function verifyPdbUpdate(
  before: ArrayBuffer,
  after: ArrayBuffer,
  expected: ExpectedUpdate,
): void {
  const a = new Uint8Array(before);
  const b = new Uint8Array(after);
  const viewBefore = new DataView(before);
  const viewAfter = new DataView(after);
  const { pageLen, tables } = readHeader(viewBefore);
  const afterHeader = readHeader(viewAfter);
  if (afterHeader.pageLen !== pageLen) throw failed("page size");
  const pagesBefore = a.length / pageLen;
  const pagesAfter = b.length / pageLen;
  if (pagesAfter < pagesBefore) throw failed("size");

  // Header page: only the sequence, the "next unused page" counter and the table entries
  // of tables that got a page may differ.
  const allowed = new Set<number>();
  for (let i = 0x14; i < 0x18; i++) allowed.add(i);
  if (expected.allocated.length) for (let i = 0x0c; i < 0x10; i++) allowed.add(i);
  for (const { table } of expected.allocated) {
    const entry = tables.get(table);
    if (!entry) throw failed("table");
    for (let i = 4; i < 8; i++) allowed.add(entry.at + i);
    for (let i = 12; i < 16; i++) allowed.add(entry.at + i);
  }
  for (let i = 0; i < pageLen; i++) {
    if (a[i] !== b[i] && !allowed.has(i)) throw failed("header");
  }
  if (viewAfter.getUint32(0x14, true) <= viewBefore.getUint32(0x14, true)) throw failed("sequence");
  const allocatedPages = new Set(expected.allocated.map((item) => item.page));
  const auditPages = [...allocatedPages];
  for (const page of expected.changedPages) {
    if (allocatedPages.has(page) || page <= 0 || page >= pagesAfter) continue;
    const start = page * pageLen;
    const type = viewAfter.getUint32(start + 8, true);
    if ((type === TREE || type === ENTRIES) && readPage(viewAfter, pageLen, page, type)) {
      auditPages.push(page);
    }
  }
  auditPdbPlaylistPages(after, auditPages);

  const changedSet = new Set(expected.changedPages);
  for (let page = 1; page < pagesBefore; page++) {
    const from = page * pageLen;
    if (changedSet.has(page)) {
      verifyChangedPage(a, b, pageLen, page, allocatedPages);
      continue;
    }
    for (let i = 0; i < pageLen; i++) {
      if (a[from + i] !== b[from + i]) throw failed(`page ${page}`);
    }
  }
  // New pages are either the announced allocation or still blank (spacers so
  // another table's empty candidate is not stolen).
  for (let page = pagesBefore; page < pagesAfter; page++) {
    if (allocatedPages.has(page)) continue;
    const from = page * pageLen;
    for (let i = 0; i < pageLen; i++) {
      if (b[from + i] !== 0) throw failed(`new page ${page}`);
    }
  }
  for (const item of expected.allocated) {
    if (item.page >= pagesBefore) continue;
    // A page that was blank inside the file.
    const from = item.page * pageLen;
    for (let i = 0; i < pageLen; i++) if (a[from + i] !== 0) throw failed(`reserved page ${item.page}`);
  }

  const libBefore = parseRekordboxPdb(before.slice(0));
  const libAfter = parseRekordboxPdb(after.slice(0));
  sameLibrary(libBefore, libAfter);

  const added = libAfter.playlists.filter(
    (playlist) =>
      !libBefore.playlists.some((old) => old.kind === playlist.kind && old.id === playlist.id),
  );
  if (added.length !== 1) throw failed("playlist count");
  const [playlist] = added;
  if (
    playlist.id !== expected.playlistId ||
    playlist.kind !== "playlist" ||
    playlist.name !== expected.name ||
    playlist.trackIds.length !== expected.trackIds.length ||
    playlist.trackIds.some((id, i) => id !== expected.trackIds[i])
  ) {
    throw failed("new playlist");
  }
  try {
    assertDensePlaylistEntries(viewAfter, expected.playlistId, expected.trackIds);
    assertPlaylistIndexes(viewAfter);
  } catch {
    throw failed("new playlist");
  }
}

function verifyChangedPage(
  a: Uint8Array,
  b: Uint8Array,
  pageLen: number,
  page: number,
  allocatedPages: Set<number>,
) {
  const start = page * pageLen;
  const viewA = new DataView(a.buffer, a.byteOffset, a.byteLength);
  const viewB = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const blank = a.subarray(start, start + pageLen).every((byte) => byte === 0);
  if (blank) return; // a reserved page that was taken: checked by the re-read below

  // Identity: page index and type. Next may change from 0 (Pioneer) or from a
  // dirty empty-candidate onto the page that was actually taken.
  for (let i = 0; i < 0x0c; i++) {
    if (a[start + i] !== b[start + i]) throw failed(`page ${page} header`);
  }
  const nextBefore = viewA.getUint32(start + 12, true);
  const nextAfter = viewB.getUint32(start + 12, true);
  const nextRetargeted = nextBefore !== nextAfter && allocatedPages.has(nextAfter);
  if (nextBefore !== nextAfter && nextBefore !== 0 && !nextRetargeted) {
    throw failed(`page ${page} header`);
  }
  if (isIndexPage(viewB, start)) return;
  const flagsA = a[start + 27] ?? 0;
  const flagsB = b[start + 27] ?? 0;
  if (flagsA !== flagsB && !((flagsA === 0x24 || flagsA === 0x34) && (flagsB === 0x24 || flagsB === 0x34))) {
    throw failed(`page ${page} flags`);
  }
  const slotsOf = (view: DataView) =>
    (view.getUint8(start + 24) | (view.getUint8(start + 25) << 8) | (view.getUint8(start + 26) << 16)) &
    0x1fff;
  const slotsBefore = slotsOf(viewA);
  const slotsAfter = slotsOf(viewB);
  if (slotsAfter < slotsBefore) throw failed(`page ${page} rows`);
  if (slotsAfter === slotsBefore) {
    if (nextBefore !== nextAfter && (nextBefore === 0 || nextRetargeted)) {
      for (let i = 0x10; i < pageLen; i++) {
        if (a[start + i] !== b[start + i]) throw failed(`page ${page} header`);
      }
      return;
    }
    throw failed(`page ${page} rows`);
  }
  const usedBefore = viewA.getUint16(start + 0x1e, true);

  // Old heap bytes stay exactly as they were.
  for (let i = HEAP; i < HEAP + usedBefore; i++) {
    if (a[start + i] !== b[start + i]) throw failed(`page ${page} heap`);
  }
  // Old rows keep their offset and stay present.
  for (let slot = 0; slot < slotsBefore; slot++) {
    const at = slotAddress(pageLen, start, slot);
    if (viewA.getUint16(at, true) !== viewB.getUint16(at, true)) throw failed(`page ${page} index`);
  }
  for (let group = 0; group < groupsFor(slotsBefore); group++) {
    const at = presentAddress(pageLen, start, group);
    const oldBits = viewA.getUint16(at, true);
    if ((viewB.getUint16(at, true) & oldBits) !== oldBits) throw failed(`page ${page} present`);
  }
  // The header must still describe the page exactly.
  const type = viewB.getUint32(start + 8, true);
  if (!readPage(viewB, pageLen, page, type)) throw failed(`page ${page} consistency`);
  assertRowHighWater(viewB, start, `page ${page} rows`);
}

function sameLibrary(before: PdbLibrary, after: PdbLibrary) {
  if (JSON.stringify(before.tracks) !== JSON.stringify(after.tracks)) throw failed("tracks");
  for (const old of before.playlists) {
    const now = after.playlists.find((item) => item.kind === old.kind && item.id === old.id);
    if (!now || JSON.stringify(now) !== JSON.stringify(old)) throw failed("playlists");
  }
}

export type ExpectedTrackUpdate = {
  tracks: { id: number; filePath: string }[];
  changedPages: number[];
  allocated: Allocation[];
};

/**
 * Throws unless `after` is `before` plus the announced tracks, with playlists
 * unchanged. Same page rules as a playlist append.
 */
export function verifyPdbTrackUpdate(
  before: ArrayBuffer,
  after: ArrayBuffer,
  expected: ExpectedTrackUpdate,
): void {
  const a = new Uint8Array(before);
  const b = new Uint8Array(after);
  const viewBefore = new DataView(before);
  const viewAfter = new DataView(after);
  const { pageLen, tables } = readHeader(viewBefore);
  const afterHeader = readHeader(viewAfter);
  if (afterHeader.pageLen !== pageLen) throw failed("page size");
  const pagesBefore = a.length / pageLen;
  const pagesAfter = b.length / pageLen;
  if (pagesAfter < pagesBefore) throw failed("size");

  const allowed = new Set<number>();
  for (let i = 0x14; i < 0x18; i++) allowed.add(i);
  if (expected.allocated.length) for (let i = 0x0c; i < 0x10; i++) allowed.add(i);
  for (const { table } of expected.allocated) {
    const entry = tables.get(table);
    if (!entry) throw failed("table");
    for (let i = 4; i < 8; i++) allowed.add(entry.at + i);
    for (let i = 12; i < 16; i++) allowed.add(entry.at + i);
  }
  for (let i = 0; i < pageLen; i++) {
    if (a[i] !== b[i] && !allowed.has(i)) throw failed("header");
  }
  if (viewAfter.getUint32(0x14, true) <= viewBefore.getUint32(0x14, true)) throw failed("sequence");
  const allocatedPages = new Set(expected.allocated.map((item) => item.page));
  const auditPages = [...allocatedPages];
  for (const page of expected.changedPages) {
    if (allocatedPages.has(page) || page <= 0 || page >= pagesAfter) continue;
    const start = page * pageLen;
    const type = viewAfter.getUint32(start + 8, true);
    if (WRITABLE_PAGE_TYPES.has(type) && readPage(viewAfter, pageLen, page, type)) {
      auditPages.push(page);
    }
  }
  auditPdbWrittenPages(after, auditPages);

  const changedSet = new Set(expected.changedPages);
  for (let page = 1; page < pagesBefore; page++) {
    const from = page * pageLen;
    if (changedSet.has(page)) {
      verifyChangedPage(a, b, pageLen, page, allocatedPages);
      continue;
    }
    for (let i = 0; i < pageLen; i++) {
      if (a[from + i] !== b[from + i]) throw failed(`page ${page}`);
    }
  }
  for (let page = pagesBefore; page < pagesAfter; page++) {
    if (allocatedPages.has(page)) continue;
    const from = page * pageLen;
    for (let i = 0; i < pageLen; i++) {
      if (b[from + i] !== 0) throw failed(`new page ${page}`);
    }
  }
  for (const item of expected.allocated) {
    if (item.page >= pagesBefore) continue;
    const from = item.page * pageLen;
    for (let i = 0; i < pageLen; i++) if (a[from + i] !== 0) throw failed(`reserved page ${item.page}`);
  }

  const libBefore = parseRekordboxPdb(before.slice(0));
  const libAfter = parseRekordboxPdb(after.slice(0));
  samePlaylists(libBefore, libAfter);
  if (libAfter.tracks.length !== libBefore.tracks.length + expected.tracks.length) {
    throw failed("track count");
  }
  for (const old of libBefore.tracks) {
    const now = libAfter.tracks.find((track) => track.id === old.id);
    if (!now || JSON.stringify(now) !== JSON.stringify(old)) throw failed("tracks");
  }
  for (const added of expected.tracks) {
    const now = libAfter.tracks.find((track) => track.id === added.id);
    if (!now || now.filePath !== added.filePath) throw failed("new track");
  }
}

function samePlaylists(before: PdbLibrary, after: PdbLibrary) {
  if (before.playlists.length !== after.playlists.length) throw failed("playlists");
  for (const old of before.playlists) {
    const now = after.playlists.find((item) => item.kind === old.kind && item.id === old.id);
    if (!now || JSON.stringify(now) !== JSON.stringify(old)) throw failed("playlists");
  }
}
