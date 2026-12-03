import { useCallback, useEffect, useRef, useState } from "react";

const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
const OPEN_MS = 300;
const CLOSE_MS = 220;

/** The inline image the dialog zooms out of. Two exist when a figure has a dark variant,
    so take whichever one is actually rendered. */
function visibleSource(trigger: HTMLElement | null) {
  const imgs = trigger?.querySelectorAll<HTMLImageElement>("[data-zoom-source]") ?? [];
  return Array.from(imgs).find((img) => img.getClientRects().length > 0) ?? null;
}

function onScreen(r: DOMRect) {
  return r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
}

/** The transform that maps the dialog's image onto the inline one. The card is scaled from
    its top-left corner, so the image's offset inside the card scales along with it. */
function flipTo(source: HTMLElement, target: HTMLElement, card: HTMLElement) {
  const s = source.getBoundingClientRect();
  const t = target.getBoundingClientRect();
  const c = card.getBoundingClientRect();
  if (!onScreen(s) || t.width === 0) return null;
  const k = s.width / t.width;
  const dx = s.left - c.left - k * (t.left - c.left);
  const dy = s.top - c.top - k * (t.top - c.top);
  return `translate(${dx}px, ${dy}px) scale(${k})`;
}

const FALLBACK = "scale(0.96)";

/** The dialog loads the full-size original, which may not be cached yet. Until it is, paint
    the inline rendition (already decoded) behind it so the zoom never shows an empty box. */
function paintPlaceholder(img: HTMLImageElement, source: HTMLImageElement | null) {
  if (img.complete && img.naturalWidth > 0) return;
  if (!source?.currentSrc) return;
  img.style.background = `url("${source.currentSrc}") center / contain no-repeat`;
  img.addEventListener("load", () => (img.style.background = ""), { once: true });
}

/**
 * Zooms a figure's dialog card out of the inline image and back into it. Only transform
 * and opacity animate (compositor-only), and the dialog stays open until the close
 * animation has finished, so Escape, backdrop clicks and clicks on the image all share
 * one exit path.
 */
export function useFigureZoom() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const backdrop = useRef<HTMLDivElement | null>(null);
  const decor = useRef<HTMLDivElement | null>(null);
  const image = useRef<HTMLImageElement | null>(null);
  const caption = useRef<HTMLDivElement | null>(null);
  const card = useRef<HTMLElement | null>(null);
  const hidden = useRef<HTMLElement | null>(null);
  const running = useRef<Animation[]>([]);
  const closing = useRef(false);
  const opened = useRef<HTMLElement | null>(null);

  const showSource = useCallback(() => {
    if (hidden.current) hidden.current.style.visibility = "";
    hidden.current = null;
  }, []);

  useEffect(() => showSource, [showSource]);

  const finishClose = useCallback(() => {
    showSource();
    running.current = [];
    closing.current = false;
    setOpen(false);
  }, [showSource]);

  const cardRef = useCallback((el: HTMLElement | null) => {
    card.current = el;
    // Ref callbacks can run twice for one mount (StrictMode); a second run would measure the
    // card mid-animation and start over from where it already is.
    if (!el || !image.current || el === opened.current) return;
    opened.current = el;
    const source = visibleSource(trigger.current);
    paintPlaceholder(image.current, source);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = source ? flipTo(source, image.current, el) : null;
    // fill "both" so a reversed (interrupted) open holds its start pose until unmount.
    const opts: KeyframeAnimationOptions = { duration: OPEN_MS, easing: EASE, fill: "both" };
    running.current = [
      el.animate(
        from
          ? [{ transform: from }, { transform: "none" }]
          : [
              { transform: FALLBACK, opacity: 0 },
              { transform: "none", opacity: 1 },
            ],
        opts,
      ),
      ...(decor.current
        ? [decor.current.animate([{ opacity: 0 }, { opacity: 1 }], { ...opts, duration: 180 })]
        : []),
    ];
    if (from && source) {
      source.style.visibility = "hidden";
      hidden.current = source;
    }
  }, []);

  const requestClose = useCallback(() => {
    const el = card.current;
    if (closing.current) return;
    if (!el || !image.current || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finishClose();
      return;
    }
    closing.current = true;

    // Interrupted mid-open: play the same animations back instead of jumping.
    const live = running.current.filter((a) => a.playState === "running");
    if (live.length > 0) {
      for (const a of live) a.reverse();
      const left = Math.max(1, Number(live[0].currentTime ?? 0));
      const fade: KeyframeAnimationOptions = { duration: left, easing: EASE, fill: "forwards" };
      backdrop.current?.animate([{ opacity: 1 }, { opacity: 0 }], fade);
      caption.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
        ...fade,
        duration: Math.min(left, 100),
      });
      live[0].finished.then(finishClose, finishClose);
      return;
    }

    const source = visibleSource(trigger.current);
    const to = source ? flipTo(source, image.current, el) : null;
    const opts: KeyframeAnimationOptions = { duration: CLOSE_MS, easing: EASE, fill: "forwards" };
    const anims = [
      el.animate(
        to
          ? [{ transform: "none" }, { transform: to }]
          : [
              { transform: "none", opacity: 1 },
              { transform: FALLBACK, opacity: 0 },
            ],
        opts,
      ),
    ];
    if (decor.current)
      anims.push(
        decor.current.animate([{ opacity: 1 }, { opacity: 0 }], { ...opts, duration: 150 }),
      );
    if (caption.current)
      anims.push(
        caption.current.animate([{ opacity: 1 }, { opacity: 0 }], { ...opts, duration: 100 }),
      );
    if (backdrop.current)
      anims.push(backdrop.current.animate([{ opacity: 1 }, { opacity: 0 }], opts));
    running.current = anims;
    anims[0].finished.then(finishClose, finishClose);
  }, [finishClose]);

  const onOpenChange = useCallback(
    (next: boolean) => {
      if (next) {
        closing.current = false;
        setOpen(true);
      } else requestClose();
    },
    [requestClose],
  );

  return { open, onOpenChange, requestClose, trigger, backdrop, decor, image, caption, cardRef };
}
