// Bodendetails im Tal: Wiesenblumen in neun Formen und über dreißig Farben (in Flecken wie auf echten
// Wiesen), Klee, Farne und Pilze im Schatten der Bäume, Kiesel am Ufer und auf Fels, Büsche (grün, mit
// Beeren, blühend) am Waldrand, Herbstlaub unter Laubbäumen und Kirschblüten-Blätter im Frühling.
// Je Form ein InstancedMesh mit einem gemeinsamen Pflanzen-Material: wiegt sich im Wind, folgt den
// Jahreszeiten und verschwindet, wo gebaut, gepflügt oder ein Weg angelegt wird (Bodenbemalung).
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Object3D,
  ShaderMaterial,
  Vector3,
  Vector4,
} from 'three';
import type { Game } from '../../core/game';
import type { GameState } from '../../core/types';
import { OCC_ROCK, OCC_TREE, buildOccupancy } from '../../core/placement';
import { clamp, createNoise2D, hash2, lerp, mulberry32 } from '../../core/rng';
import { GRID, HALF, TILE, TileKind, worldHeight, worldToTile, type WorldMap } from '../../core/worldgen';
import type { QualitySettings } from '../quality';
import { ENV_PARS, envUniforms, TOON_LIB, type EnvLike } from '../materials/toon';
import type { GroundPaint } from '../terrain/GroundPaint';
import { PAINT_LIB } from '../terrain/Terrain';
import { treePlacement, type TreePlacement } from './Forest';
import { BUSH_KINDS, buildBush, treeSpecies } from './TreeFactory';

// ——— Daten ———

export const FLOWER_FORMS = [
  'daisy',
  'tulip',
  'poppy',
  'bluebell',
  'lupine',
  'lavender',
  'cosmos',
  'buttercup',
  'forgetmenot',
] as const;
export type FlowerForm = (typeof FLOWER_FORMS)[number];

/** Blütenfarben je Form (sRGB): satte, klare Töne */
export const FLOWER_PALETTES: Record<FlowerForm, readonly number[]> = {
  daisy: [0xffffff, 0xfff3d6, 0xffd9ec, 0xfff1a6],
  tulip: [0xe8283a, 0xff7a1f, 0xffd23a, 0xff6fae, 0x9b4dd8, 0xfff4ec],
  poppy: [0xf2321e, 0xff6a4a, 0xff9124],
  bluebell: [0x5b6cff, 0x8190ff, 0x4552d6],
  lupine: [0x8a4fe0, 0xff7ac0, 0x5f7cff, 0xf6eefc],
  lavender: [0x9c7ce8, 0xb592f2, 0x8061d2],
  cosmos: [0xff4fa3, 0xff9ccc, 0xfff0f7, 0xd8235a],
  buttercup: [0xffd31f, 0xffe75c],
  forgetmenot: [0x6fb6ff, 0x92d2ff, 0xffa8d0],
};

/** Pilz-Arten: 0 rot mit weißen Tupfen, 1 braune Gruppe */
export const MUSHROOM_KINDS = 2;
/** Laub am Boden: 0 Herbstblätter, 1 Kirschblüten-Blätter */
export const LITTER_KINDS = 2;

export interface Detail {
  x: number;
  y: number;
  z: number;
  rot: number;
  scale: number;
}

export interface FlowerDetail extends Detail {
  form: FlowerForm;
  /** Blütenfarbe (sRGB) */
  color: number;
}

export interface KindDetail extends Detail {
  kind: number;
}

export interface DetailLayout {
  flowers: FlowerDetail[];
  clover: Detail[];
  ferns: Detail[];
  mushrooms: KindDetail[];
  pebbles: Detail[];
  bushes: KindDetail[];
  leaves: KindDetail[];
}

/** Grundmengen bei Dichte 1 */
const BASE = { flowers: 3500, clover: 1200, ferns: 500, mushrooms: 260, pebbles: 900, bushes: 260 };

/**
 * Bodendetails verteilen (deterministisch je Seed und Spielstand). Dichte 1 entspricht der hohen Qualität.
 * Blumen und Klee nur auf Wiesen, Farne/Pilze/Laub an Bäumen, Büsche auf freien Kacheln (bevorzugt am
 * Waldrand), Kiesel auf Sand und Fels; nie im Wasser, an Klippen, auf Gebäuden oder in Baumstämmen.
 */
