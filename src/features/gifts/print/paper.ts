// The card stock, printed to canvases. Both renderers (WebGL and the CSS fallback) show
// these same canvases, so there is one source of truth for how the paper looks.
//
// The stock is one scanned sheet (paper-scan.webp), multiplied over the whole face at a
// low strength so the colour stays the cover's own. TILE is the grain of the WebGL normal
// map, baked by scripts/gifts/bake-paper.py.

export const TILE = 768;
export const SCAN_STRENGTH = 0.2;

export const UPRIGHT = '"Wagram Upright", Georgia, "Times New Roman", serif';
export const SERIF = 'Wagram, Georgia, "Times New Roman", serif';

// The one text size on a card `w` CSS px wide: 3% of its width, never under 11px on screen.
export const typeSize = (w: number) => Math.max(11, (3 * w) / 100);

export type PaperAssets = { scan: HTMLImageElement };

export type Sheet = {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  // CSS px of the card face; the canvas is `scale` times larger.
  w: number;
  h: number;
};

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

const UPRIGHT_SRC = ["woff2", "woff"]
  .map(
    (type) =>
      `url(https://cdn.floriankiem.com/fonts/wagram/v1/Wagram-Regular.${type}) format("${type}")`,
  )
  .join(", ");
let upright: Promise<unknown> | null = null;

function loadUpright() {
  upright ??= new FontFace("Wagram Upright", UPRIGHT_SRC)
    .load()
    .then((face) => document.fonts.add(face))
    .catch(() => undefined);
  return upright;
}

export async function loadPaperAssets(): Promise<PaperAssets> {
  const [scan] = await Promise.all([
    loadImage("/textures/gifts/paper-scan.webp"),
    // Canvas text draws with whatever is loaded right now, so wait for the face first.
    loadUpright(),
    document.fonts.load(`italic 400 16px ${SERIF}`),
  ]);
  return { scan };
}

export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Where the scan lands on a `w`×`h` face: scaled to cover it, centred.
export function coverRect(imageW: number, imageH: number, w: number, h: number) {
  const scale = Math.max(w / imageW, h / imageH);
  const width = imageW * scale;
  const height = imageH * scale;
  return { x: (w - width) / 2, y: (h - height) / 2, width, height };
}

export function createSheet(w: number, h: number, scale: number, paper: string): Sheet {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);
  return { canvas, ctx, w, h };
}

// The scan in multiply over everything printed, so the ink sits in the paper. The back
// (`side` 1) gets it mirrored, so the two faces don't show the same crease.
export function finishSheet(sheet: Sheet, side: number, assets: PaperAssets) {
  const { ctx, w, h } = sheet;
  // The texture must never pick up a text shadow left set by whatever was printed.
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  const { scan } = assets;
  const rect = coverRect(scan.naturalWidth, scan.naturalHeight, w, h);
  ctx.save();
  if (side % 2 === 1) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.globalCompositeOperation = "multiply";
  ctx.globalAlpha = SCAN_STRENGTH;
  ctx.drawImage(scan, rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
}
