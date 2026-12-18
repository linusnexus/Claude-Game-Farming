// Das gigantische Schloss „Wolkenkrone“: drei Mauerringe übereinander (Vorburg mit Bürgerhäusern, Palastterrasse,
// Hochburg), weiße Quadermauern, blaue Turmdächer mit Gold, über fünfhundert Fenster, die nachts leuchten, und
// ein Hauptturm mit Uhr, Glockenstube und Turmspitze weit über 140 u. Fahnen flattern im Wind (Shader).
// Vorerst steht es als Wahrzeichen auf dem Bergkamm nördlich des Tals, mit Burgfelsen bis in den Hang;
// in der Schlossstadt (Aufgabe 34) zieht es in die Weltmitte.
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, Vector3, type Material } from 'three';
import type { Clock } from '../../core/clock';
import { hashString, mulberry32 } from '../../core/rng';
import { CASTLE_FLAT, CASTLE_PLINTH, type CastlePlace } from '../../core/castlePlace';
import { castlePlace, type WorldMap } from '../../core/worldgen';
import { Kit, PAL, pick, vary, type Rand } from '../buildings/kit';
import { createGlowMaterial } from '../buildings/BuildingLayer';
import { createToonMaterial, type EnvLike } from '../materials/toon';
import type { QualitySettings } from '../quality';

export type CastleLod = 0 | 1 | 2;

const TAU = Math.PI * 2;

// ——— Maße (Ursprung: Mitte des Burghofs auf Hofhöhe, Tor nach +z) ———
/** Außenmauer: Eckradius, Ecken, Höhe, Dicke */
const R0 = 64;
const N0 = 16;
const H0 = 16;
const W0 = 4;
/** Palastterrasse */
const R1 = 44;
const N1 = 12;
const T1 = 20;
/** Hochburg */
const R2 = 25;
const N2 = 8;
const T2 = 36;
/** Hauptturm: quadratischer Sockel, runder Schaft, Glockenstube, Spitze */
const KEEP_BASE = T2 + 20;
const KEEP_ROUND = KEEP_BASE + 50;
const BELFRY_TOP = KEEP_ROUND + 9;
const SPIRE_H = 38;
const FINIAL = 6;
/** Grundplatte des Burghofs (Radius) */
const PLINTH = CASTLE_PLINTH;

/** Modellhöhe aus den Maßen oben; muss CASTLE_HEIGHT im Weltgenerator entsprechen (ein Test prüft das) */
export const MODEL_HEIGHT = BELFRY_TOP + SPIRE_H + FINIAL + 0.9;

const STONE = [0xf4ede0, 0xeee5d4, 0xe9dfcc, 0xf7f1e7];
const TRIM = 0xfaf6ee;
const BASE = 0xc6b9a3;
const DARK = 0x2b2622;
const GLASS = 0x2c3a5c;
const COBBLE = 0xa59d90;
const LAWN = 0x6fa648;
const ROOF_SETS = [
  [0x2f62c4, 0x2a55ad],
  [0x2b72c4, 0x245c9e],
  [0x3a58cc, 0x2d46a8],
];
const HOUSE_ROOFS = [0xc9553a, 0xd8743a, 0xb84a3c, 0xd0663e];
const HOUSE_WALLS = [0xf4e8d2, 0xf3dccb, 0xf7f0e2, 0xe9e2ef];

interface Ctx {
  k: Kit;
  rand: Rand;
  lod: CastleLod;
  details: number;
  flags: FlagSet;
  roof: number;
  roofAlt: number;
  banner: number;
}

// ——— Fahnen: eigene Geometrie mit aFlag (x: Anteil zur Spitze, y: Ausschlag) ———

class FlagSet {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly flag: number[] = [];
  readonly idx: number[] = [];

