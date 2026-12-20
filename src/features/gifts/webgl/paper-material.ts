import * as THREE from "three";

// The printed face of the card, lit the way a game fakes depth on a flat surface. Nothing
// is displaced: the sheet's relief is a height map (paper-relief.webp, a felt of small
// pillowed segments with fibres across them) and its wear a slope map (paper-folds.webp),
// both baked by scripts/gifts/bake-relief.py. Per pixel the shader turns them into
//   - a normal, so each segment and crease catches the key light from its own angle,
//   - a soft self-shadow, marching from the pixel toward the light over the height field,
//     so as the card turns the light rakes lower and the segments throw longer shadows,
//   - cavity occlusion, darker where the surface sits below its surroundings,
//   - a barely-there broad sheen, where uncoated stock catches grazing light,
//   - ink taken unevenly by the fibres, so the print sits in the paper, not on it.
// The face's own canvas is the albedo: at rest, lying flat, it shows exactly that colour.

// The relief tile spans this many CSS px of card; its 1024 px map gives two texels per px.
export const RELIEF_TILE = 512;
const RELIEF_TEXELS = 1024;

// How deep the relief is, in CSS px, from the bottom of a groove to the top of a segment.
// Real cotton stock is nearer a tenth of a pixel; this is drawn the way a raking light
// photograph shows it.
const RELIEF_DEPTH = 0.45;
// How far self-shadow is traced toward the light, in CSS px.
const SHADOW_REACH = 6;

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vPos;
  varying vec3 vNormal;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPos = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D map;
  uniform sampler2D relief;
  uniform sampler2D folds;
  uniform float mapBias;
  uniform vec2 cardSize;
  uniform vec2 reliefOffset;
  // Front 1, back -1: the back is the same sheet seen from behind, so its folds are the
  // front's mirrored, with every ridge a valley.
  uniform float side;
  // Which way round this card's wear lies (1 or -1 per axis), so cards differ.
  uniform vec2 wear;
  uniform vec3 lightDir;
  uniform float ambient;
  uniform float key;
  uniform float bevel;
  uniform float bevelSlope;
  uniform float foldSlope;
  // The stock and its one ink, linear: where the printed face is ink, and how much.
  uniform vec3 paperColor;
  uniform vec3 inkColor;
  varying vec2 vUv;
  varying vec3 vPos;
  varying vec3 vNormal;

  const float TILE = ${RELIEF_TILE.toFixed(1)};
  const float TEXELS = ${RELIEF_TEXELS.toFixed(1)};
  const float DEPTH = ${RELIEF_DEPTH.toFixed(3)};
  const float REACH = ${SHADOW_REACH.toFixed(2)};

  float heightAt(vec2 px) {
    return texture2D(relief, px / TILE + reliefOffset).r;
  }

  void main() {
    // Position on the face in CSS px, y up like v.
    vec2 px = vUv * cardSize;
    vec3 albedo = texture2D(map, vUv, mapBias).rgb;

    // Tangent frame from screen derivatives: T along +u (+x across the face), B along +v.
    vec3 N = normalize(vNormal);
    vec3 q0 = dFdx(vPos);
    vec3 q1 = dFdy(vPos);
    vec2 st0 = dFdx(vUv);
    vec2 st1 = dFdy(vUv);
    vec3 q1perp = cross(q1, N);
    vec3 q0perp = cross(N, q0);
    vec3 T = normalize(q1perp * st0.x + q0perp * st1.x);
    vec3 B = normalize(q1perp * st0.y + q0perp * st1.y);

    // Relief slope by central differences, a texel apart or, when the card is minified,
    // a screen pixel apart, so the slope stays the one of the mip level being sampled.
    float pxPerScreen = max(length(dFdx(px)), length(dFdy(px)));
    float e = max(TILE / TEXELS, pxPerScreen);
    float h0 = heightAt(px);
    vec2 slope = vec2(
      heightAt(px + vec2(e, 0.0)) - heightAt(px - vec2(e, 0.0)),
      heightAt(px + vec2(0.0, e)) - heightAt(px - vec2(0.0, e))
    ) * DEPTH / (2.0 * e);

    // The sharp part of the folds (the mesh carries their broad shape), sampled where this
    // point of the sheet is on the front. The map stores ±0.5 slope at full scale.
    vec2 fuv = vUv;
    vec2 fsign = wear;
    if (side < 0.0) { fuv.x = 1.0 - fuv.x; fsign.x = -fsign.x; }
    fuv = mix(fuv, 1.0 - fuv, step(wear, vec2(0.0)));
    vec3 fold = texture2D(folds, fuv).rgb * 2.0 - 1.0;
    slope += fold.xy * 0.5 * fsign * side * foldSlope;
    float curve = fold.z * side;

    vec3 n = vec3(-slope, 1.0);
    // Within a px or so of the edge the face rounds over into the cut.
    vec2 toEdge = min(px, cardSize - px);
    vec2 outward = sign(px - cardSize * 0.5);
    n.xy += outward * bevelSlope * (1.0 - smoothstep(0.0, bevel, toEdge));
    n = normalize(n);
    vec3 normal = normalize(T * n.x + B * n.y + N * n.z);

    // The light in the face's own frame, to trace its shadow across the relief.
    vec3 L = normalize(lightDir);
    vec3 Lt = vec3(dot(L, T), dot(L, B), dot(L, N));
    float shadow = 1.0;
    if (Lt.z > 0.0) {
      // Toward the light across the face, and how fast the ray climbs per px.
      vec2 toward = normalize(Lt.xy + 1e-5);
      float climb = Lt.z / max(length(Lt.xy), 1e-3);
      float base = h0 * DEPTH;
      float blocked = 0.0;
      for (int i = 1; i <= 10; i++) {
        float d = REACH * float(i) / 10.0;
        float ray = base + d * climb;
        float above = heightAt(px + toward * d) * DEPTH - ray;
        // Blockers nearby cast a harder shadow than ones further along: a soft penumbra.
        blocked = max(blocked, above * 2.2 / (0.6 + d * 0.35));
      }
      shadow = 1.0 - 0.6 * smoothstep(0.0, 1.0, blocked);
    }
    // A face turned away from the light gets none of it at all.
    float facing = smoothstep(0.0, 0.12, Lt.z);

    // Cavity: how far below the surrounding few px this point sits.
    float around = texture2D(relief, px / TILE + reliefOffset, 3.5).r;
    float cavity = clamp((around - h0) * 2.4, 0.0, 1.0);

    // Ink printed into the stock rather than laid over it: the plate only kisses the tops
    // of the fibres, so raised ones carry less, and ink pools a little in the dips. How
    // much ink a pixel has is read back from the face against the paper colour.
    vec3 inkStep = inkColor - paperColor;
    float inkTotal = max(dot(inkStep, inkStep), 1e-4);
    float coverage = clamp(dot(albedo - paperColor, inkStep) / inkTotal, 0.0, 1.0);
    float raised = h0 - around;
    float take = 1.0 - 0.75 * smoothstep(0.03, 0.25, raised) + 0.25 * smoothstep(0.03, 0.25, -raised);
    // The stock's tone shows through even solid ink.
    float printed = clamp(coverage * take, 0.0, 1.0) * 0.93;
    albedo += (printed - coverage) * inkStep;
    float ao = 1.0 - 0.08 * cavity - 0.12 * max(-curve, 0.0);

    // At rest, lying flat (normal straight up, no shadow, no cavity), ambient plus key
    // adds up to exactly the printed colour.
    float diffuse = max(dot(normal, L), 0.0) / max(L.z, 1e-3);
    float sky = 0.82 + 0.18 * normal.z;
    vec3 light = vec3(ambient * sky * ao + key * diffuse * shadow * facing * mix(1.0, ao, 0.4));

    vec3 V = normalize(cameraPosition - vPos);
    vec3 H = normalize(L + V);
    float fresnel = pow(1.0 - max(dot(normal, V), 0.0), 5.0);
    float sheen = pow(max(dot(normal, H), 0.0), 12.0) * (0.01 + 0.08 * fresnel);
    vec3 color = albedo * light + vec3(sheen * shadow * facing);

    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

export type PaperMaterial = THREE.ShaderMaterial & {
  uniforms: {
    map: { value: THREE.Texture | null };
    side: { value: number };
    wear: { value: THREE.Vector2 };
    reliefOffset: { value: THREE.Vector2 };
    paperColor: { value: THREE.Color };
    inkColor: { value: THREE.Color };
  };
};

export function createPaperMaterial(options: {
  side: 1 | -1;
  relief: THREE.Texture;
  folds: THREE.Texture;
  cardSize: { value: THREE.Vector2 };
  light: THREE.Vector3;
  ambient: number;
  key: number;
  mapBias: number;
  bevel: number;
  bevelSlope: number;
  // How deep the folds are drawn, as a share of the baked wear (the mesh's WEAR_DEPTH).
  foldSlope: number;
}): PaperMaterial {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      map: { value: null },
      relief: { value: options.relief },
      folds: { value: options.folds },
      mapBias: { value: options.mapBias },
      cardSize: options.cardSize,
      // The back of a sheet is its other side: a different stretch of the felt.
      reliefOffset: { value: new THREE.Vector2(...(options.side > 0 ? [0, 0] : [0.37, 0.61])) },
      side: { value: options.side },
      wear: { value: new THREE.Vector2(1, 1) },
      lightDir: { value: options.light },
      ambient: { value: options.ambient },
      key: { value: options.key },
      bevel: { value: options.bevel },
      bevelSlope: { value: options.bevelSlope },
      foldSlope: { value: options.foldSlope },
      paperColor: { value: new THREE.Color() },
      inkColor: { value: new THREE.Color() },
    },
  }) as PaperMaterial;
}
