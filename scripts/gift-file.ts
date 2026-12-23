// The file attached to a gift: its name in the JSON, the file itself in the same folder.
import fs from "node:fs";
import path from "node:path";

// What a browser can show in a tab of its own. No HTML or SVG: they could run scripts there.
const TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

// Vercel cuts responses at 4.5 MB, and base64 adds a third.
export const MAX_FILE_BYTES = 3 * 1024 * 1024;

export function readGiftFile(directory: string, name: string) {
  if (name !== path.basename(name)) {
    throw new Error(`"${name}" must be a file name; the file sits next to the gift's JSON`);
  }
  const type = TYPES[path.extname(name).toLowerCase()];
  if (!type) {
    throw new Error(`"${name}" can't be attached; use one of ${Object.keys(TYPES).join(", ")}`);
  }
  const file = path.join(directory, name);
  if (!fs.existsSync(file)) throw new Error(`"${name}" isn't next to the gift's JSON`);
  const bytes = new Uint8Array(fs.readFileSync(file));
  if (bytes.length > MAX_FILE_BYTES) {
    const size = (bytes.length / 1024 / 1024).toFixed(1);
    throw new Error(`"${name}" is ${size} MB; the limit is ${MAX_FILE_BYTES / 1024 / 1024} MB`);
  }
  return { bytes, type };
}
