import sharp from "sharp";
import {
  AMBIENT,
  BEVEL,
  BEVEL_SLOPE,
  FOLD_RANGE,
  FOLD_WIDTH,
  KEY,
  RELIEF_DEPTH,
  RELIEF_TEXELS,
  RELIEF_TILE,
  lightDirection,
} from "../../src/features/gifts/print/light.js";

// The card's paper shader (webgl/paper-material.ts) for a front lying flat, run per pixel on
// the CPU: a function has no GPU. Lying flat, the light stands too high for the relief to
// shadow itself, so that part of the shader has nothing to do here and is left out.

export type ReadTexture = (name: string) => Promise<Buffer>;

type Field = { data: Uint8Array | Float32Array; width: number; height: number; channels: number };
// `surface` tiles, a texel each: height, slope along u and v, and the height around it.
// `folds` and `bend` cover the card once: the creases (slope, slope, curve), and the slope
// of its broad bends.
export type PaperTextures = { surface: Field; folds: Field; bend: Field };

async function decode(image: sharp.Sharp, channels: 1 | 3): Promise<Field> {
  const pixels = channels === 1 ? image.extractChannel(0) : image.removeAlpha();
  const { data, info } = await pixels.raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

// The slope of the sheet's broad bends, which the card's mesh carries as real geometry.
function slopes(heights: Field): Field {
  const { data, width, height, channels } = heights;
  const out = new Float32Array(width * height * 2);
  // 16 bits: R the high byte, G the low one.
  const at = (x: number, y: number) => {
    const i =
      (Math.min(Math.max(y, 0), height - 1) * width + Math.min(Math.max(x, 0), width - 1)) *
      channels;
    return ((data[i] * 256 + data[i + 1]) / 65535) * 2 * FOLD_RANGE;
  };
  const step = (2 * FOLD_WIDTH) / (width - 1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 2;
      out[i] = (at(x + 1, y) - at(x - 1, y)) / step;
      out[i + 1] = (at(x, y - 1) - at(x, y + 1)) / step;
    }
  }
  return { data: out, width, height, channels: 2 };
}

// Everything the light needs of the relief in one lookup. The shader takes its slope over a
// texel each way, which can be worked out per texel up front.
function packSurface(relief: Field, around: Field): Field {
  const { data, width, height } = relief;
  const out = new Float32Array(width * height * 4);
  const slope = RELIEF_DEPTH / ((2 * RELIEF_TILE) / RELIEF_TEXELS) / 255;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const above = ((y + height - 1) % height) * width;
    const below = ((y + 1) % height) * width;
    for (let x = 0; x < width; x++) {
      const i = (row + x) * 4;
      out[i] = data[row + x] / 255;
      out[i + 1] = (data[row + ((x + 1) % width)] - data[row + ((x + width - 1) % width)]) * slope;
      out[i + 2] = (data[above + x] - data[below + x]) * slope;
      out[i + 3] = around.data[row + x] / 255;
    }
  }
  return { data: out, width, height, channels: 4 };
}

export async function loadPaperTextures(read: ReadTexture): Promise<PaperTextures> {
  const [relief, folds, bend] = await Promise.all(
    ["paper-relief.webp", "paper-folds.webp", "paper-folds-height.png"].map(read),
  );
  // The shader reads the surroundings from about the third mip level.
  const mip = await sharp(relief)
    .resize(RELIEF_TEXELS / 8)
    .png()
    .toBuffer();
  const [reliefField, around, foldField, heights] = await Promise.all([
    decode(sharp(relief), 1),
    decode(sharp(mip).resize(RELIEF_TEXELS, RELIEF_TEXELS, { kernel: "linear" }), 1),
    decode(sharp(folds), 3),
    decode(sharp(bend), 3),
  ]);
  return { surface: packSurface(reliefField, around), folds: foldField, bend: slopes(heights) };
}