  /** Fahne am Mast: oben bei `top`, weht in Richtung `dir`; Wimpel laufen spitz zu */
  add(top: Vector3, dir: Vector3, len: number, hgt: number, color: Color, segs: number, pennant: boolean): void {
    const n = new Vector3().crossVectors(dir, new Vector3(0, 1, 0)).normalize();
    const base = this.pos.length / 3;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const h = hgt * (pennant ? 1 - 0.82 * t : 1);
      const a = top.clone().addScaledVector(dir, len * t);
      const sag = pennant ? 0 : 0.15 * hgt * t;
      for (const y of [a.y - sag, a.y - sag - h]) {
        this.pos.push(a.x, y, a.z);
        this.nor.push(n.x, n.y, n.z);
        this.col.push(color.r, color.g, color.b);
        this.flag.push(t, len * 0.07);
      }
    }
    for (let i = 0; i < segs; i++) {
      const v = base + i * 2;
      this.idx.push(v, v + 1, v + 3, v, v + 3, v + 2);
    }
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aFlag', new BufferAttribute(new Float32Array(this.flag), 2));
    g.setIndex(this.idx);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const WIND_DIR = new Vector3(0.82, 0, 0.57).normalize();

/** Fahnenmast an (x, z) von y0 bis y1 (Schloss-Koordinaten), Fahne oben */
function flagPole(c: Ctx, x: number, y0: number, z: number, y1: number, len: number, color: number, pennant = true): void {
  const { k, rand, lod } = c;
  k.cylinder(x, y0, z, 0.09 + len * 0.012, 0.07 + len * 0.008, y1 - y0, lod === 2 ? 4 : 6, PAL.gold);
  if (lod < 2) k.blob(x, y1 + 0.12, z, 0.2, 0.2, 0.2, PAL.gold, rand);
  c.flags.add(new Vector3(x, y1 - 0.1, z), WIND_DIR, len, len * (pennant ? 0.42 : 0.62), vary(color, rand, 0.04), lod === 0 ? 8 : lod === 1 ? 4 : 2, pennant);
  c.details++;
}

// ——— Bauteile ———

/** Quader in Steinlagen (je Lage eine leicht andere Farbe) von y0 bis y0+h */
function courses(c: Ctx, x: number, y0: number, z: number, sx: number, h: number, sz: number, cols: readonly number[], course = 2.4): void {
  const { k, rand, lod } = c;
  const n = lod === 2 ? 1 : Math.max(1, Math.round(h / (lod === 1 ? course * 2 : course)));
  for (let i = 0; i < n; i++) {
    const bh = h / n;
    const col = vary(pick(cols, rand), rand, 0.035);
    if (i === 0) col.multiplyScalar(0.9);
    k.box(x, y0 + bh * (i + 0.5), z, sx, bh, sz, col, { bottom: false });
  }
}

/** Runder Turmschaft in Steinlagen */
function shaft(c: Ctx, x: number, y0: number, z: number, r: number, h: number, seg: number): void {
  const { k, rand, lod } = c;
  const n = lod === 2 ? 1 : Math.max(1, Math.round(h / (lod === 1 ? 5 : 2.4)));
  for (let i = 0; i < n; i++) {
    const bh = h / n;
    const col = vary(pick(STONE, rand), rand, 0.035);
    if (i === 0) col.multiplyScalar(0.9);
    k.cylinder(x, y0 + bh * i, z, r, r, bh, seg, col, { smooth: true, caps: i === n - 1 });
  }
}

/**
 * Fenster in einem Wand-Rahmen (örtlich x entlang der Wand, z aus der Wand): Glas mit Rundbogen und Steingewände.
 * Etwa sechs von zehn Fenstern leuchten nachts.
 */
function win(c: Ctx, x: number, y: number, w: number, h: number): void {
  const { k, rand, lod } = c;
  c.details++;
  const g = rand() < 0.62 ? 0.25 + rand() * 0.74 : rand() * 0.24;
  const glass = vary(GLASS, rand, 0.06);
  if (lod === 2) {
    const v = (px: number, py: number) => new Vector3(px, py, 0.12);
    k.quad(v(x - w / 2, y - h / 2), v(x + w / 2, y - h / 2), v(x + w / 2, y + h / 2 + w * 0.35), v(x - w / 2, y + h / 2 + w * 0.35), glass, g);
    return;
  }
  k.box(x, y, 0.02, w, h, 0.16, glass, { glow: g, bottom: false });
  k.push(x, y + h / 2, -0.06, 0, Math.PI / 2);
  k.cylinder(0, 0, 0, w / 2, w / 2, 0.15, lod === 0 ? 8 : 6, glass, { glow: g });
  k.pop();
  if (lod === 0) {
    const st = vary(TRIM, rand, 0.03);
    for (const s of [-1, 1]) k.box(x + s * (w / 2 + 0.14), y, 0, 0.28, h, 0.22, st, { bottom: false });
    k.box(x, y - h / 2 - 0.12, 0.05, w + 0.7, 0.24, 0.34, st);
    k.push(x, y + h / 2, -0.1, 0, Math.PI / 2);
    k.cylinder(0, 0, 0, w / 2 + 0.28, w / 2 + 0.28, 0.15, 8, st);
    k.pop();
  }
}

/** Fenster rund um einen Turm (Radius r) in einer Reihe; `from`/`span` begrenzen den Bogen */
function towerWindows(c: Ctx, x: number, z: number, r: number, y: number, n: number, w: number, h: number, from = 0, span = TAU): void {
  for (let i = 0; i < n; i++) {
    const a = from + (span === TAU ? ((i + 0.5) / n) * TAU : (n === 1 ? 0.5 : i / (n - 1)) * span);
    c.k.push(x + Math.sin(a) * r, 0, z + Math.cos(a) * r, a);
    win(c, 0, y, w, h);
    c.k.pop();
  }
}

/** Zinnen auf einer geraden Mauer (örtlicher Rahmen: x entlang, z nach außen, Mauer z ∈ [−t/2, t/2]); `gap` lässt die Mitte frei */
function crenel(c: Ctx, L: number, yt: number, t: number, gap = 0): void {
  const { k, rand, lod } = c;
  const over = lod === 2 ? 0 : 0.45;
  const zc = t / 2 - 0.35 + over / 2;
  const d = 0.7 + over;
  const runs: [number, number][] = gap > 0 ? [[-L / 2, -gap], [gap, L / 2]] : [[-L / 2, L / 2]];
  for (const [u0, u1] of runs) {
    const len = u1 - u0;
    if (len < 0.5) continue;
    const mid = (u0 + u1) / 2;
    k.box(mid, yt + 0.55, zc, len, 1.1, d, vary(STONE[0], rand, 0.03), { bottom: lod === 2 });
    if (lod === 2) continue;
    if (lod === 0) k.box(mid, yt + 0.4, -t / 2 + 0.2, len, 0.8, 0.4, vary(STONE[1], rand, 0.03));
    const n = Math.max(1, Math.floor(len / 2.4));
    for (let i = 0; i < n; i++) {
      const u = u0 + (i + 0.5) * (len / n);
      k.box(u, yt + 1.75, zc, 1.25, 1.3, d, vary(pick(STONE, rand), rand, 0.035), { bottom: false });
      if (lod === 0) k.box(u, yt - 0.4, t / 2 + over / 2, 0.45, 0.8, over, vary(STONE[2], rand, 0.03));
      c.details++;
    }
  }
}

/** Dicker Mauerring (außen, innen, oben) – Brüstung um Turmköpfe und Galerien */
function ringWall(c: Ctx, x: number, y: number, z: number, rOut: number, rIn: number, h: number, seg: number, color: number): void {
  const { k, rand } = c;
  const col = vary(color, rand, 0.03);
  const P = (a: number, r: number, yy: number) => new Vector3(x + Math.sin(a) * r, yy, z + Math.cos(a) * r);
  for (let s = 0; s < seg; s++) {
    const a0 = (s / seg) * TAU;
    const a1 = ((s + 1) / seg) * TAU;
    const am = (a0 + a1) / 2;
    const out = new Vector3(Math.sin(am), 0, Math.cos(am));
    k.face(P(a0, rOut, y), P(a1, rOut, y), P(a1, rOut, y + h), P(a0, rOut, y + h), col, out);
    k.face(P(a0, rIn, y), P(a1, rIn, y), P(a1, rIn, y + h), P(a0, rIn, y + h), col, out.clone().negate());
    k.face(P(a0, rIn, y + h), P(a1, rIn, y + h), P(a1, rOut, y + h), P(a0, rOut, y + h), col, new Vector3(0, 1, 0));
  }
}

/** Zinnenkranz um einen runden Turmkopf */
function roundCrenel(c: Ctx, x: number, y: number, z: number, r: number, seg: number): void {
  const { k, rand, lod } = c;
  if (lod < 2) k.cylinder(x, y - 1.1, z, r, r + 0.5, 1.1, seg, vary(STONE[2], rand, 0.03), { smooth: true, caps: false });
  ringWall(c, x, y, z, r + 0.5, r - 0.2, 1.1, seg, STONE[0]);
  if (lod === 2) return;
  const n = Math.max(6, Math.floor((TAU * (r + 0.15)) / 2.5));
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU;
    k.push(x + Math.sin(a) * (r + 0.15), y + 1.75, z + Math.cos(a) * (r + 0.15), a);
    k.box(0, 0, 0, 1.15, 1.3, 0.7, vary(pick(STONE, rand), rand, 0.035), { bottom: false });
    k.pop();
    c.details++;
  }
}

