/**
 * Writes one playlist into a rekordbox player library (exportLibrary.db).
 *
 * The file is SQLCipher 4: page size 4096, 80 reserved bytes, salt in the first
 * 16 bytes. Playlists land in `playlist` and `playlist_content`, joined to
 * `content` by path. When the file does not open as that database, the bytes
 * are left alone. master.db is never touched.
 */

import { anlzPathsMatch } from "@/lib/anlz-cues";

const PAGE = 4096;
const RESERVE = 80;
const IV_LEN = 16;
const HMAC_LEN = 64;
const SALT_LEN = 16;
const KDF_ITER = 256_000;
const HMAC_ITER = 2;
/** Documented device-library passphrase. It is not shown in the UI. */
const DEVICE_LIBRARY_KEY = "r8gddnr4k847830ar6cqzbkk0el6qytmb3trbbx805jm74vez64i5o8fnrqryqls";
const MAGIC = new Uint8Array([
  0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00,
]);

export type OneLibraryPlaylist = {
  name: string;
  paths: string[];
};

export type OneLibraryPlan =
  | { status: "written"; bytes: Uint8Array; trackCount: number }
  | { status: "untouched" };

type SqlStatement = {
  bind(values: readonly unknown[]): boolean;
  step(): boolean;
  get(): unknown[];
  free(): void;
};

type SqlDb = {
  run(sql: string, params?: readonly unknown[]): void;
  exec(sql: string): { columns: string[]; values: unknown[][] }[];
  prepare(sql: string): SqlStatement;
  export(): Uint8Array;
  close(): void;
};

type CipherKeys = {
  enc: CryptoKey;
  mac: CryptoKey;
};

const keyCache = new Map<string, Promise<CipherKeys>>();

function bytesOf(view: Uint8Array): ArrayBuffer {
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}

function webCrypto(): Crypto | null {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle || !cryptoApi.getRandomValues) return null;
  return cryptoApi;
}

function sameMac(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i]! ^ right[i]!;
  return diff === 0;
}