// Bilinear, v up like the shader's: every channel at once, into `out`.
function sample(field: Field, u: number, v: number, wrap: boolean, out: Float32Array) {
  const { data, width, height, channels } = field;
  const x = u * width - 0.5;
  const y = (1 - v) * height - 0.5;
  let x0 = Math.floor(x);
  let y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  let x1 = x0 + 1;
  let y1 = y0 + 1;
  if (wrap) {
    x0 = ((x0 % width) + width) % width;
    x1 = ((x1 % width) + width) % width;
    y0 = ((y0 % height) + height) % height;
    y1 = ((y1 % height) + height) % height;
  } else {
    x0 = Math.max(x0, 0);
    x1 = Math.min(x1, width - 1);
    y0 = Math.max(y0, 0);
    y1 = Math.min(y1, height - 1);
  }
  const a = (y0 * width + x0) * channels;
  const b = (y0 * width + x1) * channels;
  const c = (y1 * width + x0) * channels;
  const d = (y1 * width + x1) * channels;
  const wa = (1 - fx) * (1 - fy);
  const wb = fx * (1 - fy);
  const wc = (1 - fx) * fy;
  const wd = fx * fy;
  for (let i = 0; i < channels; i++) {
    out[i] = data[a + i] * wa + data[b + i] * wb + data[c + i] * wc + data[d + i] * wd;
  }
}

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);
function smoothstep(from: number, to: number, value: number): number {
  const t = clamp01((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}

const toLinear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const toSrgb = (value: number) =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
const LINEAR = Float32Array.from({ length: 256 }, (_, value) => toLinear(value / 255));
const SRGB = Uint8Array.from({ length: 4096 }, (_, value) =>
  Math.round(255 * toSrgb(value / 4095)),
);
const linearHex = (hex: string) =>
  [1, 3, 5].map((i) => LINEAR[Number.parseInt(hex.slice(i, i + 2), 16)]);

// Lights the printed face (raw RGB) in place. It shows the top `height` px of a card
// `width` px across, which stands for one of `cardWidth` CSS px seen close up.
export function lightPaper(
  face: Buffer,
  options: {
    width: number;
    height: number;
    cardWidth: number;
    paper: string;
    ink: string;
    wear: number;
    lightAngle: number;
  },
  { surface, folds, bend }: PaperTextures,
) {
  const { width, height, cardWidth, wear } = options;
  const scale = width / cardWidth;
  const cardHeight = cardWidth * Math.SQRT2;
  const wearX = wear & 1 ? -1 : 1;
  const wearY = wear & 2 ? -1 : 1;
  const [lx, ly, lz] = lightDirection(options.lightAngle);
  // Halfway between the light and an eye straight above.
  const halfLength = Math.hypot(lx, ly, lz + 1);
  const [hx, hy, hz] = [lx / halfLength, ly / halfLength, (lz + 1) / halfLength];

  const paper = linearHex(options.paper);
  const inkStep = linearHex(options.ink).map((value, c) => value - paper[c]);
  const inkTotal = Math.max(
    inkStep.reduce((sum, value) => sum + value * value, 0),
    1e-4,
  );

  const grain = new Float32Array(4);
  const crease = new Float32Array(3);
  const lean = new Float32Array(2);

  for (let row = 0; row < height; row++) {
    const y = cardHeight - (row + 0.5) / scale;
    const v = y / cardHeight;
    const foldV = wearY < 0 ? 1 - v : v;
    for (let col = 0; col < width; col++) {
      const x = (col + 0.5) / scale;
      const u = x / cardWidth;
      const foldU = wearX < 0 ? 1 - u : u;

      sample(surface, x / RELIEF_TILE, y / RELIEF_TILE, true, grain);
      sample(folds, foldU, foldV, false, crease);
      sample(bend, foldU, foldV, false, lean);
      const curve = crease[2] / 127.5 - 1;
      const slopeX = grain[1] + ((crease[0] / 127.5 - 1) * 0.5 + lean[0]) * wearX;
      const slopeY = grain[2] + ((crease[1] / 127.5 - 1) * 0.5 + lean[1]) * wearY;

      const edgeX = 1 - smoothstep(0, BEVEL, Math.min(x, cardWidth - x));
      const edgeY = 1 - smoothstep(0, BEVEL, Math.min(y, cardHeight - y));
      let nx = -slopeX + Math.sign(u - 0.5) * BEVEL_SLOPE * edgeX;
      let ny = -slopeY + Math.sign(v - 0.5) * BEVEL_SLOPE * edgeY;
      const nz = 1 / Math.hypot(nx, ny, 1);
      nx *= nz;
      ny *= nz;

      const raised = grain[0] - grain[3];
      const cavity = clamp01(-raised * 2.4);
      const ao = 1 - 0.08 * cavity - 0.12 * Math.max(-curve, 0);
      const diffuse = Math.max(nx * lx + ny * ly + nz * lz, 0) / lz;
      const light = AMBIENT * (0.82 + 0.18 * nz) * ao + KEY * diffuse * (1 + (ao - 1) * 0.4);
      const fresnel = (1 - nz) ** 5;
      const glint = Math.max(nx * hx + ny * hy + nz * hz, 0) ** 4;
      const sheen = glint * glint * glint * (0.01 + 0.08 * fresnel);

      const i = (row * width + col) * 3;
      const r = LINEAR[face[i]];
      const g = LINEAR[face[i + 1]];
      const b = LINEAR[face[i + 2]];
      const coverage = clamp01(
        ((r - paper[0]) * inkStep[0] + (g - paper[1]) * inkStep[1] + (b - paper[2]) * inkStep[2]) /
          inkTotal,
      );
      const take =
        1 - 0.75 * smoothstep(0.03, 0.25, raised) + 0.25 * smoothstep(0.03, 0.25, -raised);
      const taken = clamp01(coverage * take) * 0.93 - coverage;
      face[i] = SRGB[Math.round(4095 * clamp01((r + taken * inkStep[0]) * light + sheen))];
      face[i + 1] = SRGB[Math.round(4095 * clamp01((g + taken * inkStep[1]) * light + sheen))];
      face[i + 2] = SRGB[Math.round(4095 * clamp01((b + taken * inkStep[2]) * light + sheen))];
    }
  }
}