/** Kegeldach in Schindelreihen, leicht eingezogen, mit Traufe, Gauben (groß) und goldener Spitze */
function spire(c: Ctx, x: number, y: number, z: number, r: number, h: number, color: number, o: { dormers?: number; finial?: number } = {}): number {
  const { k, rand, lod } = c;
  const seg = lod === 0 ? (r > 5 ? 24 : 16) : lod === 1 ? 12 : 8;
  const rows = lod === 0 ? Math.max(3, Math.round(h / 1.7)) : lod === 1 ? 3 : 1;
  const prof = (t: number) => r * Math.pow(1 - t, 1.18);
  const base = vary(color, rand, 0.04);
  k.cylinder(x, y - 0.4, z, r * 0.9, r, 0.4, seg, base.clone().multiplyScalar(0.7), { smooth: true, capColor: base.clone().multiplyScalar(0.55) });
  for (let i = 0; i < rows; i++) {
    const t0 = i / rows;
    const t1 = (i + 1) / rows;
    const col = base.clone().multiplyScalar(i % 2 ? 0.88 : 1);
    k.cylinder(x, y + h * t0, z, prof(t0), prof(t1), h * (t1 - t0), seg, col, { smooth: true, caps: false });
  }
  if (lod === 0 && (o.dormers ?? 0) > 0) {
    const t = 0.16;
    const rr = prof(t);
    for (let i = 0; i < o.dormers!; i++) {
      const a = ((i + 0.5) / o.dormers!) * TAU;
      k.push(x + Math.sin(a) * (rr - 0.5), y + h * t, z + Math.cos(a) * (rr - 0.5), a);
      const dw = Math.max(1.2, r * 0.22);
      k.box(0, dw * 0.7, 0, dw, dw * 1.4, 1.6, vary(TRIM, rand, 0.03));
      k.prism(-dw * 0.62, dw * 0.62, -0.9, 0.9, 0, dw * 1.4, dw * 2.0, base.clone().multiplyScalar(0.9));
      k.push(0, 0, 0.8);
      win(c, 0, dw * 0.68, dw * 0.55, dw * 0.8);
      k.pop();
      k.pop();
    }
  }
  const fin = o.finial ?? Math.max(0.8, h * 0.12);
  k.cylinder(x, y + h - 0.3, z, fin * 0.05 + 0.04, fin * 0.03 + 0.03, fin + 0.3, lod === 2 ? 4 : 6, PAL.gold);
  const orb = Math.max(0.18, fin * 0.15);
  k.cylinder(x, y + h + fin - orb, z, orb, 0.001, orb * 2, lod === 2 ? 4 : 8, PAL.gold);
  k.blob(x, y + h + fin * 0.62, z, orb * 0.9, orb * 0.9, orb * 0.9, PAL.gold, rand);
  c.details++;
  return y + h + fin + orb;
}

/** Runder Turm: Schaft, Fensterreihen, Kopf mit Zinnen oder Traufe, Dach und Fahne */
function tower(
  c: Ctx,
  x: number,
  z: number,
  y0: number,
  r: number,
  h: number,
  o: { roofH: number; crown?: boolean; rows?: number; perRow?: number; face?: number; flag?: boolean; dormers?: number; roof?: number },
): void {
  const { lod } = c;
  const seg = lod === 0 ? (r > 5 ? 22 : 16) : lod === 1 ? 12 : 8;
  shaft(c, x, y0, z, r, h, seg);
  const rows = o.rows ?? Math.max(1, Math.floor((h - 6) / 6));
  for (let i = 0; i < rows; i++) {
    const yy = y0 + 5 + i * ((h - 7) / Math.max(1, rows));
    if (o.face !== undefined) towerWindows(c, x, z, r, yy, o.perRow ?? 3, 1.0, 2.0, o.face - 0.7, 1.4);
    else towerWindows(c, x, z, r, yy, o.perRow ?? 4, 1.0, 2.0);
  }
  const roof = o.roof ?? c.roof;
  let top: number;
  if (o.crown) {
    roundCrenel(c, x, y0 + h, z, r, seg);
    top = spire(c, x, y0 + h + 0.4, z, r * 0.72, o.roofH, roof, { dormers: o.dormers });
  } else {
    if (lod < 2) c.k.cylinder(x, y0 + h - 1.2, z, r, r + 0.35, 1.2, seg, vary(STONE[2], c.rand, 0.03), { smooth: true, caps: false });
    top = spire(c, x, y0 + h, z, r + 0.85, o.roofH, roof, { dormers: o.dormers });
  }
  if (o.flag) flagPole(c, x, top - 0.6, z, top + 3.2 + r * 0.3, 3 + r * 0.55, pick(PAL.cloth, c.rand));
}

