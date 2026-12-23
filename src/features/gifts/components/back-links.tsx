import type { BackLink } from "@/features/gifts/print/faces";

// The printed links made clickable: invisible areas over the ink, above the card's own hit
// area so a click opens the link instead of turning the card. A link over several lines
// stays one link with an area per line. `fileUrl` is null until the attached file is ready;
// its link then does nothing yet, but still keeps the tap from turning the card.
export function BackLinks({ links, fileUrl }: { links: BackLink[]; fileUrl: string | null }) {
  return links.map((link, index) => {
    const href = link.href ?? fileUrl ?? undefined;
    return (
      <a
        key={index}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        role="link"
        aria-label={link.label}
        aria-disabled={!href}
        className="group/link outline-none aria-disabled:cursor-progress"
      >
        {link.rects.map(({ x, y, w, h }) => (
          <span
            key={`${x}:${y}`}
            className="absolute rounded-xs group-focus-visible/link:outline-2 group-focus-visible/link:outline-border"
            style={{ left: x, top: y, width: w, height: h }}
          />
        ))}
      </a>
    );
  });
}
