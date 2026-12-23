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
export type PaperTextures = { relief: Field; around: Field; folds: Field; bend: Field };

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

export async function loadPaperTextures(read: ReadTexture): Promise<PaperTextures> {
  const [relief, folds, bend] = await Promise.all(
    ["paper-relief.webp", "paper-folds.webp", "paper-folds-height.png"].map(read),
  );
  const [reliefField, around, foldField, heights] = await Promise.all([
    decode(sharp(relief), 1),
    // The shader reads the surroundings from about the third mip level.
    decode(sharp(relief).resize(RELIEF_TEXELS / 8), 1),
    decode(sharp(folds), 3),
    decode(sharp(bend), 3),
  ]);
  return { relief: reliefField, around, folds: foldField, bend: slopes(heights) };
}

// Bilinear, v up like the shader's.
function sample(field: Field, u: number, v: number, channel: number, wrap: boolean): number {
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
    x0 = Math.min(Math.max(x0, 0), width - 1);
    x1 = Math.min(Math.max(x1, 0), width - 1);
    y0 = Math.min(Math.max(y0, 0), height - 1);
    y1 = Math.min(Math.max(y1, 0), height - 1);
  }
  const top =
    data[(y0 * width + x0) * channels + channel] * (1 - fx) +
    data[(y0 * width + x1) * channels + channel] * fx;
  const bottom =
    data[(y1 * width + x0) * channels + channel] * (1 - fx) +
    data[(y1 * width + x1) * channels + channel] * fx;
  return top * (1 - fy) + bottom * fy;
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
  { relief, around, folds, bend }: PaperTextures,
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

  const heightAt = (x: number, y: number) =>
    sample(relief, x / RELIEF_TILE, y / RELIEF_TILE, 0, true) / 255;
  const e = Math.max(RELIEF_TILE / RELIEF_TEXELS, 1 / scale);
  const depth = RELIEF_DEPTH / (2 * e);

  for (let row = 0; row < height; row++) {
    const y = cardHeight - (row + 0.5) / scale;
    const v = y / cardHeight;
    const foldV = wearY < 0 ? 1 - v : v;
    for (let col = 0; col < width; col++) {
      const x = (col + 0.5) / scale;
      const u = x / cardWidth;
      const foldU = wearX < 0 ? 1 - u : u;

      const h = heightAt(x, y);
      const foldX = sample(folds, foldU, foldV, 0, false) / 127.5 - 1;
      const foldY = sample(folds, foldU, foldV, 1, false) / 127.5 - 1;
      const curve = sample(folds, foldU, foldV, 2, false) / 127.5 - 1;
      const slopeX =
        (heightAt(x + e, y) - heightAt(x - e, y)) * depth +
        (foldX * 0.5 + sample(bend, foldU, foldV, 0, false)) * wearX;
      const slopeY =
        (heightAt(x, y + e) - heightAt(x, y - e)) * depth +
        (foldY * 0.5 + sample(bend, foldU, foldV, 1, false)) * wearY;

      const edgeX = 1 - smoothstep(0, BEVEL, Math.min(x, cardWidth - x));
      const edgeY = 1 - smoothstep(0, BEVEL, Math.min(y, cardHeight - y));
      let nx = -slopeX + Math.sign(u - 0.5) * BEVEL_SLOPE * edgeX;
      let ny = -slopeY + Math.sign(v - 0.5) * BEVEL_SLOPE * edgeY;
      const nz = 1 / Math.hypot(nx, ny, 1);
      nx *= nz;
      ny *= nz;

      const nearby = sample(around, x / RELIEF_TILE, y / RELIEF_TILE, 0, true) / 255;
      const raised = h - nearby;
      const cavity = clamp01(-raised * 2.4);
      const ao = 1 - 0.08 * cavity - 0.12 * Math.max(-curve, 0);
      const diffuse = Math.max(nx * lx + ny * ly + nz * lz, 0) / lz;
      const light = AMBIENT * (0.82 + 0.18 * nz) * ao + KEY * diffuse * (1 + (ao - 1) * 0.4);
      const fresnel = (1 - nz) ** 5;
      const sheen = Math.max(nx * hx + ny * hy + nz * hz, 0) ** 12 * (0.01 + 0.08 * fresnel);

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