/** Satteldach (First entlang x) über w×d ab Traufhöhe y0, Giebel in Mauerfarbe, Ziegelreihen in der Dachfarbe */
function gable(c: Ctx, w: number, d: number, y0: number, rise: number, color: number, wall: number): void {
  const { k, rand, lod } = c;
  const oh = 0.7;
  k.prism(-w / 2, w / 2, -d / 2, d / 2, 0, y0, y0 + rise, vary(wall, rand, 0.03));
  const base = vary(color, rand, 0.04);
  const rows = lod === 0 ? Math.max(2, Math.round(Math.hypot(d / 2, rise) / 1.2)) : lod === 1 ? 2 : 1;
  const slopeY = rise / (d / 2);
  for (const s of [-1, 1]) {
    const ez = s * (d / 2 + oh);
    const ey = y0 - oh * slopeY;
    for (let i = 0; i < rows; i++) {
      const t0 = i / rows;
      const t1 = (i + 1) / rows;
      const z0 = ez * (1 - t0);
      const z1 = ez * (1 - t1);
      const y0r = ey + (y0 + rise + 0.25 - ey) * t0 + 0.25;
      const y1r = ey + (y0 + rise + 0.25 - ey) * t1 + 0.25;
      const col = base.clone().multiplyScalar(i % 2 ? 0.9 : 1);
      const X = w / 2 + oh;
      k.face(new Vector3(-X, y0r, z0), new Vector3(X, y0r, z0), new Vector3(X, y1r, z1), new Vector3(-X, y1r, z1), col, new Vector3(0, 1, s * 0.6));
      if (i === 0) k.face(new Vector3(-X, y0r - 0.25, z0), new Vector3(X, y0r - 0.25, z0), new Vector3(X, y0r, z0), new Vector3(-X, y0r, z0), col.clone().multiplyScalar(0.7), new Vector3(0, 0, s));
    }
    // Unterseite der Traufe
    k.face(new Vector3(-w / 2 - oh, ey, ez), new Vector3(w / 2 + oh, ey, ez), new Vector3(w / 2 + oh, y0 + 0.02, s * d * 0.49), new Vector3(-w / 2 - oh, y0 + 0.02, s * d * 0.49), base.clone().multiplyScalar(0.55), new Vector3(0, -1, 0));
  }
  if (lod < 2) k.box(0, y0 + rise + 0.32, 0, w + 2 * oh + 0.1, 0.3, 0.42, base.clone().multiplyScalar(0.7), { rotX: Math.PI / 4 });
}

/** Rechteckiger Bau (Palast, Halle, Bürgerhaus): Sockel, Lagen, Gesimse, Fensterreihen, Eckquader, Dach, Gauben */
function hall(
  c: Ctx,
  cx: number,
  cz: number,
  y0: number,
  a: number,
  w: number,
  d: number,
  h: number,
  o: { rise: number; roof: number; walls?: readonly number[]; floor?: number; winW?: number; quoins?: boolean; chimneys?: number; back?: boolean },
): void {
  const { k, rand, lod } = c;
  const walls = o.walls ?? STONE;
  const wallCol = walls[0];
  const floor = o.floor ?? 4.4;
  const winW = o.winW ?? 1.2;
  k.push(cx, y0, cz, a);
  k.box(0, 0.6, 0, w + 0.5, 1.2, d + 0.5, vary(BASE, rand, 0.04), { bottom: false });
  courses(c, 0, 1.2, 0, w, h - 1.2, d, walls, lod === 0 ? 2.2 : 3);
  const floors = Math.max(1, Math.floor((h - 1.2) / floor));
  for (let f = 0; f < floors; f++) {
    const yy = 1.2 + f * floor + floor * 0.5;
    if (f > 0 && lod < 2) k.box(0, 1.2 + f * floor, 0, w + 0.3, 0.3, d + 0.3, vary(TRIM, rand, 0.03));
    const n = Math.max(1, Math.floor(w / (winW * 2.7)));
    for (const side of o.back === false ? [0] : [0, Math.PI]) {
      k.push(0, 0, 0, side);
      k.push(0, 0, d / 2);
      for (let i = 0; i < n; i++) win(c, -w / 2 + ((i + 0.5) * w) / n, yy, winW, floor * 0.48);
      k.pop();
      k.pop();
    }
  }
  if (lod < 2) k.box(0, h - 0.2, 0, w + 0.4, 0.4, d + 0.4, vary(TRIM, rand, 0.03));
  if (lod === 0 && o.quoins !== false)
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        for (let yy = 1.7, i = 0; yy < h - 0.6; yy += 1.1, i++) {
          const big = i % 2 === 0;
          k.box(sx * (w / 2 - (big ? 0.35 : 0.25)), yy, sz * (d / 2 - (big ? 0.25 : 0.35)), big ? 0.9 : 0.6, 0.5, big ? 0.6 : 0.9, vary(TRIM, rand, 0.03), { bottom: false });
        }
  gable(c, w, d, h, o.rise, o.roof, wallCol);
  if (lod === 0) {
    const nd = Math.floor(w / 6);
    for (let i = 0; i < nd; i++) {
      const dx = -w / 2 + ((i + 0.5) * w) / nd;
      const t = 0.42;
      const dz = (d / 2) * (1 - t);
      const dy = h + o.rise * t;
      k.push(dx, dy - 0.4, dz);
      k.box(0, 0.9, 0, 1.6, 1.8, 1.4, vary(wallCol, rand, 0.03));
      k.prism(-1.0, 1.0, -0.8, 0.8, 0, 1.8, 2.7, vary(o.roof, rand, 0.04).multiplyScalar(0.92));
      k.push(0, 0, 0.7);
      win(c, 0, 0.85, 0.7, 1.0);
      k.pop();
      k.pop();
    }
  }
  if (lod < 2)
    for (let i = 0; i < (o.chimneys ?? 0); i++) {
      const dx = (i % 2 ? 1 : -1) * w * 0.3;
      k.box(dx, h + o.rise * 0.7, -d * 0.18, 0.9, o.rise * 0.9 + 1.4, 0.9, vary(BASE, rand, 0.05));
      k.box(dx, h + o.rise * 1.15 + 0.75, -d * 0.18, 1.15, 0.25, 1.15, vary(DARK, rand, 0.05).multiplyScalar(1.6));
      c.details++;
    }
  k.pop();
}

