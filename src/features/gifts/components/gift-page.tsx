import { CardScene } from "@/features/gifts/components/card-scene";
import { CssCard } from "@/features/gifts/components/css-card";
import { PasswordForm } from "@/features/gifts/components/password-form";
import { useCardSize } from "@/features/gifts/lib/layout";
import { clearLinkPassword, linkPassword } from "@/features/gifts/lib/link-password";
import { openGift, openNewerGift, type OpenedGift } from "@/features/gifts/lib/open-gift";
import type { StoredGift } from "@/features/gifts/lib/seal";
import { getSealedGift } from "@/features/gifts/lib/sealed-gifts";
import { useGiftFile } from "@/features/gifts/lib/use-gift-file";
import { DEFAULT_HINT } from "@/features/gifts/types";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";

// A reload reopens without the gate, and so does a link that carries the password.
function savedPasswords(storageKey: string): string[] {
  if (typeof window === "undefined") return [];
  return [linkPassword(window.location.hash), sessionStorage.getItem(storageKey) ?? ""].filter(
    Boolean,
  );
}

const FILE_FAILED = "The attachment didn't load. Reload the page to try again.";

// The room's light comes from above and to the left, a little different on each visit:
// its direction across the table, in degrees (counter-clockwise from the right).
function randomLightAngle(): number {
  return 115 + Math.random() * 45;
}

export function GiftPage({
  sealed,
  collection,
  id,
  year,
}: {
  sealed: StoredGift;
  collection: string;
  id: string;
  year: string;
}) {
  const size = useCardSize();
  const storageKey = `gift:${collection}/${id}`;
  const [opened, setOpened] = useState<OpenedGift | null>(null);
  const gift = opened?.gift ?? null;
  const file = useGiftFile(collection, id, opened, setOpened);
  const [lightAngle] = useState(randomLightAngle);
  const [webgl, setWebgl] = useState(true);
  // While a saved password is being checked the field stays hidden, so a returning
  // visitor never sees it flash up and vanish.
  const [resuming, setResuming] = useState(() => savedPasswords(storageKey).length > 0);

  async function tryUnseal(password: string): Promise<boolean> {
    const fetchLatest = () => getSealedGift({ data: { collection, id } });
    const result =
      (await openGift(sealed, password)) ??
      (await openNewerGift(sealed, password, fetchLatest).catch(() => null));
    if (!result) return false;
    sessionStorage.setItem(storageKey, password);
    setOpened(result);
    return true;
  }

  useEffect(() => {
    const candidates = savedPasswords(storageKey);
    let cancelled = false;
    void Promise.all(candidates.map((candidate) => openGift(sealed, candidate))).then((results) => {
      if (cancelled) return;
      const result = results.find((candidate) => candidate !== null);
      if (result) {
        sessionStorage.setItem(storageKey, result.password);
        setOpened(result);
      }
      clearLinkPassword();
      setResuming(false);
    });
    return () => {
      cancelled = true;
    };
  }, [sealed, storageKey]);

  if (!size) return <div className="fixed inset-0 bg-background" />;

  const password = (
    <AnimatePresence>
      {gift || resuming ? null : (
        <motion.div
          key="password"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
        >
          <PasswordForm onUnseal={tryUnseal} aside={size.aside} />
        </motion.div>
      )}
    </AnimatePresence>
  );

  const hint = gift && (file.failed ? FILE_FAILED : (gift.hint ?? DEFAULT_HINT));
  const card = {
    size,
    cover: (opened?.sealed ?? sealed).cover,
    gift,
    hint,
    fileUrl: file.url,
    year,
  };
  return (
    <div className="fixed inset-0 overflow-hidden bg-background">
      {webgl ? (
        <CardScene {...card} lightAngle={lightAngle} onUnsupported={() => setWebgl(false)}>
          {password}
        </CardScene>
      ) : (
        <CssCard {...card}>{password}</CssCard>
      )}
    </div>
  );
}
