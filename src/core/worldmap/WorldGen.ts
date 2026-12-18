// Die gemeinsame Welt: 8192 × 8192 u aus einem festen Seed. In der Mitte das Felsplateau mit dem Schloss, darum das
// Herzland mit den Grundstücks-Ringen, außen 12 Landschaften in Sektoren (Norden kalt), am Rand der Absturz ins
// Wolkenmeer. Weltkoordinaten: Ursprung = Weltmitte, +x Osten, +z Süden.
import { CASTLE_FLAT, MEADOW_DROP } from '../castlePlace';
import { clamp, createNoise2D, fbm, lerp, ridged, smoothstep } from '../rng';
import { PLOT_INNER, PLOT_OUTER, forNearbyPlots, plotEdgeDistance } from './plots';

export const WORLD_SIZE = 8192;
export const WORLD_HALF = WORLD_SIZE / 2;
/** Kantenlänge eines Streaming-Blocks */
export const CHUNK = 256;
export const CHUNKS_PER_SIDE = WORLD_SIZE / CHUNK;
export const WORLD_SEED = 20261217;
/** Wasserspiegel aller Seen, Flüsse und Meere der Welt */
export const WORLD_WATER_LEVEL = 0;
/** Oberkante des Wolkenmeers (gleich der Wolkenschlucht am eigenen Dorf) */
export const WORLD_CLOUD_LEVEL = -28;
const ABYSS = -92;
/** Hofhöhe des Schlosses auf dem Plateau */
export const CASTLE_TOP = 150;
/** Mittlerer Radius des Herzlands (Schlossstadt und Grundstücke); dahinter beginnen die Landschaften */
export const HEART_RADIUS = 2400;

/** Landschaften in Sektor-Reihenfolge, ab Osten im Uhrzeigersinn (von oben gesehen über Süden) */
export const BIOMES = ['forest', 'rivers', 'lakes', 'coast', 'cloud', 'ruins', 'moor', 'caves', 'snow', 'glacier', 'cherry', 'meadow'] as const;
export type OuterBiome = (typeof BIOMES)[number];
export type BiomeId = OuterBiome | 'heart';

export const BIOME_NAMES: Record<BiomeId, string> = {
  heart: 'Herzland',
  forest: 'Mischwald',
  rivers: 'Flusstäler',
  lakes: 'Seenplatte',
  coast: 'Küste und Strände',
  cloud: 'Wolkeninseln',
  ruins: 'Alte Ruinen',
  moor: 'Hochmoor',
  caves: 'Höhlenwelt',
  snow: 'Schneegebirge',
  glacier: 'Gletscher',
  cherry: 'Kirschblütenhügel',
  meadow: 'Blumenwiesen',
};

const TAU = Math.PI * 2;
const SECTOR = TAU / BIOMES.length;
/** Breite der weichen Grenze zwischen zwei Landschaften (Anteil eines Sektors je Seite) */
const BIOME_BLEND = 0.12;

const nA = createNoise2D(WORLD_SEED);
const nB = createNoise2D(WORLD_SEED + 1);
const nC = createNoise2D(WORLD_SEED + 2);
const nD = createNoise2D(WORLD_SEED + 3);
const nE = createNoise2D(WORLD_SEED + 4);
const nW = createNoise2D(WORLD_SEED + 5);

const u01 = (v: number) => 0.5 + 0.5 * v;

/** Verbiegung der Sektorgrenzen (Bogenmaß), damit sie natürlich verlaufen */
export function sectorWarp(x: number, z: number): number {
  return 0.15 * nW(x * 0.00045, z * 0.00045);
}

/** Wo das Herzland endet (Radius) */
export function heartEdge(x: number, z: number): number {
  return HEART_RADIUS + 160 * nW(x * 0.0009 + 3.1, z * 0.0009 - 1.7);
}

/** Kontinuierliche Sektor-Lage in [0, 12): ganzzahliger Teil = Landschaft */
export function sectorPos(x: number, z: number): number {
  let a = (Math.atan2(z, x) + sectorWarp(x, z)) % TAU;
  if (a < 0) a += TAU;
  return Math.min(BIOMES.length - 1e-9, a / SECTOR);
}

/** Abstand zum Weltrand als „Radius“ eines abgerundeten Quadrats (mit welligem Rand) */
export function edgeMetric(x: number, z: number): number {
  const ax = Math.abs(x) / WORLD_HALF;
  const az = Math.abs(z) / WORLD_HALF;
  const m = Math.pow(ax ** 8 + az ** 8, 1 / 8) * WORLD_HALF;
  return m + 60 * nW(x * 0.002 + 9, z * 0.002);
}

