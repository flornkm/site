import { openNewerGift, type OpenedGift } from "@/features/gifts/lib/open-gift";
import { retry } from "@/features/gifts/lib/retry";
import { unsealFile } from "@/features/gifts/lib/seal";
import { getSealedFile, getSealedGift } from "@/features/gifts/lib/sealed-gifts";
import { useEffect, useState } from "react";

// Fetched and decrypted as soon as the card opens rather than on the tap: a tab opened
// after waiting on the network is a popup to the browser, and gets blocked.
export function useGiftFile(
  collection: string,
  id: string,
  opened: OpenedGift | null,
  // Must be stable. Gets the current card when the opened one's file has been replaced.
  onNewer: (newer: OpenedGift) => void,
) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const file = opened?.gift.gift?.file;
    if (!opened || !file) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    async function load({ sealed, password }: OpenedGift, attached: NonNullable<typeof file>) {
      const data = await retry(() => getSealedFile({ data: { collection, id: attached.id } }));
      if (cancelled) return;
      if (!data) {
        const newer = await retry(() =>
          openNewerGift(sealed, password, () => getSealedGift({ data: { collection, id } })),
        );
        if (cancelled) return;
        if (!newer) throw new Error("The attached file is gone");
        onNewer(newer);
        return;
      }
      const blob = await unsealFile(data, attached);
      if (cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }
    load(opened, file).catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl(null);
      setFailed(false);
    };
  }, [collection, id, opened, onNewer]);

  return { url, failed };
}