export function placeGroundDetails(map: WorldMap, state: GameState, paint: GroundPaint | null, density: number): DetailLayout {
  const seed = map.seed;
  const d = Math.max(0, density);
  const occ = buildOccupancy(state);
  const span = HALF * TILE * 0.995;
  const trees = state.trees.map((t) => {
    const sp = treeSpecies(t.species);
    return { t, p: treePlacement(t, state.seed), pine: sp === 'pine', cherry: sp === 'cherry' };
  });
  const treeAtTile = new Map<number, TreePlacement>();
  for (const { t, p } of trees) treeAtTile.set(t.j * GRID + t.i, p);

  const tileOf = (x: number, z: number): number => {
    const [i, j] = worldToTile(x, z);
    return i < 0 || j < 0 || i >= GRID || j >= GRID ? -1 : j * GRID + i;
  };
  const busy = (x: number, z: number): number =>
    paint ? Math.max(paint.sample('path', x, z), paint.sample('soil', x, z), paint.sample('stone', x, z)) : 0;
  /** frei: kein Gebäude, kein Felsen, nicht im Stamm eines Baums */
  const open = (k: number, x: number, z: number, trunk: number): boolean => {
    const o = occ[k];
    if (o > 0 || o === OCC_ROCK) return false;
    if (o === OCC_TREE) {
      const p = treeAtTile.get(k);
      if (p && Math.hypot(p.x - x, p.z - z) < trunk) return false;
    }
    return true;
  };
  const ground = (k: number): boolean => k >= 0 && map.tiles[k] !== TileKind.Water && map.tiles[k] !== TileKind.Cliff;
  const at = (x: number, z: number, rot: number, scale: number, sink: number): Detail => ({
    x,
    y: worldHeight(x, z, seed) - sink,
    z,
    rot,
    scale,
  });

  // Wiesenblumen: dichter in den gemalten Blumenflecken; Form und Farbe wechseln in verzerrten Zellen
  const flowers: FlowerDetail[] = [];
  {
    const n = Math.round(BASE.flowers * d);
    const rand = mulberry32(seed + 4101);
    const warp = createNoise2D(seed + 4102);
    const N = FLOWER_FORMS.length;
    for (let tries = 0; tries < n * 5 && flowers.length < n; tries++) {
      const x = (rand() * 2 - 1) * span;
      const z = (rand() * 2 - 1) * span;
      const rPatch = rand();
      const rMix = rand();
      const rForm = rand();
      const rCol = rand();
      const rColMix = rand();
      const rot = rand() * Math.PI * 2;
      const s = rand();
      const k = tileOf(x, z);
      if (k < 0 || map.tiles[k] !== TileKind.Grass || !open(k, x, z, 1.1) || busy(x, z) > 0.35) continue;
      const bloom = paint ? paint.sample('flowers', x, z) : 0.5;
      if (rPatch > 0.22 + 0.78 * bloom) continue;
      const y = worldHeight(x, z, seed);
      if (y < 0.12) continue;
      const wx = x + warp(x * 0.05, z * 0.05) * 7;
      const wz = z + warp(z * 0.05 + 31.7, x * 0.05 - 12.3) * 7;
      const cx = Math.floor(wx / 9);
      const cz = Math.floor(wz / 9);
      let fi = Math.floor(hash2(cx, cz, seed + 4103) * N);
      if (rMix < 0.18) fi = Math.floor(rForm * N);
      const form = FLOWER_FORMS[Math.min(N - 1, fi)];
      const pal = FLOWER_PALETTES[form];
      const ci = rColMix < 0.55 ? Math.floor(hash2(cx, cz, seed + 4104) * pal.length) : Math.floor(rCol * pal.length);
      flowers.push({ x, y: y - 0.02, z, rot, scale: 0.8 + s * 0.45, form, color: pal[Math.min(pal.length - 1, ci)] });
    }
  }

  // Klee in Flecken auf den Wiesen
  const clover: Detail[] = [];
  {
    const n = Math.round(BASE.clover * d);
    const rand = mulberry32(seed + 4201);
    const patch = createNoise2D(seed + 4202);
    for (let tries = 0; tries < n * 4 && clover.length < n; tries++) {
      const x = (rand() * 2 - 1) * span;
      const z = (rand() * 2 - 1) * span;
      const r = rand();
      const rot = rand() * Math.PI * 2;
      const s = rand();
      const k = tileOf(x, z);
      if (k < 0 || map.tiles[k] !== TileKind.Grass || !open(k, x, z, 0.9) || busy(x, z) > 0.35) continue;
      if (r > 0.3 + 0.7 * Math.max(0, patch(x * 0.08, z * 0.08))) continue;
      if (worldHeight(x, z, seed) < 0.12) continue;
      clover.push(at(x, z, rot, 0.8 + s * 0.5, 0.01));
    }
  }

  /** Rund um zufällige Bäume (Abstand lo…hi) auf festem Boden, nicht auf Sand */
  const aroundTrees = (n: number, salt: number, lo: number, hi: number, trunk: number, kinds: (r: number) => number): KindDetail[] => {
    const out: KindDetail[] = [];
    if (trees.length === 0) return out;
    const rand = mulberry32(seed + salt);
    for (let tries = 0; tries < n * 4 && out.length < n; tries++) {
      const tr = trees[Math.floor(rand() * trees.length)];
      const a = rand() * Math.PI * 2;
      const r = lo + rand() * (hi - lo);
      const rot = rand() * Math.PI * 2;
      const s = rand();
      const kind = kinds(rand());
      const x = tr.p.x + Math.cos(a) * r;
      const z = tr.p.z + Math.sin(a) * r;
      if (Math.max(Math.abs(x), Math.abs(z)) > span) continue;
      const k = tileOf(x, z);
      if (!ground(k) || map.tiles[k] === TileKind.Sand || !open(k, x, z, trunk) || busy(x, z) > 0.35) continue;
      out.push({ ...at(x, z, rot, 0.75 + s * 0.55, 0.03), kind });
    }
    return out;
  };
  const ferns: Detail[] = aroundTrees(Math.round(BASE.ferns * d), 4301, 1.2, 5.5, 1.0, () => 0).map(
    ({ x, y, z, rot, scale }) => ({ x, y, z, rot, scale }),
  );
  const mushrooms = aroundTrees(Math.round(BASE.mushrooms * d), 4401, 0.7, 3.5, 0.8, (r) => (r < 0.35 ? 0 : 1));

  // Laub unter Laubbäumen (1–3 Häufchen je Baum), Blütenblätter unter Kirschbäumen
  const leaves: KindDetail[] = [];
  {
    const rand = mulberry32(seed + 4501);
    const drop = (tr: (typeof trees)[number], kind: number, lo: number, hi: number): void => {
      const a = rand() * Math.PI * 2;
      const r = lo + rand() * (hi - lo);
      const rot = rand() * Math.PI * 2;
      const s = rand();
      const x = tr.p.x + Math.cos(a) * r;
      const z = tr.p.z + Math.sin(a) * r;
      if (Math.max(Math.abs(x), Math.abs(z)) > span) return;
      const k = tileOf(x, z);
      if (!ground(k) || !open(k, x, z, 0.6) || busy(x, z) > 0.45) return;
      leaves.push({ ...at(x, z, rot, 0.8 + s * 0.5, 0.01), kind });
    };
    const count = (r0: number, r1: number, per: number): number => {
      const want = (1 + r0 * 2) * per * d;
      const c = Math.floor(want);
      return c + (r1 < want - c ? 1 : 0);
    };
    for (const tr of trees) {
      const r0 = rand();
      const r1 = rand();
      if (tr.pine) continue;
      for (let q = count(r0, r1, 1); q > 0; q--) drop(tr, 0, 0.5, 2.5);
      if (tr.cherry) for (let q = count(r1, r0, 1.2); q > 0; q--) drop(tr, 1, 0.4, 2.8);
    }
  }

  // Kiesel: am Ufer (Sand) und auf Fels, selten in der Wiese; nicht auf Äckern und Gebäuden
  const pebbles: Detail[] = [];
  {
    const n = Math.round(BASE.pebbles * d);
    const rand = mulberry32(seed + 4601);
    for (let tries = 0; tries < n * 6 && pebbles.length < n; tries++) {
      const x = (rand() * 2 - 1) * span;
      const z = (rand() * 2 - 1) * span;
      const r = rand();
      const rot = rand() * Math.PI * 2;
      const s = rand();
      const k = tileOf(x, z);
      if (k < 0) continue;
      const kind = map.tiles[k];
      const w = kind === TileKind.Sand ? 1 : kind === TileKind.Rock ? 0.85 : kind === TileKind.Grass ? 0.05 : 0;
      if (r >= w || occ[k] > 0) continue;
      if (paint && paint.sample('soil', x, z) > 0.3) continue;
      pebbles.push(at(x, z, rot, 0.7 + s * 0.7, 0.02));
    }
  }

  // Büsche auf ganz freien Kacheln, bevorzugt am Waldrand; die Start-Lichtung bleibt frei
  const bushes: KindDetail[] = [];
  {
    const n = Math.round(BASE.bushes * d);
    const rand = mulberry32(seed + 4701);
    for (let tries = 0; tries < n * 10 && bushes.length < n; tries++) {
      const x = (rand() * 2 - 1) * span;
      const z = (rand() * 2 - 1) * span;
      const r = rand();
      const rk = rand();
      const rot = rand() * Math.PI * 2;
      const s = rand();
      const k = tileOf(x, z);
      if (k < 0 || occ[k] !== 0) continue;
      const kind = map.tiles[k];
      if (kind !== TileKind.Grass && kind !== TileKind.Sand && kind !== TileKind.Rock) continue;
      const i = k % GRID;
      const j = (k - i) / GRID;
      if (Math.hypot(i - map.start.i, j - map.start.j) < 8.5 || busy(x, z) > 0.3) continue;
      let near = 0;
      for (let dj = -3; dj <= 3; dj++)
        for (let di = -3; di <= 3; di++) {
          const ii = i + di;
          const jj = j + dj;
          if (ii >= 0 && jj >= 0 && ii < GRID && jj < GRID && occ[jj * GRID + ii] === OCC_TREE) near++;
        }
      if (r > 0.08 + near * 0.09) continue;
      const bk = rk < 0.55 ? 0 : rk < 0.75 ? 1 : rk < 0.87 ? 2 : 3;
      bushes.push({ ...at(x, z, rot, 0.7 + s * 0.45, 0.05), kind: Math.min(BUSH_KINDS - 1, bk) });
    }
  }

  return { flowers, clover, ferns, mushrooms, pebbles, bushes, leaves };
}

