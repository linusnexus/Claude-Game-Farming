// Fluss und Bergsee: eine Wasserfläche aus Kacheln (Tiefe und Strömung je Ecke), Anime-Wasser-Shader mit
// Himmelsspiegelung (auch das Abendrot), Glitzern, Ufer-Schaum und Gischt-Ringen unter dem Wasserfall.
// Dazu Seerosen, Schilf und Steine im Flussbett.
import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  Object3D,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector4,
  type Material,
} from 'three';
import { createNoise2D, mulberry32 } from '../../core/rng';
import { lakeQ, riverInfo, WATER_LEVEL, worldHeight, type WorldMap } from '../../core/worldgen';
import { createToonMaterial, ENV_PARS, envUniforms, TOON_LIB, type EnvLike } from '../materials/toon';

/** Rasterweite der Wasserfläche (Welteinheiten) */
const CELL = 1;

/**
 * Höhe des Wasserspiegels an einer Stelle: See und Fluss im Tal auf 0, der Fluss auf dem Plateau oben.
 * `null` auf trockenem Land und dort, wo die Wasserfälle stürzen.
 */
export function waterLevelAt(map: WorldMap, x: number, z: number): number | null {
  const wf = map.waterfall;
  if (z >= map.southFall.z - 0.5) return null;
  if (z > wf.topZ - 0.6 && z < wf.bottomZ + 0.6) return null;
  if (lakeQ(x, z, map.seed) < 1.18) return WATER_LEVEL;
  const r = riverInfo(x, z, map.seed);
  if (r.d < r.w + 2.2) return r.level;
  return null;
}

/** Fluss-Richtung (Einheitsvektor) und halbe Breite am nächsten Flussabschnitt */
function riverTangent(map: WorldMap, x: number, z: number): { dx: number; dz: number; w: number } {
  const pts = map.river;
  let best = Infinity;
  let bi = 0;
  let bt = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const len2 = abx * abx + abz * abz || 1;
    const t = Math.min(1, Math.max(0, ((x - a.x) * abx + (z - a.z) * abz) / len2));
    const px = a.x + abx * t - x;
    const pz = a.z + abz * t - z;
    const d = px * px + pz * pz;
    if (d < best) {
      best = d;
      bi = k;
      bt = t;
    }
  }
  const a = pts[bi];
  const b = pts[bi + 1];
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { dx: (b.x - a.x) / len, dz: (b.z - a.z) / len, w: a.w + (b.w - a.w) * bt };
}

