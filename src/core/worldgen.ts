// Weltgenerierung: Höhenfunktion (Tal → Vorberge → Gebirge, Südkante ins Wolkenmeer, Nachbar-Terrassen, Burgberg),
// Fluss, See, Kachelarten, Startbäume und Felsen.
import { REGIONS, regionAt } from '../data/regions';
import { castlePlateau, findCastlePlace, type CastlePlace } from './castlePlace';
import { clamp, createNoise2D, fbm, hash2, lerp, ridged, smoothstep } from './rng';

export const GRID = 64;
export const TILE = 2;
export const HALF = GRID / 2;
export const WATER_LEVEL = 0;
/** Höhe des Wasserfall-Plateaus (Wasserspiegel oben) */
export const PLATEAU_LEVEL = 21.5;
/** Plateaukante im Süden (Welt-z hinter Kachelreihe 63) */
export const SOUTH_EDGE_Z = 66;
/** Meeresspiegel tief unter dem Plateau */
export const SEA_LEVEL = -70;
/** Höhe des Wolkenmeers unter der Südkante */
export const CLOUD_LEVEL = -28;
const ABYSS_FLOOR = -92;
const TERRACE_BLEND = 16;
/** Startkachel des Spielers: Mitte des Dorfs */
const START = { i: 19, j: 29 } as const;

export interface NeighborSite {
  x: number;
  z: number;
  radius: number;
  height: number;
}

/** Flache Terrassen in den Hügeln rund ums Tal – dort erscheinen die Dörfer der Clan-Mitglieder. */
export const NEIGHBOR_SITES: readonly NeighborSite[] = [
  { x: -118, z: -6, radius: 22, height: 20 },
  { x: 120, z: -12, radius: 22, height: 21 },
  { x: -114, z: 50, radius: 22, height: 16 },
  { x: 116, z: 46, radius: 22, height: 17 },
  { x: -96, z: -104, radius: 22, height: 28 },
  { x: 98, z: -106, radius: 22, height: 29 },
  { x: -176, z: -40, radius: 22, height: 34 },
  { x: 178, z: -34, radius: 22, height: 35 },
];

/** z der Südkante; an den Seiten weicht sie zurück, damit die Hügel weiterlaufen */
export function rimZ(x: number): number {
  const ax = Math.abs(x);
  return SOUTH_EDGE_Z + (ax > 80 ? (ax - 80) * 0.9 : 0);
}

export const TileKind = { Grass: 0, Water: 1, Sand: 2, Rock: 3, Cliff: 4 } as const;
export type TileKind = (typeof TileKind)[keyof typeof TileKind];

export interface RiverPoint {
  x: number;
  z: number;
  /** halbe Breite */
  w: number;
  /** Höhe des Wasserspiegels */
  level: number;
}

export interface WorldMap {
  seed: number;
  /** (GRID+1)² Eckhöhen */
  heights: Float32Array;
  /** GRID² Kachelarten */
  tiles: Uint8Array;
  /** GRID² Regions-Index (0 = keine) */
  region: Uint8Array;
  river: RiverPoint[];
  lake: { x: number; z: number; rx: number; rz: number };
  bridge: { i: number; j: number; len: number; dir: 'x' | 'z' };
  waterfall: { x: number; topZ: number; bottomZ: number; top: number; bottom: number; width: number };
  /** Überlauf des Bergsees über die Südkante ins Wolkenmeer */
  southFall: { x: number; z: number; top: number; bottom: number; width: number };
  /** Mittelpunkt der Start-Lichtung (Kachel) */
  start: { i: number; j: number };
}

export function tileCenter(i: number, j: number): [number, number] {
  return [(i - HALF) * TILE + TILE / 2, (j - HALF) * TILE + TILE / 2];
}

export function worldToTile(x: number, z: number): [number, number] {
  return [Math.floor(x / TILE + HALF), Math.floor(z / TILE + HALF)];
}

export function inGrid(i: number, j: number): boolean {
  return i >= 0 && j >= 0 && i < GRID && j < GRID;
}

