// Die gemeinsame Welt: 819 200 × 819 200 u aus einem festen Seed. In der Mitte das Felsplateau mit dem Schloss, darum
// das Herzland mit den Grundstücks-Ringen und im Kernland (8192 u) 12 Landschaften in Sektoren (Norden kalt) mit den
// 144 Regionen. Dahinter die Wildnis: dieselben 12 Landschaften in großen Zellen, bis zum fernen Absturz ins
// Wolkenmeer. Weltkoordinaten: Ursprung = Weltmitte, +x Osten, +z Süden.
import { CASTLE_FLAT, MEADOW_DROP } from '../castlePlace';
import { clamp, createNoise2D, fbm, lerp, ridged, smoothstep } from '../rng';
import { PLOT_INNER, PLOT_OUTER, forNearbyPlots, plotEdgeDistance } from './plots';

/** halbe Kantenlänge des Kernlands (Sektoren und Regionen) */
export const CORE_HALF = 4096;
/** die ganze Welt: 100 × das Kernland je Seite */
export const WORLD_SIZE = 2 * CORE_HALF * 100;
export const WORLD_HALF = WORLD_SIZE / 2;
/** Größe der Landschafts-Zellen in der Wildnis */
export const WILD_CELL = 5200;
/** Kantenlänge eines Streaming-Blocks */
export const CHUNK = 256;
export const CHUNKS_PER_SIDE = WORLD_SIZE / CHUNK;
export const WORLD_SEED = 20261217;
/** Wasserspiegel aller Seen, Flüsse und Meere der Welt */
export const WORLD_WATER_LEVEL = 0;
/** Uferlinie rings um die Welt (als edgeMetric): davor Sandstrand, dahinter flaches Meer zum Hineinwaten */
export const WORLD_SHORE = WORLD_HALF - 520;
/** Grenze im flachen Meer: weiter kommt die Spielfigur nicht */
export const WORLD_BORDER = WORLD_HALF - 450;
/** Strand und Meer am Weltrand beginnen so weit vor der Uferlinie */
const BEACH_START = 1400;
const SHELF = 80;
/** Breite des Sandstrands, dahinter der Dschungelgürtel bis JUNGLE_END */
const BEACH_WIDTH = 110;
const JUNGLE_END = 1300;
const SEA_FLOOR = -12;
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
export type BiomeId = OuterBiome | 'heart' | 'jungle';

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
  jungle: 'Dschungel',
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

/** „Radius“ eines abgerundeten Quadrats der halben Kantenlänge `half` (mit welligem Rand) */
function squareMetric(x: number, z: number, half: number): number {
  const ax = Math.abs(x) / half;
  const az = Math.abs(z) / half;
  return Math.pow(ax ** 8 + az ** 8, 1 / 8) * half + 60 * nW(x * 0.002 + 9, z * 0.002);
}

/** Abstand zum Weltrand als „Radius“ eines abgerundeten Quadrats: dahinter Strand (WORLD_SHORE), flaches Meer und die Grenze (WORLD_BORDER) */
export function edgeMetric(x: number, z: number): number {
  return squareMetric(x, z, WORLD_HALF);
}

/** Lage im Kernland als „Radius“: bis CORE_HALF Sektoren und Regionen, dahinter Wildnis */
export function coreMetric(x: number, z: number): number {
  return squareMetric(x, z, CORE_HALF);
}

/** Radius des Kernland-Rands in Richtung a (ohne Wellen), abzüglich `margin` */
export function rimRadius(a: number, margin = 0): number {
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return (CORE_HALF - margin) / Math.pow(c ** 8 + s ** 8, 1 / 8);
}

// ——— Wildnis: Landschafts-Zellen ———

