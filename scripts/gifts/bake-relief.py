"""Bakes the surface relief of the gift cards (public/textures/gifts/), lit by the WebGL card.

  paper-relief.webp  tileable height of the sheet's surface, grey (white = high). A felt of
                     small pillowed segments, the way a cotton sheet is pressed between
                     wool felts, with fibres lying across them, pulp flocs and a fine tooth.
                     The card works out normals, cavities and self-shadow from it.
  paper-folds.webp   one card's worth of wear, not tiled: a few creases from being folded
                     and smoothed out again, small crinkles near a corner and the gentle
                     cockle of a sheet that is never quite flat. RG is the surface slope
                     (128 = flat), B its curvature (128 = flat, brighter = a ridge),
                     of the sharp part of each crease only.
  paper-folds-height.png  the broad shape of that wear as 16-bit height (R high byte, G
                     low; the middle is the mean), a sample per mesh vertex, which the
                     card's mesh is displaced by.

Run: python3 scripts/gifts/bake-relief.py [out_dir]
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

N = 1024  # relief tile in texture px; the card shows it at RELIEF_TILE (512) CSS px
FOLD_W, FOLD_H = 1024, 1448  # A6 proportions, the whole card
SS = 4
rng = np.random.default_rng(20261220)


def band_noise(lo: float, hi: float, shape=(N, N)) -> np.ndarray:
    """Noise keeping wavelengths between lo and hi px, unit std; periodic over `shape`."""
    fy = np.fft.fftfreq(shape[0])[:, None]
    fx = np.fft.fftfreq(shape[1])[None, :]
    radius = np.sqrt(fx**2 + fy**2)
    radius[0, 0] = 1
    mask = np.exp(-((np.log(1 / radius / np.sqrt(lo * hi)) / np.log(hi / lo) * 2) ** 2))
    mask[0, 0] = 0
    out = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal(shape)) * mask))
    return (out - out.mean()) / out.std()


def normalise(a: np.ndarray) -> np.ndarray:
    return (a - a.mean()) / (a.std() + 1e-9)


def felt(cell: float) -> np.ndarray:
    """Pillowed cells about `cell` px across, periodic: high in the middle, grooved between.

    Jittered-grid Voronoi on a warped domain, stretched a little along the machine
    direction (vertical) the way fibres settle. F2 - F1 is the distance to the nearest
    boundary, so the pillows round over into the grooves rather than coming to a point.
    """
    grid = int(round(N / cell))
    size = N / grid
    points = (np.stack(np.meshgrid(np.arange(grid), np.arange(grid), indexing="ij"), -1) + 0.5
              + rng.uniform(-0.42, 0.42, (grid, grid, 2))) * size
    lift = rng.uniform(0.4, 1.0, (grid, grid))

    yy, xx = np.mgrid[0:N, 0:N].astype(np.float64)
    warp = 0.38 * size
    yy = yy + band_noise(cell * 2, cell * 6) * warp
    xx = xx + band_noise(cell * 2, cell * 6) * warp

    # Squash y before the lookup so the cells come out taller than wide.
    squash = 0.82
    sites = points.reshape(-1, 2)[:, ::-1] % N  # (x, y)
    tree = cKDTree(sites * [1, squash], boxsize=[N, N * squash])
    query = np.stack([xx.ravel() % N, (yy.ravel() % N) * squash], -1)
    dist, idx = tree.query(query, k=2)
    f1 = dist[:, 0].reshape(N, N)
    f2 = dist[:, 1].reshape(N, N)
    owner = lift.reshape(-1)[idx[:, 0]].reshape(N, N)
    # Flat-topped: pressed against the felt, the cells only dip at their boundaries.
    edge = np.clip((f2 - f1) / (0.35 * size), 0, 1)
    return edge * edge * (3 - 2 * edge) * owner


def wrap_fold(canvas: np.ndarray, pad: int) -> np.ndarray:
    out = np.zeros((N, N))
    idx = (np.arange(canvas.shape[0]) - pad) % N
    np.add.at(out, (idx[:, None], idx[None, :]), canvas)
    return out


def fibres(count: int, length: tuple[float, float], width: tuple[float, float], curl: float):
    """Curly fibre strokes as coverage, periodic, mostly along the machine direction."""
    pad = int(length[1]) + 4
    size = (N + 2 * pad) * SS
    img = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(img)
    for _ in range(count):
        x, y = rng.uniform(0, N + 2 * pad, 2)
        heading = np.pi / 2 + rng.normal(0, 0.9)
        total = rng.uniform(*length)
        steps = max(3, int(total / 3))
        step = total / steps
        turn = rng.normal(0, curl)
        points = [(x * SS, y * SS)]
        for _ in range(steps):
            turn += rng.normal(0, curl * 0.6)
            heading += turn
            x += np.cos(heading) * step
            y += np.sin(heading) * step
            points.append((x * SS, y * SS))
        draw.line(points, fill=int(rng.uniform(110, 255)),
                  width=max(1, round(rng.uniform(*width) * SS)), joint="curve")
    small = img.resize((N + 2 * pad,) * 2, Image.BOX)
    return wrap_fold(np.asarray(small, dtype=np.float64) / 255, pad)


def relief() -> np.ndarray:
    # Paper, not leather: no blobs or pebbles at the scale of a few px. The surface is a
    # mat of fine fibres, a faint grain along the machine direction (vertical), the pulp's
    # very soft swells, an even tooth, and only a trace of the felt's marks.
    marks = normalise(gaussian_filter(felt(8), 0.9, mode="wrap"))
    pulp = normalise(band_noise(60, 260))
    grain = normalise(gaussian_filter(rng.standard_normal((N, N)), (7.0, 0.7), mode="wrap"))
    mat = normalise(gaussian_filter(fibres(42000, (8, 28), (0.7, 1.2), 0.12), 0.5, mode="wrap"))
    strands = normalise(gaussian_filter(fibres(2200, (16, 44), (0.9, 1.5), 0.07), 0.6, mode="wrap"))
    # An even tooth: soft-clipped so no single grain stands proud of the rest.
    tooth = np.tanh(normalise(gaussian_filter(rng.standard_normal((N, N)), 0.55, mode="wrap")) / 1.4)
    height = (0.08 * marks + 0.3 * pulp + 0.28 * grain
              + 0.62 * mat + 0.3 * strands + 0.4 * normalise(tooth))
    height = normalise(height)
    lo, hi = np.percentile(height, [0.2, 99.8])
    return np.clip((height - lo) / (hi - lo), 0, 1)


def crease(yy, xx, centre, angle, length, sharp, reach, depth, sign, bend=0.0):
    """A fold pressed in and smoothed out again: a kinked ridge (or valley) whose two sides
    relax back into the sheet within `reach` px, fading out at both ends. `bend` curves it
    (px of offset at its ends)."""
    ux, uy = np.cos(angle), np.sin(angle)
    rx, ry = xx - centre[0], yy - centre[1]
    along = rx * ux + ry * uy
    across = -rx * uy + ry * ux
    across = across - bend * (2 * along / length) ** 2
    # A hand-made fold never runs dead straight.
    across = across + np.sin(along / length * np.pi * rng.uniform(1, 3) + rng.uniform(0, 6)) * rng.uniform(0.3, 1.2)
    r = np.sqrt(across**2 + sharp**2)
    ends = np.clip((length / 2 - np.abs(along)) / (0.35 * length), 0, 1)
    ends = ends * ends * (3 - 2 * ends)
    # Pressed harder in some places than others.
    strength = 0.7 + 0.3 * np.sin(along / length * rng.uniform(2, 5) + rng.uniform(0, 6))
    return sign * depth * reach * np.exp(-r / reach) * ends * strength


def scratch(yy, xx, centre, angle, length, width, depth, bend):
    """A fine scuff: a shallow groove a px or two wide where something dragged across."""
    ux, uy = np.cos(angle), np.sin(angle)
    rx, ry = xx - centre[0], yy - centre[1]
    along = rx * ux + ry * uy
    across = -rx * uy + ry * ux - bend * (2 * along / length) ** 2
    ends = np.clip((length / 2 - np.abs(along)) / (0.4 * length), 0, 1)
    # Lighter at one end, where the scrape started or lifted off.
    fade = ends * (0.55 + 0.45 * np.clip(along / length + 0.5, 0, 1))
    return -depth * np.exp(-((across / width) ** 2)) * fade


def from_edge(edge: str, at: float, inward: float, length: float):
    """Centre and angle of a crease that runs in from a card edge, the end on the edge
    hidden past it, `inward` turning it off the perpendicular."""
    w, h = FOLD_W, FOLD_H
    start, heading = {
        "left": ((0, at * h), 0.0),
        "right": ((w, at * h), np.pi),
        "top": ((at * w, 0), np.pi / 2),
        "bottom": ((at * w, h), -np.pi / 2),
    }[edge]
    angle = heading + inward
    # The fade-in end sits just past the edge, so the crease is strongest at the edge.
    offset = length * 0.32
    return (start[0] + np.cos(angle) * offset, start[1] + np.sin(angle) * offset), angle


def folds() -> np.ndarray:
    yy, xx = np.mgrid[0:FOLD_H, 0:FOLD_W].astype(np.float64)
    shape = (FOLD_H, FOLD_W)
    h = band_noise(420, 1300, shape) * 2.0 + band_noise(160, 420, shape) * 0.3  # cockle

    # Short creases that run in from an edge and die out partway, like a card that was
    # bent in a bag or a pocket. None goes all the way across.
    for edge, at, inward, length, depth, sign, bend in [
        ("right", 0.36, np.deg2rad(-24), 0.42 * FOLD_W, 0.3, 1, 26),
        ("bottom", 0.82, np.deg2rad(32), 0.34 * FOLD_W, 0.24, 1, -14),
        ("left", 0.12, np.deg2rad(18), 0.26 * FOLD_W, 0.2, -1, 10),
        # The longest, in from the left and dying out just past the middle, so it runs
        # through whatever is printed there and the type bends over it.
        ("left", 0.53, np.deg2rad(-5), 0.95 * FOLD_W, 0.22, 1, 12),
    ]:
        centre, angle = from_edge(edge, at, inward, length)
        h += crease(yy, xx, centre, angle, length, 1.6, 34, depth, sign, bend)
    # A corner that was dog-eared once and pressed back (top right).
    h += crease(yy, xx, (FOLD_W * 0.93, FOLD_H * 0.05), np.deg2rad(-45 + 90),
                FOLD_W * 0.22, 1.4, 22, 0.22, 1)

    # Fine scratches: faint, mostly short, a few in a bunch where it slid against something.
    for _ in range(9):
        h += scratch(yy, xx, (rng.uniform(0, FOLD_W), rng.uniform(0, FOLD_H)),
                     rng.uniform(0, np.pi), rng.uniform(40, 220), rng.uniform(1.0, 1.6),
                     rng.uniform(0.5, 0.9), rng.uniform(-6, 6))
    bunch = (FOLD_W * 0.28, FOLD_H * 0.74)
    for _ in range(6):
        h += scratch(yy, xx, (bunch[0] + rng.normal(0, 60), bunch[1] + rng.normal(0, 40)),
                     np.deg2rad(rng.normal(-20, 6)), rng.uniform(60, 180), rng.uniform(0.9, 1.3),
                     rng.uniform(0.4, 0.7), rng.uniform(-4, 4))
    return h


# The card's mesh carries the broad shape of the wear; the slope map only what a mesh
# vertex every few px can't: the sharp kink of each crease. GEO_BLUR is about the
# mesh's spacing in fold px.
GEO_BLUR = 4.0
GEO_GRID = (193, 273)  # height samples across and down, read by the mesh
# Height at full scale in fold px, stored in 16 bits (R the high byte, G the low one) so
# the gentle cockle doesn't terrace; card-renderer.ts reads it back with this.
GEO_RANGE = 16.0


def encode_folds(h: np.ndarray) -> tuple[Image.Image, Image.Image]:
    h = h - h.mean()
    geo = gaussian_filter(h, GEO_BLUR, mode="nearest")
    sharp = h - geo
    # Slopes in uv space: +x along u, +y along v, and v runs up the image.
    gx = (np.roll(sharp, -1, 1) - np.roll(sharp, 1, 1)) / 2
    gy = -(np.roll(sharp, -1, 0) - np.roll(sharp, 1, 0)) / 2
    gx[:, [0, -1]] = gx[:, [1, -2]]
    gy[[0, -1], :] = gy[[1, -2], :]
    lap = gaussian_filter(h, 1.0) - gaussian_filter(h, 4.0)
    slope_range = 0.5  # slope at full scale (127 steps)
    curve_range = np.percentile(np.abs(lap), 99.7)
    rgb = np.dstack([
        128 + np.clip(gx / slope_range, -1, 1) * 127,
        128 + np.clip(gy / slope_range, -1, 1) * 127,
        128 + np.clip(lap / curve_range, -1, 1) * 127,
    ])
    print(f"folds: sharp slope max {np.abs(np.dstack([gx, gy])).max():.3f} of {slope_range}, "
          f"height {geo.min():.1f}..{geo.max():.1f} of ±{GEO_RANGE}")
    small = Image.fromarray(geo.astype(np.float32), "F").resize(GEO_GRID, Image.BILINEAR)
    height = np.round((np.clip(np.asarray(small) / GEO_RANGE, -1, 1) * 0.5 + 0.5) * 65535).astype(np.uint32)
    packed = np.dstack([height >> 8, height & 255, np.zeros_like(height)]).astype(np.uint8)
    return (Image.fromarray(np.round(rgb).astype(np.uint8), "RGB"),
            Image.fromarray(packed, "RGB"))


if __name__ == "__main__":
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "public/textures/gifts")
    out.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.round(relief() * 255).astype(np.uint8), "L").save(
        out / "paper-relief.webp", quality=94, method=6)
    slopes, height = encode_folds(folds())
    slopes.save(out / "paper-folds.webp", lossless=True, method=6)
    height.save(out / "paper-folds-height.png", optimize=True)
    print("wrote", out)
