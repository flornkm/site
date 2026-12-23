import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MAX_FILE_BYTES, readGiftFile } from "./gift-file";

let directory: string;
beforeAll(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "gift-file-"));
  fs.writeFileSync(path.join(directory, "voucher.PDF"), "%PDF-1.7");
  fs.writeFileSync(path.join(directory, "page.html"), "<script></script>");
  fs.writeFileSync(path.join(directory, "max.png"), new Uint8Array(MAX_FILE_BYTES));
  fs.writeFileSync(path.join(directory, "big.png"), new Uint8Array(MAX_FILE_BYTES + 1));
});
afterAll(() => fs.rmSync(directory, { recursive: true }));

describe("readGiftFile", () => {
  test("reads a file and its type, up to the limit", () => {
    expect(readGiftFile(directory, "voucher.PDF").type).toBe("application/pdf");
    expect(readGiftFile(directory, "max.png").bytes.length).toBe(MAX_FILE_BYTES);
  });

  test("refuses what can't be attached", () => {
    expect(() => readGiftFile(directory, "big.png")).toThrow("the limit is 3 MB");
    expect(() => readGiftFile(directory, "page.html")).toThrow("can't be attached");
    expect(() => readGiftFile(directory, "missing.pdf")).toThrow("isn't next to");
    expect(() => readGiftFile(directory, "../voucher.PDF")).toThrow("must be a file name");
  });
});