export function isBuildableKind(k: number): boolean {
  return k === TileKind.Grass || k === TileKind.Sand || k === TileKind.Rock;
}

// ——— Fluss (fest gestalteter Verlauf in Kachel-Koordinaten) ———
const RIVER_CONTROL: [number, number, number][] = [
  // i, j, halbe Breite
  [40.6, -40, 2.2],
  [40.4, -22, 2.4],
  [40.2, -6, 2.6],
  [40.0, 0, 3.2],
  [39.0, 8, 3.4],
  [37.2, 16, 3.4],
  [35.6, 24, 3.4],
  [35.6, 30, 3.5],
  [37.4, 38, 3.6],
  [40.6, 44, 3.9],
  [45.0, 49, 4.4],
  [49.0, 54, 5.0],
  // Überlauf nach Süden über die Plateaukante
  [50.6, 59.5, 3.0],
  [51.0, 63.2, 2.7],
  [51.1, 66.5, 2.6],
  [51.2, 70, 2.6],
];

export const LAKE = { x: 35, z: 45, rx: 22, rz: 14 };
export const WATERFALL_X = (40.2 - HALF) * TILE + 1; // ≈ 17.4
const CLIFF_TOP_Z = -71;
const CLIFF_BOTTOM_Z = -65;

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function riverLevelAt(z: number): number {
  // Oberhalb der Nordklippe Plateau-Wasserspiegel, im Tal 0, hinter der Südkante stürzt er bis zum Meer
  if (z > SOUTH_EDGE_Z) return lerp(WATER_LEVEL, SEA_LEVEL, smoothstep(SOUTH_EDGE_Z, SOUTH_EDGE_Z + 10, z));
  return lerp(WATER_LEVEL, PLATEAU_LEVEL, smoothstep(CLIFF_BOTTOM_Z, CLIFF_TOP_Z, z));
}

const riverCache = new Map<number, RiverPoint[]>();

export function riverPath(seed: number): RiverPoint[] {
  const cached = riverCache.get(seed);
  if (cached) return cached;
  const n = createNoise2D(seed + 77);
  const pts: RiverPoint[] = [];
  const c = RIVER_CONTROL.map(([i, j, w]) => [(i - HALF) * TILE + 1, (j - HALF) * TILE + 1, w] as const);
  for (let s = 0; s < c.length - 1; s++) {
    const p0 = c[Math.max(0, s - 1)];
    const p1 = c[s];
    const p2 = c[s + 1];
    const p3 = c[Math.min(c.length - 1, s + 2)];
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(2, Math.ceil(segLen / 1.2));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      let x = catmull(p0[0], p1[0], p2[0], p3[0], t);
      const z = catmull(p0[1], p1[1], p2[1], p3[1], t);
      // sanftes Mäandern, aber nicht an den Wasserfällen
      const wiggle = z > CLIFF_BOTTOM_Z + 4 && z < 52 ? n(z * 0.05, 3.7) * 0.9 * (1 - smoothstep(40, 52, z)) : 0;
      x += wiggle;
      const w = lerp(p1[2], p2[2], t);
      pts.push({ x, z, w, level: riverLevelAt(z) });
    }
  }
  const last = c[c.length - 1];
  pts.push({ x: last[0], z: last[1], w: last[2], level: riverLevelAt(last[1]) });
  riverCache.set(seed, pts);
  return pts;
}

// ——— Distanzfeld zum Fluss (für schnelle Höhenabfragen) ———
interface RiverField {
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  dist: Float32Array;
  width: Float32Array;
  level: Float32Array;
}
const FIELD_RES = 1;
const fieldCache = new Map<number, RiverField>();