/** Wasserfläche als Kachel-Netz: position, normal, aDepth (Wassertiefe), aFlow (Strömung xz) */
export function buildWaterGeometry(map: WorldMap): BufferGeometry {
  const seed = map.seed;
  // Umriss: Fluss (ohne Sturzstrecken) und See
  let x0 = map.lake.x - map.lake.rx * 1.3;
  let x1 = map.lake.x + map.lake.rx * 1.3;
  let z0 = map.lake.z - map.lake.rz * 1.3;
  let z1 = map.lake.z + map.lake.rz * 1.3;
  for (const p of map.river) {
    if (p.z >= map.southFall.z) continue;
    x0 = Math.min(x0, p.x - p.w - 3);
    x1 = Math.max(x1, p.x + p.w + 3);
    z0 = Math.min(z0, p.z - p.w - 3);
    z1 = Math.max(z1, p.z + p.w + 3);
  }
  x0 = Math.floor(x0);
  z0 = Math.floor(z0);
  const nx = Math.ceil((x1 - x0) / CELL) + 1;
  const nz = Math.ceil((z1 - z0) / CELL) + 1;

  // Wasserspiegel und Tiefe an allen Rasterpunkten
  const level = new Float32Array(nx * nz).fill(Number.NaN);
  const depth = new Float32Array(nx * nz);
  for (let gz = 0; gz < nz; gz++) {
    for (let gx = 0; gx < nx; gx++) {
      const x = x0 + gx * CELL;
      const z = z0 + gz * CELL;
      const l = waterLevelAt(map, x, z);
      if (l === null) continue;
      const k = gz * nx + gx;
      level[k] = l;
      depth[k] = l - worldHeight(x, z, seed);
    }
  }

  // Zellen mit Wasser sammeln, Eckpunkte gemeinsam nutzen
  const vertexOf = new Int32Array(nx * nz).fill(-1);
  const pos: number[] = [];
  const dep: number[] = [];
  const flo: number[] = [];
  const idx: number[] = [];
  const vertex = (gx: number, gz: number): number => {
    const k = gz * nx + gx;
    if (vertexOf[k] >= 0) return vertexOf[k];
    const x = x0 + gx * CELL;
    const z = z0 + gz * CELL;
    const v = pos.length / 3;
    pos.push(x, level[k], z);
    dep.push(depth[k]);
    const t = riverTangent(map, x, z);
    // schmale Stellen fließen schneller, im See treibt es nur sacht
    let speed = Math.min(1.3, Math.max(0.4, 2.8 / Math.max(t.w, 0.5)));
    speed *= 0.15 + 0.85 * smoothstep01((lakeQ(x, z, seed) - 0.75) / 0.4);
    flo.push(t.dx * speed, t.dz * speed);
    vertexOf[k] = v;
    return v;
  };
  for (let gz = 0; gz < nz - 1; gz++) {
    for (let gx = 0; gx < nx - 1; gx++) {
      const k00 = gz * nx + gx;
      const k10 = k00 + 1;
      const k01 = k00 + nx;
      const k11 = k01 + 1;
      const l = level[k00];
      if (Number.isNaN(l) || Number.isNaN(level[k10]) || Number.isNaN(level[k01]) || Number.isNaN(level[k11])) continue;
      if (Math.abs(level[k10] - l) > 0.01 || Math.abs(level[k01] - l) > 0.01 || Math.abs(level[k11] - l) > 0.01) continue;
      if (Math.max(depth[k00], depth[k10], depth[k01], depth[k11]) < 0.02) continue;
      const a = vertex(gx, gz);
      const b = vertex(gx + 1, gz);
      const c = vertex(gx, gz + 1);
      const d = vertex(gx + 1, gz + 1);
      idx.push(a, c, b, b, c, d);
    }
  }

  const geo = new BufferGeometry();
  const n = pos.length / 3;
  const normals = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) normals[k * 3 + 1] = 1;
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new BufferAttribute(normals, 3));
  geo.setAttribute('aDepth', new BufferAttribute(new Float32Array(dep), 1));
  geo.setAttribute('aFlow', new BufferAttribute(new Float32Array(flo), 2));
  geo.setIndex(new BufferAttribute(new Uint32Array(idx), 1));
  geo.computeBoundingSphere();
  return geo;
}

