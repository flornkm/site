import { openGift, openNewerGift } from "@/features/gifts/lib/open-gift";
import { retry } from "@/features/gifts/lib/retry";
import { seal, type StoredGift } from "@/features/gifts/lib/seal";
import { describe, expect, test } from "bun:test";

const cover = { paper: "#ffffff", ink: "#000000", title: "For You" };
const card = async (recipient: string, password: string): Promise<StoredGift> => ({
  ...(await seal({ recipient }, password, 1000)),
  cover,
});

describe("a card uploaded again while its page is open", () => {
  test("opens with the new password", async () => {
    const [old, latest] = [await card("Old", "old-password"), await card("New", "new-password")];
    expect(await openGift(old, "new-password")).toBeNull();
    const opened = await openNewerGift(old, "new-password", async () => latest);
    expect(opened?.gift.recipient).toBe("New");
    expect(opened?.sealed).toBe(latest);
  });

  test("stays shut with a wrong password, or when it's unchanged or gone", async () => {
    const [old, latest] = [await card("Old", "old-password"), await card("New", "new-password")];
    expect(await openNewerGift(old, "wrong-password", async () => latest)).toBeNull();
    expect(await openNewerGift(old, "old-password", async () => ({ ...old }))).toBeNull();
    expect(await openNewerGift(old, "old-password", async () => null)).toBeNull();
  });
});

describe("retry", () => {
  const failing = (times: number) => {
    let calls = 0;
    return async () => {
      calls++;
      if (calls <= times) throw new Error(`failed ${calls}`);
      return calls;
    };
  };

  test("gets past failures, then gives up with the last one", async () => {
    expect(await retry(failing(2), [0, 0])).toBe(3);
    expect(retry(failing(3), [0, 0])).rejects.toThrow("failed 3");
  });
});