function riverField(seed: number): RiverField {
  const cached = fieldCache.get(seed);
  if (cached) return cached;
  const pts = riverPath(seed);
  const x0 = -40;
  const z0 = -150;
  const nx = 120;
  const nz = 230;
  const dist = new Float32Array(nx * nz);
  const width = new Float32Array(nx * nz);
  const level = new Float32Array(nx * nz);
  for (let gz = 0; gz < nz; gz++) {
    const z = z0 + gz * FIELD_RES;
    for (let gx = 0; gx < nx; gx++) {
      const x = x0 + gx * FIELD_RES;
      let best = Infinity;
      let bw = 0;
      let bl = 0;
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k];
        const b = pts[k + 1];
        const abx = b.x - a.x;
        const abz = b.z - a.z;
        const len2 = abx * abx + abz * abz || 1;
        const t = clamp(((x - a.x) * abx + (z - a.z) * abz) / len2, 0, 1);
        const px = a.x + abx * t - x;
        const pz = a.z + abz * t - z;
        const d = px * px + pz * pz;
        if (d < best) {
          best = d;
          bw = lerp(a.w, b.w, t);
          bl = lerp(a.level, b.level, t);
        }
      }
      const idx = gz * nx + gx;
      dist[idx] = Math.sqrt(best);
      width[idx] = bw;
      level[idx] = bl;
    }
  }
  const f = { x0, z0, nx, nz, dist, width, level };
  fieldCache.set(seed, f);
  return f;
}

/** Abstand zum Fluss, halbe Breite und Wasserspiegel an einer Weltposition */
export function riverInfo(x: number, z: number, seed: number): { d: number; w: number; level: number } {
  const f = riverField(seed);
  const fx = (x - f.x0) / FIELD_RES;
  const fz = (z - f.z0) / FIELD_RES;
  if (fx < 0 || fz < 0 || fx >= f.nx - 1 || fz >= f.nz - 1) return { d: Infinity, w: 3, level: 0 };
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const i00 = iz * f.nx + ix;
  const i10 = i00 + 1;
  const i01 = i00 + f.nx;
  const i11 = i01 + 1;
  const bil = (a: Float32Array) =>
    lerp(lerp(a[i00], a[i10], tx), lerp(a[i01], a[i11], tx), tz);
  return { d: bil(f.dist), w: bil(f.width), level: bil(f.level) };
}

/** Normierter Abstand zum See-Ufer (< 1 = im See) */
export function lakeQ(x: number, z: number, seed: number): number {
  const n = createNoise2D(seed + 5);
  const dx = (x - LAKE.x) / LAKE.rx;
  const dz = (z - LAKE.z) / LAKE.rz;
  return Math.sqrt(dx * dx + dz * dz) + 0.07 * n(x * 0.06, z * 0.06);
}

/** Positiver Abstand außerhalb des Talbeckens (abgerundetes Rechteck), negativ innen */
export function valleyEdgeDistance(x: number, z: number): number {
  const hx = 62;
  const hz = 62;
  const rr = 24;
  const qx = Math.abs(x) - (hx - rr);
  const qz = Math.abs(z) - (hz - rr);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - rr;
}

/** Kontinuierliche Geländehöhe an jeder Weltposition (Tal, Vorberge, Gebirge). */
const castleCache = new Map<number, CastlePlace>();

/** Wo das Schloss steht (fest je Seed): auf dem Bergkamm nördlich des Tals, vom Dorf aus sichtbar */
export function castlePlace(seed: number): CastlePlace {
  let p = castleCache.get(seed);
  if (!p) {
    const [sx, sz] = tileCenter(START.i, START.j);
    p = findCastlePlace(
      (x, z) => naturalHeight(x, z, seed),
      { x: sx, y: naturalHeight(sx, sz, seed) + 1.6, z: sz },
      HALF * TILE + 8,
      NEIGHBOR_SITES.map((n) => ({ x: n.x, z: n.z, r: n.radius + TERRACE_BLEND })),
    );
    castleCache.set(seed, p);
  }
  return p;
}

/** Geländehöhe der Welt: die natürliche Höhe, auf dem Bergkamm im Norden zum Burgberg geformt */
export function worldHeight(x: number, z: number, seed: number): number {
  return castlePlateau(castlePlace(seed), x, z, naturalHeight(x, z, seed));
}

