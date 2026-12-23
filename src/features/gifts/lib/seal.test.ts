import { seal, sealFile, unseal, unsealFile } from "@/features/gifts/lib/seal";
import { describe, expect, test } from "bun:test";

const bytes = crypto.getRandomValues(new Uint8Array(50_000));

describe("an attached file", () => {
  test("opens with what the card's password unseals", async () => {
    const { file, data } = await sealFile(bytes, "application/pdf");
    const card = await seal({ file }, "tree-star-snow", 1000);
    const opened = await unseal<{ file: typeof file }>(card, "Tree Star Snow");
    const blob = await unsealFile(data, opened!.file);
    expect(blob.type).toBe("application/pdf");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
  });

  test("leaves no trace of itself in the card's public part", async () => {
    const { file } = await sealFile(bytes, "application/pdf");
    const card = JSON.stringify(await seal({ file }, "tree-star-snow", 1000));
    for (const secret of [file.id, file.key, file.type]) expect(card).not.toContain(secret);
  });

  test("stays shut with another file's key", async () => {
    const { data } = await sealFile(bytes, "application/pdf");
    const other = await sealFile(bytes, "application/pdf");
    expect(unsealFile(data, other.file)).rejects.toThrow();
  });
});
