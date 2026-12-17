// Gras auf den Wiesen im Tal: tausende Halme in Büscheln (ein einziger Zeichenaufruf), gefärbt wie der
// Wiesenboden darunter (dunkler Fuß, helle Spitze), wiegen sich im Wind, ducken sich unter Schnee.
// Wege, Felder und Gebäudeplätze (Bodenbemalung) halten sie frei – auch wenn später gebaut wird.
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from 'three';
import { createNoise2D, mulberry32 } from '../../core/rng';
import { GRID, HALF, TILE, TileKind, worldHeight, type WorldMap } from '../../core/worldgen';
import type { QualitySettings } from '../quality';
import { ENV_PARS, envUniforms, TOON_LIB, type EnvLike } from '../materials/toon';
import type { GroundPaint } from '../terrain/GroundPaint';
import { MEADOW_LIB, PAINT_LIB } from '../terrain/Terrain';

export interface GrassTufts {
  count: number;
  /** je Büschel: x, y, z, Drehung */
  pos: Float32Array;
  /** je Büschel: Höhe, Farbton */
  misc: Float32Array;
}

/** Ab dieser Bodenbemalung (Weg, Acker, Kies) wächst kein Gras */
const OCCUPIED = 0.42;

/** Büschel zufällig über die Wiesen-Kacheln des Tals verteilen (deterministisch je Seed) */
export function placeGrass(map: WorldMap, paint: GroundPaint | null, count: number): GrassTufts {
  const rand = mulberry32(map.seed + 515);
  const tall = createNoise2D(map.seed + 77);
  const pos = new Float32Array(count * 4);
  const misc = new Float32Array(count * 2);
  const span = HALF * TILE * 0.995;
  let k = 0;
  for (let tries = 0; tries < count * 3 && k < count; tries++) {
    const x = (rand() * 2 - 1) * span;
    const z = (rand() * 2 - 1) * span;
    const rot = rand() * Math.PI * 2;
    const h = 0.7 + rand() * 0.45;
    const tone = rand();
    const i = Math.floor(x / TILE + HALF);
    const j = Math.floor(z / TILE + HALF);
    if (map.tiles[j * GRID + i] !== TileKind.Grass) continue;
    if (paint && Math.max(paint.sample('path', x, z), paint.sample('soil', x, z), paint.sample('stone', x, z)) > OCCUPIED) continue;
    const y = worldHeight(x, z, map.seed);
    if (y < 0.12) continue;
    // hohe Wiesen in Flecken, dazwischen kurzer Rasen
    const t = tall(x * 0.045, z * 0.045);
    pos[k * 4] = x;
    pos[k * 4 + 1] = y;
    pos[k * 4 + 2] = z;
    pos[k * 4 + 3] = rot;
    misc[k * 2] = h * (0.85 + 0.5 * Math.max(0, t));
    misc[k * 2 + 1] = tone;
    k++;
  }
  return { count: k, pos: pos.slice(0, k * 4), misc: misc.slice(0, k * 2) };
}

