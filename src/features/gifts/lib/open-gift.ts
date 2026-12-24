import { unseal, type StoredGift } from "@/features/gifts/lib/seal";
import type { Gift } from "@/features/gifts/types";

export type OpenedGift = { sealed: StoredGift; gift: Gift; password: string };

export async function openGift(sealed: StoredGift, password: string): Promise<OpenedGift | null> {
  const gift = await unseal<Gift>(sealed, password);
  return gift && { sealed, gift, password };
}

// Uploading the gifts again can change a card's password and always changes its file's id,
// so a page that was already open holds a card that no longer matches either.
export async function openNewerGift(
  known: StoredGift,
  password: string,
  fetchLatest: () => Promise<StoredGift | null>,
): Promise<OpenedGift | null> {
  const latest = await fetchLatest();
  if (!latest || latest.data === known.data) return null;
  return openGift(latest, password);
}
