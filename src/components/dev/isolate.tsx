import { Tooltip, TooltipContent, TooltipTrigger } from "@flornkm/ui/components/tooltip";
import { cn } from "@/lib/utils";
import { useRouterState } from "@tanstack/react-router";
import { IconArrowUpRight } from "central-icons/IconArrowUpRight";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

/* Dev only: an arrow on every demo opens it alone in a new tab, centred at the size
   it has on the page over a plain white background, for screen recordings. The new tab is the same
   page with #isolate=<id>; a hash, so neither the router's search validation nor SSR sees it.
   Render all of this behind `import.meta.env.DEV` so none of it ships. */

function readTarget() {
  return new URLSearchParams(window.location.hash.slice(1)).get("isolate");
}

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export function useIsolateTarget(): string | null {
  return useSyncExternalStore(subscribe, readTarget, () => null);
}

/* The server can't see the hash, so an #isolate tab would paint the whole article until hydration
   lifts the demo out. This runs first in <head> and hides the page until IsolatedStage mounts; the
   timeout reveals it anyway when the id matches nothing. */
export function IsolateHead() {
  return (
    <>
      <style>{"html[data-isolating]{visibility:hidden}"}</style>
      <script
        dangerouslySetInnerHTML={{
          __html: `if(/[#&]isolate=/.test(location.hash)){var d=document.documentElement.dataset;d.isolating="";setTimeout(function(){delete d.isolating},2000)}`,
        }}
      />
    </>
  );
}

// Styled like the copy button on code blocks. A real link, so cmd- and middle-click work too.
export function IsolateButton({ id, className }: { id: string; className?: string }) {
  // The bare path: the query could reopen a dialog behind the isolated view.
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <div className={cn("not-prose relative z-20", className)}>
      <Tooltip>
        <TooltipTrigger
          render={
            <a
              href={`${pathname}#isolate=${encodeURIComponent(id)}`}
              target="_blank"
              rel="noopener"
              aria-label="Open alone in a new tab"
              className={cn(
                "grid size-6 shrink-0 cursor-pointer place-items-center",
                "rounded-lg text-quaternary transition-colors hover:bg-black/5 hover:text-tertiary dark:hover:bg-white/6",
                "active:bg-black/8 active:duration-0 dark:active:bg-white/9",
                "outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                "touch-manipulation select-none",
              )}
            />
          }
        >
          <IconArrowUpRight aria-hidden className="size-4" />
        </TooltipTrigger>
        <TooltipContent>{"Open alone"}</TooltipContent>
      </Tooltip>
    </div>
  );
}

// `data-block-scroll` locks the page underneath (see globals.css).
export function IsolatedStage({
  children,
  ref,
}: {
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}) {
  useLayoutEffect(() => {
    delete document.documentElement.dataset.isolating;
  }, []);
  return (
    <div
      ref={ref}
      data-block-scroll
      className="fixed inset-0 z-[1000] grid place-items-center bg-white"
    >
      {children}
    </div>
  );
}

// Top-level article figures are the demos; media figures opt out with `data-no-isolate`.
function collectFigures(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>("figure.not-prose:not([data-no-isolate])")].filter(
    (figure) => !figure.parentElement?.closest("figure"),
  );
}

const MARGIN = 32;

/* Pins the figure over the stage at the width it had in the column, its frame outline dropped.
   Returns a function that puts it back. */
function liftFigure(figure: HTMLElement) {
  const previous = figure.getAttribute("style");
  const { width } = figure.getBoundingClientRect();
  Object.assign(figure.style, {
    position: "fixed",
    inset: "0",
    margin: "auto",
    width: `${width}px`,
    height: "fit-content",
    zIndex: "1001",
    outline: "none",
  });

  // Controls pinned to the frame's bottom with mt-auto (mode toggles, keycaps) move up to sit a
  // fixed gap under the demo. The height is then locked and they go back to auto, so they stay
  // put while the demo above them grows or shrinks during a recording.
  const controls = [...figure.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.classList.contains("mt-auto"),
  );
  if (controls.length > 0) {
    figure.style.minHeight = "0px";
    for (const control of controls) control.style.marginTop = `${MARGIN}px`;
    figure.style.height = `${figure.offsetHeight}px`;
    for (const control of controls) control.style.marginTop = "";
  }

  // A demo taller than the window is scaled down to fit rather than cut off.
  const fit = () => {
    const room = Math.min(
      (window.innerHeight - 2 * MARGIN) / figure.offsetHeight,
      (window.innerWidth - 2 * MARGIN) / figure.offsetWidth,
    );
    figure.style.scale = room < 1 ? String(room) : "";
  };
  fit();
  window.addEventListener("resize", fit);

  return () => {
    window.removeEventListener("resize", fit);
    if (previous === null) figure.removeAttribute("style");
    else figure.setAttribute("style", previous);
  };
}

/* A demo with its own background (one that switches to dark, say) paints the whole stage with it.
   Its colour is copied every frame for a moment after each class or style change, so the stage
   follows the demo's own transition instead of jumping to the end of it. */
function followBackground(figure: HTMLElement, stage: HTMLElement) {
  let frame = 0;
  let until = 0;
  const copy = () => {
    const color = getComputedStyle(figure).backgroundColor;
    stage.style.backgroundColor = color === "rgba(0, 0, 0, 0)" ? "" : color;
    if (performance.now() < until) frame = requestAnimationFrame(copy);
  };
  const follow = () => {
    until = performance.now() + 600;
    cancelAnimationFrame(frame);
    copy();
  };
  follow();
  const observer = new MutationObserver(follow);
  observer.observe(figure, { attributes: true, attributeFilter: ["class", "style"] });
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}

/* Wraps an article's content. Each demo figure gets the arrow, and with #isolate=<n> the nth one is
   lifted out of the article onto the stage. The figures belong to the MDX tree, so they are found
   in the DOM, not passed in. */
export function DemoIsolation({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [figures, setFigures] = useState<HTMLElement[]>([]);
  const target = useIsolateTarget();

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const sync = () =>
      setFigures((current) => {
        const next = collectFigures(element);
        const same = next.length === current.length && next.every((f, i) => f === current[i]);
        return same ? current : next;
      });
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(element, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const isolated = target === null ? undefined : figures[Number(target)];

  // The arrows need a positioned figure to sit in its corner.
  useEffect(() => {
    if (isolated) return;
    const statics = figures.filter((figure) => getComputedStyle(figure).position === "static");
    for (const figure of statics) figure.style.position = "relative";
    return () => {
      for (const figure of statics) figure.style.position = "";
    };
  }, [figures, isolated]);

  // Layout effects, so the lifted demo is in place on the first frame the page is shown.
  useLayoutEffect(() => {
    if (!isolated || !stage.current) return;
    const drop = liftFigure(isolated);
    const unfollow = followBackground(isolated, stage.current);
    return () => {
      unfollow();
      drop();
    };
  }, [isolated]);

  return (
    <div ref={root}>
      {children}
      {isolated && <IsolatedStage ref={stage} />}
      {!isolated &&
        figures.map((figure, index) =>
          createPortal(
            <IsolateButton id={String(index)} className="absolute top-2 right-2" />,
            figure,
            index,
          ),
        )}
    </div>
  );
}
