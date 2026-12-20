import { createPaperMaterial, type PaperMaterial } from "@/features/gifts/webgl/paper-material";
import { createTableShadow } from "@/features/gifts/webgl/table-shadow";
import * as THREE from "three";

// One card of board stock on a table, turned over by its edge. World units are CSS px on
// the table plane with the card centred at the origin; the camera looks almost straight
// down, like a photo of a card on a desk. The table itself is the page: only the shadow is
// drawn onto it.

const THICKNESS = 1.6; // ~0.45mm board on an A6 card at this scale
// Mesh vertices across the width, about one every 3px: fine enough to carry the sheet's
// wear (the broad shape of its folds and cockle) as real geometry, so it shifts in the
// light and in outline as the card turns. The sharp kink of a crease stays in the shader.
const SEGMENTS = 128;
// How far the wear lifts the sheet, as a share of the baked height (fold px, 1024 across).
const WEAR_DEPTH = 1;
const FOLD_WIDTH = 1024;
// paper-folds-height.png's full scale in fold px: GEO_RANGE in bake-relief.py.
const FOLD_RANGE = 16;
// How far the middle sags while the card is held up by one edge, as a share of its width.
const SAG = 0.03;

const FOV = 22;
// Not quite straight down, like a photo taken by hand: the near cut edge shows as a hairline.
const CAMERA_TILT = 4;
// A room has far more bounce than direct sun: shade only takes the key away.
const AMBIENT = 0.66;
const KEY = 0.34;
// The window's height above the table: the sine of the light's elevation. Low enough
// that the paper's relief reads, high enough that the face stays evenly lit.
const LIGHT_HEIGHT = 0.84;

// Seen from above the cut edges hide behind the face, so the depth comes from light instead:
// within BEVEL px of the edge the face rounds over, by up to BEVEL_SLOPE (1 = 45°), and the
// edges turned from the window shade into a soft dark rim.
const BEVEL = 1.4;
const BEVEL_SLOPE = 1.1;

// Phones run at 3x; drawing at 2x and letting the browser upscale softens the type.
const MAX_PIXEL_RATIO = 3;
// Faces are printed this much finer than the screen shows them, so the type stays crisp
// while the card turns and foreshortens.
const SUPERSAMPLE = 1.5;

const deg = (value: number) => (value * Math.PI) / 180;

type HeightField = { data: Uint8ClampedArray; width: number; height: number };

function loadHeightField(src: string): Promise<HeightField> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      resolve({ data, width: canvas.width, height: canvas.height });
    };
    image.onerror = reject;
    image.src = src;
  });
}

// Bilinear height in fold px at (u, v), v up like the face's uv.
function sampleHeight(field: HeightField, u: number, v: number) {
  const x = Math.min(Math.max(u, 0), 1) * (field.width - 1);
  const y = (1 - Math.min(Math.max(v, 0), 1)) * (field.height - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, field.width - 1);
  const y1 = Math.min(y0 + 1, field.height - 1);
  // 16 bits: R the high byte, G the low one.
  const at = (px: number, py: number) => {
    const i = (py * field.width + px) * 4;
    return field.data[i] * 256 + field.data[i + 1];
  };
  const fx = x - x0;
  const fy = y - y0;
  const top = at(x0, y0) * (1 - fx) + at(x1, y0) * fx;
  const bottom = at(x0, y1) * (1 - fx) + at(x1, y1) * fx;
  return ((top * (1 - fy) + bottom * fy) / 65535 - 0.5) * 2 * FOLD_RANGE;
}

function faceTexture(canvas: HTMLCanvasElement, renderer: THREE.WebGLRenderer) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