/** Vieleck-Mauer (Seitenmitte 0 bei +z) von y0 bis y0+h; `gapSide` bekommt eine Lücke in den Zinnen */
function polyWall(c: Ctx, n: number, R: number, y0: number, h: number, t: number, o: { gap?: number; buttress?: boolean; skipSide?: number } = {}): void {
  const { k, rand, lod } = c;
  const ap = R * Math.cos(Math.PI / n);
  const L = 2 * R * Math.sin(Math.PI / n);
  for (let s = 0; s < n; s++) {
    if (s === o.skipSide) continue;
    const a = (s / n) * TAU;
    k.push(Math.sin(a) * ap, 0, Math.cos(a) * ap, a);
    // Sockel mit Anlauf, Mauer in Lagen
    if (lod < 2) k.box(0, y0 + 1.2, 0.35, L + t * 0.4, 2.4, t + 0.7, vary(BASE, rand, 0.04), { bottom: false });
    courses(c, 0, y0, 0, L + t * 0.4, h, t, STONE);
    crenel(c, L, y0 + h, t, s === 0 ? (o.gap ?? 0) : 0);
    if (lod < 2) {
      // Schießscharten
      const ns = Math.floor(L / 5);
      for (let i = 0; i < ns; i++) {
        const u = -L / 2 + ((i + 0.5) * L) / ns;
        if (s === 0 && o.gap && Math.abs(u) < o.gap + 1) continue;
        k.box(u, y0 + h * 0.6, t / 2 + 0.02, 0.32, 2.2, 0.1, vary(DARK, rand, 0.05));
        c.details++;
      }
    }
    if (o.buttress && lod < 2) {
      const nb = Math.floor(L / 6.5);
      for (let i = 1; i < nb; i++) {
        const u = -L / 2 + (i * L) / nb;
        if (s === 0 && o.gap && Math.abs(u) < o.gap + 1.5) continue;
        k.box(u, y0 + h * 0.4, t / 2 + 0.7, 1.4, h * 0.8, 1.4, vary(STONE[2], rand, 0.03), { bottom: false });
        k.box(u, y0 + h * 0.8 + 0.4, t / 2 + 0.45, 1.4, 0.8, 0.9, vary(STONE[1], rand, 0.03), { rotX: -0.5 });
        c.details++;
      }
    }
    k.pop();
  }
}

/** Ecke i eines Vielecks (Seitenmitte 0 bei +z) */
function corner(n: number, R: number, i: number): [number, number, number] {
  const a = ((i + 0.5) / n) * TAU;
  return [Math.sin(a) * R, Math.cos(a) * R, a];
}

/** Terrassenboden (Vieleck) bei Höhe y mit Rasen oder Pflaster */
function terrace(c: Ctx, n: number, R: number, y0: number, y1: number, top: number): void {
  const { k, rand } = c;
  k.cylinder(0, y0, 0, R, R, y1 - y0, n, vary(BASE, rand, 0.03), { phase: Math.PI / 2 - Math.PI / n, capColor: vary(top, rand, 0.03) });
}

/** Treppe den Hang hinauf zur Terrasse (entlang +z): oben bei z0 auf Höhe y1, unten auf y0 */
function stair(c: Ctx, z0: number, y0: number, y1: number, width: number, steps: number, tread: number): void {
  const { k, rand, lod } = c;
  const n = lod === 0 ? steps : lod === 1 ? Math.ceil(steps / 3) : 1;
  const run = steps * tread;
  const rise = (y1 - y0) / n;
  const step = run / n;
  for (let i = 0; i < n; i++) {
    const top = y1 - i * rise;
    const z = z0 + i * step + step / 2;
    k.box(0, y0 + (top - y0) / 2, z, width, top - y0, step, vary(pick(STONE, rand), rand, 0.03), { bottom: false, top: vary(TRIM, rand, 0.03) });
    if (lod < 2) for (const s of [-1, 1]) k.box(s * (width / 2 + 0.6), y0 + (top + 1 - y0) / 2, z, 1.2, top + 1 - y0, step, vary(STONE[1], rand, 0.03), { bottom: false });
  }
  c.details++;
}

/** Baum im Schlossgarten: Stamm und runde Krone */
function gardenTree(c: Ctx, x: number, y: number, z: number, s: number): void {
  const { k, rand, lod } = c;
  k.cylinder(x, y, z, 0.35 * s, 0.25 * s, 2.2 * s, lod === 2 ? 4 : 6, vary(PAL.woodDark, rand, 0.06));
  const n = lod === 0 ? 4 : lod === 1 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const a = rand() * TAU;
    const d = i === 0 ? 0 : 0.9 * s;
    k.blob(x + Math.sin(a) * d, y + (3.0 + rand() * 0.8) * s, z + Math.cos(a) * d, 1.7 * s, 1.5 * s, 1.7 * s, vary(i % 2 ? PAL.leafDark : PAL.leaf, rand, 0.08), rand);
  }
  if (lod === 0 && rand() < 0.4) for (let i = 0; i < 5; i++) k.blob(x + (rand() - 0.5) * 2.6 * s, y + (2.6 + rand() * 1.6) * s, z + (rand() - 0.5) * 2.6 * s, 0.22 * s, 0.22 * s, 0.22 * s, vary(pick(PAL.flowers, rand), rand, 0.06), rand);
  c.details++;
}