function hash2(i: number, j: number, k: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k + WORLD_SEED, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function cellBiome(i: number, j: number): OuterBiome {
  // im Norden häufiger kalt, im Süden häufiger Küste und Wiesen – sonst gleich verteilt
  const cz = (j + 0.5) * WILD_CELL;
  const r = hash2(i, j, 7);
  if (cz < -60_000 && r < 0.3) return r < 0.15 ? 'snow' : 'glacier';
  if (cz > 60_000 && r < 0.25) return r < 0.13 ? 'coast' : 'meadow';
  return BIOMES[Math.floor(hash2(i, j, 3) * BIOMES.length)];
}

interface WildMix {
  /** Landschaft der nächsten Zelle */
  biome: OuterBiome;
  /** 0 in der Zellmitte … 1 an der Zellgrenze */
  u: number;
  /** Gewichte je Landschaft (Summe 1), stetig über alle Grenzen */
  weights: Map<OuterBiome, number>;
}

function wildMix(x: number, z: number): WildMix {
  // Zellmitten etwas verbogen, damit die Grenzen natürlich laufen
  const wx = x + 900 * nW(x * 0.00021, z * 0.00021);
  const wz = z + 900 * nW(x * 0.00021 + 17, z * 0.00021 - 5);
  const ci = Math.floor(wx / WILD_CELL);
  const cj = Math.floor(wz / WILD_CELL);
  const ds: number[] = [];
  const bs: OuterBiome[] = [];
  let d1 = Infinity;
  let d2 = Infinity;
  let b1: OuterBiome = 'meadow';
  for (let dj = -2; dj <= 2; dj++)
    for (let di = -2; di <= 2; di++) {
      const i = ci + di;
      const j = cj + dj;
      const px = (i + 0.15 + 0.7 * hash2(i, j, 1)) * WILD_CELL;
      const pz = (j + 0.15 + 0.7 * hash2(i, j, 2)) * WILD_CELL;
      const d = Math.hypot(wx - px, wz - pz);
      const b = cellBiome(i, j);
      ds.push(d);
      bs.push(b);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        b1 = b;
      } else if (d < d2) d2 = d;
    }
  const weights = new Map<OuterBiome, number>();
  let sum = 0;
  for (let k = 0; k < ds.length; k++) {
    // halbe Mischbreite je Seite: an der Grenze (gleicher Abstand) je zur Hälfte
    const w = 1 - smoothstep(0, CELL_BLEND, ds[k] - d1);
    if (w <= 0) continue;
    weights.set(bs[k], (weights.get(bs[k]) ?? 0) + w);
    sum += w;
  }
  for (const [b, w] of weights) weights.set(b, w / sum);
  return { biome: b1, u: clamp((2 * d1) / (d1 + d2), 0, 1), weights };
}

/** Breite der weichen Grenze zwischen zwei Wildnis-Zellen */
const CELL_BLEND = 420;
/** Übergang Kernland → Wildnis */
const CORE_BLEND_IN = CORE_HALF - 250;
const CORE_BLEND_OUT = CORE_HALF + 650;

export function biomeAt(x: number, z: number): BiomeId {
  const e = WORLD_SHORE - edgeMetric(x, z);
  if (e < BEACH_WIDTH + 20) return 'coast';
  if (e < JUNGLE_END) return 'jungle';
  if (Math.hypot(x, z) < heartEdge(x, z)) return 'heart';
  if (coreMetric(x, z) < CORE_HALF + 200) return BIOMES[Math.floor(sectorPos(x, z))];
  return wildMix(x, z).biome;
}

// ——— Höhen ———

/** sanftes Maximum (k = Breite des Übergangs) */
function softMax(a: number, b: number, k: number): number {
  const h = clamp(0.5 + (0.5 * (a - b)) / k, 0, 1);
  return lerp(b, a, h) + k * h * (1 - h);
}

const CASTLE_LAKE = { x: 560, z: -90, rx: 300, rz: 200 };

