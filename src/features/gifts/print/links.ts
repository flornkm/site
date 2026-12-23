// Links in the text of a card: a bare https:// address, or [words](https://address).
// Wrapping only ever moves whitespace around, so a link is kept as a range of the text's
// non-space characters and found again in whichever lines those ended up on.
// A null href stands for the file attached to the card.
export type TextLink = { href: string | null; label: string; start: number; end: number };
export type LinkRun = { line: number; from: number; to: number };

const LINK = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/\S+/g;
const TRAILING_PUNCTUATION = /[.,;:!?)"'»“”’…]+$/;

const inkLength = (text: string) => text.replace(/\s+/g, "").length;

export function parseLinks(source: string): { text: string; links: TextLink[] } {
  const links: TextLink[] = [];
  let text = "";
  let last = 0;
  for (const match of source.matchAll(LINK)) {
    const [whole, words, address] = match;
    const label = words ?? whole.replace(TRAILING_PUNCTUATION, "");
    text += source.slice(last, match.index);
    const start = inkLength(text);
    text += label;
    links.push({ href: address ?? label, label, start, end: inkLength(text) });
    last = match.index + (address ? whole : label).length;
  }
  return { text: text + source.slice(last), links };
}

// The text as a whole, linking to the card's file.
export function fileLink(text: string): { text: string; links: TextLink[] } {
  return { text, links: [{ href: null, label: text, start: 0, end: inkLength(text) }] };
}

export function linkRuns(lines: string[], { start, end }: TextLink): LinkRun[] {
  const runs: LinkRun[] = [];
  let ink = 0;
  lines.forEach((text, line) => {
    let from = -1;
    let to = -1;
    for (let i = 0; i < text.length; i++) {
      if (/\s/.test(text[i])) continue;
      if (ink >= start && ink < end) {
        if (from === -1) from = i;
        to = i + 1;
      }
      ink++;
    }
    if (from !== -1) runs.push({ line, from, to });
  });
  return runs;
}
