// Gelände des Tals (fein aufgelöst) mit prozeduraler Färbung: Gras, Erde, Wege, Fels, Moos, Sand, Schnee.
// Dieselbe Färbung (GROUND_LIB) nutzt der Gebirgsring, damit am Übergang keine Naht sichtbar ist.
import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, Vector2, Vector4, type Texture } from 'three';
import { HALF, TILE, castlePlace, worldHeight } from '../../core/worldgen';
import { CASTLE_FLAT } from '../../core/castlePlace';
import { ENV_PARS, TOON_LIB, envUniforms, type EnvLike } from '../materials/toon';

/** Halbe Kantenlänge des fein aufgelösten Geländes (Welteinheiten) */
export const TERRAIN_HALF = 72;
const SKIRT = 3;

/** Gitter über [-half, half]² mit Höhen aus worldHeight, Normalen aus zentralen Differenzen und Randschürze. */
export function buildTerrainGeometry(seed: number, step: number, half = TERRAIN_HALF): BufferGeometry {
  const n = Math.round((2 * half) / step) + 1;
  const ext = n + 2;
  // Höhen mit einem zusätzlichen Rand für die Normalen
  const H = new Float32Array(ext * ext);
  for (let r = 0; r < ext; r++)
    for (let c = 0; c < ext; c++) H[r * ext + c] = worldHeight(-half + (c - 1) * step, -half + (r - 1) * step, seed);
  const skirtCount = 4 * (n - 1);
  const count = n * n + skirtCount * 2;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const v = r * n + c;
      const e = (r + 1) * ext + (c + 1);
      pos[v * 3] = -half + c * step;
      pos[v * 3 + 1] = H[e];
      pos[v * 3 + 2] = -half + r * step;
      let nx = H[e - 1] - H[e + 1];
      let ny = 2 * step;
      let nz = H[e - ext] - H[e + ext];
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      nor[v * 3] = nx;
      nor[v * 3 + 1] = ny;
      nor[v * 3 + 2] = nz;
    }
  const idx: number[] = [];
  for (let r = 0; r < n - 1; r++)
    for (let c = 0; c < n - 1; c++) {
      const a = r * n + c;
      const b = a + 1;
      const d = a + n;
      const e = d + 1;
      // Diagonale abwechselnd, damit keine Richtung bevorzugt wirkt
      if ((r + c) % 2 === 0) idx.push(a, d, b, b, d, e);
      else idx.push(a, d, e, a, e, b);
    }
  // Randschürze: Rand-Ring nach unten gezogen (verdeckt Spalten zum Gebirgsring)
  const ring: number[] = [];
  for (let c = 0; c < n - 1; c++) ring.push(c);
  for (let r = 0; r < n - 1; r++) ring.push(r * n + (n - 1));
  for (let c = n - 1; c > 0; c--) ring.push((n - 1) * n + c);
  for (let r = n - 1; r > 0; r--) ring.push(r * n);
  let v = n * n;
  const top0 = v;
  for (const src of ring) {
    for (let k = 0; k < 3; k++) {
      pos[v * 3 + k] = pos[src * 3 + k];
      nor[v * 3 + k] = nor[src * 3 + k];
    }
    v++;
  }
  const bot0 = v;
  for (const src of ring) {
    pos[v * 3] = pos[src * 3];
    pos[v * 3 + 1] = pos[src * 3 + 1] - SKIRT;
    pos[v * 3 + 2] = pos[src * 3 + 2];
    for (let k = 0; k < 3; k++) nor[v * 3 + k] = nor[src * 3 + k];
    v++;
  }
  for (let k = 0; k < ring.length; k++) {
    const k2 = (k + 1) % ring.length;
    idx.push(top0 + k, top0 + k2, bot0 + k, bot0 + k, top0 + k2, bot0 + k2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setIndex(new BufferAttribute(new Uint32Array(idx), 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Bodenbemalung lesen (Wege/Sand, Ackerboden, Kies, Wiesenblumen) – auch für Gras und Bodendetails */
export const PAINT_LIB = /* glsl */ `
uniform sampler2D uPaint;
uniform float uPaintOn;

vec4 paintAt(vec2 xz) {
  vec2 uv = (xz / ${TILE.toFixed(1)} + ${HALF.toFixed(1)}) / ${(2 * HALF).toFixed(1)};
  if (uPaintOn < 0.5) return vec4(0.0);
  // über den Kartenrand hinaus sanft auslaufen statt hart abzuschneiden
  vec2 o = max(max(-uv, uv - 1.0), 0.0);
  float fade = 1.0 - smoothstep(0.0, 0.06, max(o.x, o.y));
  return texture2D(uPaint, clamp(uv, 0.0, 1.0)) * fade;
}
`;

/** Wiesengrün mit sanften Farbwechseln und Jahreszeiten – Boden und Grashalme teilen sich diese Farbe */
export const MEADOW_LIB = /* glsl */ `
vec3 meadowGreen(vec2 xz) {
  vec4 nz1 = noise4(xz * 0.0031);
  vec4 nz2 = noise4(xz * 0.021);
  vec4 nz3 = noise4(xz * 0.13);
  vec3 g = mix(RGB(40, 112, 64), RGB(76, 144, 64), smoothstep(0.3, 0.7, nz1.r));
  g = mix(g, RGB(130, 170, 72), smoothstep(0.5, 0.85, nz2.g) * 0.35);
  g = mix(g, RGB(44, 122, 92), smoothstep(0.55, 0.9, nz2.r) * 0.3);
  g *= 0.9 + 0.16 * nz3.a;
  // Jahreszeiten – Herbst: goldene Wiesen mit rostroten Flecken statt Oliv, ein paar grüne Inseln bleiben
  vec3 au = mix(RGB(184, 140, 54), RGB(160, 88, 42), smoothstep(0.55, 0.85, nz2.b) * 0.75);
  au = mix(au, RGB(214, 178, 84), smoothstep(0.55, 0.9, nz1.g) * 0.4);
  g = mix(g, au * (0.92 + 0.14 * nz3.a), uAutumn * (0.45 + 0.3 * smoothstep(0.3, 0.75, nz2.g)));
  g = mix(g, RGB(132, 196, 96), uSpring * 0.25);
  return g;
}
`;

/** Bodenfärbung (Albedo, linear) – gemeinsam für Tal und Gebirge */
export const GROUND_LIB = /* glsl */ `
// Burgwiese um das Schloss: Mitte (x, z), Radius der flachen Wiese, Breite des Übergangs
uniform vec4 uCastle;
${PAINT_LIB}
${MEADOW_LIB}

/** Blumen-Tupfer in Wiesen (nur in Kameranähe, weiter weg als farbiger Schimmer): Farbe rgb, Deckung a */
vec4 meadowFlowers(vec2 xz, float density, float camDist) {
  vec2 p = xz * 1.3;
  vec2 cell = floor(p);
  vec2 f = fract(p) - 0.5;
  vec4 h = texture2D(uNoise, cell * 0.0137 + 0.5);
  vec2 o = (h.rg - 0.5) * 0.55;
  float d = length(f - o);
  float near = 1.0 - smoothstep(18.0, 42.0, camDist);
  float on = step(1.0 - density * 0.7, h.b) * (1.0 - smoothstep(0.12, 0.2, d)) * near;
  vec3 c = RGB(255, 128, 178);
  if (h.a > 0.25) c = RGB(255, 214, 64);
  if (h.a > 0.5) c = RGB(250, 250, 255);
  if (h.a > 0.72) c = RGB(128, 150, 255);
  if (h.a > 0.88) c = RGB(255, 104, 80);
  return vec4(c, on);
}

vec3 groundAlbedo(vec3 wp, vec3 n, out float rockOut) {
  vec2 xz = wp.xz;
  float hgt = wp.y;
  float slope = 1.0 - n.y;
  vec4 nz1 = noise4(xz * 0.0031);
  vec4 nz2 = noise4(xz * 0.021);
  vec4 nz3 = noise4(xz * 0.13);
  float big = nz1.r;
  float mid = nz2.g;
  float fine = nz3.a;
  vec4 paint = paintAt(xz);
  float camDist = distance(cameraPosition, wp);

  float outside = smoothstep(6.0, 30.0, max(abs(xz.x), abs(xz.y)) - 62.0);
  float alpine = smoothstep(45.0, 115.0, hgt + (mid - 0.5) * 30.0) * outside;
  // Burgwiese: sattes Wiesengrün mitten im Gebirge, zum Hang hin ausgefranst
  float castleMeadow = 1.0 - smoothstep(uCastle.z, uCastle.z + uCastle.w, distance(xz, uCastle.xy) + (mid - 0.5) * 22.0 + (fine - 0.5) * 6.0);
  alpine *= 1.0 - castleMeadow;

  // Gras: kräftiges, aber natürliches Grün mit sanften Farbwechseln (dieselbe Farbe wie die Grashalme)
  vec3 g = meadowGreen(xz);
  // Almwiesen in der Höhe
  g = mix(g, mix(RGB(150, 166, 92), RGB(176, 180, 110), fine), alpine * 0.75);

  // Fels: im Tal warm-grau, im Gebirge kühles Blau-Violett (Variation nur über Flächenrauschen, keine Streifen)
  float rv = nz2.r * 0.6 + nz1.g * 0.4;
  vec3 rockLo = mix(RGB(126, 114, 106), RGB(168, 156, 144), smoothstep(0.3, 0.75, rv));
  vec3 rockHi = mix(RGB(92, 94, 130), RGB(142, 140, 174), smoothstep(0.3, 0.75, rv));
  vec3 r = mix(rockLo, rockHi, outside);
  r *= 0.88 + 0.2 * nz3.g;
  // Moos und Grasbänder auf Absätzen
  float moss = smoothstep(0.55, 0.8, nz2.b) * smoothstep(-3.0, 60.0, hgt) * (1.0 - uSnow) * (1.0 - alpine);
  r = mix(r, RGB(78, 132, 70), moss * 0.45);
  r = mix(r, RGB(92, 150, 66), smoothstep(0.6, 0.8, n.y + mid * 0.25) * 0.65 * (1.0 - alpine));
  float rockLow = mix(0.3, 0.22, alpine);
  float rock = smoothstep(rockLow, rockLow + 0.18, slope + (mid - 0.5) * 0.3);
  vec3 col = mix(g, r, rock);

  // Nadelwälder an den Hängen außerhalb des Tals
  float treeLine = 1.0 - smoothstep(110.0, 160.0, hgt + (mid - 0.5) * 50.0);
  float forest = outside * smoothstep(0.4, 0.62, big * 0.75 + n.y * 0.45) * treeLine * (1.0 - rock * 0.9) * smoothstep(4.0, 16.0, hgt);
  vec3 forestCol = mix(RGB(28, 82, 58), RGB(52, 110, 64), fine);
  forestCol = mix(forestCol, RGB(168, 92, 44), uAutumn * 0.4 * step(0.6, nz3.r));
  col = mix(col, forestCol, forest * 0.9);

  // Sandstrand: flacher, ganz niedriger Boden außerhalb der Täler (Meeresküste, Seeufer, Grund im Flachwasser)
  float beach = outside * (1.0 - smoothstep(0.55, 1.0, hgt + (mid - 0.5) * 0.3 + (fine - 0.5) * 0.08)) * (1.0 - smoothstep(0.2, 0.45, slope));
  if (beach > 0.001) {
    // heller Korallensand: vom Wind gekämmte Rippeln, einzelne Körner und Muschelsplitter, nasser Saum am Wasser
    vec4 grain = noise4(xz * 1.9);
    vec4 grain2 = noise4(xz * 5.3);
    float warp = (nz2.b - 0.5) * 9.0 + (fine - 0.5) * 2.0;
    float ripple = sin(dot(xz, vec2(0.83, 0.56)) * 3.1 + warp) * 0.5 + 0.5;
    ripple = smoothstep(0.15, 0.95, ripple) * (1.0 - smoothstep(30.0, 90.0, camDist));
    vec3 sandCol = mix(RGB(238, 216, 166), RGB(252, 238, 200), nz3.r * 0.6 + grain.g * 0.4);
    sandCol *= 0.9 + 0.12 * ripple + 0.06 * (grain2.a - 0.5);
    float speck = step(0.86, grain2.r) * (1.0 - smoothstep(18.0, 45.0, camDist));
    sandCol = mix(sandCol, mix(RGB(176, 150, 112), RGB(255, 246, 236), step(0.5, grain2.b)), speck * 0.55);
    float shells = step(0.965, grain.b) * (1.0 - smoothstep(25.0, 60.0, camDist));
    sandCol = mix(sandCol, RGB(255, 226, 214), shells * 0.8);
    float wet = 1.0 - smoothstep(0.05, 0.32, hgt + (grain.r - 0.5) * 0.12);
    sandCol = mix(sandCol, RGB(184, 160, 116), wet * 0.75);
    col = mix(col, sandCol, beach);
  }

  // Meeresgrund unter tiefem Wasser: blau, damit das Meer in der Ferne (ohne Wasserfläche) bis zum Horizont reicht
  float ocean = outside * smoothstep(-2.5, -6.0, hgt) * (1.0 - smoothstep(-22.0, -27.0, hgt));
  col = mix(col, mix(RGB(26, 96, 160), RGB(18, 64, 128), smoothstep(-6.0, -12.0, hgt)), ocean);

  // Bemalung mit ausgefransten Rändern: Wege/Sand, Ackerboden, Kies/Pflaster
  float pathAmt = smoothstep(0.3, 0.7, paint.r + (nz2.r - 0.5) * 0.5 + (fine - 0.5) * 0.15);
  // Sand und Wege nur auf flachem Boden, nicht an Klippen
  pathAmt *= 1.0 - smoothstep(0.35, 0.6, slope);
  vec3 pathCol = mix(RGB(226, 190, 130), RGB(242, 214, 158), nz3.r) * (0.93 + 0.1 * fine);
  col = mix(col, pathCol, pathAmt);
  vec3 soilCol = mix(RGB(108, 72, 48), RGB(136, 94, 60), fine);
  col = mix(col, soilCol, paint.g);
  float stoneAmt = smoothstep(0.3, 0.7, paint.b + (nz2.r - 0.5) * 0.5);
  vec3 stoneCol = mix(RGB(122, 114, 106), RGB(160, 150, 138), nz2.g) * (0.9 + 0.14 * fine);
  col = mix(col, stoneCol, stoneAmt);
  float flowerAmt = max(paint.a, castleMeadow * 0.6) * (1.0 - rock) * (1.0 - pathAmt) * (1.0 - paint.g) * (1.0 - uSnow) * (1.0 - uAutumn * 0.7) * (0.55 + uSpring * 0.6);
  // Blumenwiesen: in der Ferne ein zarter Farbschimmer, nah einzelne Blüten
  col = mix(col, mix(RGB(255, 190, 214), RGB(255, 236, 140), nz2.r), flowerAmt * smoothstep(0.55, 0.9, nz3.b) * 0.16);
  vec4 fl = meadowFlowers(xz, flowerAmt, camDist);
  col = mix(col, fl.rgb, fl.a);

  // Ufer: nasser Sand, Flussbett
  col = mix(col, RGB(150, 140, 112), (1.0 - smoothstep(-0.4, 0.25, hgt)) * (1.0 - outside));

  // Schnee: oberhalb der Schneegrenze und im Winter überall auf flachem Boden
  float snowLine = uSnowLine + (mid - 0.5) * 70.0;
  float high = smoothstep(snowLine, snowLine + 40.0, hgt) * (1.0 - castleMeadow);
  float snowAmt = max(high, uSnow * (1.0 - pathAmt * 0.4));
  // hoch oben hält sich Schnee auch an steileren Flanken
  float hold = smoothstep(0.28, 0.62, n.y + (fine - 0.5) * 0.25 + smoothstep(snowLine, snowLine + 160.0, hgt) * 0.4 + (nz2.r - 0.5) * 0.3);
  snowAmt *= hold;
  col = mix(col, mix(RGB(226, 234, 252), RGB(250, 252, 255), fine), snowAmt);
  rockOut = rock * (1.0 - snowAmt);
  return col;
}
`;

const VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
#ifdef CHUNK_MASK
// Blöcke der großen Welt, die schon fein geladen sind: dort taucht das grobe Ferngelände tief unter das feine Gelände.
// An der Grenze entsteht so eine schräge Übergangswand – kein Spalt, durch den man das Wolkenmeer sähe.
uniform sampler2D uChunkMask;
uniform vec2 uWorldOrigin;
// Weltkoordinaten der Fenster-Ecke (wandert mit der Figur) und Kantenlänge des Fensters
uniform vec2 uMaskCorner;
uniform float uMaskSpan;
#define MASK_SINK 240.0
#endif
void main() {
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #ifdef CHUNK_MASK
  vec2 gw = ((modelMatrix * vec4(transformed, 1.0)).xz + uWorldOrigin - uMaskCorner) / uMaskSpan;
  if (gw.x > 0.0 && gw.y > 0.0 && gw.x < 1.0 && gw.y < 1.0) transformed.y -= MASK_SINK * step(0.5, texture2D(uChunkMask, gw).r);
  #endif
  #include <project_vertex>
  #include <logdepthbuf_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${ENV_PARS}
${TOON_LIB}
${GROUND_LIB}
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vWorldNormal);
  // leichte Unebenheiten (nur ein Hauch, damit die Stufen-Schattierung ruhig bleibt)
  vec2 e = vec2(1.5, 0.0);
  float b0 = noiseA(vWorldPos.xz * 0.035);
  float bx = noiseA((vWorldPos.xz + e.xy) * 0.035);
  float bz = noiseA((vWorldPos.xz + e.yx) * 0.035);
  n = normalize(n + vec3(b0 - bx, 0.0, b0 - bz) * 0.35);
  float rock;
  vec3 albedo = groundAlbedo(vWorldPos, n, rock);
  albedo *= 1.0 - uWet * 0.22;
  vec3 v = normalize(cameraPosition - vWorldPos);
  float sh = getShadowMask() * cloudShadow(vWorldPos) * duskLight(vWorldPos);
  vec3 col = toonShade(albedo, n, v, sh, rock * 0.35);
  col = applyAtmosphere(col, vWorldPos);
  gl_FragColor = vec4(col, 1.0);
}
`;

/** Maske der fein geladenen Blöcke (Fenster um die Figur) und Lage des Dorf-Ursprungs in der Welt */
export interface ChunkMask {
  texture: Texture;
  origin: { x: number; z: number };
  /** Weltkoordinaten der Fenster-Ecke (wird beim Wandern verschoben) */
  corner: Vector2;
  /** Kantenlänge des Fensters in Welteinheiten */
  span: number;
}

/** Boden-Material; `seed` bestimmt, wo die Burgwiese liegt; mit `mask` taucht es unter geladenen Blöcken ab (Ferngelände) */
export function createGroundMaterial(env: EnvLike, paint: Texture | null, seed: number, mask?: ChunkMask): ShaderMaterial {
  const castle = castlePlace(seed);
  return new ShaderMaterial({
    uniforms: envUniforms(env, {
      uPaint: { value: paint },
      uPaintOn: { value: paint ? 1 : 0 },
      uCastle: { value: new Vector4(castle.x, castle.z, CASTLE_FLAT + 2, 34) },
      ...(mask ? { uChunkMask: { value: mask.texture }, uWorldOrigin: { value: new Vector2(mask.origin.x, mask.origin.z) }, uMaskCorner: { value: mask.corner }, uMaskSpan: { value: mask.span } } : {}),
    }),
    defines: mask ? { CHUNK_MASK: '' } : {},
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    lights: true,
    fog: false,
  });
}

export class Terrain {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;

  constructor(env: EnvLike, seed: number, paint: Texture, step: number) {
    this.material = createGroundMaterial(env, paint, seed);
    this.mesh = new Mesh(buildTerrainGeometry(seed, step), this.material);
    this.mesh.name = 'terrain';
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.updateMatrix();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
