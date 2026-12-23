import { fileLink, linkRuns, parseLinks, type TextLink } from "@/features/gifts/print/links";
import {
  UPRIGHT,
  SERIF,
  createSheet,
  finishSheet,
  typeSize,
  type PaperAssets,
} from "@/features/gifts/print/paper";
import type { GiftCover } from "@/features/gifts/lib/seal";
import type { Gift } from "@/features/gifts/types";

// The two printed faces of the card. One stock, one ink, one size: the text upright,
// the labels beside it in a lighter italic, so the italic stays a detail.

// `ring`: a 1px hairline just inside the edge, so the card holds its outline against the
// page in either theme (black at 10% in light, white at 10% in dark).
export type FaceSize = { w: number; h: number; scale: number; ring: string };

// A link printed on the back, with the areas (CSS px of the face) that open it.
export type BackLink = {
  href: TextLink["href"];
  label: string;
  rects: { x: number; y: number; w: number; h: number }[];
};

type Block = { lines: string[]; links: TextLink[] };

const LABEL_ALPHA = 0.55;
// How far a link's clickable area reaches past its ink, in CSS px, so a thumb can hit it.
// Any taller and it would cover the ink of a link on the line above.
const LINK_REACH = { x: 8, y: 4 };

// Six columns inside a margin, on a baseline grid of the text size. Positions are in CSS px
// of the face.
function grid(w: number, h: number, size = typeSize(w)) {
  const unit = w / 100;
  const leading = Math.round(size * 1.38 * 2) / 2;
  const margin = 7 * unit;
  const gutter = 2.4 * unit;
  const column = (w - 2 * margin - 5 * gutter) / 6;
  const x = (col: number) => margin + col * (column + gutter);
  const span = (from: number, to: number) => x(to) + column - x(from);
  // The first baseline sits one cap height under the top margin, the last on the bottom one.
  const top = margin + size * 0.7;
  const rows = Math.floor((h - margin - top) / leading);
  const baseline = (row: number) => top + row * leading;
  return { size, leading, margin, x, span, rows, baseline, w, h };
}

// A word wider than the column (a link, a long code) is broken where it has to be.
function splitLong(ctx: CanvasRenderingContext2D, word: string, maxWidth: number): string[] {
  const parts: string[] = [];
  let part = "";
  for (const char of word) {
    if (part && ctx.measureText(part + char).width > maxWidth) {
      parts.push(part);
      part = "";
    }
    part += char;
  }
  return [...parts, part];
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  const words = text.split(/\s+/).flatMap((word) => splitLong(ctx, word, maxWidth));
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return pretty(ctx, lines, maxWidth);
}

// Like CSS text-wrap: pretty. A paragraph never ends on a lone word or a stub of a line:
// words move down from the line above until the last line holds its own.
function pretty(ctx: CanvasRenderingContext2D, lines: string[], maxWidth: number): string[] {
  const out = [...lines];
  for (let moves = 0; moves < 3 && out.length > 1; moves++) {
    const last = out[out.length - 1];
    const above = out[out.length - 2].split(" ");
    if (above.length < 3) break;
    if (last.includes(" ") && ctx.measureText(last).width >= maxWidth / 3) break;
    const moved = `${above[above.length - 1]} ${last}`;
    if (ctx.measureText(moved).width > maxWidth) break;
    out[out.length - 2] = above.slice(0, -1).join(" ");
    out[out.length - 1] = moved;
  }
  return out;
}

function ring(ctx: CanvasRenderingContext2D, { w, h, ring }: FaceSize) {
  ctx.strokeStyle = ring;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
}

// The text in upright Wagram, set a little tight; details in the italic, unspaced.
function textType(ctx: CanvasRenderingContext2D, size: number) {
  ctx.font = `400 ${size}px ${UPRIGHT}`;
  ctx.letterSpacing = `${-0.03 * size}px`;
}

function detailType(ctx: CanvasRenderingContext2D, size: number) {
  ctx.font = `italic 400 ${size}px ${SERIF}`;
  ctx.letterSpacing = "0px";
}

function setType(ctx: CanvasRenderingContext2D, size: number, cover: GiftCover) {
  textType(ctx, size);
  ctx.fillStyle = cover.ink;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  // No halo: the ink is printed into the stock, not floating over it.
}

export function drawFront(cover: GiftCover, face: FaceSize, assets: PaperAssets) {
  const { w, h } = face;
  const sheet = createSheet(w, h, face.scale, cover.paper);
  const { ctx } = sheet;
  const size = typeSize(w);
  setType(ctx, size, cover);
  // The name on the front stays in the italic.
  detailType(ctx, size);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = wrap(ctx, cover.title, w * 0.84);
  const leading = size * 1.05;
  lines.forEach((line, index) => {
    ctx.fillText(line, w / 2, h / 2 + (index - (lines.length - 1) / 2) * leading);
  });
  finishSheet(sheet, 0, assets);
  ring(ctx, face);
  return sheet.canvas;
}

