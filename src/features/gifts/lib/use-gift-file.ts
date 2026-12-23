import { unsealFile, type GiftFile } from "@/features/gifts/lib/seal";
import { getSealedFile } from "@/features/gifts/lib/sealed-gifts";
import { useEffect, useState } from "react";

// Fetched and decrypted as soon as the card opens rather than on the tap: a tab opened
// after waiting on the network is a popup to the browser, and gets blocked.
export function useGiftFile(collection: string, file: GiftFile | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    async function load(sealed: GiftFile) {
      const data = await getSealedFile({ data: { collection, id: sealed.id } });
      if (!data) throw new Error("The attached file is gone");
      const blob = await unsealFile(data, sealed);
      if (cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }
    load(file).catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl(null);
      setFailed(false);
    };
  }, [collection, file]);

  return { url, failed };
}