/** Torhaus in der Außenmauer (Seite 0): Torbogen mit Fallgitter, Wappen, Banner, Zinnen */
function gatehouse(c: Ctx, ap: number): void {
  const { k, rand, lod } = c;
  const w = 13;
  const d = 12;
  const h = 22;
  k.push(0, 0, ap);
  courses(c, 0, 0, 0, w, h, d, STONE);
  for (const side of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const len = side === 0 || side === Math.PI ? w : d;
    const t = side === 0 || side === Math.PI ? d : w;
    k.push(0, 0, 0, side);
    crenel(c, len, h, t);
    k.pop();
  }
  // Torbogen
  k.push(0, 0, d / 2);
  k.box(0, 4.5, 0.02, 5.6, 9, 0.16, vary(DARK, rand, 0.04), { bottom: false });
  k.push(0, 9, -0.06, 0, Math.PI / 2);
  k.cylinder(0, 0, 0, 2.8, 2.8, 0.2, lod === 2 ? 6 : 12, vary(DARK, rand, 0.04));
  k.pop();
  if (lod < 2) {
    k.push(0, 9, -0.12, 0, Math.PI / 2);
    k.cylinder(0, 0, 0, 3.6, 3.6, 0.2, lod === 0 ? 14 : 8, vary(TRIM, rand, 0.03));
    k.pop();
    for (const s of [-1, 1]) k.box(s * 3.2, 4.5, 0.0, 0.8, 9, 0.3, vary(TRIM, rand, 0.03), { bottom: false });
  }
  if (lod === 0) {
    // Fallgitter
    for (let i = -2; i <= 2; i++) k.box(i * 1.05, 5.4, 0.2, 0.14, 7.2, 0.14, PAL.iron);
    for (let j = 0; j < 4; j++) k.box(0, 2.6 + j * 1.8, 0.2, 5.0, 0.14, 0.14, PAL.iron);
    // Wappen über dem Tor
    k.box(0, 15, 0.12, 2.6, 2.8, 0.3, vary(c.banner, rand, 0.04));
    k.cylinder(0, 13.6, 0.12, 1.3, 1.3, 0.3, 8, vary(c.banner, rand, 0.04));
    k.blob(0, 15.2, 0.4, 0.7, 0.7, 0.2, PAL.gold, rand);
    c.details++;
  }
  // lange Banner neben dem Tor
  for (const s of [-1, 1]) {
    k.box(s * 4.6, 14.4, 0.15, 2.0, 0.25, 0.25, PAL.gold);
    k.box(s * 4.6, 10.6, 0.1, 1.8, 7.4, 0.08, vary(c.banner, rand, 0.04));
    if (lod < 2) {
      k.box(s * 4.6, 12.0, 0.16, 0.5, 0.5, 0.04, PAL.gold);
      const tail = vary(c.banner, rand, 0.04);
      const ta = new Vector3(s * 4.6 - 0.9, 6.9, 0.1);
      const tb = new Vector3(s * 4.6 + 0.9, 6.9, 0.1);
      const tip = new Vector3(s * 4.6, 5.9, 0.1);
      k.tri(ta, tb, tip, tail);
      k.tri(tb, ta, tip, tail);
    }
    c.details++;
  }
  k.pop();
  // Vorplatz vor dem Tor bis zum Rand der Grundplatte
  k.box(0, 0.08, (d / 2 + PLINTH - ap) / 2, 7, 0.16, PLINTH - ap - d / 2, vary(COBBLE, rand, 0.04), { bottom: false });
  k.pop();
}

/** Hauptturm: quadratischer Sockel mit Ecktürmchen, runder Schaft mit Galerien und Uhren, Glockenstube, Spitze */
function keep(c: Ctx): number {
  const { k, rand, lod } = c;
  const half = 10;
  // Sockel (über Eck gestellt: Ecken auf den Achsen)
  k.push(0, T2, 0, Math.PI / 4);
  courses(c, 0, 0, 0, half * 2, KEEP_BASE - T2, half * 2, STONE);
  for (let side = 0; side < 4; side++) {
    k.push(0, 0, 0, (side * Math.PI) / 2);
    k.push(0, 0, half);
    for (let row = 0; row < 2; row++) for (let i = 0; i < 3; i++) win(c, -6 + i * 6, 5 + row * 7, 1.5, 3.2);
    k.pop();
    crenel(c, half * 2, KEEP_BASE - T2, half * 2);
    k.pop();
  }
  // Ecktürmchen
  for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
    const x = sx * (half - 0.4);
    const z = sz * (half - 0.4);
    if (lod < 2) k.cylinder(x, KEEP_BASE - T2 - 6, z, 0.4, 2.3, 2.4, lod === 0 ? 12 : 8, vary(STONE[2], rand, 0.03), { smooth: true });
    shaft(c, x, KEEP_BASE - T2 - 3.6, z, 2.3, 7, lod === 0 ? 12 : 8);
    if (lod < 2) towerWindows(c, x, z, 2.3, KEEP_BASE - T2, 3, 0.6, 1.2);
    spire(c, x, KEEP_BASE - T2 + 3.4, z, 2.9, 6.5, c.roofAlt);
  }
  k.pop();

  // runder Schaft
  const r = 8.5;
  const seg = lod === 0 ? 28 : lod === 1 ? 14 : 10;
  shaft(c, 0, KEEP_BASE, 0, r, KEEP_ROUND - KEEP_BASE, seg);
  const clockY = KEEP_BASE + 22;
  for (let y = KEEP_BASE + 4.5; y < KEEP_ROUND - 3; y += 6.5) if (Math.abs(y - (KEEP_BASE + 32)) > 3.5) towerWindows(c, 0, 0, r, y, lod === 2 ? 4 : 8, 1.2, 2.6);
  // Uhren auf vier Seiten
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    k.push(Math.sin(a) * r, clockY, Math.cos(a) * r, a);
    k.push(0, 0, -0.1, 0, Math.PI / 2);
    k.cylinder(0, 0, 0, 2.4, 2.4, 0.35, lod === 2 ? 8 : 20, PAL.gold);
    k.cylinder(0, 0.1, 0, 2.0, 2.0, 0.35, lod === 2 ? 8 : 20, 0xfbf7ea);
    k.pop();
    if (lod < 2) {
      k.box(0, 0.5, 0.4, 0.22, 1.4, 0.08, DARK);
      k.box(0.42, -0.24, 0.42, 0.18, 0.95, 0.08, DARK, { rotZ: 2.1 });
      if (lod === 0)
        for (let m = 0; m < 12; m++) {
          const ma = (m / 12) * TAU;
          k.box(Math.sin(ma) * 1.65, Math.cos(ma) * 1.65, 0.38, 0.16, 0.34, 0.06, DARK, { rotZ: -ma });
        }
    }
    k.pop();
    c.details++;
  }
  // Galerien
  for (const gy of [KEEP_BASE + 32, KEEP_ROUND]) {
    if (lod < 2) {
      k.cylinder(0, gy - 1.6, 0, r, r + 1.1, 1.6, seg, vary(STONE[2], rand, 0.03), { smooth: true, caps: false });
      if (lod === 0) {
        const nc = Math.floor((TAU * r) / 1.6);
        for (let i = 0; i < nc; i++) {
          const a = (i / nc) * TAU;
          k.push(Math.sin(a) * (r + 0.4), gy - 1.9, Math.cos(a) * (r + 0.4), a);
          k.box(0, 0, 0, 0.5, 1.0, 0.9, vary(STONE[1], rand, 0.03));
          k.pop();
        }
      }
    }
    k.cylinder(0, gy - 0.15, 0, r + 1.1, r + 1.1, 0.2, seg, vary(TRIM, rand, 0.03));
    ringWall(c, 0, gy, 0, r + 1.1, r + 0.8, 1.1, seg, TRIM);
    if (lod === 0) {
      const np = Math.floor((TAU * (r + 1)) / 1.4);
      for (let i = 0; i < np; i++) {
        const a = (i / np) * TAU;
        k.box(Math.sin(a) * (r + 0.95), gy + 1.25, Math.cos(a) * (r + 0.95), 0.22, 0.3, 0.22, PAL.gold);
      }
    }
    c.details++;
  }
  // Glockenstube: Pfeiler, Glocke, Gesims
  k.cylinder(0, KEEP_ROUND, 0, r - 0.4, r - 0.4, 0.3, seg, vary(DARK, rand, 0.05).multiplyScalar(1.8));
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * TAU;
    k.push(Math.sin(a) * (r - 0.9), KEEP_ROUND, Math.cos(a) * (r - 0.9), a);
    k.box(0, 3.7, 0, 1.6, 7.4, 1.4, vary(pick(STONE, rand), rand, 0.03), { bottom: false });
    k.pop();
  }
  k.cylinder(0, KEEP_ROUND + 2.2, 0, 2.6, 1.3, 3.2, lod === 2 ? 6 : 14, PAL.gold, { smooth: true });
  k.cylinder(0, KEEP_ROUND + 5.4, 0, 0.3, 0.3, 1.8, 6, PAL.iron);
  c.details++;
  k.cylinder(0, KEEP_ROUND + 7.4, 0, r - 0.4, r + 0.6, 1.6, seg, vary(TRIM, rand, 0.03), { smooth: true });
  // Turmspitze mit Gauben und großer Fahne
  const top = spire(c, 0, BELFRY_TOP, 0, r + 0.9, SPIRE_H, c.roof, { dormers: 4, finial: FINIAL });
  c.flags.add(new Vector3(0, BELFRY_TOP + SPIRE_H + FINIAL * 0.55, 0), WIND_DIR, 11, 5.2, vary(c.banner, rand, 0.03), lod === 0 ? 10 : lod === 1 ? 5 : 2, false);
  c.details++;
  return top;
}