/** Ein Büschel aus schmalen, nach außen geneigten Halmen (aBlade.x: 0 Fuß … 1 Spitze, aBlade.y: Zufall je Halm) */
function tuftGeometry(blades: number, seed: number): BufferGeometry {
  const rand = mulberry32(seed + 616);
  const pos: number[] = [];
  const blade: number[] = [];
  const idx: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = rand() * Math.PI * 2;
    const off = rand() * 0.22;
    const bx = Math.cos(a) * off;
    const bz = Math.sin(a) * off;
    const face = rand() * Math.PI * 2;
    const px = Math.cos(face);
    const pz = Math.sin(face);
    const lean = 0.15 + rand() * 0.35;
    const h = 0.42 + rand() * 0.4;
    const w = 0.035 + rand() * 0.02;
    const r = rand();
    const base = pos.length / 3;
    const ring: [number, number, number][] = [
      [-w, 0, 0],
      [w, 0, 0],
      [-w * 0.65, 0.5, 0.5],
      [w * 0.65, 0.5, 0.5],
      [0, 1, 1],
    ];
    for (const [s, f, tip] of ring) {
      const bend = lean * f * f * h;
      pos.push(bx + px * s + Math.cos(a) * bend, f * h, bz + pz * s + Math.sin(a) * bend);
      blade.push(tip, r);
    }
    idx.push(base, base + 1, base + 3, base, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aBlade', new BufferAttribute(new Float32Array(blade), 2));
  g.setIndex(idx);
  return g;
}

const GRASS_VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
${ENV_PARS}
${TOON_LIB}
${PAINT_LIB}
${MEADOW_LIB}
attribute vec2 aBlade;
attribute vec4 aTuft;
attribute vec2 aTuftB;
uniform float uFadeFar;
varying vec3 vWorldPos;
varying vec3 vGrass;
varying float vTip;

void main() {
  vec3 root = aTuft.xyz;
  // Belegung (Wege, Felder, Gebäudeplätze) und Entfernung: Halme schrumpfen weg
  vec4 paint = paintAt(root.xz);
  float occ = max(max(paint.r, paint.g), paint.b);
  float grow = (1.0 - smoothstep(0.32, 0.5, occ)) * (1.0 - smoothstep(uFadeFar * 0.65, uFadeFar, distance(cameraPosition, root)));
  float hs = aTuftB.x * grow * (1.0 - smoothstep(0.1, 0.8, uSnow) * 0.85) * (1.0 - uAutumn * 0.15);
  vec3 p = position;
  p.y *= hs;
  p.xz *= grow;
  float c = cos(aTuft.w);
  float s = sin(aTuft.w);
  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  // Wind in Weltrichtung
  float tip = aBlade.x;
  float phase = dot(root.xz, vec2(0.071, 0.053));
  float gust = texture2D(uNoise, root.xz * 0.004 + uCloudOffset * 0.02).r;
  float sway = sin(uTime * 2.2 + phase * 3.0 + aBlade.y * 2.0) * 0.5 + 0.5 * sin(uTime * 3.7 + phase * 5.1);
  vec2 w = vec2(0.8, 0.45) * (sway * 0.16 * uWind + (gust * 1.4 - 0.2) * uWind * 0.35) * tip * tip * hs;
  p.xz += w;
  p.y -= dot(w, w) * 0.6;
  vec3 transformed = root + p;
  vec3 objectNormal = vec3(0.0, 1.0, 0.0);
  #include <defaultnormal_vertex>
  #include <project_vertex>
  #include <logdepthbuf_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  vWorldPos = transformed;
  vTip = tip;
  vGrass = meadowGreen(root.xz) * (0.9 + 0.2 * aTuftB.y);
}
`;

const GRASS_FRAGMENT = /* glsl */ `
#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${ENV_PARS}
${TOON_LIB}
varying vec3 vWorldPos;
varying vec3 vGrass;
varying float vTip;

void main() {
  #include <logdepthbuf_fragment>
  // Licht wie der Boden (Normale nach oben) – die Halme verschmelzen mit der Wiese
  vec3 n = vec3(0.0, 1.0, 0.0);
  vec3 v = normalize(cameraPosition - vWorldPos);
  float sh = getShadowMask() * cloudShadow(vWorldPos) * duskLight(vWorldPos);
  // Fuß dunkel (Schatten zwischen den Halmen), Spitze hell und leicht sonnig-gelb
  vec3 albedo = vGrass * mix(0.55, 1.18, vTip);
  albedo = mix(albedo, albedo * vec3(1.12, 1.06, 0.78), smoothstep(0.6, 1.0, vTip) * 0.5);
  albedo *= 1.0 - uWet * 0.15;
  albedo = mix(albedo, RGB(240, 246, 255), uSnow * smoothstep(0.3, 0.9, vTip));
  vec3 col = toonShade(albedo, n, v, sh, 0.0);
  col = applyAtmosphere(col, vWorldPos);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createGrassMaterial(env: EnvLike, paint: GroundPaint | null, fadeFar: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: envUniforms(env, {
      uPaint: { value: paint?.texture ?? null },
      uPaintOn: { value: paint ? 1 : 0 },
      uFadeFar: { value: fadeFar },
    }),
    vertexShader: GRASS_VERTEX,
    fragmentShader: GRASS_FRAGMENT,
    lights: true,
    fog: false,
    side: DoubleSide,
  });
}

export class Grass {
  readonly mesh: Mesh;
  /** Anzahl der Büschel */
  readonly count: number;

  constructor(env: EnvLike, map: WorldMap, paint: GroundPaint | null, quality: QualitySettings) {
    const tufts = placeGrass(map, paint, quality.grass);
    this.count = tufts.count;
    const base = tuftGeometry(quality.grass > 30000 ? 6 : 5, map.seed);
    const geo = new InstancedBufferGeometry();
    geo.setIndex(base.getIndex());
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('aBlade', base.getAttribute('aBlade'));
    geo.setAttribute('aTuft', new InstancedBufferAttribute(tufts.pos, 4));
    geo.setAttribute('aTuftB', new InstancedBufferAttribute(tufts.misc, 2));
    geo.instanceCount = tufts.count;
    // je mehr Halme, desto weiter reicht die Wiese, bevor die Halme ausgeblendet werden
    const fadeFar = 90 + quality.grass / 1000;
    this.mesh = new Mesh(geo, createGrassMaterial(env, paint, fadeFar));
    this.mesh.name = 'grass';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
