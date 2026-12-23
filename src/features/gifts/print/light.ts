// How the paper takes the light: shared by the WebGL card and the link preview, which draws
// the same sheet on the server. No imports, so the preview function can load it.

// A room has far more bounce than direct sun: shade only takes the key away.
export const AMBIENT = 0.66;
export const KEY = 0.34;
// The window's height above the table: the sine of the light's elevation. Low enough
// that the paper's relief reads, high enough that the face stays evenly lit.
export const LIGHT_HEIGHT = 0.84;

// Seen from above the cut edges hide behind the face, so the depth comes from light instead:
// within BEVEL px of the edge the face rounds over, by up to BEVEL_SLOPE (1 = 45°), and the
// edges turned from the window shade into a soft dark rim.
export const BEVEL = 1.4;
export const BEVEL_SLOPE = 1.1;

// The relief tile spans this many CSS px of card; its 1024 px map gives two texels per px.
export const RELIEF_TILE = 512;
export const RELIEF_TEXELS = 1024;
// How deep the relief is, in CSS px, from the bottom of a groove to the top of a segment.
// Real cotton stock is nearer a tenth of a pixel; this is drawn the way a raking light
// photograph shows it.
export const RELIEF_DEPTH = 0.45;

// The baked wear is FOLD_WIDTH fold px across the card; paper-folds-height.png's full scale
// is FOLD_RANGE of them (GEO_RANGE in bake-relief.py).
export const FOLD_WIDTH = 1024;
export const FOLD_RANGE = 16;

// Where the window is: `angle` in degrees counter-clockwise from the right.
export function lightDirection(angle: number): [number, number, number] {
  const azimuth = (angle * Math.PI) / 180;
  const across = Math.sqrt(1 - LIGHT_HEIGHT ** 2);
  return [Math.cos(azimuth) * across, Math.sin(azimuth) * across, LIGHT_HEIGHT];
}

// Which way round the card's folds lie (0 to 3), fixed per cover so a card always looks the
// same.
export function wearOf(cover: { paper: string; ink: string; title: string }): number {
  let hash = 0;
  for (const char of `${cover.paper}${cover.ink}${cover.title}`) {
    hash = (hash * 31 + char.charCodeAt(0)) | 0;
  }
  return Math.abs(hash) % 4;
}
