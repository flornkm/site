import { linkPassword } from "@/features/gifts/lib/link-password";
import { expect, test } from "bun:test";

test("reads the password from a link's fragment", () => {
  expect(linkPassword("#tree-star-snow")).toBe("tree-star-snow");
  expect(linkPassword("#tree%20star")).toBe("tree star");
  expect(linkPassword("#100%sure")).toBe("100%sure");
  expect(linkPassword("")).toBe("");
});