// ——— Formen ———

const UP = new Vector3(0, 1, 0);

/** Sammelt Ecken für eine Pflanzen-Form (Attribute: position, normal, color, aTint, aTip) */
class Plant {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly tint: number[] = [];
  readonly tip: number[] = [];
  readonly idx: number[] = [];
  /** Farbe der nächsten Ecken */
  readonly color = new Color(1, 1, 1);
  /** 0 = eigene Farbe, 1 = nimmt die Instanzfarbe an (Blüte, Laub) */
  tinted = 1;
  /** Windanteil der nächsten Ecken (< 0: aus der Höhe) */
  sway = -1;

  get count(): number {
    return this.pos.length / 3;
  }

  v(p: Vector3, n: Vector3): number {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(this.color.r, this.color.g, this.color.b);
    this.tint.push(this.tinted);
    this.tip.push(this.sway);
    return this.count - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  build(): BufferGeometry {
    const count = this.count;
    let maxY = 1e-3;
    for (let k = 0; k < count; k++) maxY = Math.max(maxY, this.pos[k * 3 + 1]);
    const tip = new Float32Array(count);
    for (let k = 0; k < count; k++) tip[k] = this.tip[k] >= 0 ? this.tip[k] : clamp(this.pos[k * 3 + 1] / maxY, 0, 1);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aTint', new BufferAttribute(new Float32Array(this.tint), 1));
    g.setAttribute('aTip', new BufferAttribute(tip, 1));
    g.setIndex(count > 65535 ? new BufferAttribute(new Uint32Array(this.idx), 1) : new BufferAttribute(new Uint16Array(this.idx), 1));
    g.computeBoundingSphere();
    return g;
  }
}

const STEM = 0x4c9a3c;
const LEAF = 0x5aae46;
const EYE = 0xffc928;

/** Band entlang eines Pfades, quer zur Richtung `side` (Stängel, Halme) */
function ribbon(b: Plant, pts: Vector3[], widths: number[], side: Vector3): void {
  const p = new Vector3();
  const t = new Vector3();
  const n = new Vector3();
  let prevA = -1;
  let prevB = -1;
  for (let k = 0; k < pts.length; k++) {
    t.subVectors(pts[Math.min(pts.length - 1, k + 1)], pts[Math.max(0, k - 1)]).normalize();
    n.crossVectors(side, t);
    if (n.lengthSq() < 1e-8) n.copy(UP);
    n.normalize();
    const a = b.v(p.copy(pts[k]).addScaledVector(side, -widths[k]), n);
    const c = b.v(p.copy(pts[k]).addScaledVector(side, widths[k]), n);
    if (k > 0) b.quad(prevA, prevB, c, a);
    prevA = a;
    prevB = c;
  }
}

/** Gebogener Stängel aus zwei gekreuzten Bändern bis `top` */
function stem(b: Plant, top: Vector3, r: number, from = new Vector3()): void {
  b.color.setHex(STEM);
  b.tinted = 0;
  const mid = new Vector3().lerpVectors(from, top, 0.5);
  mid.x += (top.x - from.x) * -0.25;
  mid.z += (top.z - from.z) * -0.25;
  const pts = [from.clone(), mid, top.clone()];
  const side = new Vector3(top.z - from.z, 0, from.x - top.x);
  if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
  side.normalize();
  const side2 = new Vector3().crossVectors(side, UP).normalize();
  ribbon(b, pts, [r, r * 0.8, r * 0.6], side);
  ribbon(b, pts, [r, r * 0.8, r * 0.6], side2);
}

/** Lanzettliches Blatt am Fuß: steigt an und hängt zur Spitze über */
function blade(b: Plant, angle: number, len: number, wid: number, rise: number, base = new Vector3(0, 0.01, 0)): void {
  b.color.setHex(LEAF);
  b.tinted = 0;
  const d = new Vector3(Math.cos(angle), 0, Math.sin(angle));
  const s = new Vector3(-d.z, 0, d.x);
  const n = new Vector3().copy(UP).addScaledVector(d, -0.3).normalize();
  const v0 = b.v(base, n);
  const v1 = b.v(base.clone().addScaledVector(d, len * 0.45).addScaledVector(s, wid).addScaledVector(UP, rise * 0.85), n);
  const v2 = b.v(base.clone().addScaledVector(d, len).addScaledVector(UP, rise * 0.55), n);
  const v3 = b.v(base.clone().addScaledVector(d, len * 0.45).addScaledVector(s, -wid).addScaledVector(UP, rise * 0.85), n);
  b.quad(v0, v1, v2, v3);
}

/** Ein Blütenblatt (Raute) von der Mitte `c` nach außen; lift hebt die Spitze (Schale) */
function petal(b: Plant, c: Vector3, dir: Vector3, len: number, wid: number, lift: number, shade = 0.82): void {
  const s = new Vector3(-dir.z, 0, dir.x).normalize();
  const tipDir = new Vector3().copy(dir).multiplyScalar(len).addScaledVector(UP, lift);
  const n = new Vector3().crossVectors(tipDir, s).normalize();
  if (n.y < 0) n.negate();
  const base = b.color.clone();
  b.color.copy(base).multiplyScalar(shade);
  const v0 = b.v(c.clone().addScaledVector(dir, len * 0.06), n);
  b.color.copy(base);
  const v1 = b.v(c.clone().addScaledVector(dir, len * 0.5).addScaledVector(s, wid).addScaledVector(UP, lift * 0.45), n);
  const v2 = b.v(c.clone().add(tipDir), n);
  const v3 = b.v(c.clone().addScaledVector(dir, len * 0.5).addScaledVector(s, -wid).addScaledVector(UP, lift * 0.45), n);
  b.quad(v0, v1, v2, v3);
}

/** Blütenkranz aus n Blättern */
function petals(b: Plant, c: Vector3, n: number, len: number, wid: number, lift: number, phase: number): void {
  b.color.setRGB(1, 1, 1);
  b.tinted = 1;
  for (let k = 0; k < n; k++) {
    const a = phase + (k / n) * Math.PI * 2;
    petal(b, c, new Vector3(Math.cos(a), 0, Math.sin(a)), len, wid, lift);
  }
}

/** Gewölbte Scheibe/Kuppel (Blütenmitte, Pilzhut) */
function dome(b: Plant, c: Vector3, r: number, h: number, segs: number, rings: number): void {
  const top = b.v(c.clone().addScaledVector(UP, h), UP);
  const ringStart: number[] = [];
  const p = new Vector3();
  const n = new Vector3();
  for (let q = 1; q <= rings; q++) {
    const phi = (q / rings) * (Math.PI / 2);
    ringStart.push(b.count);
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const rr = Math.sin(phi) * r;
      p.set(c.x + Math.cos(a) * rr, c.y + Math.cos(phi) * h, c.z + Math.sin(a) * rr);
      n.set(Math.cos(a) * Math.sin(phi) / Math.max(r, 1e-3), Math.cos(phi) / Math.max(h, 1e-3), Math.sin(a) * Math.sin(phi) / Math.max(r, 1e-3)).normalize();
      b.v(p, n);
    }
  }
  for (let s = 0; s < segs; s++) b.tri(top, ringStart[0] + ((s + 1) % segs), ringStart[0] + s);
  for (let q = 0; q < rings - 1; q++)
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs;
      b.quad(ringStart[q] + s, ringStart[q] + s2, ringStart[q + 1] + s2, ringStart[q + 1] + s);
    }
}