export class CardRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 10, 40000);
  private light: THREE.Vector3;
  private shadow: ReturnType<typeof createTableShadow>;
  private relief: THREE.Texture;
  private folds: THREE.Texture;
  private materials: { edge: THREE.MeshLambertMaterial; front: PaperMaterial; back: PaperMaterial };
  private cardSize = { value: new THREE.Vector2(1, 1) };
  private card?: THREE.Mesh<THREE.BoxGeometry, THREE.Material[]>;
  private rest?: Float32Array;
  // Per vertex, how far the sheet's wear lifts it off its flat rest, in px.
  private lift?: Float32Array;
  private heightField?: HeightField;
  private wear = 0;
  private disposed = false;
  private width = 0;
  private height = 0;
  private turn = 0;
  private frame = 0;

  // `lightAngle`: where the window is, in degrees counter-clockwise from the right.
  constructor(canvas: HTMLCanvasElement, lightAngle: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    const azimuth = deg(lightAngle);
    const across = Math.sqrt(1 - LIGHT_HEIGHT ** 2);
    this.light = new THREE.Vector3(
      Math.cos(azimuth) * across,
      Math.sin(azimuth) * across,
      LIGHT_HEIGHT,
    );

    // Three's Lambert divides by π, so a light of π·k contributes k of the albedo: ambient
    // plus the key on a card lying flat add up to the stock's true colour.
    const key = new THREE.DirectionalLight(0xffffff, (KEY * Math.PI) / this.light.z);
    key.position.copy(this.light).multiplyScalar(1000);
    this.scene.add(new THREE.AmbientLight(0xffffff, AMBIENT * Math.PI), key, key.target);

    this.shadow = createTableShadow(this.light);
    this.scene.add(this.shadow.mesh);

    const loader = new THREE.TextureLoader();
    const onLoad = () => this.requestRender();
    this.relief = loader.load("/textures/gifts/paper-relief.webp", onLoad);
    this.relief.wrapS = this.relief.wrapT = THREE.RepeatWrapping;
    this.relief.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.folds = loader.load("/textures/gifts/paper-folds.webp", onLoad);
    void loadHeightField("/textures/gifts/paper-folds-height.png").then((field) => {
      if (this.disposed) return;
      this.heightField = field;
      this.wearSheet();
      this.update();
    });

    const face = {
      relief: this.relief,
      folds: this.folds,
      cardSize: this.cardSize,
      light: this.light,
      ambient: AMBIENT,
      key: KEY,
      // Lying flat the face is minified by SUPERSAMPLE, which trilinear filtering answers
      // by blending in the next, half-size mip level: biasing by its log2 keeps the full one.
      mapBias: -Math.log2(SUPERSAMPLE),
      bevel: BEVEL,
      bevelSlope: BEVEL_SLOPE,
      foldSlope: WEAR_DEPTH,
    };
    this.materials = {
      edge: new THREE.MeshLambertMaterial(),
      front: createPaperMaterial({ ...face, side: 1 }),
      back: createPaperMaterial({ ...face, side: -1 }),
    };
  }

  setViewport(width: number, height: number, pixelRatio: number) {
    this.renderer.setPixelRatio(Math.min(pixelRatio, MAX_PIXEL_RATIO));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // At this distance one world unit on the table is one CSS px on screen.
    const distance = height / 2 / Math.tan(deg(FOV) / 2);
    const tilt = deg(CAMERA_TILT);
    this.camera.position.set(0, -Math.sin(tilt) * distance, Math.cos(tilt) * distance);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  // How many canvas px per CSS px to print a `width`×`height` face at.
  faceScale(width: number, height: number) {
    const limit = this.renderer.capabilities.maxTextureSize / Math.max(width, height);
    return Math.min(this.renderer.getPixelRatio() * SUPERSAMPLE, limit);
  }

  // `wear` (0 to 3) picks which way round the card's folds lie, so cards differ.
  setCard(width: number, height: number, paper: string, ink: string, wear = 0) {
    this.width = width;
    this.height = height;
    if (this.card) {
      this.scene.remove(this.card);
      this.card.geometry.dispose();
    }
    this.materials.edge.color = new THREE.Color(paper);
    this.cardSize.value.set(width, height);
    this.wear = wear;
    for (const material of [this.materials.front, this.materials.back]) {
      material.uniforms.wear.value.set(wear & 1 ? -1 : 1, wear & 2 ? -1 : 1);
      material.uniforms.paperColor.value.set(paper);
      material.uniforms.inkColor.value.set(ink);
    }

    const rows = Math.round((SEGMENTS * height) / width);
    const geometry = new THREE.BoxGeometry(width, height, THICKNESS, SEGMENTS, rows, 1);
    this.rest = Float32Array.from(geometry.attributes.position.array);
    this.wearSheet();
    // Box face order: +x, -x, +y, -y, +z (front), -z (back).
    const { edge, front, back } = this.materials;
    this.card = new THREE.Mesh(geometry, [edge, edge, edge, edge, front, back]);
    this.scene.add(this.card);
    this.shadow.setSize(4 * Math.max(width, height));
    this.update();
  }

  setFaces(front: HTMLCanvasElement, back: HTMLCanvasElement) {
    for (const [material, canvas] of [
      [this.materials.front, front],
      [this.materials.back, back],
    ] as const) {
      material.uniforms.map.value?.dispose();
      material.uniforms.map.value = faceTexture(canvas, this.renderer);
    }
    this.requestRender();
  }

  // Half turns: 0 shows the front, 1 the back, 2 the front again. Positive lifts the right
  // edge first.
  setTurn(turn: number) {
    this.turn = turn;
    this.update();
  }

  // Lifts each vertex by the wear under it: both faces and the cut edges alike, so the
  // board keeps its thickness as it bends. Flipped per card the same way the shader is.
  private wearSheet() {
    const { rest, width, height, heightField } = this;
    if (!rest) return;
    const count = rest.length / 3;
    this.lift = new Float32Array(count);
    if (!heightField) return;
    const scale = (WEAR_DEPTH * width) / FOLD_WIDTH;
    for (let i = 0; i < count; i++) {
      let u = rest[i * 3] / width + 0.5;
      let v = rest[i * 3 + 1] / height + 0.5;
      if (this.wear & 1) u = 1 - u;
      if (this.wear & 2) v = 1 - v;
      this.lift[i] = sampleHeight(heightField, u, v) * scale;
    }
  }

  private update() {
    const { card, rest, lift, width } = this;
    if (!card || !rest || !lift) return;
    const angle = Math.PI * this.turn;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // Gravity bows the sheet between the edge being held and the one on the table: most
    // at 45°, none lying flat or standing up.
    const sag = SAG * width * Math.abs(sin) * cos;

    const position = card.geometry.attributes.position;
    let lowest = Infinity;
    for (let i = 0; i < position.count; i++) {
      const x = rest[i * 3];
      const u = (2 * x) / width;
      const z = rest[i * 3 + 2] + lift[i] - sag * (1 - u * u);
      // About the card's long axis, so the right edge (+x) rises for positive turns.
      const worldZ = x * sin + z * cos;
      position.setXYZ(i, x * cos - z * sin, rest[i * 3 + 1], worldZ);
      lowest = Math.min(lowest, worldZ);
    }
    // The card always rests on the table at its lowest point.
    for (let i = 0; i < position.count; i++) position.setZ(i, position.getZ(i) - lowest);
    position.needsUpdate = true;
    card.geometry.computeVertexNormals();
    card.geometry.computeBoundingSphere();

    // The shadow takes the card's mid-plane, whose corners don't sag.
    const halfW = width / 2;
    const halfH = this.height / 2;
    this.shadow.setCorners(
      [
        [-halfW, -halfH],
        [halfW, -halfH],
        [halfW, halfH],
        [-halfW, halfH],
      ].map(([x, y]) => new THREE.Vector3(x * cos, y, x * sin - lowest)),
    );
    this.requestRender();
  }

  requestRender() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.card?.geometry.dispose();
    this.shadow.dispose();
    this.materials.front.uniforms.map.value?.dispose();
    this.materials.back.uniforms.map.value?.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
    this.relief.dispose();
    this.folds.dispose();
    this.renderer.dispose();
  }
}
