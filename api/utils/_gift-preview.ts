import { ImageResponse } from "@vercel/og";
import { createElement as h } from "react";
import sharp from "sharp";
import { wearOf } from "../../src/features/gifts/print/light.js";
import { SCAN_STRENGTH, typeSize } from "../../src/features/gifts/print/paper.js";
import {
  lightPaper,
  loadPaperTextures,
  type PaperTextures,
  type ReadTexture,
} from "./_gift-paper.js";

// A gift's link preview, drawn from its front alone (paper, ink, title): the top of the
// card close up, rising out of the bottom of the frame. Printed like the card itself, the
// title first, then the scanned paper multiplied over everything, the way print/paper.ts
// finishes a sheet in the browser, then lit like the WebGL card (_gift-paper.ts).

export type PreviewCover = { paper: string; ink: string; title: string };

const WIDTH = 1200;
const HEIGHT = 630;
// Rendered at twice the size crawlers ask for, so it stays sharp on high-density screens.
const SCALE = 2;
const CARD_WIDTH = 700;
const CARD_TOP = 58;
// The page, #fdfdfd, in every channel.
const BACKGROUND = 0xfd;
// Seen at a few hundred pixels wide in a chat: the title larger than on the card, as in a
// close-up.
const TITLE_SCALE = 1.7;
// The card in close-up is the page's at its largest (lib/layout.ts), so its relief and folds
// are magnified with it. The window is at the upper left, as on the page.
const LIT_WIDTH = 380;
const LIGHT_ANGLE = 135;

const px = (value: number) => Math.round(value * SCALE);

async function loadFont(): Promise<ArrayBuffer> {
  const res = await fetch("https://cdn.floriankiem.com/fonts/wagram/v1/Wagram-Italic.woff");
  if (!res.ok) throw new Error(`Font fetch failed: ${res.status}`);
  return res.arrayBuffer();
}

let fontPromise: Promise<ArrayBuffer> | null = null;
let texturesPromise: Promise<PaperTextures> | null = null;

// The title printed on plain stock, without a halo, as on the card (print/faces.ts setType).
async function printTitle(cover: PreviewCover, width: number, height: number) {
  fontPromise ??= loadFont().catch((error) => {
    fontPromise = null;
    throw error;
  });
  const size = typeSize(CARD_WIDTH) * TITLE_SCALE * SCALE;
  const image = new ImageResponse(
    h(
      "div",
      {
        style: {
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: cover.paper,
        },
      },
      h(
        "div",
        {
          style: {
            fontFamily: "Wagram",
            fontStyle: "italic",
            fontWeight: 400,
            fontSize: size,
            lineHeight: 1.05,
            color: cover.ink,
            textAlign: "center",
            maxWidth: width * 0.84,
          },
        },
        cover.title,
      ),
    ),
    {
      width,
      height,
      fonts: [{ name: "Wagram", data: await fontPromise, weight: 400, style: "italic" }],
    },
  );
  return Buffer.from(await image.arrayBuffer());
}

// The scan covering the whole card (A6, like print/layout.ts), cut to the part in frame, as
// raw RGBA. Sharp's centred "cover" is the same fit as coverRect on the card.
async function scanLayer(scan: Buffer, width: number, height: number) {
  return sharp(scan)
    .resize(width, Math.round(width * Math.SQRT2), { fit: "cover" })
    .extract({ left: 0, top: 0, width, height })
    .ensureAlpha()
    .raw()
    .toBuffer();
}

// Blends a texture over the card in place, exactly as the browser's canvas does with
// globalAlpha and a blend mode: in sRGB, mixed back by the source's alpha. (libvips blends
// differently, which printed the paper darker and flatter than the card.)
function blend(
  card: Buffer,
  layer: Buffer,
  strength: number,
  mode: (backdrop: number, source: number) => number,
) {
  for (let i = 0, j = 0; i < card.length; i += 3, j += 4) {
    const alpha = (layer[j + 3] / 255) * strength;
    if (alpha === 0) continue;
    for (let c = 0; c < 3; c++) {
      const backdrop = card[i + c] / 255;
      const mixed = mode(backdrop, layer[j + c] / 255);
      card[i + c] = Math.round(255 * (backdrop + alpha * (mixed - backdrop)));
    }
  }
}