/** Kleine Knospe/Beere (Oktaeder) */
function bud(b: Plant, c: Vector3, r: number, h = r * 1.3): void {
  const dirs = [
    new Vector3(1, 0, 0),
    new Vector3(0, 0, 1),
    new Vector3(-1, 0, 0),
    new Vector3(0, 0, -1),
  ];
  const top = b.v(c.clone().addScaledVector(UP, h), UP);
  const bottom = b.v(c.clone().addScaledVector(UP, -h * 0.7), new Vector3(0, -1, 0));
  const ring = dirs.map((d) => b.v(c.clone().addScaledVector(d, r), d));
  for (let k = 0; k < 4; k++) {
    const a = ring[k];
    const c2 = ring[(k + 1) % 4];
    b.tri(top, c2, a);
    b.tri(bottom, a, c2);
  }
}

function buildFlower(form: FlowerForm, seed: number): BufferGeometry {
  const rand = mulberry32(seed * 131 + 17);
  const b = new Plant();
  const lean = () => new Vector3((rand() - 0.5) * 0.06, 0, (rand() - 0.5) * 0.06);
  const leaves = (n: number, len: number, wid: number, rise: number) => {
    const a0 = rand() * Math.PI * 2;
    for (let k = 0; k < n; k++) blade(b, a0 + (k / n) * Math.PI * 2 + (rand() - 0.5) * 0.6, len, wid, rise);
  };
  switch (form) {
    case 'daisy': {
      const top = lean().setY(0.38);
      stem(b, top, 0.008);
      leaves(3, 0.13, 0.025, 0.05);
      petals(b, top, 13, 0.085, 0.017, 0.012, rand());
      b.color.setHex(EYE);
      b.tinted = 0;
      dome(b, top.clone().addScaledVector(UP, 0.005), 0.026, 0.018, 8, 2);
      break;
    }
    case 'tulip': {
      const top = lean().setY(0.46);
      stem(b, top, 0.011);
      leaves(2, 0.22, 0.05, 0.14);
      b.color.setRGB(1, 1, 1);
      b.tinted = 1;
      // Kelch: drei äußere und drei innere Blätter, aufrecht
      for (let ring = 0; ring < 2; ring++) {
        const r = ring === 0 ? 0.05 : 0.038;
        const h = ring === 0 ? 0.13 : 0.12;
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2 + ring * (Math.PI / 3);
          const d = new Vector3(Math.cos(a), 0, Math.sin(a));
          const s = new Vector3(-d.z, 0, d.x);
          const n = new Vector3().copy(d).addScaledVector(UP, 0.25).normalize();
          b.color.setScalar(0.78);
          const v0 = b.v(top.clone().addScaledVector(d, r * 0.25), n);
          b.color.setScalar(1);
          const v1 = b.v(top.clone().addScaledVector(d, r).addScaledVector(s, r * 0.95).addScaledVector(UP, h * 0.45), n);
          const v2 = b.v(top.clone().addScaledVector(d, r * 0.82).addScaledVector(UP, h), n);
          const v3 = b.v(top.clone().addScaledVector(d, r).addScaledVector(s, -r * 0.95).addScaledVector(UP, h * 0.45), n);
          b.quad(v0, v1, v2, v3);
        }
      }
      break;
    }
    case 'poppy': {
      const top = lean().multiplyScalar(2).setY(0.56);
      stem(b, top, 0.007);
      leaves(3, 0.12, 0.03, 0.05);
      petals(b, top, 4, 0.085, 0.07, 0.045, rand());
      petals(b, top.clone().addScaledVector(UP, 0.006), 4, 0.07, 0.055, 0.05, Math.PI / 4 + rand() * 0.2);
      b.color.setHex(0x2a1c26);
      b.tinted = 0;
      dome(b, top.clone().addScaledVector(UP, 0.008), 0.022, 0.02, 7, 2);
      break;
    }
    case 'bluebell': {
      // gebogener Stängel, Glöckchen hängen an der Spitze
      const top = new Vector3(0.09, 0.4, 0);
      stem(b, top, 0.007);
      leaves(3, 0.2, 0.022, 0.12);
      b.color.setRGB(1, 1, 1);
      b.tinted = 1;
      for (let k = 0; k < 4; k++) {
        const t = k / 3;
        const c = new Vector3(lerp(0.02, 0.11, t), lerp(0.36, 0.33, t) - t * t * 0.06, (k % 2 === 0 ? 1 : -1) * 0.025);
        const r = 0.024 - k * 0.002;
        const segs = 6;
        const apex = b.v(c, UP);
        const rim: number[] = [];
        const lip: number[] = [];
        for (let s = 0; s < segs; s++) {
          const a = (s / segs) * Math.PI * 2;
          const d = new Vector3(Math.cos(a), 0, Math.sin(a));
          b.color.setScalar(0.85);
          rim.push(b.v(c.clone().addScaledVector(d, r).addScaledVector(UP, -0.05), d));
          b.color.setScalar(1);
          lip.push(b.v(c.clone().addScaledVector(d, r * 1.45).addScaledVector(UP, -0.045), new Vector3().copy(d).addScaledVector(UP, -0.5).normalize()));
        }
        for (let s = 0; s < segs; s++) {
          const s2 = (s + 1) % segs;
          b.tri(apex, rim[s2], rim[s]);
          b.quad(rim[s], rim[s2], lip[s2], lip[s]);
        }
      }
      break;
    }
    case 'lupine': {
      const top = lean().setY(0.78);
      stem(b, top, 0.011);
      // gefingerte Blätter am Fuß
      for (let k = 0; k < 7; k++) blade(b, (k / 7) * Math.PI * 2 + rand() * 0.3, 0.12, 0.018, 0.09, new Vector3(0, 0.09, 0));
      b.color.setRGB(1, 1, 1);
      b.tinted = 1;
      const levels = 8;
      for (let q = 0; q < levels; q++) {
        const t = q / (levels - 1);
        const y = lerp(0.46, 0.8, t);
        const rr = lerp(0.04, 0.012, t);
        for (let s = 0; s < 3; s++) {
          const a = (s / 3) * Math.PI * 2 + q * 0.9;
          b.color.setScalar(lerp(0.85, 1.08, t));
          bud(b, new Vector3(top.x * (y / 0.78) + Math.cos(a) * rr, y, top.z * (y / 0.78) + Math.sin(a) * rr), lerp(0.026, 0.014, t));
        }
      }
      break;
    }
    case 'lavender': {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + rand() * 0.5;
        const out = 0.05 + rand() * 0.05;
        const h = 0.42 + rand() * 0.16;
        const top = new Vector3(Math.cos(a) * out, h, Math.sin(a) * out);
        stem(b, top, 0.005);
        b.color.setRGB(1, 1, 1);
        b.tinted = 1;
        for (let q = 0; q < 5; q++) {
          const t = q / 4;
          const c = new Vector3().lerpVectors(new Vector3(Math.cos(a) * out * 0.8, h - 0.12, Math.sin(a) * out * 0.8), top, t);
          b.color.setScalar(lerp(0.8, 1.05, t));
          bud(b, c, 0.014 - t * 0.004, 0.018);
        }
      }
      leaves(4, 0.12, 0.012, 0.08);
      break;
    }
    case 'cosmos': {
      const top = lean().multiplyScalar(2).setY(0.62);
      stem(b, top, 0.006);
      leaves(3, 0.1, 0.012, 0.07);
      petals(b, top, 8, 0.1, 0.035, 0.018, rand());
      b.color.setHex(EYE);
      b.tinted = 0;
      dome(b, top.clone().addScaledVector(UP, 0.006), 0.022, 0.016, 8, 2);
      break;
    }
    case 'buttercup': {
      const top = lean().setY(0.32);
      stem(b, top, 0.006);
      leaves(3, 0.09, 0.03, 0.04);
      petals(b, top, 5, 0.045, 0.034, 0.03, rand());
      b.color.setHex(0xc8d24a);
      b.tinted = 0;
      dome(b, top.clone().addScaledVector(UP, 0.006), 0.012, 0.012, 6, 1);
      break;
    }
    case 'forgetmenot': {
      leaves(4, 0.09, 0.022, 0.035);
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + rand() * 0.6;
        const top = new Vector3(Math.cos(a) * 0.05, 0.18 + rand() * 0.08, Math.sin(a) * 0.05);
        stem(b, top, 0.004);
        for (let q = 0; q < 3; q++) {
          const qa = (q / 3) * Math.PI * 2 + a;
          const c = top.clone().add(new Vector3(Math.cos(qa) * 0.025, 0.005 * q, Math.sin(qa) * 0.025));
          petals(b, c, 5, 0.017, 0.01, 0.004, rand());
          b.color.setHex(EYE);
          b.tinted = 0;
          bud(b, c.clone().addScaledVector(UP, 0.003), 0.005, 0.004);
        }
      }
      break;
    }
  }
  return b.build();
}