/** Brücke in der Luft zwischen zwei Türmen (Richtung a, von Radius r0 bis r1, auf Höhe y) */
function skyBridge(c: Ctx, a: number, r0: number, r1: number, y: number): void {
  const { k, rand, lod } = c;
  const len = r1 - r0 + 0.8;
  k.push(Math.sin(a) * ((r0 + r1) / 2), y, Math.cos(a) * ((r0 + r1) / 2), a);
  k.box(0, 0, 0, 2.8, 0.9, len, vary(STONE[1], rand, 0.03));
  if (lod < 2) {
    // schräge Streben zu beiden Türmen und Geländer
    for (const s of [-1, 1]) k.box(0, -1.3, s * len * 0.28, 2.2, 0.7, len * 0.52, vary(STONE[2], rand, 0.03), { rotX: s * 0.6 });
    for (const s of [-1, 1]) k.box(s * 1.3, 0.95, 0, 0.25, 1.0, len, vary(TRIM, rand, 0.03));
  }
  k.pop();
  c.details++;
}

/** Schloss-Modell in einer Fernstufe; `details` zählt Fenster, Zinnen, Spitzen, Fahnen, Gauben und anderen Schmuck */
export function buildCastleGeometry(
  seed: number,
  lod: CastleLod,
): { main: BufferGeometry; glow: BufferGeometry; flags: BufferGeometry; height: number; details: number } {
  const rand = mulberry32(hashString(`castle:${seed}`));
  const roofs = ROOF_SETS[Math.abs(seed) % ROOF_SETS.length];
  const c: Ctx = {
    k: new Kit(),
    rand,
    lod,
    details: 0,
    flags: new FlagSet(),
    roof: roofs[0],
    roofAlt: roofs[1],
    banner: [0xd8443c, 0x3f6fc4, 0x9a4fa0][Math.abs(seed >> 2) % 3],
  };
  const { k } = c;

  // Grundplatte des Burghofs mit Rand-Brüstung
  k.cylinder(0, -1.5, 0, PLINTH, PLINTH, 1.5, lod === 0 ? 48 : lod === 1 ? 32 : 20, vary(BASE, rand, 0.03), { capColor: vary(COBBLE, rand, 0.03) });
  if (lod < 2) ringWall(c, 0, 0, 0, PLINTH - 0.2, PLINTH - 0.8, 1.0, lod === 0 ? 48 : 32, STONE[2]);
  // Rasen und Gärten in der Vorburg
  if (lod < 2) k.cylinder(0, 0, 0, R0 - 3.2, R0 - 3.2, 0.06, N0, vary(LAWN, rand, 0.05), { phase: Math.PI / 2 - Math.PI / N0 });

  // ——— Außenmauer mit Türmen und Torhaus ———
  const ap0 = R0 * Math.cos(Math.PI / N0);
  polyWall(c, N0, R0, 0, H0, W0, { gap: 7 });
  gatehouse(c, ap0);
  for (let i = 0; i < N0; i++) {
    const [x, z, a] = corner(N0, R0, i);
    const gate = i === 0 || i === N0 - 1;
    if (gate) tower(c, x, z, 0, 6.5, 30, { roofH: 15, face: a, perRow: 3, rows: 3, flag: true, dormers: 4 });
    else tower(c, x, z, 0, 5, 24, { roofH: 7.5, crown: true, face: a, perRow: 3, rows: 2, flag: i % 2 === 0 });
  }

  // ——— Bürgerhäuser in der Vorburg (Türen zum Hof, bunte Dächer) ———
  const nh = 14;
  for (let i = 0; i < nh; i++) {
    const a = 0.5 + (i / (nh - 1)) * (TAU - 1.0);
    const r = 53;
    const w = 7 + rand() * 2.5;
    const h = 8 + rand() * 3;
    hall(c, Math.sin(a) * r, Math.cos(a) * r, 0, a + Math.PI, w, 6.5, h, {
      rise: 4.5,
      roof: pick(HOUSE_ROOFS, rand),
      walls: [pick(HOUSE_WALLS, rand)],
      floor: 3.4,
      winW: 0.9,
      quoins: false,
      chimneys: 1,
      back: false,
    });
  }
  // Bäume zwischen den Häusern
  for (let i = 0; i < nh - 1; i++) {
    const a = 0.5 + ((i + 0.5) / (nh - 1)) * (TAU - 1.0);
    gardenTree(c, Math.sin(a) * 52, 0, Math.cos(a) * 52, 0.9 + rand() * 0.3);
  }

  // ——— Palastterrasse ———
  terrace(c, N1, R1 - 1.6, 0, T1, LAWN);
  polyWall(c, N1, R1, 0, T1, 3, { gap: 6, buttress: true });
  const ap1 = R1 * Math.cos(Math.PI / N1);
  stair(c, ap1 + 1.5, 0, T1, 10, 24, 0.6);
  for (let i = 0; i < N1; i++) {
    const [x, z, a] = corner(N1, R1, i);
    tower(c, x, z, 0, 4.2, T1 + 12, { roofH: 11, face: a, perRow: 2, rows: 3, flag: i % 3 === 0 });
  }
  // Paläste, Kapelle und Gärten auf der Terrasse
  const palace = { roof: c.roof, rise: 7, chimneys: 2 };
  hall(c, Math.sin(0.96) * 34, Math.cos(0.96) * 34, T1, 0.96, 18, 10, 14, palace);
  hall(c, Math.sin(-0.96) * 34, Math.cos(-0.96) * 34, T1, -0.96, 18, 10, 14, palace);
  hall(c, Math.sin(2.0) * 34, Math.cos(2.0) * 34, T1, 2.0, 15, 9, 11, { roof: c.roofAlt, rise: 6, chimneys: 1 });
  hall(c, Math.sin(-2.0) * 34, Math.cos(-2.0) * 34, T1, -2.0, 15, 9, 11, { roof: c.roofAlt, rise: 6, chimneys: 1 });
  // Kapelle mit Dachreiter
  hall(c, 0, -34, T1, Math.PI, 11, 11, 13, { roof: c.roof, rise: 9, winW: 1.0, floor: 6 });
  spire(c, 0, T1 + 13 + 8.2, -34, 1.6, 7, c.roof);
  if (lod < 2) for (const a of [0.42, -0.42, 1.48, -1.48, 2.55, -2.55]) gardenTree(c, Math.sin(a) * 33, T1, Math.cos(a) * 33, 1.1 + rand() * 0.3);

  // ——— Hochburg ———
  terrace(c, N2, R2 - 1.7, T1, T2, COBBLE);
  polyWall(c, N2, R2, T1, T2 - T1, 3, { gap: 4, buttress: true });
  const ap2 = R2 * Math.cos(Math.PI / N2);
  stair(c, ap2 + 1.5, T1, T2, 7, 20, 0.55);
  for (let i = 0; i < N2; i++) {
    const [x, z] = corner(N2, R2, i);
    if (lod < 2) k.cylinder(x, T2 - 5, z, 0.4, 2.5, 2.6, lod === 0 ? 12 : 8, vary(STONE[2], rand, 0.03), { smooth: true });
    shaft(c, x, T2 - 2.4, z, 2.5, 9, lod === 0 ? 12 : 8);
    if (lod < 2) towerWindows(c, x, z, 2.5, T2 + 2.8, 3, 0.6, 1.3);
    spire(c, x, T2 + 6.6, z, 3.1, 6.5, c.roofAlt);
  }
  // vier schlanke Nebentürme auf den Diagonalen, zwei Brücken zum Hauptturm
  const heights = [52, 60, 46, 56].map((h) => h + Math.floor(rand() * 5));
  for (let j = 0; j < 4; j++) {
    const a = Math.PI / 4 + (j * Math.PI) / 2;
    const x = Math.sin(a) * 17;
    const z = Math.cos(a) * 17;
    tower(c, x, z, T2, 4.4, heights[j], { roofH: 19 + rand() * 4, perRow: 4, rows: Math.floor(heights[j] / 6), flag: true, dormers: 4, roof: j % 2 ? c.roofAlt : c.roof });
    if (j === 0 || j === 3) skyBridge(c, a, 8.5, 12.6, KEEP_BASE + 14);
  }
  keep(c);

  const main = k.geometry();
  const glow = k.glowGeometry() ?? new BufferGeometry();
  return { main, glow, flags: c.flags.geometry(), height: main.boundingBox!.max.y, details: c.details };
}