/** Geländehöhe ohne Burgberg */
export function naturalHeight(x: number, z: number, seed: number): number {
  const n = createNoise2D(seed);
  const n2 = createNoise2D(seed + 1);
  // sanfter Talboden
  let h = 1.25 + 0.85 * fbm(n, x * 0.017, z * 0.017, 3) + 0.22 * n(x * 0.09, z * 0.09);
  // Bergfuß im Westen
  h += smoothstep(-38, -66, x) * (3.2 + 2.4 * fbm(n2, x * 0.05, z * 0.05, 3));
  // Anstieg außerhalb des Tals
  const e = valleyEdgeDistance(x, z);
  if (e > -8) {
    const t = e + 8;
    const foot = 18 * smoothstep(0, 80, t) * (0.65 + 0.35 * fbm(n2, x * 0.012, z * 0.012, 2));
    // Gebirge im Osten/Westen weiter draußen: dort liegen breite Hügel mit den Nachbar-Terrassen
    const tm = valleyEdgeDistance(x * 0.7, z) + 8;
    const mt = smoothstep(25, 300, tm);
    const ridge = ridged(n, x * 0.0032 + 7.1, z * 0.0032 - 3.3, 5);
    const massif = 70 + 250 * ridge + 70 * fbm(n2, x * 0.0016 + 2.2, z * 0.0016, 3);
    h += foot + mt * massif + t * 0.07;
    // ferne Riesen
    h += smoothstep(500, 1200, tm) * (120 + 200 * ridged(n2, x * 0.0012, z * 0.0012, 4));
  }
  // Plateaukante im Süden: steiler Abbruch ins Wolkenmeer
  const rz = rimZ(x) + 1.6 * n2(x * 0.05, 7.7);
  const drop = smoothstep(rz, rz + 10, z);
  if (drop > 0) h = lerp(h, ABYSS_FLOOR + 6 * fbm(n, x * 0.01, z * 0.01, 2), drop);
  // Nachbar-Terrassen
  for (const site of NEIGHBOR_SITES) {
    const d = Math.hypot(x - site.x, z - site.z);
    if (d < site.radius + TERRACE_BLEND) {
      const k = 1 - smoothstep(site.radius * 0.85, site.radius + TERRACE_BLEND, d);
      h = lerp(h, site.height + 0.12 * n(x * 0.2, z * 0.2), k);
    }
  }
  // Wasserfall-Klippe im Norden
  const cliffSide = 1 - smoothstep(22, 46, Math.abs(x - WATERFALL_X));
  if (cliffSide > 0) {
    const rise = smoothstep(CLIFF_BOTTOM_Z, CLIFF_TOP_Z, z);
    const shelf = PLATEAU_LEVEL + 1.2 + 1.5 * fbm(n2, x * 0.08, z * 0.08, 2);
    h = lerp(h, Math.max(h, shelf), rise * cliffSide);
  }
  // Fluss
  const r = riverInfo(x, z, seed);
  if (r.d < r.w + 4.5) {
    const bank = r.level + 0.35;
    const k = r.d / r.w;
    const bed = r.level - 1.45 * (1 - Math.min(1, k * k)) - 0.15;
    if (r.d < r.w) h = Math.min(h, bed);
    else h = Math.min(h, lerp(bank, h, smoothstep(r.w, r.w + 4.5, r.d)));
  }
  // See
  const q = lakeQ(x, z, seed);
  if (q < 1.35) {
    if (q < 1) h = Math.min(h, -0.25 - 3.4 * (1 - q * q));
    else h = Math.min(h, lerp(0.3, h, smoothstep(1, 1.35, q)));
  }
  return h;
}

const DENSITY: Record<string, number> = {
  talgrund: 0.1,
  nordwald: 0.62,
  ostwiese: 0.14,
  seeufer: 0.2,
  bergfuss: 0.22,
  wasserfallhain: 0.42,
  passstrasse: 0.32,
};