function hexSalt(salt: Uint8Array): string {
  return [...salt].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function keysFor(salt: Uint8Array): Promise<CipherKeys | null> {
  const cryptoApi = webCrypto();
  if (!cryptoApi || salt.length !== SALT_LEN) return null;
  const cacheKey = hexSalt(salt);
  const cached = keyCache.get(cacheKey);
  if (cached) return cached;
  const pending = deriveKeys(cryptoApi, salt.slice());
  keyCache.set(cacheKey, pending);
  try {
    return await pending;
  } catch (error) {
    keyCache.delete(cacheKey);
    throw error;
  }
}

async function deriveKeys(cryptoApi: Crypto, salt: Uint8Array): Promise<CipherKeys> {
  const passphrase = await cryptoApi.subtle.importKey(
    "raw",
    bytesOf(new TextEncoder().encode(DEVICE_LIBRARY_KEY)),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const encBits = await cryptoApi.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-512", salt: bytesOf(salt), iterations: KDF_ITER },
    passphrase,
    256,
  );
  const hmacSalt = salt.slice();
  for (let i = 0; i < hmacSalt.length; i++) hmacSalt[i] = hmacSalt[i]! ^ 0x3a;
  const encRaw = await cryptoApi.subtle.importKey("raw", encBits, "PBKDF2", false, ["deriveBits"]);
  const macBits = await cryptoApi.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-512", salt: bytesOf(hmacSalt), iterations: HMAC_ITER },
    encRaw,
    256,
  );
  const enc = await cryptoApi.subtle.importKey("raw", encBits, { name: "AES-CBC" }, false, [
    "encrypt",
    "decrypt",
  ]);
  const mac = await cryptoApi.subtle.importKey(
    "raw",
    macBits,
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  return { enc, mac };
}

/** AES-CBC with no padding. WebCrypto always pads, so the extra block is stripped. */
async function aesCbcRaw(
  cryptoApi: Crypto,
  key: CryptoKey,
  iv: Uint8Array,
  data: Uint8Array,
  mode: "encrypt" | "decrypt",
): Promise<Uint8Array> {
  if (data.length === 0 || data.length % 16 !== 0) throw new Error("block");
  const ivBytes = bytesOf(iv);
  if (mode === "encrypt") {
    const full = new Uint8Array(
      await cryptoApi.subtle.encrypt({ name: "AES-CBC", iv: ivBytes }, key, bytesOf(data)),
    );
    return full.slice(0, data.length);
  }
  const tailIv = data.slice(data.length - 16);
  const pad = new Uint8Array(16).fill(16);
  const padFull = new Uint8Array(
    await cryptoApi.subtle.encrypt({ name: "AES-CBC", iv: bytesOf(tailIv) }, key, bytesOf(pad)),
  );
  const joined = new Uint8Array(data.length + 16);
  joined.set(data, 0);
  joined.set(padFull.subarray(0, 16), data.length);
  return new Uint8Array(
    await cryptoApi.subtle.decrypt({ name: "AES-CBC", iv: ivBytes }, key, bytesOf(joined)),
  );
}

async function pageMac(key: CryptoKey, payload: Uint8Array, pageNo: number): Promise<Uint8Array> {
  const cryptoApi = webCrypto();
  if (!cryptoApi) throw new Error("crypto");
  const body = new Uint8Array(payload.length + 4);
  body.set(payload, 0);
  new DataView(body.buffer).setUint32(payload.length, pageNo, true);
  return new Uint8Array(await cryptoApi.subtle.sign("HMAC", key, bytesOf(body)));
}

function blankPage(page: Uint8Array): boolean {
  for (let i = 0; i < page.length; i++) if (page[i] !== 0) return false;
  return true;
}

async function decryptPage(
  cryptoApi: Crypto,
  file: Uint8Array,
  pageNo: number,
  keys: CipherKeys,
): Promise<Uint8Array | null> {
  const start = (pageNo - 1) * PAGE;
  const page = file.subarray(start, start + PAGE);
  if (page.length !== PAGE) return null;
  if (blankPage(page)) return new Uint8Array(PAGE);
  const offset = pageNo === 1 ? SALT_LEN : 0;
  const size = PAGE - RESERVE - offset;
  const ivAt = PAGE - RESERVE;
  const iv = page.slice(ivAt, ivAt + IV_LEN);
  const stored = page.slice(ivAt + IV_LEN, ivAt + IV_LEN + HMAC_LEN);
  const payload = page.slice(offset, ivAt + IV_LEN);
  const expected = await pageMac(keys.mac, payload, pageNo);
  if (!sameMac(expected, stored)) return null;
  const plain = await aesCbcRaw(cryptoApi, keys.enc, iv, page.slice(offset, offset + size), "decrypt");
  const out = new Uint8Array(PAGE);
  if (pageNo === 1) {
    out.set(MAGIC, 0);
    out.set(plain, SALT_LEN);
  } else {
    out.set(plain, 0);
  }
  return out;
}

async function encryptPage(
  cryptoApi: Crypto,
  logical: Uint8Array,
  pageNo: number,
  salt: Uint8Array,
  keys: CipherKeys,
): Promise<Uint8Array> {
  const out = new Uint8Array(PAGE);
  cryptoApi.getRandomValues(out.subarray(PAGE - RESERVE, PAGE - RESERVE + IV_LEN));
  const iv = out.slice(PAGE - RESERVE, PAGE - RESERVE + IV_LEN);
  const offset = pageNo === 1 ? SALT_LEN : 0;
  const size = PAGE - RESERVE - offset;
  const plain = pageNo === 1 ? logical.subarray(SALT_LEN, SALT_LEN + size) : logical.subarray(0, size);
  const cipher = await aesCbcRaw(cryptoApi, keys.enc, iv, plain, "encrypt");
  if (pageNo === 1) out.set(salt, 0);
  out.set(cipher, offset);
  const mac = await pageMac(keys.mac, out.subarray(offset, PAGE - RESERVE + IV_LEN), pageNo);
  out.set(mac, PAGE - RESERVE + IV_LEN);
  return out;
}

function headerReserve(logical: Uint8Array): number | null {
  if (logical.length < PAGE || logical.length % PAGE !== 0) return null;
  for (let i = 0; i < MAGIC.length; i++) if (logical[i] !== MAGIC[i]) return null;
  const view = new DataView(logical.buffer, logical.byteOffset, logical.byteLength);
  if (view.getUint16(16) !== PAGE) return null;
  return logical[20] ?? null;
}

/** Decrypts a player library. Returns null when the file is not this SQLCipher database. */
export async function decryptOneLibrary(file: Uint8Array): Promise<Uint8Array | null> {
  const cryptoApi = webCrypto();
  if (!cryptoApi || file.length < PAGE || file.length % PAGE !== 0) return null;
  const salt = file.slice(0, SALT_LEN);
  const keys = await keysFor(salt);
  if (!keys) return null;
  const pages = file.length / PAGE;
  const out = new Uint8Array(file.length);
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const page = await decryptPage(cryptoApi, file, pageNo, keys);
    if (!page) return null;
    out.set(page, (pageNo - 1) * PAGE);
  }
  if (headerReserve(out) !== RESERVE) return null;
  return out;
}

/** Encrypts a decrypted player library with the salt already stored in the file. */
export async function encryptOneLibrary(logical: Uint8Array, salt: Uint8Array): Promise<Uint8Array | null> {
  const cryptoApi = webCrypto();
  if (!cryptoApi || headerReserve(logical) !== RESERVE || salt.length !== SALT_LEN) return null;
  const keys = await keysFor(salt);
  if (!keys) return null;
  const pages = logical.length / PAGE;
  const out = new Uint8Array(logical.length);
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const page = logical.subarray((pageNo - 1) * PAGE, pageNo * PAGE);
    if (blankPage(page)) continue;
    const sealed = await encryptPage(cryptoApi, page, pageNo, salt, keys);
    out.set(sealed, (pageNo - 1) * PAGE);
  }
  return out;
}

async function loadSql() {
  const initSqlJs = (await import("sql.js")).default;
  const locateFile = (file: string) => {
    if (typeof window !== "undefined") return "/sql-wasm.wasm";
    return `${process.cwd()}/node_modules/sql.js/dist/${file}`;
  };
  return initSqlJs({ locateFile });
}