// ——— Ort in der Welt ———

/** Wo das Schloss steht (Hof = y 0, Tor = +z zum Tal): vom Weltgenerator, der darunter den Burgberg formt */
export type CastleSite = CastlePlace;

export function castleSite(map: WorldMap): CastleSite {
  return { ...castlePlace(map.seed) };
}

/** Liegt der Punkt im Hof oder auf der Burgwiese? Dort wächst kein Wald. */
export function castleCovers(site: CastleSite, x: number, z: number): boolean {
  return Math.hypot(x - site.x, z - site.z) < CASTLE_FLAT + 4;
}

/** Das Schloss in der Szene: Mauern und Dächer, leuchtende Fenster und wehende Fahnen */
export class Castle {
  readonly group = new Group();
  readonly site: CastleSite;
  readonly height: number;
  private readonly materials: Material[] = [];

  constructor(env: EnvLike, quality: QualitySettings, map: WorldMap) {
    this.site = castleSite(map);
    const lod = quality.castleLod;
    const geo = buildCastleGeometry(map.seed, lod);
    this.height = geo.height;
    const main = createToonMaterial(env, { vertexColors: true, snow: true, rim: 0.5 });
    const glow = createGlowMaterial(env);
    const flags = createToonMaterial(env, { vertexColors: true, wind: 'flag', side: DoubleSide, rim: 0.4 });
    this.materials.push(main, glow, flags);
    const add = (g: BufferGeometry, m: Material, name: string) => {
      const mesh = new Mesh(g, m);
      mesh.name = name;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
    };
    add(geo.main, main, 'castle');
    add(geo.glow, glow, 'castle-windows');
    add(geo.flags, flags, 'castle-flags');
    this.group.name = 'castle';
    this.group.position.set(this.site.x, this.site.y, this.site.z);
    this.group.rotation.y = this.site.rot;
    this.group.updateMatrixWorld(true);
  }

  /** Fahnen wehen und Fenster leuchten über die gemeinsamen Uniforms (Zeit, Wind, Nacht); hier nur Sichtbarkeit */
  update(_dt: number, _clock: Clock): void {
    this.group.visible = true;
  }

  dispose(): void {
    for (const m of [...this.group.children] as Mesh[]) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
  }
}
