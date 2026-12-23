import type { BackLink } from "@/features/gifts/print/faces";

// The printed links made clickable: invisible areas over the ink, above the card's own hit
// area so a click opens the link instead of turning the card. A link over several lines
// stays one link with an area per line.
export function BackLinks({ links }: { links: BackLink[] }) {
  return links.map((link, index) => (
    <a
      key={index}
      href={link.href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={link.label}
      className="group/link outline-none"
    >
      {link.rects.map(({ x, y, w, h }) => (
        <span
          key={`${x}:${y}`}
          className="absolute rounded-xs group-focus-visible/link:outline-2 group-focus-visible/link:outline-border"
          style={{ left: x, top: y, width: w, height: h }}
        />
      ))}
    </a>
  ));
}