function buildClover(seed: number): BufferGeometry {
  const rand = mulberry32(seed + 33);
  const b = new Plant();
  for (let k = 0; k < 6; k++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 0.2;
    const h = 0.045 + rand() * 0.045;
    const c = new Vector3(Math.cos(a) * r, h, Math.sin(a) * r);
    stem(b, c, 0.003, new Vector3(c.x * 0.6, 0, c.z * 0.6));
    b.color.setHex(0x3f9a44);
    b.tinted = 1;
    const turn = rand() * Math.PI * 2;
    for (let q = 0; q < 3; q++) {
      // herzförmiges Blättchen als Fächer
      const qa = turn + (q / 3) * Math.PI * 2;
      const d = new Vector3(Math.cos(qa), 0, Math.sin(qa));
      const s = new Vector3(-d.z, 0, d.x);
      const n = new Vector3().copy(UP).addScaledVector(d, 0.2).normalize();
      b.color.setHex(0x52b04e);
      const center = b.v(c.clone().addScaledVector(UP, 0.004), n);
      b.color.setHex(0x3f9a44);
      const rim: number[] = [];
      for (let e = 0; e <= 4; e++) {
        const t = e / 4;
        const ang = lerp(-1.2, 1.2, t);
        const notch = 1 - 0.35 * Math.exp(-((t - 0.5) ** 2) / 0.01);
        const rr = 0.04 * notch;
        rim.push(b.v(c.clone().addScaledVector(d, Math.cos(ang) * rr + 0.012).addScaledVector(s, Math.sin(ang) * rr), n));
      }
      for (let e = 0; e < 4; e++) b.tri(center, rim[e + 1], rim[e]);
    }
  }
  // zwei Kleeblüten
  for (let k = 0; k < 2; k++) {
    const a = rand() * Math.PI * 2;
    const c = new Vector3(Math.cos(a) * 0.12, 0.13 + rand() * 0.04, Math.sin(a) * 0.12);
    stem(b, c, 0.003);
    b.color.setHex(0xfbe6f0);
    b.tinted = 0;
    bud(b, c, 0.018, 0.02);
  }
  return b.build();
}

function buildFern(seed: number): BufferGeometry {
  const rand = mulberry32(seed + 55);
  const b = new Plant();
  const fronds = 7;
  const segs = 7;
  const base = new Color(0x2e7a34);
  const tipCol = new Color(0x6db84c);
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + (rand() - 0.5) * 0.4;
    const L = 0.55 + rand() * 0.15;
    const H = 0.5 + rand() * 0.2;
    const W = 0.11 + rand() * 0.03;
    const d = new Vector3(Math.cos(a), 0, Math.sin(a));
    const s = new Vector3(-d.z, 0, d.x);
    const spine: Vector3[] = [];
    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      spine.push(new Vector3(d.x * L * t, 0.03 + H * (2 * t - 1.6 * t * t), d.z * L * t));
    }
    for (let k = 0; k < segs; k++) {
      const t = k / segs;
      const w = W * Math.sin(Math.PI * Math.min(1, (t + 0.08) * 1.05));
      for (const side of [1, -1]) {
        const n = new Vector3().copy(UP).addScaledVector(s, side * 0.3).normalize();
        b.tinted = 1;
        b.sway = t;
        b.color.copy(base).lerp(tipCol, t);
        const p0 = b.v(spine[k], n);
        b.sway = (k + 1) / segs;
        b.color.copy(base).lerp(tipCol, (k + 1) / segs);
        const p1 = b.v(spine[k + 1], n);
        b.sway = t + 0.5 / segs;
        const leaflet = spine[k].clone().lerp(spine[k + 1], 0.35).addScaledVector(s, side * w).addScaledVector(UP, -w * 0.25);
        const p2 = b.v(leaflet, n);
        if (side > 0) b.tri(p0, p1, p2);
        else b.tri(p0, p2, p1);
      }
    }
  }
  b.sway = -1;
  return b.build();
}