// Before the password the back is blank stock: nothing of the message exists yet.
export function drawBack(
  cover: GiftCover,
  gift: Gift | null,
  year: string,
  size: FaceSize,
  assets: PaperAssets,
): { canvas: HTMLCanvasElement; links: BackLink[] } {
  const sheet = createSheet(size.w, size.h, size.scale, cover.paper);
  const links = gift ? printBack(sheet.ctx, cover, gift, year, size) : [];
  finishSheet(sheet, 1, assets);
  ring(sheet.ctx, size);
  return { canvas: sheet.canvas, links };
}

// Headline and year across the top row; the message in the right four columns from a
// little above the middle, the recipient beside its first line; the gift in the same
// columns on the bottom margin, labelled beside it. The type is the front's size; only a
// message too long for a small card steps it down until everything sits in its place.
function printBack(
  ctx: CanvasRenderingContext2D,
  cover: GiftCover,
  gift: Gift,
  year: string,
  { w, h }: FaceSize,
): BackLink[] {
  for (let size = typeSize(w); ; size -= 0.25) {
    const g = grid(w, h, size);
    setType(ctx, g.size, cover);
    const layout = layBack(ctx, gift, year, g);
    if (layout.fits || size <= 8) {
      return layout.draw();
    }
  }
}

function layBack(
  ctx: CanvasRenderingContext2D,
  gift: Gift,
  year: string,
  g: ReturnType<typeof grid>,
) {
  const body = g.span(2, 5);
  const labelSpan = g.span(0, 1);
  const width = (text: string) => ctx.measureText(text).width;

  const block = (source: string, parse = parseLinks): Block => {
    const { text, links } = parse(source);
    return { lines: wrap(ctx, text, body), links };
  };
  const giftBlocks: Block[] = [];
  if (gift.gift) {
    const { detail, code, file } = gift.gift;
    giftBlocks.push(block(detail, file ? fileLink : parseLinks));
    if (code) giftBlocks.push(block(code));
  }
  const headlineWidth = width(gift.back.headline);

  // Labels and the year are details: measured and printed in the italic. A label wider than
  // its two columns wraps onto more lines rather than shrinking the type.
  detailType(ctx, g.size);
  const recipientLines = wrap(ctx, gift.recipient, labelSpan);
  const giftLabelLines = gift.gift ? wrap(ctx, gift.gift.label, labelSpan) : [];
  const yearWidth = width(year);
  textType(ctx, g.size);

  const giftRows = Math.max(
    giftBlocks.reduce((sum, { lines }) => sum + lines.length, 0),
    giftLabelLines.length,
  );
  const giftRow = g.rows - giftRows + 1;

  // Paragraphs separated by an empty line, the signature after another.
  const blocks = [...gift.back.message, gift.back.signature].map((text) => block(text));
  const bodyRows = blocks.reduce((sum, { lines }) => sum + lines.length, 0) + blocks.length - 1;
  const usedRows = Math.max(bodyRows, recipientLines.length);
  const lastFree = (gift.gift ? giftRow - 2 : g.rows) - usedRows + 1;
  const start = Math.max(2, Math.min(Math.round(g.rows * 0.36), lastFree));

  // Only a message too long for the card steps the type down; everything else holds the
  // front's size.
  const fits = lastFree >= 2 && headlineWidth + yearWidth + g.span(0, 0) <= g.w - 2 * g.margin;

  function draw() {
    const links: BackLink[] = [];
    // Prints a block from `row` on, its links underlined, and returns the row after it.
    const print = ({ lines, links: found }: Block, row: number) => {
      const x = g.x(2);
      lines.forEach((line, index) => ctx.fillText(line, x, g.baseline(row + index)));
      for (const link of found) {
        const rects = linkRuns(lines, link).map(({ line, from, to }) => {
          const left = x + width(lines[line].slice(0, from));
          const inkWidth = width(lines[line].slice(from, to));
          const baseline = g.baseline(row + line);
          ctx.fillRect(left, baseline + g.size * 0.16, inkWidth, Math.max(0.5, g.size * 0.05));
          return {
            x: left - LINK_REACH.x,
            y: baseline - g.size - LINK_REACH.y,
            w: inkWidth + 2 * LINK_REACH.x,
            h: g.leading + 2 * LINK_REACH.y,
          };
        });
        links.push({ href: link.href, label: link.label, rects });
      }
      return row + lines.length;
    };
    const detail = (text: string, x: number, row: number) => {
      detailType(ctx, g.size);
      ctx.globalAlpha = LABEL_ALPHA;
      ctx.fillText(text, x, g.baseline(row));
      ctx.globalAlpha = 1;
      textType(ctx, g.size);
    };
    const label = (lines: string[], row: number) =>
      lines.forEach((line, index) => detail(line, g.x(0), row + index));
    ctx.fillText(gift.back.headline, g.x(0), g.baseline(0));
    ctx.textAlign = "right";
    detail(year, g.w - g.margin, 0);
    ctx.textAlign = "left";

    giftBlocks.reduce((row, lines) => print(lines, row), giftRow);
    label(giftLabelLines, giftRow);

    let row = start;
    for (const lines of blocks) row = print(lines, row) + 1;
    label(recipientLines, start);
    return links;
  }

  return { fits, draw };
}