const SPECIES_BY_REGION: Record<string, [string, number][]> = {
  talgrund: [['oak', 5], ['birch', 3], ['maple', 1], ['pine', 1]],
  nordwald: [['pine', 6], ['oak', 2.5], ['birch', 1.5]],
  ostwiese: [['oak', 4], ['birch', 3], ['maple', 2], ['cherry', 0.6]],
  seeufer: [['willow', 4], ['birch', 3], ['oak', 2]],
  bergfuss: [['pine', 7], ['birch', 2]],
  wasserfallhain: [['maple', 4], ['oak', 3], ['pine', 2], ['cherry', 0.5]],
  passstrasse: [['pine', 6], ['birch', 2]],
  wild: [['oak', 3], ['willow', 2], ['pine', 2]],
};

function pickSpecies(region: string, r: number): string {
  const table = SPECIES_BY_REGION[region] ?? SPECIES_BY_REGION.wild;
  let total = 0;
  for (const [, w] of table) total += w;
  let x = r * total;
  for (const [id, w] of table) {
    x -= w;
    if (x < 0) return id;
  }
  return table[0][0];
}

const mapCache = new Map<number, WorldMap>();

export function generateWorld(seed: number): WorldMap {
  const cached = mapCache.get(seed);
  if (cached) return cached;
  const heights = new Float32Array((GRID + 1) * (GRID + 1));
  for (let cj = 0; cj <= GRID; cj++)
    for (let ci = 0; ci <= GRID; ci++) heights[cj * (GRID + 1) + ci] = worldHeight((ci - HALF) * TILE, (cj - HALF) * TILE, seed);

  const tiles = new Uint8Array(GRID * GRID);
  const region = new Uint8Array(GRID * GRID);
  const n = createNoise2D(seed + 3);
  for (let j = 0; j < GRID; j++)
    for (let i = 0; i < GRID; i++) {
      const k = j * GRID + i;
      const [x, z] = tileCenter(i, j);
      region[k] = regionAt(i, j)?.index ?? 0;
      const r = riverInfo(x, z, seed);
      const q = lakeQ(x, z, seed);
      const c00 = heights[j * (GRID + 1) + i];
      const c10 = heights[j * (GRID + 1) + i + 1];
      const c01 = heights[(j + 1) * (GRID + 1) + i];
      const c11 = heights[(j + 1) * (GRID + 1) + i + 1];
      const hmin = Math.min(c00, c10, c01, c11);
      const hmax = Math.max(c00, c10, c01, c11);
      const hc = (c00 + c10 + c01 + c11) / 4;
      let kind: TileKind = TileKind.Grass;
      if (r.d < r.w - 0.3 || q < 0.97) kind = TileKind.Water;
      else if (hmax - hmin > 1.9) kind = TileKind.Cliff;
      else if ((r.d < r.w + 1.6 || q < 1.1) && hc < 1.0) kind = TileKind.Sand;
      else if (i <= 7 && n(i * 0.21, j * 0.21) > 0.05) kind = TileKind.Rock;
      tiles[k] = kind;
    }

  // Brücke: Reihe j = 26 über den Fluss
  const bj = 26;
  let first = -1;
  let last = -1;
  for (let i = 28; i < 46; i++) {
    if (tiles[bj * GRID + i] === TileKind.Water) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) {
    first = 35;
    last = 36;
  }
  const bridge = { i: first - 1, j: bj, len: last - first + 3, dir: 'x' as const };
  // Brückenköpfe sind festes Land
  for (const bi of [bridge.i, bridge.i + bridge.len - 1]) {
    const k = bj * GRID + bi;
    if (tiles[k] !== TileKind.Grass) tiles[k] = TileKind.Sand;
  }

  const map: WorldMap = {
    seed,
    heights,
    tiles,
    region,
    river: riverPath(seed),
    lake: { ...LAKE },
    bridge,
    waterfall: {
      x: WATERFALL_X,
      topZ: CLIFF_TOP_Z,
      bottomZ: CLIFF_BOTTOM_Z,
      top: PLATEAU_LEVEL,
      bottom: WATER_LEVEL,
      width: 4.2,
    },
    start: { ...START },
    southFall: southFallOf(riverPath(seed)),
  };
  mapCache.set(seed, map);
  return map;
}