function buildMushrooms(kind: number, seed: number): BufferGeometry {
  const rand = mulberry32(seed + 77 + kind * 13);
  const b = new Plant();
  b.sway = 0;
  const one = (c: Vector3, h: number, r: number, capH: number, cap: number, dots: boolean) => {
    // Stiel
    b.color.setHex(0xf3ead6);
    b.tinted = 0;
    const segs = 6;
    const rings: number[] = [];
    for (let q = 0; q <= 1; q++) {
      rings.push(b.count);
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const d = new Vector3(Math.cos(a), 0, Math.sin(a));
        const rr = r * (q === 0 ? 0.42 : 0.32);
        b.v(c.clone().addScaledVector(d, rr).addScaledVector(UP, q * h), d);
      }
    }
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs;
      b.quad(rings[0] + s, rings[0] + s2, rings[1] + s2, rings[1] + s);
    }
    // Lamellen (Unterseite) und Hut
    b.color.setHex(0xe9dcc0);
    const under = b.v(c.clone().addScaledVector(UP, h - capH * 0.15), new Vector3(0, -1, 0));
    const ring: number[] = [];
    for (let s = 0; s < 9; s++) {
      const a = (s / 9) * Math.PI * 2;
      ring.push(b.v(c.clone().add(new Vector3(Math.cos(a) * r, h, Math.sin(a) * r)), new Vector3(0, -1, 0)));
    }
    for (let s = 0; s < 9; s++) b.tri(under, ring[s], ring[(s + 1) % 9]);
    b.color.setHex(cap);
    b.tinted = 0.4;
    dome(b, c.clone().addScaledVector(UP, h), r, capH, 9, 3);
    if (dots) {
      b.color.setHex(0xfffaf0);
      b.tinted = 0;
      for (let k = 0; k < 7; k++) {
        const phi = 0.25 + rand() * 0.95;
        const a = rand() * Math.PI * 2;
        const n = new Vector3(Math.cos(a) * Math.sin(phi), Math.cos(phi), Math.sin(a) * Math.sin(phi)).normalize();
        const p = c.clone().add(new Vector3(n.x * r, h + n.y * capH, n.z * r)).addScaledVector(n, 0.003);
        const t1 = new Vector3().crossVectors(n, UP);
        if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0);
        t1.normalize();
        const t2 = new Vector3().crossVectors(n, t1).normalize();
        const s = 0.009 + rand() * 0.006;
        const v0 = b.v(p.clone().addScaledVector(t1, s), n);
        const v1 = b.v(p.clone().addScaledVector(t2, s), n);
        const v2 = b.v(p.clone().addScaledVector(t1, -s), n);
        const v3 = b.v(p.clone().addScaledVector(t2, -s), n);
        b.quad(v0, v1, v2, v3);
      }
    }
  };
  if (kind === 0) {
    one(new Vector3(0, 0, 0), 0.12, 0.085, 0.06, 0xdf2a2a, true);
    one(new Vector3(0.1, 0, 0.05), 0.075, 0.05, 0.04, 0xe8402e, true);
  } else {
    one(new Vector3(0, 0, 0), 0.09, 0.07, 0.035, 0x9a6236, false);
    one(new Vector3(0.07, 0, -0.05), 0.07, 0.055, 0.03, 0xb27a42, false);
    one(new Vector3(-0.05, 0, 0.06), 0.055, 0.045, 0.026, 0x8a5430, false);
  }
  return b.build();
}

function buildPebbles(seed: number): BufferGeometry {
  const rand = mulberry32(seed + 99);
  const b = new Plant();
  b.sway = 0;
  b.tinted = 1;
  const ico = new IcosahedronGeometry(1, 0);
  const pos = ico.getAttribute('position');
  const p = new Vector3();
  const tones = [0xd8d4cc, 0xc4c0bc, 0xd8ccb8, 0xb8bcc4];
  for (let k = 0; k < 4; k++) {
    const a = rand() * Math.PI * 2;
    const r = k === 0 ? 0 : 0.08 + rand() * 0.1;
    const c = new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
    const R = (k === 0 ? 0.1 : 0.05) + rand() * 0.04;
    const key = rand() * 100;
    b.color.setHex(tones[k % tones.length]);
    const base = b.count;
    for (let q = 0; q < pos.count; q++) {
      p.fromBufferAttribute(pos, q);
      const j = 0.82 + 0.3 * Math.abs(Math.sin(p.x * 12.9898 + p.y * 78.233 + p.z * 37.719 + key));
      const n = p.clone().normalize();
      p.set(p.x * R * j * 1.2, Math.max(-0.3, p.y) * R * j * 0.6 + R * 0.25, p.z * R * j);
      b.v(p.add(c), n);
    }
    for (let q = 0; q < pos.count; q += 3) b.tri(base + q, base + q + 1, base + q + 2);
  }
  ico.dispose();
  return b.build();
}

/** Laub am Boden: Herbstblätter (kind 0) oder Kirschblüten-Blätter (kind 1) */
function buildLitter(kind: number, seed: number): BufferGeometry {
  const rand = mulberry32(seed + 121 + kind * 7);
  const b = new Plant();
  b.tinted = 1;
  b.sway = 0.35;
  const autumn = [0xd8432a, 0xf08a24, 0xf2c23a, 0xa8642e, 0xc8322a, 0xe8a82a];
  const pink = [0xf7a8c8, 0xffd0e2, 0xf48cb8, 0xfff0f6];
  const n = kind === 0 ? 14 : 18;
  for (let k = 0; k < n; k++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * (kind === 0 ? 0.6 : 0.5);
    const c = new Vector3(Math.cos(a) * r, 0.01 + (k % 3) * 0.006, Math.sin(a) * r);
    const turn = rand() * Math.PI * 2;
    const d = new Vector3(Math.cos(turn), (rand() - 0.5) * 0.25, Math.sin(turn)).normalize();
    const s = new Vector3(-d.z, 0, d.x).normalize();
    const len = kind === 0 ? 0.06 + rand() * 0.035 : 0.03 + rand() * 0.012;
    const wid = len * (kind === 0 ? 0.45 : 0.6);
    const pal = kind === 0 ? autumn : pink;
    b.color.setHex(pal[Math.floor(rand() * pal.length)]);
    const nrm = new Vector3().copy(UP);
    const v0 = b.v(c.clone().addScaledVector(d, -len), nrm);
    const v1 = b.v(c.clone().addScaledVector(s, wid), nrm);
    const v2 = b.v(c.clone().addScaledVector(d, len), nrm);
    const v3 = b.v(c.clone().addScaledVector(s, -wid), nrm);
    b.quad(v0, v1, v2, v3);
  }
  return b.build();
}

// ——— Material ———

/** Wachstum (Jahreszeit, Bebauung, Entfernung) und Wind – gleich für Bild und Schatten */
const PLANT_MOTION = /* glsl */ `
attribute float aTip;
attribute float aTint;
uniform vec4 uShow;
uniform float uSway;
uniform float uHide;
uniform float uFadeFar;
float plantHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float plantMotion(inout vec3 pos) {
  vec4 root = vec4(0.0, 0.0, 0.0, 1.0);
  #ifdef USE_INSTANCING
    root = instanceMatrix * root;
  #endif
  root = modelMatrix * root;
  float rnd = plantHash(root.xz);
  // Jahreszeit: Grundwert + Frühling + Herbst, Schnee deckt zu; jede Pflanze hat ihren eigenen Zeitpunkt
  float show = uShow.x + uShow.y * uSpring + uShow.z * uAutumn;
  show *= 1.0 - uShow.w * smoothstep(0.15, 0.7, uSnow);
  float grow = clamp((show - rnd * 0.85) * 6.0, 0.0, 1.0);
  // Blüten an Büschen (aTint −1) welken im Herbst und fehlen im Winter – jeder Busch zu seiner Zeit
  if (aTint < -0.5) {
    float bloom = 1.0 - 1.1 * uAutumn - 1.6 * uWinterBare;
    pos *= step(0.1 + 0.6 * rnd, bloom);
  }
  // Wege, Äcker und Gebäudeplätze halten den Boden frei
  if (uHide > 0.5) {
    vec4 paint = paintAt(root.xz);
    grow *= 1.0 - smoothstep(0.3, 0.45, max(max(paint.r, paint.g), paint.b));
  }
  if (uFadeFar > 0.0) grow *= 1.0 - smoothstep(uFadeFar * 0.7, uFadeFar, distance(cameraPosition, root.xyz));
  pos *= grow;
  // Wind in Weltrichtung (unabhängig von Größe und Drehung der Pflanze)
  float phase = dot(root.xz, vec2(0.071, 0.053));
  float gust = texture2D(uNoise, root.xz * 0.004 + uCloudOffset * 0.02).r;
  float sway = sin(uTime * 2.1 + phase * 3.0 + rnd * 6.28) * 0.6 + 0.4 * sin(uTime * 3.4 + phase * 5.0);
  vec2 w = vec2(0.8, 0.45) * (sway * 0.1 + (gust * 1.4 - 0.2) * 0.2) * uWind * uSway * aTip * aTip * grow;
  #ifdef USE_INSTANCING
    mat3 im = mat3(instanceMatrix);
    pos += transpose(im) * vec3(w.x, 0.0, w.y) / max(dot(im[0], im[0]), 1e-4);
  #else
    pos.xz += w;
  #endif
  return grow;
}
`;