function smoothstep01(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

export interface Lily {
  x: number;
  z: number;
  /** Größe des Blatts */
  s: number;
  rot: number;
  /** 0 = keine Blüte, 1 = rosa, 2 = weiß */
  flower: number;
}

export interface Reed {
  x: number;
  z: number;
  /** Halmhöhe */
  h: number;
  rot: number;
  /** Halme im Büschel */
  n: number;
}

export interface Stone {
  x: number;
  y: number;
  z: number;
  s: number;
  rot: number;
}

export interface ShoreDetails {
  lilies: Lily[];
  reeds: Reed[];
  stones: Stone[];
}

/** Seerosen, Schilf und Steine – fest aus der Welt abgeleitet, `density` 0…1.3 nach Qualitätsstufe */
export function placeShoreDetails(map: WorldMap, density: number): ShoreDetails {
  const seed = map.seed;
  const r = mulberry32(seed + 404);
  const cluster = createNoise2D(seed + 405);
  const { lake } = map;

  // Seerosen: in Gruppen auf ruhigem, nicht zu tiefem Wasser
  const lilies: Lily[] = [];
  const lilyTarget = Math.round(70 * density);
  for (let tries = 0; tries < lilyTarget * 60 && lilies.length < lilyTarget; tries++) {
    const x = lake.x + (r() * 2 - 1) * lake.rx;
    const z = lake.z + (r() * 2 - 1) * lake.rz;
    if (lakeQ(x, z, seed) > 0.93) continue;
    if (cluster(x * 0.09, z * 0.09) < 0.15) continue;
    const d = WATER_LEVEL - worldHeight(x, z, seed);
    if (d < 0.3 || d > 2.4) continue;
    lilies.push({ x, z, s: 0.35 + r() * 0.45, rot: r() * Math.PI * 2, flower: r() < 0.3 ? (r() < 0.55 ? 1 : 2) : 0 });
  }

  // Schilf: am Seeufer und an den Flussufern im Tal
  const reeds: Reed[] = [];
  const reedTarget = Math.round(260 * density);
  const valleyRiver = map.river.filter((p) => p.z > map.waterfall.bottomZ + 2 && p.z < map.southFall.z - 2);
  for (let tries = 0; tries < reedTarget * 40 && reeds.length < reedTarget; tries++) {
    let x: number;
    let z: number;
    if (r() < 0.55) {
      const a = r() * Math.PI * 2;
      const q = 0.92 + r() * 0.2;
      x = lake.x + Math.cos(a) * lake.rx * q;
      z = lake.z + Math.sin(a) * lake.rz * q;
    } else {
      const p = valleyRiver[Math.floor(r() * valleyRiver.length)];
      const t = riverTangent(map, p.x, p.z);
      const side = r() < 0.5 ? -1 : 1;
      const off = side * (p.w + (r() - 0.5) * 1.2);
      x = p.x - t.dz * off;
      z = p.z + t.dx * off;
    }
    if (cluster(x * 0.13 + 7, z * 0.13) < -0.25) continue;
    const level = waterLevelAt(map, x, z);
    if (level === null) continue;
    const diff = worldHeight(x, z, seed) - level;
    if (diff < -0.5 || diff > 0.4) continue;
    reeds.push({ x, z, h: 0.9 + r() * 0.8, rot: r() * Math.PI * 2, n: 3 + Math.floor(r() * 4) });
  }

  // Steine: im Flussbett (teils unter Wasser) und am Ufer, auch oben auf dem Plateau
  const stones: Stone[] = [];
  const stoneTarget = Math.round(110 * density);
  const runs = map.river.filter((p) => p.z < map.southFall.z - 2 && (p.z < map.waterfall.topZ - 1 || p.z > map.waterfall.bottomZ + 1));
  for (let tries = 0; tries < stoneTarget * 30 && stones.length < stoneTarget; tries++) {
    const p = runs[Math.floor(r() * runs.length)];
    if (lakeQ(p.x, p.z, seed) < 1.1) continue;
    const t = riverTangent(map, p.x, p.z);
    const off = (r() * 2 - 1) * (p.w + 0.8);
    const x = p.x - t.dz * off + t.dx * (r() - 0.5) * 1.5;
    const z = p.z + t.dx * off + t.dz * (r() - 0.5) * 1.5;
    const info = riverInfo(x, z, seed);
    if (info.d >= info.w + 1.2) continue;
    const big = info.d > info.w * 0.8;
    stones.push({ x, y: worldHeight(x, z, seed), z, s: big ? 0.35 + r() * 0.45 : 0.16 + r() * 0.3, rot: r() * Math.PI * 2 });
  }

  return { lilies, reeds, stones };
}

// ——— Wasser-Shader ———

const WATER_VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
attribute float aDepth;
attribute vec2 aFlow;
varying vec3 vWorldPos;
varying float vDepth;
varying vec2 vFlow;
void main() {
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <logdepthbuf_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vDepth = aDepth;
  vFlow = aFlow;
}
`;

const WATER_FRAGMENT = /* glsl */ `
#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${ENV_PARS}
${TOON_LIB}
uniform vec4 uFalls[2];
varying vec3 vWorldPos;
varying float vDepth;
varying vec2 vFlow;

vec2 ripple(vec2 p) { return texture2D(uNoise, p).rg - 0.5; }

/** Spiegelbild: Himmel (auch Abendrot) und darunter die dunstigen Berge */
vec3 reflectedSky(vec3 r) {
  float h = max(r.y, 0.0);
  vec3 sky = mix(uSkyHorizon, uSkyTop, pow(h, 0.5));
  sky = mix(hazeColor(r), sky, smoothstep(0.0, 0.3, h));
  float ridge = (noiseA(vec2(atan(r.z, r.x) * 0.9, 0.37)) - 0.5) * 0.16;
  float mtn = 1.0 - smoothstep(0.1, 0.32, h + ridge);
  vec3 mtnCol = mix(uAmbientSky * 0.5 + uShadowTint * 0.25, hazeColor(r), 0.5);
  return mix(sky, mtnCol, mtn * 0.8);
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 wp = vWorldPos;
  // über der Uferlinie (Tiefe < 0) ist kein Wasser
  if (vDepth < -0.01) discard;
  float depth = max(vDepth, 0.0);
  float t = uTime;
  vec2 flow = vFlow;
  float speed = length(flow);

  // Wellen: zwei mit der Strömung treibende Lagen (Phasen versetzt), feines Kräuseln im Wind, große Dünung
  vec2 uv = wp.xz * 0.09;
  float ph = fract(t * 0.07);
  vec2 dA = ripple(uv - flow * ph * 0.5);
  vec2 dB = ripple(uv - flow * fract(ph + 0.5) * 0.5 + 0.37);
  vec2 dFlow = mix(dA, dB, abs(ph * 2.0 - 1.0));
  vec2 dFine = ripple(wp.xz * 0.31 + vec2(t * 0.021, -t * 0.016));
  vec2 dSwell = ripple(wp.xz * 0.027 + vec2(-t * 0.004, t * 0.005));
  vec2 slope = dFlow * (0.25 + speed * 0.45) + dFine * (0.16 + uWind * 0.22 + uRain * 0.4) + dSwell * 0.2;
  vec3 n = normalize(vec3(slope.x, 1.0, slope.y));

  vec3 v = normalize(cameraPosition - wp);
  float ndv = max(dot(n, v), 0.0);
  float fres = 0.05 + 0.8 * pow(1.0 - ndv, 4.0);
  vec3 r = reflect(-v, n);
  r.y = abs(r.y);
  vec3 refl = reflectedSky(normalize(r));

  // Wasserkörper: flach leuchtend türkis, tief kräftiges Blau
  float dk = smoothstep(0.0, 2.4, depth);
  vec3 body = mix(RGB(40, 214, 204), RGB(20, 78, 140), dk);
  body = mix(body, RGB(10, 40, 92), smoothstep(2.0, 4.0, depth));
  float sh = getShadowMask() * cloudShadow(wp) * duskLight(wp);
  vec3 hemi = mix(uAmbientGround, uAmbientSky, 0.8);
  vec3 sunLit = uSunColor * (0.25 + 0.35 * sh);
  vec3 col = body * (hemi * 0.85 + sunLit);
  col = mix(col, refl, fres);

  // Sonnenglanz und Glitzern (hell genug fürs Leuchten)
  float sd = max(dot(normalize(r), uSunDir), 0.0);
  float spec = pow(sd, 260.0) * 3.5 + pow(sd, 30.0) * 0.1;
  float glint = step(0.8, texture2D(uNoise, wp.xz * 0.8 + n.xz * 1.5 + vec2(t * 0.04, 0.0)).a);
  float sparkle = glint * pow(sd, 18.0) * 5.0;
  col += uSunColor * (spec + sparkle) * sh * (1.0 - uCloudCover * 0.5);

  // Ufer-Schaum: zerfranste Linie am Rand, wandert mit der Strömung
  float edge = 1.0 - smoothstep(0.0, 0.28, depth + (noiseA(wp.xz * 0.35 + t * 0.015) - 0.5) * 0.22);
  float breakup = smoothstep(0.32, 0.68, texture2D(uNoise, wp.xz * 0.3 - flow * t * 0.04).g);
  float foam = edge * breakup;
  // Stromschnellen: schnelle, flache Stellen schäumen leicht
  foam = max(foam, smoothstep(0.75, 1.0, texture2D(uNoise, wp.xz * 0.21 - flow * t * 0.09).b) * smoothstep(0.9, 1.25, speed) * (1.0 - dk) * 0.6);
  // Gischt-Ringe im Becken unter den Wasserfällen
  for (int k = 0; k < 2; k++) {
    vec4 f = uFalls[k];
    if (f.w > 0.0) {
      float dd = distance(wp.xz, f.xy);
      float ring = (1.0 - smoothstep(f.z * 0.25, f.z, dd)) * f.w;
      float bubbles = smoothstep(0.5, 0.78, texture2D(uNoise, (wp.xz - f.xy) * 0.45 + vec2(0.0, -t * 0.35)).r + ring * 0.35);
      foam = max(foam, ring * bubbles);
    }
  }
  vec3 foamCol = hemi * 0.9 + uSunColor * 0.55 * (0.4 + 0.6 * sh);
  col = mix(col, foamCol, clamp(foam, 0.0, 1.0) * 0.92);

  // flaches Wasser ist durchsichtig und zeigt den Grund
  float alpha = mix(0.5, 0.95, smoothstep(0.0, 1.4, depth));
  alpha = max(alpha, fres);
  alpha = max(alpha, foam * 0.95);
  col = applyAtmosphere(col, wp);
  gl_FragColor = vec4(col, alpha);
}
`;

export interface FallPool {
  x: number;
  z: number;
  radius: number;
}

export function createWaterMaterial(env: EnvLike, pools: FallPool[] = []): ShaderMaterial {
  const falls = [new Vector4(0, 0, 1, 0), new Vector4(0, 0, 1, 0)];
  pools.slice(0, 2).forEach((p, k) => falls[k].set(p.x, p.z, p.radius, 1));
  return new ShaderMaterial({
    uniforms: envUniforms(env, { uFalls: { value: falls } }),
    vertexShader: WATER_VERTEX,
    fragmentShader: WATER_FRAGMENT,
    lights: true,
    fog: false,
    transparent: true,
    depthWrite: false,
  });
}

// ——— Ufer-Modelle ———

function lilyPadGeometry(): BufferGeometry {
  // rundes Blatt mit Kerbe
  const g = new CircleGeometry(1, 18, 0.35, Math.PI * 2 - 0.7);
  g.rotateX(-Math.PI / 2);
  return g;
}

function lilyFlowerGeometry(): BufferGeometry {
  // offene Blütenschale
  const pts = [new Vector2(0.0, 0.0), new Vector2(0.1, 0.02), new Vector2(0.2, 0.1), new Vector2(0.24, 0.18), new Vector2(0.14, 0.2)];
  return new LatheGeometry(pts, 7);
}

function reedBladeGeometry(): BufferGeometry {
  // schmaler, spitz zulaufender Halm (uv.y = Spitze für den Wind)
  const g = new PlaneGeometry(0.07, 1, 1, 3);
  const p = g.getAttribute('position');
  for (let k = 0; k < p.count; k++) {
    const y = p.getY(k) + 0.5;
    p.setX(k, p.getX(k) * (1 - y * 0.85));
    p.setY(k, y);
  }
  g.computeVertexNormals();
  return g;
}

function stoneGeometry(seed: number): BufferGeometry {
  const g = new IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  const r = mulberry32(seed + 9);
  // gleiche Ecken gleich verschieben, damit keine Risse entstehen
  const jitter = new Map<string, number>();
  for (let k = 0; k < p.count; k++) {
    const key = `${p.getX(k).toFixed(3)},${p.getY(k).toFixed(3)},${p.getZ(k).toFixed(3)}`;
    let j = jitter.get(key);
    if (j === undefined) {
      j = 0.82 + r() * 0.3;
      jitter.set(key, j);
    }
    p.setXYZ(k, p.getX(k) * j, p.getY(k) * j * (p.getY(k) < 0 ? 0.5 : 1), p.getZ(k) * j);
  }
  g.computeVertexNormals();
  return g;
}

export class Water {
  readonly group = new Group();
  readonly surface: Mesh;
  private readonly materials: Material[] = [];

  constructor(env: EnvLike, map: WorldMap, detail = 1) {
    this.group.name = 'water';
    const wf = map.waterfall;
    const surfaceMat = createWaterMaterial(env, [{ x: wf.x, z: wf.bottomZ + 1.2, radius: 5.5 }]);
    this.materials.push(surfaceMat);
    this.surface = new Mesh(buildWaterGeometry(map), surfaceMat);
    this.surface.name = 'water-surface';
    this.surface.receiveShadow = true;
    this.surface.renderOrder = 2;
    this.group.add(this.surface);

    const details = placeShoreDetails(map, detail);
    const m = new Matrix4();
    const o = new Object3D();
    const color = new Color();
    const rand = mulberry32(map.seed + 406);

    // Seerosen
    if (details.lilies.length) {
      const padMat = createToonMaterial(env, { color: 0xffffff, rim: 0.4 });
      this.materials.push(padMat);
      const pads = new InstancedMesh(lilyPadGeometry(), padMat, details.lilies.length);
      details.lilies.forEach((l, k) => {
        o.position.set(l.x, WATER_LEVEL + 0.03, l.z);
        o.rotation.set(0, l.rot, 0);
        o.scale.set(l.s, 1, l.s);
        o.updateMatrix();
        pads.setMatrixAt(k, o.matrix);
        pads.setColorAt(k, color.setRGB(0.18 + rand() * 0.08, 0.42 + rand() * 0.12, 0.16 + rand() * 0.06));
      });
      pads.name = 'lily-pads';
      pads.receiveShadow = true;
      this.group.add(pads);

      const blooms = details.lilies.filter((l) => l.flower > 0);
      if (blooms.length) {
        const flowerMat = createToonMaterial(env, { color: 0xffffff, side: DoubleSide, rim: 0.8 });
        this.materials.push(flowerMat);
        const flowers = new InstancedMesh(lilyFlowerGeometry(), flowerMat, blooms.length);
        blooms.forEach((l, k) => {
          o.position.set(l.x + Math.cos(l.rot) * l.s * 0.3, WATER_LEVEL + 0.04, l.z + Math.sin(l.rot) * l.s * 0.3);
          o.rotation.set(0, l.rot, 0);
          o.scale.setScalar(0.9 + l.s * 0.6);
          o.updateMatrix();
          flowers.setMatrixAt(k, o.matrix);
          flowers.setColorAt(k, l.flower === 1 ? color.setRGB(1.0, 0.45, 0.68) : color.setRGB(1.0, 0.97, 0.92));
        });
        flowers.name = 'lily-flowers';
        this.group.add(flowers);
      }
    }

    // Schilf (einzelne Halme, die im Wind schwanken) mit ein paar Rohrkolben
    let blades = 0;
    for (const r of details.reeds) blades += r.n;
    if (blades) {
      const reedMat = createToonMaterial(env, { color: 0xffffff, wind: 'grass', side: DoubleSide, rim: 0.6 });
      this.materials.push(reedMat);
      const reeds = new InstancedMesh(reedBladeGeometry(), reedMat, blades);
      const heads: { x: number; y: number; z: number; s: number }[] = [];
      let k = 0;
      for (const r of details.reeds) {
        const base = worldHeight(r.x, r.z, map.seed);
        for (let b = 0; b < r.n; b++) {
          const a = r.rot + b * 2.1;
          const off = 0.08 + rand() * 0.22;
          const h = r.h * (0.7 + rand() * 0.45);
          o.position.set(r.x + Math.cos(a) * off, base - 0.05, r.z + Math.sin(a) * off);
          o.rotation.set((rand() - 0.5) * 0.25, a, (rand() - 0.5) * 0.25);
          o.scale.set(1, h, 1);
          o.updateMatrix();
          reeds.setMatrixAt(k, o.matrix);
          const g = 0.85 + rand() * 0.3;
          reeds.setColorAt(k, color.setRGB(0.3 * g, 0.56 * g, 0.24 * g));
          if (b === 0 && rand() < 0.35) heads.push({ x: o.position.x, y: base + h * 0.92, z: o.position.z, s: 0.9 + rand() * 0.3 });
          k++;
        }
      }
      reeds.name = 'reeds';
      this.group.add(reeds);
      if (heads.length) {
        const headMat = createToonMaterial(env, { color: 0x6b4026 });
        this.materials.push(headMat);
        const headGeo = new IcosahedronGeometry(1, 0);
        const cattails = new InstancedMesh(headGeo, headMat, heads.length);
        heads.forEach((h, i) => {
          m.makeScale(0.045 * h.s, 0.16 * h.s, 0.045 * h.s).setPosition(h.x, h.y, h.z);
          cattails.setMatrixAt(i, m);
        });
        cattails.name = 'cattails';
        this.group.add(cattails);
      }
    }

    // Steine im Flussbett
    if (details.stones.length) {
      const stoneMat = createToonMaterial(env, { color: 0xffffff, snow: true, rim: 0.5 });
      this.materials.push(stoneMat);
      const stones = new InstancedMesh(stoneGeometry(map.seed), stoneMat, details.stones.length);
      details.stones.forEach((s, k) => {
        o.position.set(s.x, s.y + s.s * 0.15, s.z);
        o.rotation.set(0, s.rot, 0);
        o.scale.set(s.s * 1.25, s.s * 0.8, s.s);
        o.updateMatrix();
        stones.setMatrixAt(k, o.matrix);
        const moss = rand() < 0.35;
        const g = 0.85 + rand() * 0.25;
        stones.setColorAt(k, moss ? color.setRGB(0.36 * g, 0.42 * g, 0.3 * g) : color.setRGB(0.5 * g, 0.5 * g, 0.56 * g));
      });
      stones.name = 'river-stones';
      stones.castShadow = true;
      stones.receiveShadow = true;
      this.group.add(stones);
    }
  }

  dispose(): void {
    this.group.traverse((obj) => {
      const mesh = obj as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}