/** Radius des Weltrands in Richtung a (ohne Wellen), abzüglich `margin` */
export function rimRadius(a: number, margin = 0): number {
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return (WORLD_HALF - margin) / Math.pow(c ** 8 + s ** 8, 1 / 8);
}

export function biomeAt(x: number, z: number): BiomeId {
  if (Math.hypot(x, z) < heartEdge(x, z)) return 'heart';
  return BIOMES[Math.floor(sectorPos(x, z))];
}

// ——— Höhen ———

/** sanftes Maximum (k = Breite des Übergangs) */
function softMax(a: number, b: number, k: number): number {
  const h = clamp(0.5 + (0.5 * (a - b)) / k, 0, 1);
  return lerp(b, a, h) + k * h * (1 - h);
}

const CASTLE_LAKE = { x: 560, z: -90, rx: 300, rz: 200 };

function heartHeight(x: number, z: number): number {
  let h = 8 + 16 * fbm(nA, x * 0.0019, z * 0.0019, 4) + 4 * nB(x * 0.011, z * 0.011);
  h = softMax(h, 0.9 + 0.3 * nC(x * 0.02, z * 0.02), 3);
  // kleine Seen
  const m = fbm(nC, x * 0.0024 + 5.3, z * 0.0024 - 2.1, 3);
  if (m > 0.4) h = lerp(h, -3.5, smoothstep(0.4, 0.52, m));
  // der Schlosssee östlich des Plateaus (Hafen der Stadt)
  const dx = (x - CASTLE_LAKE.x) / CASTLE_LAKE.rx;
  const dz = (z - CASTLE_LAKE.z) / CASTLE_LAKE.rz;
  const q = Math.sqrt(dx * dx + dz * dz) + 0.08 * nD(x * 0.006, z * 0.006);
  if (q < 1) h = 0.2 - 7 * (1 - q * q);
  else if (q < 1.35) h = lerp(0.2, h, smoothstep(1, 1.35, q));
  return h;
}

function biomeHeight(b: OuterBiome, x: number, z: number, u: number): number {
  switch (b) {
    case 'meadow':
      return 3 + 20 * u01(fbm(nA, x * 0.0021, z * 0.0021, 4)) + 3 * nB(x * 0.012, z * 0.012);
    case 'forest':
      return 10 + 45 * u01(fbm(nB, x * 0.0026, z * 0.0026, 4)) + 4 * nC(x * 0.013, z * 0.013);
    case 'cherry':
      return 12 + 72 * Math.pow(u01(fbm(nC, x * 0.0032, z * 0.0032, 4)), 1.4) + 3 * nD(x * 0.014, z * 0.014);
    case 'rivers': {
      const base = 18 + 40 * u01(fbm(nD, x * 0.0022, z * 0.0022, 4));
      const v = Math.abs(nE(x * 0.0011, z * 0.0011)) + 0.04 * u01(nA(x * 0.006, z * 0.006));
      const k = 1 - smoothstep(0.045, 0.2, v);
      return lerp(base, -2.4, Math.pow(k, 1.5));
    }
    case 'lakes': {
      const base = 6 + 22 * u01(fbm(nE, x * 0.0024, z * 0.0024, 4));
      const m = fbm(nC, x * 0.0028 + 11, z * 0.0028, 3);
      return lerp(base, -4.5, smoothstep(0.04, 0.22, m));
    }
    case 'coast': {
      const s = smoothstep(0.08, 0.62, u + 0.12 * fbm(nA, x * 0.002, z * 0.002, 3));
      return lerp(26, -16, s) + 5 * fbm(nB, x * 0.006, z * 0.006, 3) * (1 - 0.6 * s);
    }
    case 'cloud': {
      const m = fbm(nD, x * 0.0021 - 7, z * 0.0021 + 3, 3);
      const top = 55 + 45 * u01(fbm(nA, x * 0.004, z * 0.004, 3));
      return lerp(ABYSS + 4 * nB(x * 0.01, z * 0.01), top, smoothstep(-0.2, 0.26, m - 0.25 * (1 - u)));
    }
    case 'ruins': {
      const base = 14 + 34 * u01(fbm(nE, x * 0.0019, z * 0.0019, 4));
      const step = 7;
      const f = base / step;
      const fl = Math.floor(f);
      return (fl + smoothstep(0.72, 1, f - fl)) * step + 1.5 * nC(x * 0.02, z * 0.02);
    }
    case 'moor':
      return 52 + 9 * fbm(nA, x * 0.003, z * 0.003, 4) + 3 * nC(x * 0.02, z * 0.02);
    case 'caves': {
      const base = 26 + 26 * u01(fbm(nB, x * 0.0025, z * 0.0025, 4));
      const tower = Math.pow(ridged(nD, x * 0.0045, z * 0.0045, 3), 3) * 70;
      const sink = smoothstep(0.55, 0.75, nE(x * 0.006, z * 0.006)) * 18;
      return base + tower - sink;
    }
    case 'snow':
      return 90 + 480 * Math.pow(ridged(nA, x * 0.0009 + 5, z * 0.0009 - 2, 4), 1.5) + 24 * fbm(nB, x * 0.004, z * 0.004, 3);
    case 'glacier':
      return 240 + 200 * u01(fbm(nC, x * 0.0013, z * 0.0013, 4)) + 60 * Math.pow(ridged(nE, x * 0.0024, z * 0.0024, 4), 2);
  }
}