async function openDb(bytes?: Uint8Array): Promise<SqlDb> {
  const SQL = await loadSql();
  return new SQL.Database(bytes) as unknown as SqlDb;
}

function quoteIdent(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error("ident");
  return `"${name}"`;
}

function findTable(names: string[], wanted: string): string | null {
  return names.find((name) => name.toLowerCase() === wanted.toLowerCase()) ?? null;
}

function columnNames(db: SqlDb, table: string): string[] {
  const rows = db.exec(`PRAGMA table_info(${quoteIdent(table)})`);
  return (rows[0]?.values ?? []).map((row) => String(row[1]));
}

function sqlTime(date: Date): string {
  const p = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(
    date.getMinutes(),
  )}:${p(date.getSeconds())}`;
}

function nextNumber(values: string[]): number {
  let max = 0;
  for (const value of values) {
    if (/^\d+$/.test(value)) max = Math.max(max, Number(value));
  }
  return max + 1;
}

function rowsOf(db: SqlDb, sql: string, params: readonly unknown[] = []): unknown[][] {
  const statement = db.prepare(sql);
  try {
    statement.bind(params);
    const rows: unknown[][] = [];
    while (statement.step()) rows.push(statement.get());
    return rows;
  } finally {
    statement.free();
  }
}

function contentPath(folder: string, fileName: string): string {
  const folderKey = folder.replaceAll("\\", "/");
  const fileKey = fileName.replaceAll("\\", "/").replace(/^\/+/, "");
  if (!folderKey) return fileName;
  if (!fileKey) return folder;
  if (folderKey.toLowerCase().endsWith(fileKey.toLowerCase())) return folder;
  return `${folder.replace(/[\\/]+$/, "")}/${fileKey}`;
}

function matchContent(rows: { id: string; path: string }[], filePath: string): string | null {
  if (!filePath) return null;
  const hits = rows.filter((row) => row.path && anlzPathsMatch(filePath, row.path));
  if (hits.length !== 1) return null;
  return hits[0]!.id;
}

function ensureContentRows(
  db: SqlDb,
  table: string,
  columns: string[],
  paths: string[],
  existing: { id: string; path: string }[],
): { id: string; path: string }[] {
  const template = selectTemplateRow(db, table, columns);
  const idCol = column(columns, "content_id") ?? column(columns, "ID");
  if (!template || !idCol) return existing;
  const pathCol = column(columns, "path");
  const folderCol = column(columns, "FolderPath");
  const fileCol = column(columns, "FileNameL");
  const titleCol = column(columns, "Title") ?? column(columns, "title");
  const uuidCol = column(columns, "UUID");
  let serial = nextNumber(existing.map((row) => row.id));
  const rows = existing.slice();
  for (const filePath of paths) {
    if (!filePath || matchContent(rows, filePath)) continue;
    const id = String(serial);
    serial += 1;
    const fileName = filePath.replaceAll("\\", "/").split("/").pop() ?? filePath;
    const folder = filePath.replaceAll("\\", "/").replace(/\/[^/]+$/, "");
    insertRow(
      db,
      table,
      columns,
      cloneRow(template, {
        [idCol]: id,
        ...(pathCol ? { [pathCol]: filePath } : {}),
        ...(folderCol ? { [folderCol]: folder } : {}),
        ...(fileCol ? { [fileCol]: fileName } : {}),
        ...(titleCol ? { [titleCol]: fileName.replace(/\.[^.]+$/, "") } : {}),
        ...(uuidCol ? { [uuidCol]: crypto.randomUUID() } : {}),
      }),
    );
    rows.push({ id, path: filePath });
  }
  return rows;
}

function insertRow(db: SqlDb, table: string, columns: string[], values: Record<string, string | number | null>) {
  const used = columns.filter((column) => Object.prototype.hasOwnProperty.call(values, column));
  if (!used.length) throw new Error("columns");
  const sql = `INSERT INTO ${quoteIdent(table)} (${used.map(quoteIdent).join(", ")}) VALUES (${used
    .map(() => "?")
    .join(", ")})`;
  db.run(
    sql,
    used.map((column) => values[column] ?? null),
  );
}

function sqlValue(value: unknown): string | number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "number" || typeof value === "string") return value;
  if (typeof value === "bigint") return Number(value);
  return String(value);
}

function selectTemplateRow(
  db: SqlDb,
  table: string,
  columns: string[],
): Record<string, string | number | null> | null {
  if (!columns.length) return null;
  const rows = rowsOf(
    db,
    `SELECT ${columns.map(quoteIdent).join(", ")} FROM ${quoteIdent(table)} LIMIT 1`,
  );
  if (!rows.length) return null;
  const values: Record<string, string | number | null> = {};
  for (let i = 0; i < columns.length; i++) {
    values[columns[i]!] = sqlValue(rows[0]![i]);
  }
  return values;
}

/** Root marker used by Device Library (0) and by rekordbox's own playlist table ("root"). */
function isRootParent(parent: string | number | null): boolean {
  if (parent == null) return true;
  const text = String(parent).trim().toLowerCase();
  return text === "" || text === "0" || text === "root";
}

function rootParentValue(
  rows: { attribute: string | number | null; parent: string | number | null }[],
): string | number | null {
  const roots = rows.filter((row) => isRootParent(row.parent));
  const playlist = roots.find(
    (row) => row.attribute === 0 || row.attribute === "0" || row.attribute == null,
  );
  if (playlist) return playlist.parent;
  if (roots.length) return roots[0]!.parent;
  return 0;
}

/**
 * A new list is always a playlist at the root. Cloning the first row would copy a
 * folder flag, a parent inside "Sets", another list's artwork, or its UUID, and
 * rekordbox 7.3 would then merge the two libraries into different trees.
 */
function newPlaylistIdentity(
  db: SqlDb,
  table: string,
  columns: string[],
): Record<string, string | number | null> {
  const attributeCol = column(columns, "attribute");
  const parentCol = column(columns, "playlist_id_parent") ?? column(columns, "ParentID");
  const idCol = column(columns, "playlist_id") ?? column(columns, "ID");
  const overrides: Record<string, string | number | null> = {};
  if (attributeCol) overrides[attributeCol] = 0;
  if (parentCol && idCol) {
    const selected = [
      quoteIdent(idCol),
      attributeCol ? quoteIdent(attributeCol) : "0",
      quoteIdent(parentCol),
    ].join(", ");
    const rows = rowsOf(db, `SELECT ${selected} FROM ${quoteIdent(table)}`).map((row) => ({
      attribute: attributeCol ? sqlValue(row[1]) : 0,
      parent: sqlValue(row[2]),
    }));
    overrides[parentCol] = rootParentValue(rows);
  }
  const imageCol = column(columns, "image_id") ?? column(columns, "ImageID");
  if (imageCol) overrides[imageCol] = null;
  const uuidCol = column(columns, "UUID");
  if (uuidCol) overrides[uuidCol] = crypto.randomUUID();
  return overrides;
}

function cloneRow(
  template: Record<string, string | number | null>,
  overrides: Record<string, string | number | null>,
): Record<string, string | number | null> {
  return { ...template, ...overrides };
}

function column(list: string[], wanted: string): string | null {
  return list.find((name) => name.toLowerCase() === wanted.toLowerCase()) ?? null;
}

/**
 * Device Library Plus: `playlist`, `playlist_content`, `content`.
 * Returns null when this file is not that schema.
 */
export type OneLibraryOptions = {
  /** Insert content rows for playlist paths that are not in the player library yet. */
  createMissingContent?: boolean;
};

function applyDevicePlaylists(
  db: SqlDb,
  names: string[],
  playlists: OneLibraryPlaylist[],
  options?: OneLibraryOptions,
): OneLibraryPlan | null {
  const playlistTable = findTable(names, "playlist");
  const linkTable = findTable(names, "playlist_content");
  const contentTable = findTable(names, "content");
  if (!playlistTable || !linkTable || !contentTable) return null;

  const playlistCols = columnNames(db, playlistTable);
  const linkCols = columnNames(db, linkTable);
  const contentCols = columnNames(db, contentTable);
  const contentIdCol = column(contentCols, "content_id");
  const pathCol = column(contentCols, "path");
  const playlistIdCol = column(playlistCols, "playlist_id");
  const playlistNameCol = column(playlistCols, "name");
  const linkPlaylistCol = column(linkCols, "playlist_id");
  const linkContentCol = column(linkCols, "content_id");
  const linkSeqCol = column(linkCols, "sequenceNo");
  if (
    !contentIdCol ||
    !pathCol ||
    !playlistIdCol ||
    !playlistNameCol ||
    !linkPlaylistCol ||
    !linkContentCol ||
    !linkSeqCol
  ) {
    return { status: "untouched" };
  }

  const contentRows = ensureContentRows(
    db,
    contentTable,
    contentCols,
    options?.createMissingContent ? playlists.flatMap((playlist) => playlist.paths) : [],
    rowsOf(
      db,
      `SELECT ${quoteIdent(contentIdCol)}, ${quoteIdent(pathCol)} FROM ${quoteIdent(contentTable)}`,
    ).map((row) => ({ id: String(row[0] ?? ""), path: String(row[1] ?? "") })),
  );
  const existing = rowsOf(
    db,
    `SELECT ${quoteIdent(playlistIdCol)}, ${quoteIdent(playlistNameCol)} FROM ${quoteIdent(playlistTable)}`,
  ).map((row) => ({ id: String(row[0] ?? ""), name: String(row[1] ?? "") }));

  const planned = playlists.map((playlist) => ({
    name: playlist.name,
    paths: playlist.paths,
    contentIds: playlist.paths.map((filePath) => matchContent(contentRows, filePath)),
  }));
  if (
    planned.some(
      (playlist) =>
        !playlist.paths.length ||
        playlist.contentIds.some((id) => !id) ||
        playlist.contentIds.length !== playlist.paths.length,
    )
  ) {
    return { status: "untouched" };
  }
  if (planned.some((playlist) => existing.filter((row) => row.name === playlist.name).length > 1)) {
    return { status: "untouched" };
  }
  const playlistTemplate = selectTemplateRow(db, playlistTable, playlistCols);
  const linkTemplate = selectTemplateRow(db, linkTable, linkCols);
  if (!playlistTemplate || !linkTemplate) return { status: "untouched" };

  const seqCol = column(playlistCols, "sequenceNo");
  let playlistSerial = nextNumber(existing.map((row) => row.id));
  let sequence = seqCol
    ? nextNumber(
        rowsOf(db, `SELECT ${quoteIdent(seqCol)} FROM ${quoteIdent(playlistTable)}`).map((row) =>
          String(row[0] ?? ""),
        ),
      )
    : 1;

  const written: { name: string; id: string; contentIds: string[] }[] = [];
  for (const playlist of planned) {
    const contentIds = playlist.contentIds.filter((id): id is string => Boolean(id));
    const sameName = existing.filter((row) => row.name === playlist.name);
    let playlistId = sameName[0]?.id ?? "";
    if (!playlistId) {
      playlistId = String(playlistSerial);
      playlistSerial += 1;
      insertRow(
        db,
        playlistTable,
        playlistCols,
        cloneRow(playlistTemplate, {
          [playlistIdCol]: playlistId,
          [playlistNameCol]: playlist.name,
          ...(seqCol ? { [seqCol]: sequence } : {}),
          ...newPlaylistIdentity(db, playlistTable, playlistCols),
        }),
      );
      sequence += 1;
      existing.push({ id: playlistId, name: playlist.name });
    } else {
      db.run(`DELETE FROM ${quoteIdent(linkTable)} WHERE ${quoteIdent(linkPlaylistCol)} = ?`, [playlistId]);
    }
    contentIds.forEach((contentId, index) => {
      insertRow(
        db,
        linkTable,
        linkCols,
        cloneRow(linkTemplate, {
          [linkPlaylistCol]: playlistId,
          [linkContentCol]: contentId,
          [linkSeqCol]: index + 1,
        }),
      );
    });
    written.push({ name: playlist.name, id: playlistId, contentIds });
  }

  for (const playlist of written) {
    const found = rowsOf(
      db,
      `SELECT ${quoteIdent(linkContentCol)} FROM ${quoteIdent(linkTable)} WHERE ${quoteIdent(linkPlaylistCol)} = ? ORDER BY ${quoteIdent(linkSeqCol)}`,
      [playlist.id],
    ).map((row) => String(row[0] ?? ""));
    const name = rowsOf(
      db,
      `SELECT ${quoteIdent(playlistNameCol)} FROM ${quoteIdent(playlistTable)} WHERE ${quoteIdent(playlistIdCol)} = ?`,
      [playlist.id],
    );
    if (name.length !== 1 || String(name[0]?.[0] ?? "") !== playlist.name) return { status: "untouched" };
    if (found.length !== playlist.contentIds.length || found.some((id, index) => id !== playlist.contentIds[index])) {
      return { status: "untouched" };
    }
  }
  const bytes = db.export();
  const trackCount = written.reduce((sum, playlist) => sum + playlist.contentIds.length, 0);
  return { status: "written", bytes, trackCount };
}

/**
 * Inserts playlists into an already decrypted player library.
 * Returns the original status when the schema or the paths do not match.
 */
export async function applyOneLibraryPlaylists(
  sqliteBytes: Uint8Array,
  playlists: OneLibraryPlaylist[],
  now = new Date(),
  options?: OneLibraryOptions,
): Promise<OneLibraryPlan> {
  if (!playlists.length) return { status: "untouched" };
  const db = await openDb(sqliteBytes.slice());
  try {
    const tables = db.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0]?.values.map((row) =>
      String(row[0]),
    );
    const names = tables ?? [];
    const device = applyDevicePlaylists(db, names, playlists, options);
    if (device) return device;
    const playlistTable = findTable(names, "djmdPlaylist");
    const songTable = findTable(names, "djmdSongPlaylist");
    const contentTable = findTable(names, "djmdContent");
    if (!playlistTable || !songTable || !contentTable) return { status: "untouched" };

    const playlistCols = columnNames(db, playlistTable);
    const songCols = columnNames(db, songTable);
    const contentCols = columnNames(db, contentTable);
    const col = (list: string[], wanted: string) =>
      list.find((name) => name.toLowerCase() === wanted.toLowerCase()) ?? null;
    const idCol = col(contentCols, "ID");
    const folderCol = col(contentCols, "FolderPath");
    const fileCol = col(contentCols, "FileNameL");
    const playlistIdCol = col(playlistCols, "ID");
    const playlistNameCol = col(playlistCols, "Name");
    const songPlaylistCol = col(songCols, "PlaylistID");
    const songContentCol = col(songCols, "ContentID");
    const songTrackCol = col(songCols, "TrackNo");
    const songIdCol = col(songCols, "ID");
    if (!idCol || (!folderCol && !fileCol) || !playlistIdCol || !playlistNameCol || !songPlaylistCol || !songContentCol || !songTrackCol || !songIdCol) {
      return { status: "untouched" };
    }

    const selectPath = [quoteIdent(idCol), folderCol ? quoteIdent(folderCol) : "''", fileCol ? quoteIdent(fileCol) : "''"].join(
      ", ",
    );
    const contentRows = ensureContentRows(
      db,
      contentTable,
      contentCols,
      options?.createMissingContent ? playlists.flatMap((playlist) => playlist.paths) : [],
      rowsOf(db, `SELECT ${selectPath} FROM ${quoteIdent(contentTable)}`).map((row) => ({
        id: String(row[0] ?? ""),
        path: contentPath(folderCol ? String(row[1] ?? "") : "", fileCol ? String(row[2] ?? "") : ""),
      })),
    );

    const existing = rowsOf(
      db,
      `SELECT ${quoteIdent(playlistIdCol)}, ${quoteIdent(playlistNameCol)} FROM ${quoteIdent(playlistTable)}`,
    ).map((row) => ({ id: String(row[0] ?? ""), name: String(row[1] ?? "") }));

    const stamp = sqlTime(now);
    let playlistSerial = nextNumber(existing.map((row) => row.id));
    let songSerial = nextNumber(
      rowsOf(db, `SELECT ${quoteIdent(songIdCol)} FROM ${quoteIdent(songTable)}`).map((row) => String(row[0] ?? "")),
    );
    const usnCols = [playlistTable, songTable].flatMap((table) => {
      const columns = table === playlistTable ? playlistCols : songCols;
      return ["usn", "rb_local_usn"].flatMap((name) => {
        const found = col(columns, name);
        return found ? [{ table, column: found }] : [];
      });
    });
    let usn = 1;
    for (const item of usnCols) {
      const values = rowsOf(db, `SELECT ${quoteIdent(item.column)} FROM ${quoteIdent(item.table)}`).map((row) =>
        String(row[0] ?? ""),
      );
      usn = Math.max(usn, nextNumber(values));
    }

    const playlistTemplate = selectTemplateRow(db, playlistTable, playlistCols);
    const songTemplate = selectTemplateRow(db, songTable, songCols);
    if (!playlistTemplate || !songTemplate) return { status: "untouched" };

    const written: { name: string; id: string; contentIds: string[] }[] = [];
    for (const playlist of playlists) {
      if (!playlist.paths.length) return { status: "untouched" };
      const contentIds = playlist.paths.map((filePath) => matchContent(contentRows, filePath));
      if (contentIds.some((id) => !id) || contentIds.length !== playlist.paths.length) {
        return { status: "untouched" };
      }
      const ids = contentIds.filter((id): id is string => Boolean(id));
      const sameName = existing.filter((row) => row.name === playlist.name);
      if (sameName.length > 1) return { status: "untouched" };
      let playlistId = sameName[0]?.id ?? "";
      if (!playlistId) {
        playlistId = String(playlistSerial);
        playlistSerial += 1;
        const seqCol = col(playlistCols, "Seq");
        const seq = seqCol
          ? nextNumber(
              rowsOf(db, `SELECT ${quoteIdent(seqCol)} FROM ${quoteIdent(playlistTable)}`).map((row) =>
                String(row[0] ?? ""),
              ),
            )
          : 1;
        insertRow(
          db,
          playlistTable,
          playlistCols,
          cloneRow(playlistTemplate, {
            [playlistIdCol]: playlistId,
            [playlistNameCol]: playlist.name,
            ...(seqCol ? { [seqCol]: seq } : {}),
            ...(col(playlistCols, "usn") ? { [col(playlistCols, "usn")!]: usn } : {}),
            ...newPlaylistIdentity(db, playlistTable, playlistCols),
            ...(col(playlistCols, "rb_local_usn") ? { [col(playlistCols, "rb_local_usn")!]: usn } : {}),
            ...(col(playlistCols, "created_at") ? { [col(playlistCols, "created_at")!]: stamp } : {}),
            ...(col(playlistCols, "updated_at") ? { [col(playlistCols, "updated_at")!]: stamp } : {}),
          }),
        );
        usn += 1;
        existing.push({ id: playlistId, name: playlist.name });
      } else {
        const sets: string[] = [];
        const params: unknown[] = [];
        const touch = (column: string | null, value: string | number) => {
          if (!column) return;
          sets.push(`${quoteIdent(column)} = ?`);
          params.push(value);
        };
        touch(col(playlistCols, "updated_at"), stamp);
        touch(col(playlistCols, "usn"), usn);
        touch(col(playlistCols, "rb_local_usn"), usn);
        if (sets.length) {
          params.push(playlistId);
          db.run(
            `UPDATE ${quoteIdent(playlistTable)} SET ${sets.join(", ")} WHERE ${quoteIdent(playlistIdCol)} = ?`,
            params,
          );
          usn += 1;
        }
        db.run(`DELETE FROM ${quoteIdent(songTable)} WHERE ${quoteIdent(songPlaylistCol)} = ?`, [playlistId]);
      }

      ids.forEach((contentId, index) => {
        const songId = String(songSerial);
        songSerial += 1;
        const rowUsn = usn;
        usn += 1;
        insertRow(
          db,
          songTable,
          songCols,
          cloneRow(songTemplate, {
            [songIdCol]: songId,
            [songPlaylistCol]: playlistId,
            [songContentCol]: contentId,
            [songTrackCol]: index + 1,
            ...(col(songCols, "UUID") ? { [col(songCols, "UUID")!]: crypto.randomUUID() } : {}),
            ...(col(songCols, "usn") ? { [col(songCols, "usn")!]: rowUsn } : {}),
            ...(col(songCols, "rb_local_usn") ? { [col(songCols, "rb_local_usn")!]: rowUsn } : {}),
            ...(col(songCols, "created_at") ? { [col(songCols, "created_at")!]: stamp } : {}),
            ...(col(songCols, "updated_at") ? { [col(songCols, "updated_at")!]: stamp } : {}),
          }),
        );
      });
      written.push({ name: playlist.name, id: playlistId, contentIds: ids });
    }

    if (!written.length) return { status: "untouched" };
    for (const playlist of written) {
      const found = rowsOf(
        db,
        `SELECT ${quoteIdent(songContentCol)} FROM ${quoteIdent(songTable)} WHERE ${quoteIdent(songPlaylistCol)} = ? ORDER BY ${quoteIdent(songTrackCol)}`,
        [playlist.id],
      ).map((row) => String(row[0] ?? ""));
      const name = rowsOf(
        db,
        `SELECT ${quoteIdent(playlistNameCol)} FROM ${quoteIdent(playlistTable)} WHERE ${quoteIdent(playlistIdCol)} = ?`,
        [playlist.id],
      );
      if (name.length !== 1 || String(name[0]?.[0] ?? "") !== playlist.name) return { status: "untouched" };
      if (found.length !== playlist.contentIds.length || found.some((id, index) => id !== playlist.contentIds[index])) {
        return { status: "untouched" };
      }
    }
    const bytes = db.export();
    const trackCount = written.reduce((sum, playlist) => sum + playlist.contentIds.length, 0);
    return { status: "written", bytes, trackCount };
  } catch {
    return { status: "untouched" };
  } finally {
    db.close();
  }
}

async function playlistLanded(
  logical: Uint8Array,
  playlists: OneLibraryPlaylist[],
  trackCount: number,
): Promise<boolean> {
  const db = await openDb(logical);
  try {
    const names = db.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0]?.values.map((row) =>
      String(row[0]),
    );
    const tableNames = names ?? [];
    const device = Boolean(findTable(tableNames, "playlist") && findTable(tableNames, "playlist_content"));
    const playlistTable = device
      ? findTable(tableNames, "playlist")
      : findTable(tableNames, "djmdPlaylist");
    const songTable = device
      ? findTable(tableNames, "playlist_content")
      : findTable(tableNames, "djmdSongPlaylist");
    if (!playlistTable || !songTable) return false;
    const playlistCols = columnNames(db, playlistTable);
    const songCols = columnNames(db, songTable);
    const nameCol = playlistCols.find((name) => name.toLowerCase() === "name");
    const idCol = playlistCols.find((name) =>
      device ? name.toLowerCase() === "playlist_id" : name.toLowerCase() === "id",
    );
    const songPlaylistCol = songCols.find((name) =>
      device ? name.toLowerCase() === "playlist_id" : name.toLowerCase() === "playlistid",
    );
    if (!nameCol || !idCol || !songPlaylistCol) return false;
    let seen = 0;
    for (const playlist of playlists) {
      if (!playlist.paths.length) return false;
      const rows = rowsOf(
        db,
        `SELECT ${quoteIdent(idCol)} FROM ${quoteIdent(playlistTable)} WHERE ${quoteIdent(nameCol)} = ?`,
        [playlist.name],
      );
      if (rows.length !== 1) return false;
      const songs = rowsOf(
        db,
        `SELECT 1 FROM ${quoteIdent(songTable)} WHERE ${quoteIdent(songPlaylistCol)} = ?`,
        [rows[0]?.[0]],
      );
      if (songs.length !== playlist.paths.length) return false;
      seen += songs.length;
    }
    return seen === trackCount && trackCount > 0;
  } catch {
    return false;
  } finally {
    db.close();
  }
}

/**
 * Builds the next player-library file. The input buffer is never modified.
 * A file that cannot be opened comes back as untouched.
 */
export async function updateOneLibrary(
  fileBytes: Uint8Array,
  playlists: OneLibraryPlaylist[],
  now = new Date(),
  options?: OneLibraryOptions,
): Promise<OneLibraryPlan> {
  const original = fileBytes.slice();
  try {
    const logical = await decryptOneLibrary(original);
    if (!logical) return { status: "untouched" };
    const applied = await applyOneLibraryPlaylists(logical, playlists, now, options);
    if (applied.status !== "written") return { status: "untouched" };
    if (headerReserve(applied.bytes) !== RESERVE) return { status: "untouched" };
    const sealed = await encryptOneLibrary(applied.bytes, original.slice(0, SALT_LEN));
    if (!sealed) return { status: "untouched" };
    const check = await decryptOneLibrary(sealed);
    if (!check || headerReserve(check) !== RESERVE) return { status: "untouched" };
    if (!(await playlistLanded(check, playlists, applied.trackCount))) return { status: "untouched" };
    return { status: "written", bytes: sealed, trackCount: applied.trackCount };
  } catch {
    return { status: "untouched" };
  }
}

export type OneLibraryRemoval =
  | { status: "removed"; bytes: Uint8Array }
  | { status: "absent"; bytes: Uint8Array }
  | { status: "untouched" }
  | { status: "ambiguous" };

/**
 * Removes named playlists from an encrypted player library.
 * `untouched` means the file could not be edited. `ambiguous` means one name
 * matches more than one row, so nothing is deleted.
 */
export async function removeOneLibraryPlaylists(
  fileBytes: Uint8Array,
  names: string[],
): Promise<OneLibraryRemoval> {
  const wanted = [...new Set(names.map((name) => name.trim()).filter(Boolean))];
  if (!wanted.length) return { status: "untouched" };
  const original = fileBytes.slice();
  try {
    const logical = await decryptOneLibrary(original);
    if (!logical) return { status: "untouched" };
    const applied = await applyOneLibraryRemoval(logical, wanted);
    if (applied === "unknown") return { status: "untouched" };
    if (applied === "ambiguous") return { status: "ambiguous" };
    if (applied === "absent") return { status: "absent", bytes: original };
    if (headerReserve(applied) !== RESERVE) return { status: "untouched" };
    const sealed = await encryptOneLibrary(applied, original.slice(0, SALT_LEN));
    if (!sealed) return { status: "untouched" };
    const check = await decryptOneLibrary(sealed);
    if (!check || headerReserve(check) !== RESERVE) return { status: "untouched" };
    if (!(await playlistNamesGone(check, wanted))) return { status: "untouched" };
    return { status: "removed", bytes: sealed };
  } catch {
    return { status: "untouched" };
  }
}

type RemovalApply = Uint8Array | "absent" | "unknown" | "ambiguous";

async function applyOneLibraryRemoval(logical: Uint8Array, names: string[]): Promise<RemovalApply> {
  const db = await openDb(logical.slice());
  try {
    const tables =
      db.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0]?.values.map((row) => String(row[0])) ??
      [];
    const playlistTable = findTable(tables, "playlist") ?? findTable(tables, "djmdPlaylist");
    const linkTable = findTable(tables, "playlist_content") ?? findTable(tables, "djmdSongPlaylist");
    if (!playlistTable || !linkTable) return "unknown";
    const playlistCols = columnNames(db, playlistTable);
    const linkCols = columnNames(db, linkTable);
    const idCol = column(playlistCols, "playlist_id") ?? column(playlistCols, "ID");
    const nameCol = column(playlistCols, "name");
    const linkPlaylistCol = column(linkCols, "playlist_id") ?? column(linkCols, "PlaylistID");
    if (!idCol || !nameCol || !linkPlaylistCol) return "unknown";
    const rows = rowsOf(
      db,
      `SELECT ${quoteIdent(idCol)}, ${quoteIdent(nameCol)} FROM ${quoteIdent(playlistTable)}`,
    ).map((row) => ({ id: String(row[0] ?? ""), name: String(row[1] ?? "") }));
    const wanted = new Set(names);
    for (const name of wanted) {
      if (rows.filter((row) => row.name === name).length > 1) return "ambiguous";
    }
    const hits = rows.filter((row) => wanted.has(row.name));
    if (!hits.length) return "absent";
    const kept = rows.filter((row) => !wanted.has(row.name));
    for (const hit of hits) {
      db.run(`DELETE FROM ${quoteIdent(linkTable)} WHERE ${quoteIdent(linkPlaylistCol)} = ?`, [hit.id]);
      db.run(`DELETE FROM ${quoteIdent(playlistTable)} WHERE ${quoteIdent(idCol)} = ?`, [hit.id]);
    }
    const after = rowsOf(
      db,
      `SELECT ${quoteIdent(idCol)}, ${quoteIdent(nameCol)} FROM ${quoteIdent(playlistTable)}`,
    ).map((row) => ({ id: String(row[0] ?? ""), name: String(row[1] ?? "") }));
    if (after.some((row) => wanted.has(row.name))) return "unknown";
    if (after.length !== kept.length) return "unknown";
    for (const row of kept) {
      if (!after.some((item) => item.id === row.id && item.name === row.name)) return "unknown";
    }
    return db.export();
  } catch {
    return "unknown";
  } finally {
    db.close();
  }
}

async function playlistNamesGone(logical: Uint8Array, names: string[]): Promise<boolean> {
  const db = await openDb(logical);
  try {
    const tables =
      db.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0]?.values.map((row) => String(row[0])) ??
      [];
    const playlistTable = findTable(tables, "playlist") ?? findTable(tables, "djmdPlaylist");
    if (!playlistTable) return false;
    const nameCol = column(columnNames(db, playlistTable), "name");
    if (!nameCol) return false;
    const wanted = new Set(names);
    const left = rowsOf(db, `SELECT ${quoteIdent(nameCol)} FROM ${quoteIdent(playlistTable)}`).map((row) =>
      String(row[0] ?? ""),
    );
    return left.every((name) => !wanted.has(name));
  } catch {
    return false;
  } finally {
    db.close();
  }
}