const PLANT_VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
${ENV_PARS}
${PAINT_LIB}
${PLANT_MOTION}
uniform vec3 uAutumnTint;
uniform float uAutumnAmt;
uniform vec3 uWinterTint;
uniform float uWinterAmt;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vAlbedo;
varying float vTip;

void main() {
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  plantMotion(transformed);
  vec3 base = vec3(1.0);
  #ifdef USE_COLOR
    base = color.rgb;
  #endif
  vec3 tint = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    tint = instanceColor;
  #endif
  vec3 alb = base * mix(vec3(1.0), tint, max(aTint, 0.0));
  // Herbst: Laub der Pflanze färbt sich (jede ein wenig anders)
  float shade = 0.8 + 0.4 * fract(dot(tint, vec3(7.13, 3.31, 5.77)) * 13.7);
  float lum = dot(base, vec3(0.2126, 0.7152, 0.0722));
  alb = mix(alb, uAutumnTint * shade * mix(1.0, lum * 2.2, 0.5), uAutumnAmt * uAutumn * step(0.5, aTint));
  // Winter: immergrünes Laub wird dunkler und matter
  alb = mix(alb, uWinterTint * shade * mix(1.0, lum * 2.2, 0.4), uWinterAmt * smoothstep(0.3, 0.9, uWinterBare) * step(0.5, aTint));
  vAlbedo = alb;
  vTip = aTip;
  #include <project_vertex>
  #include <logdepthbuf_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  vec4 wp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
  #endif
  wp = modelMatrix * wp;
  vWorldPos = wp.xyz;
  vWorldNormal = transformNormalByInverseViewMatrix(transformedNormal, viewMatrix);
}
`;

const PLANT_FRAGMENT = /* glsl */ `
uniform float uUp;
uniform float uRim;
uniform float uSnowCover;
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
varying vec3 vWorldNormal;
varying vec3 vAlbedo;
varying float vTip;

void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vWorldNormal);
  n *= gl_FrontFacing ? 1.0 : -1.0;
  // kleine Pflanzen schattieren weich wie der Boden, auf dem sie stehen
  n = normalize(mix(n, vec3(0.0, 1.0, 0.0), uUp));
  vec3 v = normalize(cameraPosition - vWorldPos);
  float sh = getShadowMask() * cloudShadow(vWorldPos) * duskLight(vWorldPos);
  vec3 albedo = vAlbedo * mix(0.72, 1.06, vTip);
  albedo *= 1.0 - uWet * 0.15;
  float sn = uSnow * uSnowCover * smoothstep(0.35, 0.8, n.y + (noiseA(vWorldPos.xz * 0.07) - 0.5) * 0.4);
  albedo = mix(albedo, RGB(246, 250, 255), sn);
  vec3 col = toonShade(albedo, n, v, sh, uRim);
  col = applyAtmosphere(col, vWorldPos);
  gl_FragColor = vec4(col, 1.0);
}
`;

const PLANT_DEPTH_VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${ENV_PARS}
${PAINT_LIB}
${PLANT_MOTION}
void main() {
  #include <begin_vertex>
  plantMotion(transformed);
  #include <project_vertex>
  #include <logdepthbuf_vertex>
}
`;

const PLANT_DEPTH_FRAGMENT = /* glsl */ `
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4(1.0);
}
`;

interface PlantStyle {
  /** Sichtbarkeit: Grundwert, + Frühling, + Herbst, Anteil, den Schnee zudeckt */
  show: readonly [number, number, number, number];
  sway: number;
  /** Entfernung, ab der die Pflanzen ausgeblendet werden (0 = nie) */
  fadeFar: number;
  /** Normale zum Boden hin biegen (0 … 1) */
  up: number;
  rim: number;
  /** Schnee auf der Oberseite (0 … 1) */
  snow: number;
  /** Herbstfarbe des Laubs und Stärke */
  autumn?: readonly [number, number];
  /** Winterfarbe des Laubs und Stärke */
  winter?: readonly [number, number];
}

const STYLES = {
  flower: { show: [0.9, 0.3, -0.75, 1], sway: 1, fadeFar: 150, up: 0.35, rim: 0.6, snow: 0 },
  clover: { show: [1, 0.15, -0.35, 1], sway: 0.35, fadeFar: 130, up: 0.55, rim: 0.3, snow: 0, autumn: [0xb8a24a, 0.35] },
  fern: { show: [1, -0.15, -0.1, 0.9], sway: 0.6, fadeFar: 0, up: 0.3, rim: 0.8, snow: 0.6, autumn: [0xb8662e, 0.7] },
  mushroom: { show: [0.5, -0.35, 0.65, 1], sway: 0, fadeFar: 120, up: 0, rim: 0.7, snow: 0 },
  pebble: { show: [1, 0, 0, 0], sway: 0, fadeFar: 130, up: 0.1, rim: 0.5, snow: 1 },
  bush: {
    show: [1, 0, 0, 0],
    sway: 0.35,
    fadeFar: 0,
    up: 0.15,
    rim: 1,
    snow: 1,
    autumn: [0xd0682c, 0.6],
    winter: [0x3b5e45, 0.7],
  },
  litter: { show: [0.12, -0.12, 1, 1], sway: 0.12, fadeFar: 140, up: 0.8, rim: 0.2, snow: 0 },
  petals: { show: [0, 1.1, 0, 1], sway: 0.12, fadeFar: 140, up: 0.8, rim: 0.2, snow: 0 },
} satisfies Record<string, PlantStyle>;

interface PlantMaterials {
  material: ShaderMaterial;
  /** Schatten mit derselben Bewegung (nur für Büsche) */
  depth: ShaderMaterial | null;
}