function southFallOf(pts: RiverPoint[]): WorldMap['southFall'] {
  let best = pts[0];
  for (const p of pts) if (Math.abs(p.z - SOUTH_EDGE_Z) < Math.abs(best.z - SOUTH_EDGE_Z)) best = p;
  return { x: best.x, z: SOUTH_EDGE_Z, top: WATER_LEVEL, bottom: SEA_LEVEL, width: best.w * 2 };
}

/** Mittlere Höhe einer Kachel */
export function tileHeight(map: WorldMap, i: number, j: number): number {
  const W = GRID + 1;
  const ci = clamp(i, 0, GRID - 1);
  const cj = clamp(j, 0, GRID - 1);
  return (
    (map.heights[cj * W + ci] + map.heights[cj * W + ci + 1] + map.heights[(cj + 1) * W + ci] + map.heights[(cj + 1) * W + ci + 1]) / 4
  );
}

/** Höhenspanne eines Fußabdrucks */
export function footprintHeights(map: WorldMap, i: number, j: number, w: number, d: number): { min: number; max: number } {
  const W = GRID + 1;
  let min = Infinity;
  let max = -Infinity;
  for (let cj = j; cj <= j + d; cj++)
    for (let ci = i; ci <= i + w; ci++) {
      const h = map.heights[clamp(cj, 0, GRID) * W + clamp(ci, 0, GRID)];
      if (h < min) min = h;
      if (h > max) max = h;
    }
  return { min, max };
}

function isReserved(map: WorldMap, i: number, j: number): boolean {
  if (Math.hypot(i - map.start.i, j - map.start.j) <= 7.5) return true;
  const b = map.bridge;
  if (j >= b.j - 1 && j <= b.j + 1 && i >= b.i - 2 && i <= b.i + b.len + 1) return true;
  return false;
}

/** Startbäume (deterministisch je Seed) */
export function initialTrees(map: WorldMap): { i: number; j: number; species: string }[] {
  const out: { i: number; j: number; species: string }[] = [];
  const n = createNoise2D(map.seed + 11);
  for (let j = 0; j < GRID; j++)
    for (let i = 0; i < GRID; i++) {
      const k = j * GRID + i;
      const kind = map.tiles[k];
      if (kind !== TileKind.Grass && kind !== TileKind.Rock && kind !== TileKind.Sand) continue;
      if (isReserved(map, i, j)) continue;
      const reg = regionAt(i, j)?.id ?? 'wild';
      const base = DENSITY[reg] ?? 0.25;
      const cluster = fbm(n, i * 0.11, j * 0.11, 3);
      let p = base * clamp(0.75 + cluster * 1.6, 0, 2);
      if (kind === TileKind.Sand) p *= reg === 'seeufer' ? 0.8 : 0.3;
      if (hash2(i, j, map.seed + 101) < p) out.push({ i, j, species: pickSpecies(reg, hash2(i, j, map.seed + 202)) });
    }
  return out;
}

/** Startfelsen (deterministisch je Seed) */
export function initialRocks(map: WorldMap): { i: number; j: number; size: number }[] {
  const treeSet = new Set(initialTrees(map).map((t) => t.j * GRID + t.i));
  const out: { i: number; j: number; size: number }[] = [];
  for (let j = 0; j < GRID; j++)
    for (let i = 0; i < GRID; i++) {
      const k = j * GRID + i;
      const kind = map.tiles[k];
      if (kind === TileKind.Water || kind === TileKind.Cliff || treeSet.has(k) || isReserved(map, i, j)) continue;
      const reg = regionAt(i, j)?.id ?? 'wild';
      let p = 0.012;
      if (kind === TileKind.Rock) p = 0.25;
      else if (reg === 'bergfuss') p = 0.08;
      else if (reg === 'wasserfallhain') p = 0.04;
      if (hash2(i, j, map.seed + 303) < p) out.push({ i, j, size: 0.6 + hash2(i, j, map.seed + 404) * 0.8 });
    }
  return out;
}

export function regionIdAt(map: WorldMap, i: number, j: number): string | null {
  const idx = map.region[j * GRID + i];
  if (!idx) return null;
  for (const r of Object.values(REGIONS)) if (r.index === idx) return r.id;
  return null;
}