function heartHeight(x: number, z: number): number {
  // sanft gewellte Hügel, dazu vereinzelte runde Kuppen
  const knolls = 22 * Math.pow(u01(nD(x * 0.0042 + 4.2, z * 0.0042 - 8.1)), 3);
  let h = 9 + 24 * fbm(nA, x * 0.0019, z * 0.0019, 4) + 5 * nB(x * 0.011, z * 0.011) + knolls;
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
  const rim = rimRadius(Math.atan2(z, x), 0);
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

function wildHeight(x: number, z: number): number {
  const m = wildMix(x, z);
  let h = 0;
  for (const [b, w] of m.weights) h += w * biomeHeight(b, x, z, m.u);
  return h;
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

/** Höhe des Strands rings um die Welt; e = Abstand zur Uferlinie (positiv landeinwärts) */
function beachHeight(x: number, z: number, e: number): number {
  if (e >= 0) {
    // flacher Sandstrand, dahinter steigt der Dschungelboden zu sanften, welligen Hügeln an
    const sand = 0.06 + 0.006 * Math.min(e, BEACH_WIDTH);
    const jungle = 2.4 + 7 * u01(fbm(nC, x * 0.004, z * 0.004, 3)) + 1.2 * nB(x * 0.03, z * 0.03);
    return lerp(sand, jungle, smoothstep(BEACH_WIDTH, BEACH_WIDTH + 170, e));
  }
  const d = -e;
  // flacher Sockel im Wasser zum Hineinwaten, dann fällt der Grund zum tiefen Meer ab
  // (an der Wasserlinie rasch knietief, damit der Uferschaum ein schmaler Saum bleibt)
  const shelf = -0.06 - 0.24 * smoothstep(0, 10, d) - 0.08 * smoothstep(10, SHELF, d);
  // dahinter eine weite, türkis leuchtende Lagune, die erst langsam ins tiefe Blau abfällt
  return lerp(shelf, SEA_FLOOR + 1.5 * nB(x * 0.01, z * 0.01), smoothstep(SHELF, SHELF + 450, d));
}

function withWorldEdge(x: number, z: number, h: number): number {
  const e = WORLD_SHORE - edgeMetric(x, z);
  if (e >= BEACH_START) return h;
  const beach = beachHeight(x, z, e);
  if (e <= 0) return beach;
  const t = smoothstep(BEACH_START, 900, e);
  return lerp(h, beach, t);
}

/** Geländehöhe der gemeinsamen Welt an (x, z) in Weltkoordinaten */
export function worldHeightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const he = heartEdge(x, z);
  let h = r < he + 400 ? heartHeight(x, z) : 0;
  const tOut = smoothstep(he - 250, he + 350, r);
  if (tOut > 0) {
    const cm = coreMetric(x, z);
    const tWild = smoothstep(CORE_BLEND_IN, CORE_BLEND_OUT, cm);
    const core = tWild < 1 ? outerHeight(x, z, r, he) : 0;
    const outer = tWild > 0 ? lerp(core, wildHeight(x, z), tWild) : core;
    h = lerp(h, outer, tOut);
  }
  h = withPlots(x, z, h);
  h = withCastleRock(x, z, h, r);
  return withWorldEdge(x, z, h);
}

/** Punkt auf dem Sandstrand an der nächstgelegenen Küste (Ziel der Schnellreise „Zum Strand“) */
export function nearestBeach(x: number, z: number): { x: number; z: number } {
  const alongX = Math.abs(x) >= Math.abs(z);
  const sign = (alongX ? x : z) >= 0 ? 1 : -1;
  const keep = clamp(alongX ? z : x, -WORLD_HALF * 0.85, WORLD_HALF * 0.85);
  const target = WORLD_SHORE - 50;
  const at = (r: number) => (alongX ? edgeMetric(sign * r, keep) : edgeMetric(keep, sign * r));
  let lo = WORLD_HALF - 4000;
  let hi = WORLD_HALF + 200;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid) < target) lo = mid;
    else hi = mid;
  }
  return alongX ? { x: sign * lo, z: keep } : { x: keep, z: sign * lo };
}