export async function renderGiftPreview(
  cover: PreviewCover,
  readTexture: ReadTexture,
): Promise<Buffer> {
  const width = px(CARD_WIDTH);
  const height = px(HEIGHT - CARD_TOP);

  // Kept between requests, like the font.
  texturesPromise ??= loadPaperTextures(readTexture).catch((error) => {
    texturesPromise = null;
    throw error;
  });
  const [title, scan, textures] = await Promise.all([
    printTitle(cover, width, height),
    readTexture("paper-scan.webp").then((buffer) => scanLayer(buffer, width, height)),
    texturesPromise,
  ]);
  const printed = await sharp(title).removeAlpha().raw().toBuffer();
  blend(printed, scan, SCAN_STRENGTH, (backdrop, source) => backdrop * source);

  // A 1px hairline just inside the edge, as on the card in light mode.
  const ring = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<rect x="${SCALE / 2}" y="${SCALE / 2}" width="${width - SCALE}" height="${height + SCALE}" ` +
      `fill="none" stroke="rgba(0,0,0,0.1)" stroke-width="${SCALE}"/></svg>`,
  );
  const raw = { width, height, channels: 3 } as const;
  const paper = await sharp(printed, { raw })
    .composite([{ input: ring }])
    .removeAlpha()
    .raw()
    .toBuffer();
  lightPaper(
    paper,
    {
      width,
      height,
      cardWidth: LIT_WIDTH,
      paper: cover.paper,
      ink: cover.ink,
      wear: wearOf(cover),
      lightAngle: LIGHT_ANGLE,
    },
    textures,
  );
  const page = table();
  const left = px((WIDTH - CARD_WIDTH) / 2);
  const top = px(CARD_TOP);
  for (let row = 0; row < height; row++) {
    paper.copy(page, ((top + row) * px(WIDTH) + left) * 3, row * width * 3, (row + 1) * width * 3);
  }

  return sharp(page, { raw: { width: px(WIDTH), height: px(HEIGHT), channels: 3 } })
    .jpeg({ quality: 90, chromaSubsampling: "4:2:0" })
    .toBuffer();
}

// How much of a blurred edge-to-edge band covers each pixel: a logistic stand-in for the
// Gaussian's integral, within 1% of it.
function band(length: number, from: number, to: number, sigma: number): Float32Array {
  const step = (distance: number) => 1 / (1 + Math.exp((-1.702 * distance) / sigma));
  return Float32Array.from({ length }, (_, i) => step(i + 0.5 - from) - step(i + 0.5 - to));
}

// The page with the contact shadow of the card lying on it, light from the upper left: a wide
// faint one leaning away from the light and a tight line where paper meets table. A blurred
// rectangle is one band across times one down, so no image needs blurring (an SVG filter
// here took most of the function's time).
function table(): Buffer {
  const width = px(WIDTH);
  const height = px(HEIGHT);
  const left = px((WIDTH - CARD_WIDTH) / 2);
  const top = px(CARD_TOP);
  const shadow = (sigma: number, dx: number, dy: number) => ({
    across: band(width, left + px(dx), left + px(dx) + px(CARD_WIDTH), px(sigma)),
    // The card carries on below the frame.
    down: band(height, top + px(dy), height * 3, px(sigma)),
  });
  const wide = shadow(11, 4, 7);
  const tight = shadow(1, 0.6, 1);
  const page = Buffer.alloc(width * height * 3);
  let i = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const light =
        (1 - 0.1 * wide.across[x] * wide.down[y]) * (1 - 0.1 * tight.across[x] * tight.down[y]);
      const value = Math.round(BACKGROUND * light);
      page[i++] = value;
      page[i++] = value;
      page[i++] = value;
    }
  }
  return page;
}