function createPlantMaterials(env: EnvLike, paint: GroundPaint | null, st: PlantStyle, shadow: boolean): PlantMaterials {
  const motion = {
    uPaint: { value: paint?.texture ?? null },
    uPaintOn: { value: paint ? 1 : 0 },
    uShow: { value: new Vector4(...st.show) },
    uSway: { value: st.sway },
    uHide: { value: 1 },
    uFadeFar: { value: st.fadeFar },
  };
  const material = new ShaderMaterial({
    uniforms: envUniforms(env, {
      ...motion,
      uAutumnTint: { value: new Color(st.autumn?.[0] ?? 0xffffff) },
      uAutumnAmt: { value: st.autumn?.[1] ?? 0 },
      uWinterTint: { value: new Color(st.winter?.[0] ?? 0xffffff) },
      uWinterAmt: { value: st.winter?.[1] ?? 0 },
      uUp: { value: st.up },
      uRim: { value: st.rim },
      uSnowCover: { value: st.snow },
    }),
    vertexShader: PLANT_VERTEX,
    fragmentShader: PLANT_FRAGMENT,
    lights: true,
    fog: false,
    vertexColors: true,
    side: DoubleSide,
  });
  const depth = shadow
    ? new ShaderMaterial({
        uniforms: { ...env.uniforms, ...motion },
        vertexShader: PLANT_DEPTH_VERTEX,
        fragmentShader: PLANT_DEPTH_FRAGMENT,
        side: DoubleSide,
      })
    : null;
  return { material, depth };
}

// ——— Szene ———

interface Slot {
  name: string;
  geometry: BufferGeometry;
  mats: PlantMaterials;
  shadow: boolean;
  list: (l: DetailLayout) => Detail[];
  tint: (d: Detail, r: number, out: Color) => Color;
}

const BUSH_GREENS = [0x3c8c3a, 0x4a9b40, 0x2f7d3c, 0x58a84a, 0x6aa63c];

export class GroundDetails {
  readonly group = new Group();
  private readonly game: Game;
  private readonly paint: GroundPaint | null;
  private readonly density: number;
  private readonly slots: Slot[] = [];
  private readonly materials: PlantMaterials[] = [];
  private meshes: InstancedMesh[] = [];
  private layout: DetailLayout;

  constructor(env: EnvLike, game: Game, paint: GroundPaint | null, quality: QualitySettings) {
    this.game = game;
    this.paint = paint;
    this.density = quality.flowers / BASE.flowers;
    this.group.name = 'ground-details';
    const mat = (st: PlantStyle, shadow = false): PlantMaterials => {
      const m = createPlantMaterials(env, paint, st, shadow);
      this.materials.push(m);
      return m;
    };
    const seed = game.map.seed;
    const flowerMat = mat(STYLES.flower);
    FLOWER_FORMS.forEach((form, fi) =>
      this.slots.push({
        name: `flowers-${form}`,
        geometry: buildFlower(form, seed + fi),
        mats: flowerMat,
        shadow: false,
        list: (l) => l.flowers.filter((f) => f.form === form),
        tint: (d, r, out) => out.setHex((d as FlowerDetail).color).multiplyScalar(0.92 + 0.16 * r),
      }),
    );
    this.slots.push({
      name: 'clover',
      geometry: buildClover(seed),
      mats: mat(STYLES.clover),
      shadow: false,
      list: (l) => l.clover,
      tint: (_d, r, out) => out.setRGB(0.85 + 0.25 * r, 0.95 + 0.1 * r, 0.85 + 0.15 * r),
    });
    this.slots.push({
      name: 'ferns',
      geometry: buildFern(seed),
      mats: mat(STYLES.fern),
      shadow: false,
      list: (l) => l.ferns,
      tint: (_d, r, out) => out.setRGB(0.85 + 0.2 * r, 0.9 + 0.15 * r, 0.85 + 0.1 * r),
    });
    const mushroomMat = mat(STYLES.mushroom);
    for (let kind = 0; kind < MUSHROOM_KINDS; kind++)
      this.slots.push({
        name: `mushrooms-${kind}`,
        geometry: buildMushrooms(kind, seed),
        mats: mushroomMat,
        shadow: false,
        list: (l) => l.mushrooms.filter((m) => m.kind === kind),
        tint: (_d, r, out) => out.setRGB(1, 0.9 + 0.12 * r, 0.9 + 0.1 * r),
      });
    this.slots.push({
      name: 'pebbles',
      geometry: buildPebbles(seed),
      mats: mat(STYLES.pebble),
      shadow: false,
      list: (l) => l.pebbles,
      tint: (_d, r, out) => out.setRGB(0.66 + 0.16 * r, 0.65 + 0.12 * r, 0.64 + 0.1 * (1 - r)),
    });
    const bushMat = mat(STYLES.bush, true);
    for (let kind = 0; kind < BUSH_KINDS; kind++)
      this.slots.push({
        name: `bushes-${kind}`,
        geometry: buildBush(seed + kind * 17, kind),
        mats: bushMat,
        shadow: true,
        list: (l) => l.bushes.filter((b) => b.kind === kind),
        tint: (_d, r, out) =>
          out.setHex(BUSH_GREENS[Math.min(BUSH_GREENS.length - 1, Math.floor(r * BUSH_GREENS.length))]).multiplyScalar(0.95 + 0.15 * r),
      });
    const litterStyles = [STYLES.litter, STYLES.petals];
    for (let kind = 0; kind < LITTER_KINDS; kind++)
      this.slots.push({
        name: kind === 0 ? 'leaf-litter' : 'blossom-petals',
        geometry: buildLitter(kind, seed),
        mats: mat(litterStyles[kind]),
        shadow: false,
        list: (l) => l.leaves.filter((x) => x.kind === kind),
        tint: (_d, r, out) => out.setScalar(0.88 + 0.2 * r),
      });
    this.layout = placeGroundDetails(game.map, game.state, paint, this.density);
    this.rebuild();
  }

  /** Anzahl aller gezeigten Bodendetails */
  get instanceCount(): number {
    return this.meshes.reduce((n, m) => n + m.count, 0);
  }

  /** Nach Fällen, Pflanzen oder Abbauen: Farne, Pilze, Laub und Büsche neu verteilen */
  syncTrees(): void {
    this.layout = placeGroundDetails(this.game.map, this.game.state, this.paint, this.density);
    this.rebuild();
  }

  dispose(): void {
    for (const m of this.meshes) {
      this.group.remove(m);
      m.dispose();
    }
    this.meshes = [];
    for (const s of this.slots) s.geometry.dispose();
    this.slots.length = 0;
    for (const m of this.materials) {
      m.material.dispose();
      m.depth?.dispose();
    }
    this.materials.length = 0;
  }

  private rebuild(): void {
    for (const m of this.meshes) {
      this.group.remove(m);
      m.dispose();
    }
    this.meshes = [];
    const o = new Object3D();
    const c = new Color();
    for (const s of this.slots) {
      const list = s.list(this.layout);
      const capacity = Math.max(1, list.length);
      const mesh = new InstancedMesh(s.geometry, s.mats.material, capacity);
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
      list.forEach((d, k) => {
        o.position.set(d.x, d.y, d.z);
        o.rotation.set(0, d.rot, 0);
        o.scale.setScalar(d.scale);
        o.updateMatrix();
        mesh.setMatrixAt(k, o.matrix);
        mesh.setColorAt(k, s.tint(d, hash2(Math.round(d.x * 10), Math.round(d.z * 10), 77), c));
      });
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.receiveShadow = true;
      if (s.shadow && s.mats.depth) {
        mesh.castShadow = true;
        mesh.customDepthMaterial = s.mats.depth;
      }
      mesh.name = s.name;
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
  }
}
