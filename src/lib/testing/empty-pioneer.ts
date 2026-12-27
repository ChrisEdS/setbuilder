import { readFileSync } from "node:fs";

/** Real Pioneer USB skeleton: valid DeviceSQL header, 20 tables, 0 rows. */
export function emptyPioneerPdb(): ArrayBuffer {
  const bytes = readFileSync(new URL("./empty-pioneer-export.pdb", import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}