function outerHeight(x: number, z: number, r: number, he: number): number {
  const sp = sectorPos(x, z);
  const s = Math.floor(sp);
  const f = sp - s;
  const n = BIOMES.length;
  const rim = rimRadius(Math.atan2(z, x), 250);
  const u = clamp((r - he) / Math.max(1, rim - he), 0, 1);
  if (f < BIOME_BLEND) {
    const t = smoothstep(0, 1, 0.5 + (0.5 * f) / BIOME_BLEND);
    return lerp(biomeHeight(BIOMES[(s + n - 1) % n], x, z, u), biomeHeight(BIOMES[s], x, z, u), t);
  }
  if (f > 1 - BIOME_BLEND) {
    const t = smoothstep(0, 1, (0.5 * (f - (1 - BIOME_BLEND))) / BIOME_BLEND);
    return lerp(biomeHeight(BIOMES[s], x, z, u), biomeHeight(BIOMES[(s + 1) % n], x, z, u), t);
  }
  return biomeHeight(BIOMES[s], x, z, u);
}

/** Talform eines Grundstücks (ohne die Eigenheiten des eigenen Dorfs): flacher Talgrund, Hügelfuß ringsum */
export function plotValleyHeight(x: number, z: number, t: number): number {
  return 1.25 + 0.2 * nA(x * 0.05, z * 0.05) + 18 * smoothstep(0, 80, t) * (0.65 + 0.35 * fbm(nB, x * 0.012, z * 0.012, 2));
}

function withPlots(x: number, z: number, h: number): number {
  let k = 0;
  let tBest = Infinity;
  forNearbyPlots(x, z, PLOT_INNER + PLOT_OUTER + 80, (_i, dx, dz) => {
    const t = plotEdgeDistance(dx, dz) + 8;
    if (t < tBest) tBest = t;
    k = Math.max(k, 1 - smoothstep(PLOT_INNER, PLOT_OUTER, t));
  });
  if (k <= 0) return h;
  return lerp(h, plotValleyHeight(x, z, tBest), k);
}

/** Das Felsplateau des Schlosses: flache Burgwiese, leicht gewölbter Fels, steile Wände, Geröllhalde */
function withCastleRock(x: number, z: number, h: number, r: number): number {
  if (r > 520) return h;
  const top = CASTLE_TOP - MEADOW_DROP;
  if (r <= CASTLE_FLAT) return top;
  const rt = 190 + 24 * nB(x * 0.008, z * 0.008);
  const talus = 1 - smoothstep(rt + 30, rt + 260, r);
  const ledges = 6 * ridged(nC, x * 0.03, z * 0.03, 2);
  const dome = top - 7 * smoothstep(CASTLE_FLAT, rt, r) * u01(nC(x * 0.012, z * 0.012)) - ledges * smoothstep(rt - 20, rt, r);
  const p = 1 - smoothstep(rt, rt + 72, r);
  return lerp(h + 28 * talus, dome, p);
}

function withWorldEdge(x: number, z: number, h: number): number {
  const em = edgeMetric(x, z);
  const start = WORLD_HALF - 200 - Math.max(0, h) * 0.55;
  if (em <= start) return h;
  const drop = smoothstep(start, WORLD_HALF - 60, em);
  return lerp(h, ABYSS + 5 * fbm(nE, x * 0.004, z * 0.004, 2), drop);
}

/** Geländehöhe der gemeinsamen Welt an (x, z) in Weltkoordinaten */
export function worldHeightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const he = heartEdge(x, z);
  let h = r < he + 400 ? heartHeight(x, z) : 0;
  const tOut = smoothstep(he - 250, he + 350, r);
  if (tOut > 0) h = lerp(h, outerHeight(x, z, r, he), tOut);
  h = withPlots(x, z, h);
  h = withCastleRock(x, z, h, r);
  return withWorldEdge(x, z, h);
}
