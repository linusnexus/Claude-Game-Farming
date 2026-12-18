// Gebäude-Modelle aus dem Bausatz (kit.ts). Jedes Gebäude hat neun Optik-Stufen (Stufe 1, 5, 10, 25, 50, 100, 250,
// 500, 1000): Stroh wird zu bunten Schindeln, dazu Läden und Blumenkästen, Schornstein mit Rauch und Türlaterne,
// ein Erdgeschoss aus Stein, ein zweites Stockwerk, Gauben und Banner, ein Turm oder Anbau, Gold und am Ende ein
// leuchtender Kristall. Das Rathaus wächst zur kleinen Burg mit blauen Turmdächern, der Markt bekommt bunte Stände.
// Ursprung jedes Modells: Mitte des Grundrisses auf Bodenhöhe (höchster Geländepunkt darunter), Tür nach +z.
// Alles steht auf einer Grundstücksplatte mit Stützmauer, die bis SKIRT in den Boden reicht (Hanglagen).
import { BufferAttribute, Color, Mesh, Vector3, type BufferGeometry, type Object3D } from 'three';
import { hashString, mulberry32 } from '../../core/rng';
import { TILE } from '../../core/worldgen';
import { BUILDINGS } from '../../data/buildings';
import { CROPS } from '../../data/crops';
import {
  GLOW,
  Kit,
  PAL,
  banner,
  boardWalls,
  chimney,
  coneRoof,
  crystal,
  door,
  eachWall,
  fence,
  gableRoof,
  hipRoof,
  lantern,
  logWalls,
  pick,
  props,
  shedRoof,
  stoneFoundation,
  stoneWalls,
  timberWalls,
  vary,
  windowSet,
  type Lod,
  type PropKind,
  type Rand,
  type RoofOpts,
  type RoofStyle,
} from './kit';

/** Ab diesen Stufen ändert sich die Optik (Optik-Stufe 0 … 8) */
export const TIER_LEVELS = [1, 5, 10, 25, 50, 100, 250, 500, 1000] as const;

export function tierFor(level: number): number {
  let t = 0;
  for (let k = 1; k < TIER_LEVELS.length; k++) if (level >= TIER_LEVELS[k]) t = k;
  return t;
}

export interface BuildingModel {
  /** Hauptkörper mit Farbe je Ecke */
  geometry: BufferGeometry;
  /** Glas, Laternen, Feuer und Kristalle (Attribut aGlow), leuchten nachts */
  windows?: BufferGeometry;
  /** Bewegliche Teile (Windmühlenflügel 'sails', Sägeblatt 'saw') im Modell-Raum */
  animated: Object3D[];
  /** Rauchpunkte (Schornsteine) im Modell-Raum */
  smoke: Vector3[];
  /** Lichtpunkte (Laternen, Kristalle) im Modell-Raum */
  lights: Vector3[];
  /** Platz vor der Tür im Modell-Raum */
  door: Vector3;
  /** Höchster Punkt des Hauptkörpers */
  height: number;
}

/** Tiefe der Stützmauern unter dem Grundstück */
export const SKIRT = 2.15;
/** Höhe der Grundstücksplatte über dem Boden */
export const PLOT = 0.14;
/** Oberkante des Ackerbodens eines Feldes */
export const SOIL_Y = 0.24;
/** Oberkante der Beet-Erde in der Platzmitte über der Platte: dort wurzelt die Dorflinde (der Wald setzt sie hin) */
export const PLAZA_SOIL = 0.24;

const YARD = 0xc6a77a;
const YARD_STONE = 0xb7ae9e;
const SOIL = 0x6b482f;
const BARN_RED = 0xa8432f;

const VARIANTS: Record<string, number> = { house: 6, field: 1, path_dirt: 2, path_stone: 2 };

/** Anzahl der Farbvarianten eines Gebäudetyps */
export function variantCount(type: string): number {
  return VARIANTS[type] ?? 3;
}

interface Ctx {
  k: Kit;
  rand: Rand;
  tier: number;
  lod: Lod;
  variant: number;
  /** Grundriss in Welteinheiten */
  W: number;
  D: number;
  roof: number;
  plaster: number;
  shutter: number;
  cloth: number;
  smoke: Vector3[];
  lights: Vector3[];
  animated: Object3D[];
  door: Vector3 | null;
}

type Builder = (c: Ctx) => void;

/** Modell eines Gebäudetyps in einer Optik-Stufe; `seed` wählt die Farbvariante, `lod` 1 ist die sparsame Fernform */
export function buildBuildingModel(type: string, tier: number, seed: number, lod: Lod = 0): BuildingModel {
  const def = BUILDINGS[type];
  const [sw, sd] = def?.size ?? [2, 2];
  const n = variantCount(type);
  const variant = ((Math.floor(seed) % n) + n) % n;
  const off = hashString(type) % 6;
  const t = Math.max(0, Math.min(8, Math.floor(tier)));
  const c: Ctx = {
    k: new Kit(),
    rand: mulberry32(hashString(`${type}:${t}:${seed}`)),
    // Deko hat keine Stufen
    tier: def && def.maxLevel === 1 ? 0 : t,
    lod,
    variant,
    W: sw * TILE,
    D: sd * TILE,
    roof: PAL.roof[(variant + off) % PAL.roof.length],
    plaster: PAL.plaster[(variant * 5 + off) % PAL.plaster.length],
    shutter: PAL.shutter[(variant * 3 + off) % PAL.shutter.length],
    cloth: PAL.cloth[(variant * 2 + off) % PAL.cloth.length],
    smoke: [],
    lights: [],
    animated: [],
    door: null,
  };
  (BUILDERS[type] ?? fallback)(c);
  const geometry = c.k.geometry();
  return {
    geometry,
    windows: c.k.glowGeometry(),
    animated: c.animated,
    smoke: c.smoke,
    lights: c.lights,
    door: c.door ?? new Vector3(0, 0, c.D / 2 + 0.4),
    height: geometry.boundingBox!.max.y,
  };
}

// ——— Grundstück, Hof und Kleinkram ———

/** Grundstücksplatte mit Stützmauer bis tief in den Boden und Randsteinen */
function plot(c: Ctx, top = YARD, o: { curb?: boolean; w?: number; d?: number } = {}): void {
  const { k, rand, lod } = c;
  const w = (o.w ?? c.W) - 0.16;
  const d = (o.d ?? c.D) - 0.16;
  k.box(0, (PLOT - SKIRT) / 2, 0, w, PLOT + SKIRT, d, vary(PAL.stone[2], rand, 0.04).multiplyScalar(0.8), { top: vary(top, rand, 0.04) });
  if (lod === 1 || o.curb === false) return;
  eachWall(k, w, d, ({ len }) => {
    let u = -len / 2 + 0.02;
    while (u < len / 2 - 0.12) {
      const sw = Math.min(0.3 + rand() * 0.26, len / 2 - u);
      k.box(u + sw / 2, PLOT + 0.02, -0.09, sw - 0.035, 0.1, 0.17, vary(pick(PAL.stone, rand), rand, 0.1), { bottom: false });
      u += sw;
    }
  });
}

/** Pflastersteine in einem Rechteck (nur Nahform) */
function paving(c: Ctx, x0: number, x1: number, z0: number, z1: number, density = 0.6): void {
  const { k, rand } = c;
  for (let z = z0 + 0.2; z < z1 - 0.1; z += 0.34)
    for (let x = x0 + 0.2 + (Math.round((z - z0) / 0.34) % 2) * 0.17; x < x1 - 0.1; x += 0.36) {
      if (rand() > density) continue;
      k.box(x, PLOT + 0.012, z, 0.3, 0.03, 0.28, vary(pick(PAL.stone, rand), rand, 0.12), { bottom: false, rotY: (rand() - 0.5) * 0.2 });
    }
}

/** Kleinkram auf dem Hof: [Art, x, z, Drehung] */
function stuff(c: Ctx, list: [PropKind, number, number, number?][]): void {
  for (const [kind, x, z, rot] of list) props(c.k, kind, x, PLOT, z, rot ?? (c.rand() - 0.5) * 0.8, c.rand, c.lod);
}

/** Blumenbeet aus Laub und bunten Blüten */
function flowerPatch(c: Ctx, x: number, z: number, r: number, n = 6, y = PLOT): void {
  const { k, rand, lod } = c;
  k.blob(x, y + 0.08, z, r, 0.14, r * 0.8, vary(PAL.leaf, rand, 0.12), rand);
  if (lod === 1) return;
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * r * 0.75;
    k.blob(x + Math.cos(a) * d, y + 0.2 + rand() * 0.06, z + Math.sin(a) * d * 0.8, 0.06, 0.055, 0.06, vary(pick(PAL.flowers, rand), rand, 0.08), rand);
  }
}

/** Banner (ab Stufe 100) und Kristall (Stufe 1000): Schmuck der hohen Stufen */
function flourish(c: Ctx, bannerAt: [number, number, number] | null, crystalAt: [number, number, number] | null): void {
  const { k, rand, tier, lod } = c;
  if (bannerAt && tier >= 5) banner(k, bannerAt[0], PLOT, bannerAt[1], c.cloth, rand, { lod, h: 2.3, rotY: bannerAt[2] });
  if (crystalAt && tier >= 8) {
    const [x, y, z] = crystalAt;
    if (y < 0.5) {
      k.cylinder(x, PLOT, z, 0.22, 0.18, 0.42, 6, vary(PAL.stoneLight, rand, 0.05));
      k.cylinder(x, PLOT + 0.42, z, 0.24, 0.24, 0.06, 6, PAL.gold);
      c.lights.push(crystal(k, x, PLOT + 0.62, z, 0.5, rand));
    } else c.lights.push(crystal(k, x, y, z, 0.5, rand));
  }
}

/** Laterne auf einem Pfosten (auf dem Grundstück) */
function lampPost(c: Ctx, x: number, z: number, h = 2.1): void {
  const { k, rand, lod, tier } = c;
  k.push(0, PLOT, 0);
  c.lights.push(lantern(k, x, h, z, rand, { post: true, lod, gold: tier >= 7 }));
  k.pop();
}

/** Sitzbank aus Holz */
function bench(c: Ctx, x: number, z: number, rot: number, y = PLOT): void {
  const { k, rand } = c;
  k.push(x, y, z, rot);
  const wood = vary(PAL.woodLight, rand, 0.08);
  for (const s of [-1, 1]) k.box(s * 0.5, 0.2, 0, 0.12, 0.62, 0.36, vary(PAL.stone[1], rand, 0.06), { bottom: false });
  k.box(0, 0.44, 0, 1.3, 0.07, 0.42, wood);
  k.box(0, 0.72, -0.2, 1.3, 0.24, 0.05, wood, { rotX: -0.18 });
  k.pop();
}

/** Brett-Schild auf einem Pfosten mit Zeichen (Kugeln in Farbe) */
function signPost(c: Ctx, x: number, z: number, rot: number, marks: number[]): void {
  const { k, rand, lod } = c;
  k.push(x, PLOT, z, rot);
  k.box(0, 0.6, 0, 0.09, 1.2, 0.09, vary(PAL.woodDark, rand, 0.06));
  k.box(0, 1.08, 0.06, 0.62, 0.38, 0.05, vary(PAL.woodLight, rand, 0.08));
  if (lod === 0) marks.forEach((m, i) => k.blob(-0.14 + i * 0.14, 1.08, 0.1, 0.07, 0.07, 0.03, vary(m, rand, 0.06), rand));
  k.pop();
}

// ——— Wohnkörper ———

type WallKind = 'timber' | 'stone' | 'log' | 'board';

interface DoorOpts {
  u?: number;
  double?: boolean;
  w?: number;
  h?: number;
  arch?: boolean;
  color?: number;
}

interface CottageOpts {
  bw: number;
  bd: number;
  walls?: WallKind;
  wallColor?: number;
  floors?: number;
  floorH?: number;
  roofColor?: number;
  roofStyle?: RoofStyle;
  rise?: number;
  hip?: boolean;
  flare?: number;
  /** First entlang z (Giebel vorne, z. B. Scheune) */
  ridgeZ?: boolean;
  chimney?: 'stone' | 'brick' | null;
  door?: DoorOpts | null;
  windowSides?: number[];
  windowW?: number;
  arch?: boolean;
  lanterns?: boolean;
  found?: number;
  dormer?: boolean;
  /** Erdgeschoss aus Stein ab dieser Stufe (bei Fachwerk mit zwei Stockwerken) */
  stoneFrom?: number;
  overhang?: number;
}

interface Body {
  eave: number;
  ridge: number;
  bw: number;
  bd: number;
}

/** Fensterplätze einer Wand: gleichmäßig in den freien Abschnitten neben der Tür */
function windowSlots(len: number, span: number, block: [number, number][]): number[] {
  const margin = 0.22;
  const spans: [number, number][] = [];
  let a = -len / 2 + margin;
  for (const [b0, b1] of [...block].sort((p, q) => p[0] - q[0])) {
    if (b0 > a) spans.push([a, b0]);
    a = Math.max(a, b1);
  }
  if (len / 2 - margin > a) spans.push([a, len / 2 - margin]);
  const out: number[] = [];
  for (const [s0, s1] of spans) {
    const n = Math.floor((s1 - s0) / span);
    for (let i = 0; i < n; i++) out.push(s0 + ((i + 0.5) * (s1 - s0)) / n);
  }
  return out;
}

/**
 * Wohnkörper auf Steinsockel: Wände, Fenster mit Läden und Blumenkästen, Tür mit Stufen und Laterne,
 * zweites Stockwerk, Dach, Gaube und Schornstein. Örtlich: Mitte auf Bodenhöhe, Tür nach +z.
 */
function cottage(c: Ctx, o: CottageOpts): Body {
  const { k, rand, tier, lod } = c;
  const fh = o.found ?? (tier >= 3 ? 0.4 : 0.26);
  const kind = o.walls ?? 'timber';
  stoneFoundation(k, o.bw + 0.2, o.bd + 0.2, fh, rand, { depth: 0.16, lod });
  const floors = o.floors ?? (tier >= 4 ? 2 : 1);
  const fH = o.floorH ?? 1.72;
  const shutters = tier >= 1 ? c.shutter : null;
  const ww = o.windowW ?? 0.58;
  const span = ww + 0.16 + (shutters !== null ? 0.38 : 0);
  const dOpts = o.door === undefined ? {} : o.door;
  const du = dOpts ? dOpts.u ?? o.bw * 0.24 : null;
  const dw = dOpts?.double ? 1.25 : dOpts?.w ?? 0.8;
  const lanterns = o.lanterns ?? tier >= 2;
  const lampSides = dOpts?.double || tier >= 6 ? [-1, 1] : [1];
  const roofColor = o.roofColor ?? c.roof;
  let y = fh;
  let bw = o.bw;
  let bd = o.bd;
  for (let f = 0; f < floors; f++) {
    const over = f > 0 && kind === 'timber' ? 0.1 : 0;
    bw = o.bw + over * 2;
    bd = o.bd + over * 2;
    const wk: WallKind = f === 0 && floors > 1 && kind === 'timber' && tier >= (o.stoneFrom ?? 3) ? 'stone' : kind;
    const plan: number[][] = [];
    const openings: Record<number, [number, number][]> = {};
    const doors: Record<number, [number, number][]> = {};
    for (let side = 0; side < 4; side++) {
      const len = side % 2 === 0 ? bw : bd;
      const block: [number, number][] = [];
      if (f === 0 && side === 0 && du !== null) {
        doors[0] = [[du - dw / 2 - 0.1, du + dw / 2 + 0.1]];
        block.push([du - dw / 2 - (lanterns && lampSides.includes(-1) ? 0.45 : 0.15), du + dw / 2 + (lanterns ? 0.45 : 0.15)]);
      }
      plan[side] = (o.windowSides ?? [0, 1, 2, 3]).includes(side) ? windowSlots(len, span, block) : [];
      openings[side] = [...(doors[side] ?? []), ...plan[side].map((u): [number, number] => [u - ww / 2 - 0.1, u + ww / 2 + 0.1])];
    }
    const wo = { lod, openings, doors };
    if (wk === 'timber') timberWalls(k, bw, bd, y, fH, rand, o.wallColor ?? c.plaster, wo);
    else if (wk === 'stone') stoneWalls(k, bw, bd, y, fH, rand, wo);
    else if (wk === 'log') logWalls(k, bw, bd, y, fH, rand, wo);
    else boardWalls(k, bw, bd, y, fH, rand, o.wallColor ?? PAL.wood, wo);
    const zOut = wk === 'log' ? 0.08 : wk === 'stone' ? 0.05 : 0.01;
    const y0 = y;
    const top = f === floors - 1;
    eachWall(k, bw, bd, ({ side }) => {
      for (const u of plan[side])
        windowSet(k, u, y0 + fH * 0.55, rand, {
          w: ww,
          h: 0.72,
          shutters,
          flowerBox: tier >= 1 && (side === 0 || (tier >= 4 && top)),
          lod,
          arch: o.arch,
          z: zOut,
        });
      if (side !== 0 || f !== 0 || du === null) return;
      const p = door(k, du, y0, rand, {
        w: dOpts?.double ? 1.25 : dOpts?.w,
        h: dOpts?.h,
        double: dOpts?.double,
        arch: dOpts?.arch,
        color: dOpts?.color,
        lod,
        canopy: tier >= 2 && !dOpts?.arch ? roofColor : null,
        z: zOut,
      });
      c.door ??= p;
      if (lanterns)
        for (const s of lampSides) c.lights.push(lantern(k, du + s * (dw / 2 + 0.3), y0 + 1.45, 0.2 + zOut, rand, { lod, gold: tier >= 7 }));
    });
    y += fH;
    if (f < floors - 1) k.box(0, y + 0.04, 0, bw + 0.24, 0.12, bd + 0.24, vary(PAL.timber, rand, 0.05));
  }
  const eave = y;
  const style = o.roofStyle ?? (tier === 0 ? 'thatch' : 'shingle');
  const rise = o.rise ?? Math.min(2.0, 0.55 * (o.ridgeZ ? bw : bd) + 0.35);
  const gableColor = kind === 'timber' ? o.wallColor ?? c.plaster : kind === 'stone' ? PAL.stone[0] : kind === 'board' ? o.wallColor ?? PAL.wood : PAL.log;
  const ro: RoofOpts = {
    color: style === 'thatch' ? PAL.thatch : roofColor,
    style,
    lod,
    moss: tier >= 6 ? 0.03 : 0.09,
    gable: gableColor,
    gableTimber: kind === 'timber',
    gold: tier >= 7 ? 1 : 0,
    overhang: o.overhang,
  };
  let ridge: number;
  if (o.hip) ridge = hipRoof(k, bw, bd, eave, rise, rand, { ...ro, flare: o.flare });
  else if (o.ridgeZ) {
    k.push(0, 0, 0, Math.PI / 2);
    ridge = gableRoof(k, bd, bw, eave, rise, rand, ro);
    k.pop();
  } else ridge = gableRoof(k, bw, bd, eave, rise, rand, ro);
  if (o.dormer && !o.hip && !o.ridgeZ) dormer(c, -bw * 0.22, bd, eave, ro.color, gableColor);
  if (o.chimney) {
    const [cx, cz] = o.ridgeZ ? [bw * 0.22, -bd * 0.26] : [bw * 0.27, -bd * 0.2];
    c.smoke.push(chimney(k, cx, cz, eave - 0.1, ridge + 0.42, rand, { lod, brick: o.chimney === 'brick' }));
  }
  return { eave, ridge, bw, bd };
}

/** Gaube auf der vorderen Dachfläche mit kleinem Fenster */
function dormer(c: Ctx, x: number, bd: number, eave: number, roofColor: number, wall: number): void {
  const { k, rand, lod } = c;
  const dw = 0.9;
  const dh = 1.0;
  const zf = bd / 2 + 0.08;
  const depth = 1.15;
  k.box(x, eave + dh / 2, zf - depth / 2, dw, dh, depth, vary(wall, rand, 0.04), { bottom: false });
  k.push(x, 0, zf - depth / 2, Math.PI / 2);
  gableRoof(k, depth + 0.1, dw, eave + dh, 0.42, rand, { color: roofColor, lod, overhang: 0.12, moss: 0.02, gable: wall });
  k.pop();
  k.push(x, 0, zf);
  windowSet(k, 0, eave + dh * 0.58, rand, { w: 0.44, h: 0.48, lod, shutters: null });
  k.pop();
}

/** Runder Turm mit Steinlagen, Fenster und Kegeldach; gibt die Turmspitze zurück */
function tower(c: Ctx, x: number, z: number, r: number, h: number, o: { roof: number; y0?: number; plaster?: boolean }): Vector3 {
  const { k, rand, lod, tier } = c;
  const y0 = o.y0 ?? 0;
  const seg = lod === 1 ? 8 : 12;
  k.cylinder(x, y0, z, r, r * 0.96, h, seg, vary(o.plaster ? c.plaster : PAL.stone[0], rand, 0.04), { smooth: true });
  if (lod === 0) {
    const rows = Math.max(3, Math.round(h / 0.32));
    const n = Math.max(6, Math.round((Math.PI * 2 * r) / 0.42));
    for (let i = 0; i < rows; i++) {
      if (o.plaster && i > 1) break;
      for (let s = 0; s < n; s++) {
        if (rand() < 0.3) continue;
        const a = ((s + (i % 2) * 0.5) / n) * Math.PI * 2;
        const rr = r * (1 - (0.04 * (i + 0.5)) / rows);
        k.push(x + Math.cos(a) * rr, y0 + (i + 0.5) * (h / rows), z + Math.sin(a) * rr, Math.PI / 2 - a);
        k.box(0, 0, 0.01, (Math.PI * 2 * rr) / n - 0.05, (h / rows) * 0.84, 0.07, vary(pick(PAL.stone, rand), rand, 0.1), { bottom: false });
        k.pop();
      }
    }
    k.push(x, 0, z + r * 0.97);
    windowSet(k, 0, y0 + h * 0.66, rand, { w: 0.32, h: 0.5, lod, arch: true, shutters: null, z: 0.02 });
    k.pop();
  }
  k.cylinder(x, y0 + h, z, r + 0.1, r + 0.1, 0.14, seg, vary(PAL.stoneLight, rand, 0.04));
  return coneRoof(k, x, z, y0 + h + 0.12, r + 0.22, r * 2.4, rand, { color: o.roof, lod, gold: tier >= 7 ? 1 : 0, seg });
}

/** Offener Unterstand: Pfosten und Pultdach */
function lean(c: Ctx, x: number, z: number, w: number, d: number, h: number, color: number): void {
  const { k, rand, lod } = c;
  k.push(x, PLOT, z);
  const post = vary(PAL.wood, rand, 0.06);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) k.box(sx * (w / 2 - 0.06), (h + (sz < 0 ? 0.35 : 0)) / 2, sz * (d / 2 - 0.06), 0.1, h + (sz < 0 ? 0.35 : 0), 0.1, post);
  shedRoof(k, w, d, h, 0.38, rand, { color, lod, overhang: 0.18, moss: 0.05 });
  k.pop();
}

// ——— Gebäude ———

function house(c: Ctx): void {
  const { k, tier } = c;
  plot(c);
  const bw = 2.5 + Math.min(tier, 6) * 0.1;
  const bd = 2.1 + Math.min(tier, 5) * 0.08;
  k.push(-0.1, PLOT, -0.3);
  const b = cottage(c, { bw, bd, walls: tier === 0 ? 'log' : 'timber', chimney: tier >= 2 ? 'stone' : null, dormer: tier >= 5 });
  if (tier >= 6) tower(c, -bw / 2 + 0.2, -bd / 2 + 0.15, 0.5, b.eave + 0.9, { roof: c.roof, plaster: true });
  k.pop();
  if (tier >= 1) stuff(c, [['barrel', 1.62, 0.85], ['pot', 1.25, 1.5]]);
  if (tier >= 2) stuff(c, [['firewood', -1.68, -0.35, Math.PI / 2]]);
  if (tier >= 3) {
    flowerPatch(c, -1.05, 1.4, 0.42, 7);
    fence(k, [[-1.88, 1.82], [-1.3, 1.82], [-0.7, 1.82]], PLOT, c.rand, { h: 0.5, lod: c.lod });
  }
  if (tier >= 4) stuff(c, [['bush', 1.55, -1.5], ['bucket', 1.7, 0.3]]);
  flourish(c, [1.78, 1.75, Math.PI], [-1.6, 0, 0.6]);
}

function townhall(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c, tier >= 3 ? YARD_STONE : YARD);
  if (tier >= 3 && lod === 0) paving(c, -2.7, 2.7, 0.9, 2.8, 0.75);
  const bw = tier >= 3 ? 4.2 : 3.8;
  const bd = tier >= 3 ? 2.7 : 2.5;
  const cz = -0.55;
  k.push(0, PLOT, cz);
  const b = cottage(c, {
    bw,
    bd,
    walls: tier >= 3 ? 'stone' : 'timber',
    floors: tier >= 4 ? 2 : 1,
    floorH: 1.9,
    door: { u: 0, double: true, h: 1.7, arch: tier >= 3, color: 0x7b4526 },
    lanterns: true,
    arch: tier >= 3,
    chimney: tier >= 2 ? 'stone' : null,
    dormer: tier >= 5,
    found: 0.45,
  });
  // Glockentürmchen auf dem First
  const s = 0.78;
  const y = b.ridge - 0.25;
  const post = vary(PAL.timber, rand, 0.05);
  k.box(0, y + 0.1, 0, s + 0.12, 0.22, s + 0.12, post);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box((sx * s) / 2, y + 0.6, (sz * s) / 2, 0.1, 0.9, 0.1, post);
  k.cylinder(0, y + 0.42, 0, 0.21, 0.1, 0.34, 8, tier >= 7 ? PAL.gold : 0xb3904c, { smooth: true });
  hipRoof(k, s + 0.12, s + 0.12, y + 1.05, 0.62, rand, { color: tier >= 5 ? PAL.roof[1] : c.roof, lod, overhang: 0.2, gold: tier >= 7 ? 1 : 0 });
  k.pop();
  // Fahnenmast und Blumen am Vorplatz
  if (tier >= 1) banner(k, -2.55, PLOT, 2.45, c.cloth, rand, { lod, h: 3.2 });
  if (tier >= 2) for (const x of [-1.3, 1.3]) stuff(c, [['pot', x, 1.55]]);
  if (tier >= 3) for (const x of [-2.2, 2.2]) flowerPatch(c, x, 1.4, 0.5, 8);
  if (tier >= 4) {
    bench(c, -1.6, 2.55, Math.PI);
    bench(c, 1.6, 2.55, Math.PI);
  }
  // Ecktürme mit blauen Dächern
  if (tier >= 5) for (const sx of [-1, 1]) tower(c, sx * (bw / 2 + 0.18), cz + bd / 2 - 0.15, 0.62, b.eave + 1.0, { roof: PAL.roof[1], y0: PLOT });
  // Bergfried und Wehrmauer
  if (tier >= 6) {
    const kx = -1.3;
    const kz = cz - bd / 2 + 0.2;
    const kh = b.eave + 2.3;
    stoneWalls(k, 1.5, 1.5, PLOT, kh, rand, { cx: kx, cz: kz, lod });
    k.push(kx, 0, kz + 0.75);
    windowSet(k, 0, PLOT + kh * 0.78, rand, { w: 0.4, h: 0.6, lod, arch: true, shutters: null, z: 0.05 });
    k.pop();
    hipRoof(k, 1.5, 1.5, PLOT + kh, 1.35, rand, { color: PAL.roof[1], lod, cx: kx, cz: kz, overhang: 0.3, gold: tier >= 7 ? 1 : 0 });
    for (const sx of [-1, 1]) {
      k.box(sx * 2.15, PLOT + 0.5, 2.65, 1.3, 1.0, 0.4, vary(PAL.stone[0], rand, 0.05));
      for (let i = 0; i < 3; i++) k.box(sx * 2.15 - 0.45 + i * 0.45, PLOT + 1.12, 2.65, 0.26, 0.24, 0.42, vary(PAL.stone[1], rand, 0.06));
    }
  }
  flourish(c, null, [0, b.ridge + PLOT + 1.85, cz]);
  c.door = new Vector3(0, 0, 2.6);
}

function stall(c: Ctx, x: number, z: number, rot: number, color: number, goods: readonly number[]): void {
  const { k, rand, lod } = c;
  k.push(x, PLOT, z, rot);
  const w = 1.5;
  k.box(0, 0.4, 0.12, w, 0.8, 0.52, vary(PAL.woodLight, rand, 0.08));
  k.box(0, 0.42, 0.39, w - 0.08, 0.5, 0.03, vary(color, rand, 0.05));
  for (const sx of [-1, 1]) {
    k.box(sx * (w / 2 - 0.05), 0.9, 0.44, 0.08, 1.8, 0.08, vary(PAL.wood, rand, 0.06));
    k.box(sx * (w / 2 - 0.05), 1.05, -0.4, 0.08, 2.1, 0.08, vary(PAL.wood, rand, 0.06));
  }
  const n = lod === 1 ? 1 : 6;
  for (let i = 0; i < n; i++) {
    const col = n === 1 || i % 2 === 0 ? color : 0xf6efe2;
    k.box(-w / 2 + ((i + 0.5) * w) / n, 1.98, 0.05, w / n + 0.01, 0.04, 1.2, vary(col, rand, 0.04), { rotX: 0.26 });
  }
  if (lod === 0) {
    for (let i = 0; i < 6; i++) k.box(-w / 2 + ((i + 0.5) * w) / 6, 1.76, 0.65, w / 6 - 0.02, 0.15, 0.02, vary(i % 2 ? color : 0xf6efe2, rand, 0.04));
    for (let i = 0; i < 3; i++) {
      const gx = -0.46 + i * 0.46;
      k.cylinder(gx, 0.8, 0.12, 0.16, 0.19, 0.1, 8, vary(PAL.woodLight, rand, 0.1));
      for (let j = 0; j < 4; j++)
        k.blob(gx + (rand() - 0.5) * 0.18, 0.95, 0.12 + (rand() - 0.5) * 0.16, 0.065, 0.06, 0.065, vary(goods[(i + j) % goods.length], rand, 0.1), rand);
    }
  } else k.box(0, 0.88, 0.12, w * 0.8, 0.14, 0.36, vary(goods[0], rand, 0.1));
  k.pop();
}

/** Wimpelkette zwischen zwei Punkten (auf dem Grundstück) */
function bunting(c: Ctx, ax: number, az: number, bx: number, bz: number, y: number): void {
  const { k, rand, lod } = c;
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  k.box((ax + bx) / 2, PLOT + y, (az + bz) / 2, len, 0.025, 0.025, PAL.woodDark, { rotY: Math.atan2(-dz, dx) });
  if (lod === 1) return;
  const n = Math.floor(len / 0.34);
  const ux = dx / len;
  const uz = dz / len;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const py = PLOT + y - 0.12 * Math.sin(Math.PI * t);
    const col = vary(PAL.cloth[i % PAL.cloth.length], rand, 0.04);
    const a = new Vector3(px - ux * 0.11, py, pz - uz * 0.11);
    const b = new Vector3(px + ux * 0.11, py, pz + uz * 0.11);
    const tip = new Vector3(px, py - 0.22, pz);
    k.tri(a, b, tip, col);
    k.tri(b, a, tip, col);
  }
}

/** Kleiner Brunnen mit Becken, Säule und Wasser */
function smallFountain(c: Ctx, x: number, z: number, r: number): void {
  const { k, rand, lod, tier } = c;
  const seg = lod === 1 ? 8 : 14;
  k.cylinder(x, PLOT, z, r, r, 0.42, seg, vary(PAL.stoneLight, rand, 0.05), { smooth: true });
  k.cylinder(x, PLOT + 0.42, z, r + 0.05, r + 0.05, 0.08, seg, vary(PAL.stone[1], rand, 0.05), { smooth: true });
  k.cylinder(x, PLOT + 0.38, z, r - 0.08, r - 0.08, 0.04, seg, 0x5b9fc4, { glow: 0.02, smooth: true });
  k.cylinder(x, PLOT + 0.4, z, 0.12, 0.1, 0.8, 8, vary(PAL.stone[0], rand, 0.05), { smooth: true });
  k.cylinder(x, PLOT + 1.1, z, 0.1, r * 0.45, 0.16, 10, vary(PAL.stoneLight, rand, 0.05), { smooth: true });
  k.blob(x, PLOT + 1.36, z, 0.1, 0.16, 0.1, tier >= 7 ? PAL.gold : 0xa8d8f0, rand);
}

function market(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c, tier >= 3 ? YARD_STONE : YARD);
  if (tier >= 3 && lod === 0) paving(c, -2.8, 2.8, -0.9, 2.8, 0.7);
  const goods = [
    [0xe8354a, 0xf08a2c, 0xffc928],
    [0x6fbf3a, 0xe8c25a, 0xc9a46a],
    [0x9a6ad8, 0xe8354a, 0xffd23c],
    [0xf07f1d, 0x3f8a46, 0xd9c49a],
  ];
  const cols = [c.cloth, PAL.cloth[(c.variant + 2) % 6], PAL.cloth[(c.variant + 4) % 6], PAL.cloth[(c.variant + 1) % 6]];
  const spots: [number, number, number][] = [
    [-1.2, -1.85, 0],
    [1.2, -1.85, 0],
    [-2.05, 0.75, Math.PI / 2],
    [2.05, 0.75, -Math.PI / 2],
  ];
  const n = Math.min(4, 2 + tier);
  for (let i = 0; i < n; i++) stall(c, ...spots[i], cols[i], goods[i]);
  stuff(c, [['crate', -0.25, -2.4], ['barrel', 0.3, -2.45], ['sacks', 2.35, -2.3, 0.4]]);
  if (tier >= 1) stuff(c, [['crate', -2.5, -0.55], ['hay', -2.45, 2.2, 0.3]]);
  if (tier >= 2) for (const sx of [-1, 1]) lampPost(c, sx * 2.62 - 0.16, 2.6);
  if (tier >= 4) smallFountain(c, 0, 0.55, 0.62);
  if (tier >= 5) {
    bunting(c, -2.6, -1.0, 2.6, -1.0, 2.35);
    bunting(c, -2.6, 2.55, 2.6, 2.55, 2.0);
  }
  if (tier >= 6) {
    for (const sx of [-1, 1]) for (const sz of [-2.75, -0.85]) k.box(sx * 2.45, PLOT + 1.3, sz, 0.14, 2.6, 0.14, vary(PAL.woodDark, rand, 0.05));
    hipRoof(k, 5.0, 2.0, PLOT + 2.55, 1.0, rand, { color: c.roof, lod, cz: -1.8, overhang: 0.3, gold: tier >= 7 ? 1 : 0 });
  }
  flourish(c, [2.75, -0.2, Math.PI], [0, PLOT + 1.62, 0.55]);
  c.door = new Vector3(0, 0, 3.2);
}

function field(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  const w = c.W - 0.16;
  const d = c.D - 0.16;
  // Terrasse mit Ackerboden
  k.box(0, (SOIL_Y - SKIRT) / 2, 0, w, SOIL_Y + SKIRT, d, vary(tier >= 3 ? PAL.stone[2] : PAL.woodDark, rand, 0.04).multiplyScalar(0.85), {
    top: vary(SOIL, rand, 0.04),
  });
  if (lod === 0)
    for (let z = -d / 2 + 0.42; z < d / 2 - 0.3; z += 0.33)
      k.box(0, SOIL_Y + 0.02, z, w - 0.5, 0.05, 0.14, vary(SOIL, rand, 0.06).multiplyScalar(1.12), { bottom: false });
  // Einfassung: Bretter, ab Stufe 25 Steine
  const edge = tier >= 3 ? PAL.stone[1] : PAL.wood;
  eachWall(k, w, d, ({ len }) => {
    if (tier >= 3 && lod === 0) {
      let u = -len / 2;
      while (u < len / 2 - 0.1) {
        const sw = Math.min(0.32 + rand() * 0.2, len / 2 - u);
        k.box(u + sw / 2, SOIL_Y + 0.04, -0.08, sw - 0.03, 0.16, 0.16, vary(pick(PAL.stone, rand), rand, 0.1), { bottom: false });
        u += sw;
      }
    } else k.box(0, SOIL_Y + 0.04, -0.06, len, 0.16, 0.1, vary(edge, rand, 0.08));
  });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * (w / 2 - 0.06), SOIL_Y + 0.2, sz * (d / 2 - 0.06), 0.12, 0.52, 0.12, vary(PAL.woodDark, rand, 0.06));
  if (tier >= 1) signPost(c, -w / 2 + 0.12, d / 2 + 0.02, 0.2, [0xe8c25a, 0xf08a2c, 0x6fbf3a]);
  if (tier >= 2) props(k, 'bucket', w / 2 - 0.2, SOIL_Y, d / 2 - 0.12, 0, rand, lod);
  if (tier >= 4) fence(k, [[-w / 2, -d / 2 + 0.02], [-w / 4, -d / 2 + 0.02], [0, -d / 2 + 0.02], [w / 4, -d / 2 + 0.02], [w / 2, -d / 2 + 0.02]], SOIL_Y, rand, { h: 0.5, lod });
  if (tier >= 5) for (const sx of [-1, 1]) flowerPatch(c, sx * (w / 2 - 0.22), -d / 2 + 0.25, 0.2, 4, SOIL_Y);
  if (tier >= 6) {
    // Bewässerungsrinne an der Seite
    k.box(w / 2 - 0.1, SOIL_Y + 0.06, 0, 0.18, 0.12, d - 0.5, vary(PAL.stone[0], rand, 0.05));
    k.box(w / 2 - 0.1, SOIL_Y + 0.11, 0, 0.1, 0.03, d - 0.55, 0x5b9fc4, { glow: 0.02 });
  }
  if (tier >= 7) k.blob(w / 2 - 0.06, SOIL_Y + 0.52, d / 2 - 0.06, 0.09, 0.09, 0.09, PAL.gold, rand);
  if (tier >= 8) c.lights.push(crystal(k, -w / 2 + 0.06, SOIL_Y + 0.7, -d / 2 + 0.06, 0.38, rand));
  c.door = new Vector3(0, 0, c.D / 2 + 0.3);
}

function lumberjack(c: Ctx): void {
  const { k, tier, rand, lod } = c;
  plot(c);
  const bw = 2.3 + Math.min(tier, 6) * 0.08;
  k.push(-0.55, PLOT, -0.55);
  const b = cottage(c, { bw, bd: 1.9, walls: 'log', chimney: tier >= 2 ? 'stone' : null, windowSides: [0, 1, 3] });
  if (tier >= 6) tower(c, bw / 2 + 0.05, -0.5, 0.42, b.eave + 0.5, { roof: c.roof });
  k.pop();
  stuff(c, [['logs', 1.2, 1.2, 0.2]]);
  // Hackklotz mit Axt
  k.cylinder(0.25, PLOT, 1.45, 0.22, 0.24, 0.42, 8, vary(PAL.log, rand, 0.08), { smooth: true, capColor: vary(PAL.logEnd, rand, 0.08) });
  k.box(0.32, PLOT + 0.62, 1.45, 0.05, 0.5, 0.05, vary(PAL.woodLight, rand, 0.05), { rotZ: -0.4 });
  k.box(0.22, PLOT + 0.45, 1.45, 0.18, 0.12, 0.04, PAL.iron, { rotZ: -0.4 });
  if (tier >= 1) stuff(c, [['firewood', 1.55, -0.6, Math.PI / 2]]);
  if (tier >= 2) stuff(c, [['logs', -1.2, 1.35, -0.1]]);
  if (tier >= 3) {
    // Sägebock
    k.push(-0.2, PLOT, 0.9, 0.3);
    for (const s of [-1, 1]) for (const t of [-1, 1]) k.box(s * 0.32, 0.3, t * 0.12, 0.06, 0.62, 0.06, vary(PAL.wood, rand, 0.06), { rotX: t * 0.35 });
    k.log(0, 0.55, 0, 0.12, 1.0, lod === 1 ? 5 : 7, vary(PAL.log, rand, 0.08), PAL.logEnd);
    k.pop();
  }
  if (tier >= 4) lean(c, 1.3, -1.25, 1.2, 1.1, 1.5, c.roof);
  flourish(c, [-1.85, 1.7, 0], [1.75, 0, 0.35]);
}

function quarry(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c, 0xb0a594);
  // Felswand hinten mit Abbaukanten
  const rock = [PAL.stone[0], PAL.stone[2], PAL.stone[4]];
  k.blob(-0.6, PLOT + 0.6, -1.15, 1.3, 1.05, 0.75, vary(rock[0], rand, 0.06), rand);
  k.blob(0.75, PLOT + 0.45, -1.3, 0.95, 0.8, 0.6, vary(rock[1], rand, 0.06), rand);
  k.blob(-1.4, PLOT + 0.35, -0.4, 0.5, 0.55, 0.55, vary(rock[2], rand, 0.06), rand);
  if (lod === 0) for (let i = 0; i < 4; i++) k.box(-1.1 + i * 0.55, PLOT + 0.95 - i * 0.12, -0.55, 0.5, 0.06, 0.3, vary(PAL.stoneLight, rand, 0.05), { rotZ: (rand() - 0.5) * 0.2 });
  // behauene Blöcke
  const blocks = 3 + Math.min(tier, 5);
  for (let i = 0; i < blocks; i++) {
    const x = -1.4 + (i % 4) * 0.62;
    const z = 0.65 + Math.floor(i / 4) * 0.6;
    k.box(x, PLOT + 0.2 + (i >= 8 ? 0.4 : 0), z, 0.5, 0.4, 0.42, vary(PAL.stoneLight, rand, 0.08), { rotY: (rand() - 0.5) * 0.2 });
  }
  // Unterstand (ab Stufe 5 Steinhütte)
  if (tier >= 1) {
    k.push(1.2, PLOT, 0.35);
    cottage(c, { bw: 1.5, bd: 1.3, walls: 'stone', floors: 1, floorH: 1.5, door: { u: 0, w: 0.7 }, windowSides: [1] });
    k.pop();
  } else lean(c, 1.25, 0.4, 1.3, 1.1, 1.4, PAL.thatch);
  // Holzkran
  if (tier >= 2) {
    const wood = vary(PAL.woodDark, rand, 0.05);
    k.box(-0.1, PLOT + 1.25, -0.25, 0.14, 2.5, 0.14, wood);
    k.box(0.45, PLOT + 2.35, -0.25, 1.3, 0.1, 0.1, wood, { rotZ: -0.25 });
    k.box(0.95, PLOT + 1.55, -0.25, 0.02, 1.3, 0.02, 0x3a2e22);
    k.box(0.95, PLOT + 0.85, -0.25, 0.36, 0.3, 0.3, vary(PAL.stoneLight, rand, 0.05));
  }
  if (tier >= 3) stuff(c, [['bucket', -0.3, 1.75], ['crate', 1.75, 1.7]]);
  if (tier >= 4) {
    // Karren mit Steinen
    k.push(-1.35, PLOT, 1.75, 0.2);
    k.box(0, 0.45, 0, 0.9, 0.3, 0.6, vary(PAL.wood, rand, 0.06));
    for (const s of [-1, 1]) {
      k.push(0, 0.28, s * 0.34, 0, Math.PI / 2);
      k.cylinder(0, -0.03, 0, 0.26, 0.26, 0.06, lod === 1 ? 6 : 10, vary(PAL.woodDark, rand, 0.05));
      k.pop();
    }
    for (let i = 0; i < 4; i++) k.blob(-0.25 + i * 0.17, 0.66, (rand() - 0.5) * 0.25, 0.13, 0.1, 0.12, vary(pick(PAL.stone, rand), rand, 0.08), rand);
    k.pop();
  }
  flourish(c, [1.85, 1.6, Math.PI], [-1.7, PLOT + 1.6, -1.2]);
}

function well(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c, YARD_STONE);
  const r = 0.55;
  const ringH = 0.68;
  if (lod === 0) {
    const rows = 3;
    for (let i = 0; i < rows; i++) {
      const n = 11;
      for (let s = 0; s < n; s++) {
        const a = ((s + (i % 2) * 0.5) / n) * Math.PI * 2;
        k.push(Math.cos(a) * r, PLOT + (i + 0.5) * (ringH / rows), Math.sin(a) * r, Math.PI / 2 - a);
        k.box(0, 0, 0, 0.32, (ringH / rows) * 0.88, 0.2, vary(pick(PAL.stone, rand), rand, 0.1), { bottom: false });
        k.pop();
      }
    }
  }
  k.cylinder(0, PLOT, 0, r, r, ringH, 12, vary(PAL.stone[0], rand, 0.05), { smooth: true, caps: false });
  k.cylinder(0, PLOT + ringH, 0, r + 0.08, r + 0.08, 0.08, 12, vary(PAL.stoneLight, rand, 0.05), { smooth: true });
  k.cylinder(0, PLOT + ringH - 0.2, 0, r - 0.08, r - 0.08, 0.04, 12, 0x3d6f8f, { glow: 0.02 });
  // Pfosten, Winde und Dach
  const wood = vary(PAL.woodDark, rand, 0.05);
  for (const s of [-1, 1]) k.box(s * (r + 0.02), PLOT + 0.95, 0, 0.1, 1.9, 0.1, wood);
  k.log(0, PLOT + 1.25, 0, 0.07, 2 * r + 0.1, 8, vary(PAL.log, rand, 0.06), PAL.logEnd);
  k.box(r + 0.12, PLOT + 1.15, 0.1, 0.04, 0.24, 0.04, PAL.iron);
  k.box(0, PLOT + 0.9, 0, 0.012, 0.65, 0.012, 0x4a3a2a);
  k.cylinder(0, PLOT + 0.48, 0, 0.1, 0.12, 0.16, 8, vary(PAL.wood, rand, 0.06), { smooth: true });
  gableRoof(k, 1.4, 0.95, PLOT + 1.9, 0.5, rand, { color: tier === 0 ? PAL.thatch : c.roof, style: tier === 0 ? 'thatch' : 'shingle', lod, overhang: 0.14, gable: PAL.wood, gold: tier >= 7 ? 1 : 0 });
  if (tier >= 1) stuff(c, [['bucket', 0.7, 0.65]]);
  if (tier >= 2) c.lights.push(lantern(k, -0.62, PLOT + 1.55, 0.06, rand, { lod, gold: tier >= 7 }));
  if (tier >= 3) for (const sx of [-1, 1]) flowerPatch(c, sx * 0.72, -0.68, 0.2, 4);
  if (tier >= 5) stuff(c, [['pot', -0.72, 0.68]]);
  if (tier >= 8) c.lights.push(crystal(k, 0, PLOT + 2.75, 0, 0.32, rand));
  c.door = new Vector3(0, 0, 1.1);
}

function warehouse(c: Ctx): void {
  const { k, tier, rand } = c;
  plot(c);
  k.push(0, PLOT, -0.45);
  const bw = 3.1 + Math.min(tier, 4) * 0.05;
  const b = cottage(c, {
    bw,
    bd: 2.5,
    walls: tier >= 3 ? 'timber' : 'board',
    wallColor: tier >= 3 ? undefined : PAL.woodLight,
    floorH: 1.95,
    door: { u: 0, double: true, h: 1.75 },
    ridgeZ: true,
    windowSides: [1, 3],
    lanterns: tier >= 2,
  });
  if (tier >= 4) {
    // Lastenbalken mit Seilzug im Giebel
    k.box(0, b.eave + 0.75, 1.55, 0.14, 0.14, 0.7, vary(PAL.woodDark, rand, 0.05));
    k.box(0, b.eave + 0.35, 1.85, 0.015, 0.8, 0.015, 0x4a3a2a);
    props(k, 'crate', 0, b.eave - 0.25, 1.85, 0.3, rand, c.lod);
  }
  k.pop();
  stuff(c, [['crate', -1.62, 1.35], ['barrel', 1.6, 1.25], ['sacks', -1.45, 0.65, Math.PI / 2]]);
  if (tier >= 1) props(k, 'crate', -1.62, PLOT + 0.48, 1.35, 0.4, rand, c.lod);
  if (tier >= 2) stuff(c, [['barrel', 1.62, 0.6], ['planks', 1.2, 1.7, 0.05]]);
  if (tier >= 5) stuff(c, [['hay', -0.9, 1.75, 0.1]]);
  flourish(c, [-1.85, -1.75, 0], [1.75, 0, -1.65]);
}

/** Windmühlenflügel um die örtliche z-Achse */
function sails(c: Ctx, R: number): Mesh {
  const k = new Kit();
  const { rand, lod, tier } = c;
  const wood = vary(PAL.woodDark, rand, 0.05);
  const cloth = tier >= 5 ? c.cloth : 0xf3ead8;
  k.push(0, 0, 0, 0, Math.PI / 2);
  k.cylinder(0, -0.06, 0, 0.2, 0.15, 0.34, 8, wood, { smooth: true });
  k.pop();
  if (tier >= 7) k.blob(0, 0, 0.3, 0.12, 0.12, 0.12, PAL.gold, rand);
  for (let b = 0; b < 4; b++) {
    k.push(0, 0, 0.14, 0, 0, (b * Math.PI) / 2 + 0.3);
    k.box(0, R / 2 + 0.08, 0, 0.1, R, 0.08, wood);
    const x0 = 0.07;
    const x1 = 0.56;
    k.box((x0 + x1) / 2, R * 0.6, -0.035, x1 - x0, R * 0.74, 0.02, vary(cloth, rand, 0.03));
    if (lod === 0) {
      for (let i = 0; i <= 6; i++) k.box((x0 + x1) / 2, R * 0.23 + (i * R * 0.74) / 6, 0, x1 - x0 + 0.04, 0.035, 0.04, wood);
      k.box(x1, R * 0.6, 0, 0.04, R * 0.76, 0.05, wood);
    }
    k.pop();
  }
  const m = new Mesh(k.geometry());
  m.name = 'sails';
  return m;
}

function windmill(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c);
  const H = 3.4 + Math.min(tier, 6) * 0.22;
  const r0 = 1.22;
  const r1 = 0.86;
  const y0 = PLOT + 0.45;
  const ph = Math.PI / 8;
  // achteckiger Steinsockel
  k.cylinder(0, PLOT - 0.1, 0, 1.45, 1.42, 0.55, 8, vary(PAL.stone[0], rand, 0.05), { phase: ph });
  if (lod === 0)
    for (let f = 0; f < 8; f++) {
      const a = (f / 8) * Math.PI * 2;
      const ap = 1.43 * Math.cos(Math.PI / 8);
      k.push(Math.cos(a) * ap, PLOT, Math.sin(a) * ap, Math.PI / 2 - a);
      for (let r = 0; r < 2; r++)
        for (let s = 0; s < 3; s++) k.box(-0.36 + s * 0.36 + (r % 2) * 0.1, 0.1 + r * 0.2, 0.02, 0.32, 0.17, 0.06, vary(pick(PAL.stone, rand), rand, 0.1), { bottom: false });
      k.pop();
    }
  // Turm: verjüngtes Achteck, geweißt oder Holz
  const body = tier >= 1 ? (tier >= 3 ? c.plaster : 0xf0e8da) : PAL.woodLight;
  k.cylinder(0, y0, 0, r0, r1, H, 8, vary(body, rand, 0.04), { phase: ph });
  const rAt = (t: number) => r0 + (r1 - r0) * t;
  for (const t of tier >= 1 ? [0.02, 0.36, 0.7] : [0.02, 0.5])
    k.cylinder(0, y0 + H * t - 0.06, 0, rAt(t) + 0.05, rAt(t + 0.03) + 0.05, 0.13, 8, vary(PAL.timber, rand, 0.05), { phase: ph });
  if (tier === 0 && lod === 0)
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      k.push(Math.cos(a) * rAt(0.5) * 0.97, y0 + H / 2, Math.sin(a) * rAt(0.5) * 0.97, Math.PI / 2 - a, 0.1);
      k.box(0, 0, 0.01, 0.03, H * 0.96, 0.02, vary(PAL.woodDark, rand, 0.05));
      k.pop();
    }
  // Tür und Fenster in den Achteck-Flächen
  const ap = (t: number) => rAt(t) * Math.cos(Math.PI / 8);
  k.push(0, 0, ap(0) - 0.03);
  c.door = door(k, 0, y0, rand, { lod, h: 1.3, w: 0.72, canopy: tier >= 2 ? c.roof : null, color: c.shutter });
  k.pop();
  const wins: [number, number][] = [[Math.PI / 2, 0.62], [Math.PI / 4, 0.42], [(3 * Math.PI) / 4, 0.42], [0, 0.62], [Math.PI, 0.62]];
  for (const [a, t] of wins.slice(0, tier >= 2 ? 5 : 3)) {
    k.push(Math.cos(a) * ap(t), 0, Math.sin(a) * ap(t), Math.PI / 2 - a);
    windowSet(k, 0, y0 + H * t, rand, { w: 0.4, h: 0.52, lod, shutters: tier >= 1 ? c.shutter : null, flowerBox: tier >= 3 && t < 0.5, z: 0.02 });
    k.pop();
  }
  // Galerie mit Geländer
  if (tier >= 3) {
    const t = 0.38;
    const yg = y0 + H * t;
    const rg = rAt(t) + 0.48;
    k.cylinder(0, yg - 0.06, 0, rg, rg, 0.1, 12, vary(PAL.wood, rand, 0.06));
    const n = lod === 1 ? 8 : 16;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      k.box(Math.cos(a) * (rg - 0.05), yg + 0.3, Math.sin(a) * (rg - 0.05), 0.05, 0.6, 0.05, vary(PAL.woodDark, rand, 0.05));
    }
    k.cylinder(0, yg + 0.58, 0, rg - 0.03, rg - 0.03, 0.05, 16, vary(PAL.woodDark, rand, 0.05), { caps: false });
  }
  // Kappe, Welle und Flügel
  const capY = y0 + H;
  coneRoof(k, 0, 0, capY, r1 + 0.28, 1.25 + Math.min(tier, 6) * 0.05, rand, { color: tier === 0 ? PAL.thatch : c.roof, lod, gold: tier >= 7 ? 1 : 0, seg: 10 });
  const hubY = capY + 0.35;
  k.push(0, hubY, 0, 0, Math.PI / 2);
  k.cylinder(0, 0, 0, 0.11, 0.11, r1 + 0.55, 8, vary(PAL.woodDark, rand, 0.05), { smooth: true });
  k.pop();
  const s = sails(c, 2.2);
  s.position.set(0, hubY, r1 + 0.5);
  c.animated.push(s);
  stuff(c, [['sacks', 1.4, 1.45, -0.4]]);
  if (tier >= 2) stuff(c, [['sacks', -1.45, 1.4, 0.5], ['crate', 1.65, -1.5]]);
  if (tier >= 4) stuff(c, [['barrel', -1.6, -1.45]]);
  flourish(c, [-1.8, 1.85, 0], [1.6, 0, 1.6]);
}

function bakery(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c);
  const bw = 2.5 + Math.min(tier, 5) * 0.06;
  k.push(-0.55, PLOT, -0.35);
  const b = cottage(c, { bw, bd: 2.1, door: { u: -bw * 0.18 }, chimney: tier >= 4 ? 'stone' : null, dormer: tier >= 5 });
  k.pop();
  // Backofen mit Feuer und eigenem Schornstein
  k.push(1.38, PLOT, -0.45);
  k.box(0, 0.32, 0, 1.0, 0.64, 1.3, vary(PAL.stone[0], rand, 0.05));
  if (lod === 0)
    eachWall(k, 1.0, 1.3, ({ len }) => {
      for (let r = 0; r < 2; r++)
        for (let u = -len / 2 + 0.05 + r * 0.1; u < len / 2 - 0.2; u += 0.34)
          k.box(u + 0.15, 0.15 + r * 0.3, 0.01, 0.3, 0.25, 0.05, vary(pick(PAL.stone, rand), rand, 0.1), { bottom: false });
    });
  k.blob(0, 0.82, -0.02, 0.5, 0.45, 0.62, vary(0xb86440, rand, 0.06), rand);
  k.box(0, 0.82, 0.6, 0.34, 0.26, 0.06, 0xffa040, { glow: GLOW.fire });
  k.box(0, 1.0, 0.62, 0.46, 0.08, 0.07, vary(PAL.stoneLight, rand, 0.05));
  c.smoke.push(chimney(k, 0.05, -0.38, 0.9, b.eave + 0.95, rand, { lod, brick: true }));
  if (tier >= 3) shedRoof(k, 1.1, 1.4, 1.45, 0.35, rand, { color: c.roof, lod, overhang: 0.12 });
  k.pop();
  stuff(c, [['sacks', 1.45, 0.9, 0.2], ['firewood', 1.55, -1.7, 0]]);
  if (tier >= 1) signPost(c, -1.75, 1.45, 0.25, [0xc9873e, 0xe0a85a, 0xc9873e]);
  if (tier >= 2) stuff(c, [['barrel', -1.75, -1.55]]);
  if (tier >= 3) {
    // Brottisch
    k.push(0.65, PLOT, 1.45, -0.1);
    k.box(0, 0.38, 0, 0.9, 0.06, 0.5, vary(PAL.woodLight, rand, 0.06));
    for (const sx of [-1, 1]) k.box(sx * 0.38, 0.18, 0, 0.06, 0.36, 0.42, vary(PAL.wood, rand, 0.06));
    if (lod === 0) for (let i = 0; i < 4; i++) k.blob(-0.3 + i * 0.2, 0.48, (rand() - 0.5) * 0.15, 0.09, 0.06, 0.07, vary(0xc9873e, rand, 0.1), rand);
    k.pop();
  }
  flourish(c, [-1.85, -0.3, 0], [1.75, 0, 1.75]);
}

function sawmill(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c);
  // offene Halle: Rückwand aus Brettern, vorne offen
  const w = 3.2;
  const d = 2.0;
  const h = 2.0 + Math.min(tier, 4) * 0.1;
  k.push(0, PLOT, -0.75);
  const post = vary(PAL.wood, rand, 0.06);
  for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) if (sx !== 0 || sz > 0) k.box((sx * (w - 0.12)) / 2, h / 2, (sz * (d - 0.12)) / 2, 0.14, h, 0.14, post);
  k.box(0, h / 2, -d / 2 + 0.05, w, h, 0.1, vary(PAL.woodLight, rand, 0.05));
  if (lod === 0) for (let i = 1; i < 10; i++) k.box(-w / 2 + (i * w) / 10, h / 2, -d / 2 + 0.105, 0.03, h - 0.2, 0.02, vary(PAL.wood, rand, 0.08));
  gableRoof(k, w, d, h, 1.05, rand, { color: tier === 0 ? PAL.thatch : c.roof, style: tier === 0 ? 'thatch' : 'shingle', lod, gable: PAL.woodLight, gold: tier >= 7 ? 1 : 0 });
  // Sägetisch mit Kreissäge und Stamm
  k.box(0, 0.42, 0.1, 2.4, 0.1, 0.5, vary(PAL.woodLight, rand, 0.06));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * 1.1, 0.2, 0.1 + sz * 0.2, 0.08, 0.4, 0.08, post);
  k.log(-0.55, 0.62, 0.1, 0.16, 1.4, lod === 1 ? 5 : 8, vary(PAL.log, rand, 0.06), PAL.logEnd);
  k.pop();
  const sk = new Kit();
  sk.push(0, 0, 0, 0, Math.PI / 2);
  sk.cylinder(0, -0.015, 0, 0.36, 0.36, 0.03, lod === 1 ? 10 : 18, 0xc9ced6);
  sk.cylinder(0, -0.03, 0, 0.07, 0.07, 0.06, 8, PAL.iron);
  sk.pop();
  const saw = new Mesh(sk.geometry());
  saw.name = 'saw';
  saw.position.set(0.45, PLOT + 0.62, -0.65);
  saw.rotation.y = Math.PI / 2;
  c.animated.push(saw);
  stuff(c, [['logs', -1.1, 1.2, 0.1], ['planks', 1.1, 1.25, -0.1]]);
  if (tier >= 1) stuff(c, [['planks', 1.15, 1.75, 0.15]]);
  if (tier >= 2) {
    k.blob(0.2, PLOT + 0.08, 0.6, 0.35, 0.12, 0.3, vary(0xe2c48a, rand, 0.06), rand);
    stuff(c, [['logs', -1.15, 1.75, -0.15]]);
  }
  if (tier >= 4) {
    k.push(0, PLOT, -0.75);
    k.box(0, h + 1.45, 0, 0.6, 0.6, 0.6, vary(PAL.woodLight, rand, 0.06));
    hipRoof(k, 0.6, 0.6, h + 1.75, 0.45, rand, { color: c.roof, lod, overhang: 0.15 });
    k.pop();
  }
  flourish(c, [1.85, 0.4, Math.PI], [-1.75, 0, 0.35]);
}

function chickenCoop(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c, 0xb99a6a);
  // erhöhter Stall auf Stelzen
  const cx = -0.7;
  const cz = -0.65;
  const w = 1.7 + Math.min(tier, 4) * 0.1;
  const d = 1.3;
  k.push(cx, PLOT, cz);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * (w / 2 - 0.08), 0.28, sz * (d / 2 - 0.08), 0.1, 0.56, 0.1, vary(PAL.woodDark, rand, 0.06));
  boardWalls(k, w, d, 0.5, 1.05, rand, tier >= 3 ? BARN_RED : PAL.woodLight, { lod });
  k.box(0, 0.5, 0, w + 0.1, 0.08, d + 0.1, vary(PAL.wood, rand, 0.05));
  gableRoof(k, w, d, 1.55, 0.6, rand, { color: tier === 0 ? PAL.thatch : c.roof, style: tier === 0 ? 'thatch' : 'shingle', lod, overhang: 0.2, gable: tier >= 3 ? BARN_RED : PAL.woodLight, gold: tier >= 7 ? 1 : 0 });
  // Rampe und Schlupfloch
  k.box(0.3, 0.75, d / 2 + 0.01, 0.3, 0.34, 0.02, 0x2a2018);
  k.box(0.3, 0.3, d / 2 + 0.38, 0.28, 0.04, 0.85, vary(PAL.woodLight, rand, 0.06), { rotX: 0.6 });
  if (lod === 0) for (let i = 0; i < 4; i++) k.box(0.3, 0.12 + i * 0.12, d / 2 + 0.68 - i * 0.18, 0.28, 0.025, 0.03, vary(PAL.wood, rand, 0.06));
  // Legekasten an der Seite
  k.box(-w / 2 - 0.2, 0.78, 0, 0.4, 0.4, 0.8, vary(PAL.wood, rand, 0.06));
  k.box(-w / 2 - 0.2, 1.0, 0, 0.5, 0.06, 0.9, vary(c.roof, rand, 0.06), { rotZ: 0.25 });
  if (tier >= 2) c.lights.push(lantern(k, w / 2 + 0.05, 1.35, d / 2 - 0.1, rand, { lod, gold: tier >= 7 }));
  k.pop();
  // Auslauf mit Zaun
  const fx0 = 0.15;
  const fx1 = 1.85;
  const fz0 = -0.2;
  const fz1 = 1.85;
  fence(k, [[fx0, fz1], [fx1, fz1], [fx1, fz0], [fx1, -1.85], [0.6, -1.85]], PLOT, rand, { h: 0.55, lod });
  fence(k, [[fx0, fz1], [fx0, 1.0]], PLOT, rand, { h: 0.55, lod });
  k.box(1.0, PLOT + 0.08, 1.0, 0.7, 0.14, 0.2, vary(PAL.wood, rand, 0.06));
  if (lod === 0) k.box(1.0, PLOT + 0.15, 1.0, 0.6, 0.03, 0.14, vary(PAL.hay, rand, 0.06));
  stuff(c, [['hay', -1.4, 1.3, 0.3]]);
  if (tier >= 1) stuff(c, [['bucket', 1.55, 0.2]]);
  if (tier >= 3) stuff(c, [['sacks', -0.45, 1.55, 0.1]]);
  if (tier >= 5) {
    k.push(1.25, PLOT, -1.2);
    k.box(0, 0.35, 0, 0.8, 0.7, 0.7, vary(PAL.woodLight, rand, 0.05));
    gableRoof(k, 0.8, 0.7, 0.7, 0.35, rand, { color: c.roof, lod, overhang: 0.12 });
    k.pop();
  }
  flourish(c, [-1.85, 1.75, 0], [-1.7, 0, 0.5]);
}

function forester(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c);
  k.push(-0.45, PLOT, -0.6);
  const b = cottage(c, { bw: 2.4 + Math.min(tier, 5) * 0.08, bd: 1.9, walls: tier >= 2 ? 'timber' : 'log', roofColor: PAL.roof[5], chimney: tier >= 2 ? 'stone' : null });
  if (tier >= 6) tower(c, -1.05, -0.45, 0.42, b.eave + 0.6, { roof: PAL.roof[5] });
  k.pop();
  // Baumschule: Setzlinge in Reihen
  const rows = Math.min(3, 1 + Math.floor(tier / 2));
  for (let r = 0; r < rows; r++)
    for (let i = 0; i < 4; i++) {
      const x = -1.5 + i * 0.5;
      const z = 1.0 + r * 0.38;
      const h = 0.35 + 0.1 * ((r + i) % 3);
      k.box(x, PLOT + 0.06, z, 0.24, 0.12, 0.24, vary(SOIL, rand, 0.06));
      k.box(x, PLOT + h / 2, z, 0.035, h, 0.035, vary(PAL.woodDark, rand, 0.05));
      k.blob(x, PLOT + h + 0.06, z, 0.13, 0.16, 0.13, vary(i % 2 ? PAL.leaf : PAL.leafDark, rand, 0.12), rand);
    }
  stuff(c, [['bucket', 1.1, 1.3]]);
  // Spaten
  k.box(1.5, PLOT + 0.5, 1.5, 0.04, 1.0, 0.04, vary(PAL.woodLight, rand, 0.05), { rotZ: 0.2 });
  k.box(1.6, PLOT + 0.08, 1.5, 0.18, 0.22, 0.03, PAL.iron, { rotZ: 0.2 });
  if (tier >= 1) stuff(c, [['pot', 1.55, 0.55], ['bush', 1.55, -1.55]]);
  if (tier >= 3) lean(c, 1.3, -0.25, 1.0, 1.0, 1.4, PAL.roof[5]);
  if (lod === 0 && tier >= 4) stuff(c, [['pot', 1.1, 0.75]]);
  flourish(c, [1.85, 1.85, Math.PI], [0.75, 0, 1.75]);
}

function kitchen(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c);
  k.push(-0.35, PLOT, -0.45);
  cottage(c, { bw: 2.7 + Math.min(tier, 4) * 0.05, bd: 2.2, walls: tier >= 3 ? 'stone' : 'timber', chimney: 'brick', dormer: tier >= 5 });
  k.pop();
  // Kräuterkästen
  for (let i = 0; i < 2; i++) {
    const x = -1.45 + i * 0.7;
    k.box(x, PLOT + 0.16, 1.55, 0.6, 0.32, 0.36, vary(PAL.wood, rand, 0.06));
    k.blob(x, PLOT + 0.36, 1.55, 0.27, 0.12, 0.15, vary(0x6aa84a, rand, 0.12), rand);
  }
  stuff(c, [['barrel', 1.6, 0.95], ['sacks', 1.55, -1.5, Math.PI / 2]]);
  if (tier >= 2) {
    // Kessel über dem Feuer
    k.push(0.8, PLOT, 1.45);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      k.box(Math.cos(a) * 0.25, 0.45, Math.sin(a) * 0.25, 0.04, 0.95, 0.04, vary(PAL.woodDark, rand, 0.05), { rotY: -a, rotZ: 0.28 });
    }
    k.cylinder(0, 0.25, 0, 0.18, 0.22, 0.25, 10, PAL.iron, { smooth: true });
    k.box(0, 0.06, 0, 0.28, 0.08, 0.28, 0xff8a3a, { glow: GLOW.fire });
    if (lod === 0) for (let i = 0; i < 5; i++) k.box(Math.cos(i) * 0.2, 0.04, Math.sin(i) * 0.2, 0.22, 0.06, 0.06, vary(PAL.log, rand, 0.1), { rotY: i * 1.2 });
    k.pop();
  }
  if (tier >= 4) bench(c, -1.05, 0.95, 0);
  flourish(c, [1.85, 1.75, Math.PI], [-1.7, 0, 0.7]);
}

function barn(c: Ctx, sheep: boolean): void {
  const { k, rand, tier, lod } = c;
  plot(c, 0xb99a6a);
  const bw = sheep ? 2.4 : 2.9;
  const bd = sheep ? 2.3 : 2.8;
  const bx = -c.W / 2 + bw / 2 + 0.35;
  const wall = sheep ? PAL.woodLight : BARN_RED;
  k.push(bx, PLOT, -0.15);
  const b = cottage(c, {
    bw,
    bd,
    walls: 'board',
    wallColor: wall,
    floors: 1,
    floorH: sheep ? 1.7 : 2.05,
    door: { u: 0, double: true, h: 1.6 },
    windowSides: [1, 3],
    ridgeZ: true,
    rise: sheep ? 1.2 : 1.5,
    lanterns: tier >= 2,
  });
  // Heuluke im Giebel
  k.box(0, b.eave + 0.45, bd / 2 + 0.02, 0.6, 0.55, 0.04, 0x3a2a1c);
  k.blob(0, b.eave + 0.32, bd / 2 + 0.06, 0.26, 0.14, 0.08, vary(PAL.hay, rand, 0.06), rand);
  if (tier >= 4 && !sheep) {
    k.box(bw / 2 + 0.5, 1.3, -0.3, 0.9, 2.6, 0.9, vary(c.plaster, rand, 0.04));
    coneRoof(k, bw / 2 + 0.5, -0.3, 2.6, 0.62, 0.9, rand, { color: c.roof, lod, seg: 8 });
  }
  k.pop();
  // Weide mit Zaun, Tränke und Heu
  const px0 = bx + bw / 2 + 0.25;
  const px1 = c.W / 2 - 0.2;
  const pz0 = -c.D / 2 + 0.2;
  const pz1 = c.D / 2 - 0.2;
  fence(k, [[px0, pz0], [px1, pz0], [px1, pz1], [px0 + 0.8, pz1]], PLOT, rand, { h: 0.62, lod });
  k.box((px0 + px1) / 2, PLOT + 0.16, pz0 + 0.45, 0.9, 0.3, 0.3, vary(PAL.wood, rand, 0.06));
  k.box((px0 + px1) / 2, PLOT + 0.27, pz0 + 0.45, 0.8, 0.04, 0.2, 0x5b9fc4, { glow: 0.02 });
  stuff(c, [['hay', px1 - 0.55, pz1 - 0.6, 0.4]]);
  if (tier >= 1) stuff(c, [['hay', bx - bw / 2 + 0.1, c.D / 2 - 0.45, 0.1]]);
  if (tier >= 2) stuff(c, [['bucket', px0 + 0.3, pz1 - 0.3]]);
  if (tier >= 3) {
    // Futterraufe
    k.push(px1 - 0.4, PLOT, 0.1, Math.PI / 2);
    k.box(0, 0.45, 0, 1.0, 0.06, 0.4, vary(PAL.woodDark, rand, 0.05));
    if (lod === 0) for (let i = 0; i < 6; i++) k.box(-0.42 + i * 0.17, 0.75, 0, 0.03, 0.55, 0.03, vary(PAL.wood, rand, 0.06), { rotX: 0.3 });
    k.blob(0, 0.62, 0, 0.42, 0.18, 0.15, vary(PAL.hay, rand, 0.06), rand);
    k.pop();
  }
  flourish(c, [bx - bw / 2 - 0.15, c.D / 2 - 0.3, 0], [px1 - 0.2, PLOT + 0.95, pz0 + 0.05]);
}

function fisher(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c);
  k.push(-0.5, PLOT, -0.6);
  cottage(c, { bw: 2.3 + Math.min(tier, 5) * 0.06, bd: 1.9, walls: 'board', wallColor: 0x7d97ab, roofColor: tier >= 1 ? c.roof : undefined, chimney: tier >= 2 ? 'stone' : null, windowSides: [0, 1, 3] });
  k.pop();
  // Steg aus Planken
  k.push(1.3, PLOT, 0.55);
  for (let i = 0; i < 6; i++) k.box(0, 0.1, -0.55 + i * 0.25, 0.9, 0.06, 0.22, vary(PAL.woodLight, rand, 0.1), { rotY: (rand() - 0.5) * 0.04 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * 0.4, 0.15, sz * 0.62, 0.1, 0.5, 0.1, vary(PAL.woodDark, rand, 0.05));
  k.pop();
  // Trockengestell mit Fischen
  k.push(-0.8, PLOT, 1.35);
  const wood = vary(PAL.woodDark, rand, 0.05);
  for (const s of [-1, 1]) k.box(s * 0.65, 0.6, 0, 0.07, 1.2, 0.07, wood);
  k.box(0, 1.15, 0, 1.4, 0.05, 0.05, wood);
  const fish = lod === 1 ? 2 : 6;
  for (let i = 0; i < fish; i++) k.blob(-0.5 + (i * 1.0) / (fish - 1), 0.95, 0, 0.05, 0.16, 0.025, vary(0x8fa3b0, rand, 0.1), rand);
  k.pop();
  stuff(c, [['barrel', 1.6, -1.2], ['crate', 1.5, -0.55]]);
  if (tier >= 1) {
    // Netz über einem Gestell
    k.push(1.45, PLOT, -1.65);
    k.box(0, 0.5, 0, 0.9, 0.9, 0.05, vary(0x6f7d6a, rand, 0.06), { rotX: -0.2 });
    if (lod === 0) for (let i = 0; i < 4; i++) k.blob(-0.3 + i * 0.2, 0.18 + (i % 2) * 0.3, 0.12, 0.05, 0.05, 0.05, 0xf0f0e8, rand);
    k.pop();
  }
  if (tier >= 2) {
    // Ruderboot
    k.push(-1.0, PLOT, 0.55, 0.15);
    k.box(0, 0.18, 0, 1.5, 0.3, 0.6, vary(PAL.wood, rand, 0.06));
    k.box(0, 0.34, 0, 1.45, 0.04, 0.52, vary(PAL.woodDark, rand, 0.06));
    for (const s of [-1, 1]) k.box(s * 0.82, 0.24, 0, 0.3, 0.26, 0.4, vary(PAL.wood, rand, 0.06), { rotY: 0, rotZ: s * 0.5 });
    k.box(0, 0.32, 0, 0.12, 0.06, 0.55, vary(PAL.woodLight, rand, 0.06));
    k.pop();
  }
  if (tier >= 3) c.lights.push(lantern(k, 1.75, PLOT + 1.2, 1.05, rand, { post: false, lod, gold: tier >= 7 }));
  flourish(c, [-1.85, -0.15, 0], [1.3, PLOT + 0.8, 1.6]);
}

function library(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c, YARD_STONE);
  const bw = 2.8 + Math.min(tier, 4) * 0.05;
  const bd = 2.3;
  k.push(0.15, PLOT, -0.45);
  const b = cottage(c, {
    bw,
    bd,
    walls: 'stone',
    arch: true,
    roofColor: tier >= 3 ? PAL.slate : PAL.roof[1],
    roofStyle: tier >= 3 ? 'slate' : tier === 0 ? 'thatch' : 'shingle',
    door: { u: 0, arch: true, h: 1.5, w: 0.9 },
    lanterns: tier >= 1,
    chimney: tier >= 2 ? 'stone' : null,
    dormer: tier >= 5,
  });
  if (tier >= 4) tower(c, -bw / 2 - 0.05, bd / 2 - 0.25, 0.52, b.eave + 1.1, { roof: PAL.roof[1] });
  k.pop();
  if (tier >= 1) {
    // Schild mit aufgeschlagenem Buch
    k.push(1.7, PLOT, 1.35, -0.3);
    k.box(0, 0.55, 0, 0.08, 1.1, 0.08, vary(PAL.woodDark, rand, 0.05));
    for (const s of [-1, 1]) k.box(s * 0.13, 1.08, 0.06, 0.26, 0.32, 0.04, 0xf4ecd8, { rotY: s * 0.25 });
    k.box(0, 1.08, 0.04, 0.04, 0.34, 0.05, 0x8a3a2a);
    k.pop();
  }
  if (tier >= 2) for (const sx of [-1, 1]) flowerPatch(c, sx * 1.55, 1.55, 0.3, 5);
  if (tier >= 3) bench(c, -0.9, 1.6, Math.PI);
  if (tier >= 4 && lod === 0) stuff(c, [['pot', 1.65, -1.6]]);
  flourish(c, [1.85, 0.3, Math.PI], [0.95, 0, 1.6]);
}

function beehive(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c, 0x9fbf6a);
  const n = Math.min(3, 1 + Math.floor((tier + 1) / 2));
  // Bank für die Bienenkörbe
  k.box(0, PLOT + 0.3, -0.25, 1.5, 0.08, 0.5, vary(PAL.woodLight, rand, 0.06));
  for (const sx of [-1, 1]) k.box(sx * 0.65, PLOT + 0.15, -0.25, 0.08, 0.3, 0.44, vary(PAL.wood, rand, 0.06));
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : -0.45 + (i * 0.9) / (n - 1);
    const y = PLOT + 0.34;
    // Strohkorb aus Ringen
    const rings = lod === 1 ? 2 : 5;
    for (let r = 0; r < rings; r++) {
      const t0 = r / rings;
      const t1 = (r + 1) / rings;
      const rad = (t: number) => 0.24 * Math.sqrt(Math.max(0, 1 - t * t)) + 0.03;
      k.cylinder(x, y + t0 * 0.48, -0.25, rad(t0), rad(t1), 0.48 / rings, 10, vary(PAL.thatch, rand, 0.08).multiplyScalar(r % 2 ? 0.92 : 1), { smooth: true });
    }
    k.box(x, y + 0.08, -0.03, 0.08, 0.06, 0.02, 0x2a2018);
  }
  if (tier >= 1) flowerPatch(c, -0.55, 0.55, 0.3, 6);
  if (tier >= 2) flowerPatch(c, 0.55, 0.6, 0.28, 6);
  if (tier >= 3) {
    k.push(0, 0, -0.25);
    shedRoof(k, 1.5, 0.6, PLOT + 1.05, 0.2, rand, { color: c.roof, lod, overhang: 0.12 });
    for (const sx of [-1, 1]) k.box(sx * 0.7, PLOT + 0.6, -0.25, 0.06, 1.2, 0.06, vary(PAL.woodDark, rand, 0.05));
    k.pop();
  }
  if (tier >= 5) stuff(c, [['pot', 0.75, -0.75]]);
  if (tier >= 7) k.blob(0, PLOT + 1.42, -0.25, 0.08, 0.08, 0.08, PAL.gold, rand);
  if (tier >= 8) c.lights.push(crystal(k, -0.72, PLOT + 0.55, 0.72, 0.3, rand));
  c.door = new Vector3(0, 0, 1.1);
}

function weaver(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c);
  k.push(-0.55, PLOT, -0.5);
  cottage(c, { bw: 2.5 + Math.min(tier, 5) * 0.06, bd: 2.0, chimney: tier >= 2 ? 'stone' : null, dormer: tier >= 5 });
  k.pop();
  // Webstuhl unter einem Vordach rechts
  lean(c, 1.4, -0.55, 1.0, 1.4, 1.65, c.roof);
  k.push(1.4, PLOT, -0.5, -Math.PI / 2);
  const wood = vary(PAL.woodDark, rand, 0.05);
  for (const s of [-1, 1]) k.box(s * 0.42, 0.55, 0, 0.07, 1.1, 0.5, wood);
  k.box(0, 1.08, 0, 0.92, 0.06, 0.06, wood);
  k.box(0, 0.4, 0.2, 0.92, 0.06, 0.06, wood);
  const threads = lod === 1 ? 1 : 7;
  for (let i = 0; i < threads; i++) k.box(-0.33 + (i * 0.66) / Math.max(1, threads - 1), 0.74, 0.02, threads === 1 ? 0.7 : 0.06, 0.62, 0.015, vary(PAL.cloth[i % 6], rand, 0.05));
  k.pop();
  // Wäscheleine mit Tüchern
  k.push(-0.25, PLOT, 1.45);
  for (const s of [-1, 1]) k.box(s * 1.3, 0.7, 0, 0.07, 1.4, 0.07, wood);
  k.box(0, 1.35, 0, 2.6, 0.02, 0.02, 0x4a3a2a);
  const cloths = 2 + Math.min(tier, 4);
  for (let i = 0; i < cloths; i++) {
    const x = -1.05 + (i * 2.1) / Math.max(1, cloths - 1);
    k.box(x, 1.08, 0, 0.36, 0.52, 0.02, vary(PAL.cloth[(i + c.variant) % 6], rand, 0.05), { rotY: (rand() - 0.5) * 0.3 });
  }
  k.pop();
  if (tier >= 1) for (let i = 0; i < 3; i++) k.cylinder(1.05 + i * 0.3, PLOT, 0.95, 0.12, 0.12, 0.4, 8, vary(PAL.cloth[(i + 2) % 6], rand, 0.05), { smooth: true });
  if (tier >= 3) stuff(c, [['sacks', 1.55, -1.75 + 0.1, 0]]);
  flourish(c, [-1.85, 0.6, 0], [1.75, 0, 0.6]);
}

function teaHouse(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c, 0xa9b98a);
  const red = 0xb2463a;
  // Veranda auf Pfosten
  const vw = 3.3;
  const vd = 2.9;
  k.push(0, PLOT, -0.2);
  k.box(0, 0.32, 0, vw, 0.12, vd, vary(PAL.woodLight, rand, 0.05));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * (vw / 2 - 0.1), 0.15, sz * (vd / 2 - 0.1), 0.14, 0.3, 0.14, vary(PAL.stone[1], rand, 0.06));
  if (lod === 0) for (let i = 0; i < 9; i++) k.box(-vw / 2 + 0.2 + i * 0.36, 0.385, 0, 0.02, 0.01, vd - 0.05, vary(PAL.wood, rand, 0.06));
  const floors = tier >= 4 ? 2 : 1;
  const body = cottage(c, {
    bw: 2.3,
    bd: 1.9,
    walls: 'board',
    wallColor: 0xf3ead6,
    floors: 1,
    floorH: 1.75,
    found: 0.38,
    hip: true,
    flare: 1,
    rise: 0.95,
    overhang: 0.55,
    roofColor: tier === 0 ? PAL.roof[3] : c.roof,
    roofStyle: tier === 0 ? 'shingle' : tier >= 3 ? 'slate' : 'shingle',
    door: { u: 0, w: 0.95, color: red },
    lanterns: false,
    chimney: tier >= 2 ? 'stone' : null,
  });
  // rote Pfosten an der Veranda
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * 1.45, 0.38 + 0.9, sz * 1.25, 0.12, 1.8, 0.12, vary(red, rand, 0.05));
  if (floors === 2) {
    k.box(0, body.eave + 0.85, 0, 1.4, 0.8, 1.2, vary(0xf3ead6, rand, 0.04));
    hipRoof(k, 1.4, 1.2, body.eave + 1.25, 0.7, rand, { color: c.roof, lod, flare: 1, overhang: 0.4, gold: tier >= 7 ? 1 : 0 });
  }
  // Papierlaternen an der Traufe
  const lamps: [number, number][] = [[-1.3, 1.45], [1.3, 1.45]];
  if (tier >= 2) lamps.push([-1.3, -1.45], [1.3, -1.45]);
  for (const [x, z] of lamps) {
    k.box(x, body.eave - 0.05, z, 0.02, 0.2, 0.02, 0x3a2a1c);
    k.cylinder(x, body.eave - 0.5, z, 0.12, 0.12, 0.3, 8, 0xff8a5a, { glow: GLOW.lantern, smooth: true });
    c.lights.push(k.point(x, body.eave - 0.35, z));
  }
  k.pop();
  // Teesträucher und Trittsteine
  for (const sx of [-1, 1]) {
    k.blob(sx * 1.55, PLOT + 0.25, 1.65, 0.3, 0.26, 0.24, vary(0x4f9a46, rand, 0.1), rand);
  }
  if (lod === 0) for (let i = 0; i < 3; i++) k.box(0, PLOT + 0.02, 1.6 - i * 0.35 + 0.2, 0.42, 0.05, 0.26, vary(PAL.stoneLight, rand, 0.08), { rotY: (rand() - 0.5) * 0.4 });
  if (tier >= 3) stuff(c, [['pot', -1.7, -1.6], ['pot', 1.7, -1.6]]);
  flourish(c, [-1.88, 1.2, 0], [1.6, 0, 1.0]);
}

function brickworks(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c, 0xb38a66);
  const brick = 0xb5563c;
  // Brennofen: runder Ziegelturm mit Kuppel und hohem Schornstein
  const kx = -0.9;
  const kz = -0.6;
  const kh = 1.6 + Math.min(tier, 4) * 0.1;
  k.cylinder(kx, PLOT, kz, 0.95, 0.85, kh, 12, vary(brick, rand, 0.05), { smooth: true });
  if (lod === 0)
    for (let r = 0; r < Math.round(kh / 0.25); r++) k.cylinder(kx, PLOT + r * 0.25 + 0.2, kz, 0.955 - r * 0.012, 0.95 - r * 0.012, 0.03, 12, vary(0x8a3e2c, rand, 0.04), { caps: false, smooth: true });
  k.blob(kx, PLOT + kh, kz, 0.86, 0.55, 0.86, vary(brick, rand, 0.05), rand);
  k.box(kx, PLOT + 0.35, kz + 0.9, 0.5, 0.5, 0.1, 0xff8a3a, { glow: GLOW.fire });
  k.box(kx, PLOT + 0.65, kz + 0.93, 0.66, 0.12, 0.1, vary(PAL.stoneLight, rand, 0.05));
  c.smoke.push(chimney(k, kx + 0.35, kz - 0.3, PLOT + kh, PLOT + kh + 1.6 + Math.min(tier, 6) * 0.15, rand, { lod, brick: true }));
  // Trockenschuppen mit Ziegelstapeln
  lean(c, 1.05, -0.5, 1.6, 1.6, 1.55, c.roof);
  const stacks = 2 + Math.min(tier, 4);
  for (let i = 0; i < stacks; i++) {
    const x = 0.6 + (i % 3) * 0.45;
    const z = -0.9 + Math.floor(i / 3) * 0.6;
    const h = 0.4 + 0.15 * (i % 2);
    k.box(x, PLOT + h / 2, z, 0.36, h, 0.36, vary(brick, rand, 0.08));
    if (lod === 0) for (let r = 1; r < 4; r++) k.box(x, PLOT + (h * r) / 4, z, 0.37, 0.015, 0.37, vary(0xd9c4a8, rand, 0.05));
  }
  // Lehmgrube
  k.blob(-0.9, PLOT + 0.06, 1.3, 0.7, 0.12, 0.45, vary(0x9a6a46, rand, 0.06), rand);
  stuff(c, [['bucket', 0.0, 1.55], ['sacks', 1.4, 1.5, 0.3]]);
  if (tier >= 2) stuff(c, [['firewood', 1.5, 0.75, Math.PI / 2]]);
  if (tier >= 3) c.lights.push(lantern(k, kx + 0.62, PLOT + 1.2, kz + 0.72, rand, { lod, gold: tier >= 7 }));
  flourish(c, [-1.88, 1.7, 0], [0.4, 0, 1.6]);
}

function mine(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c, 0xa89b88);
  // Felshügel mit Stolleneingang
  const rock = [PAL.stone[2], PAL.stone[4], PAL.stone[0]];
  k.blob(0, PLOT + 0.7, -1.0, 1.75, 1.25, 1.0, vary(rock[0], rand, 0.06), rand);
  k.blob(-1.1, PLOT + 0.5, -0.3, 0.75, 0.75, 0.7, vary(rock[1], rand, 0.06), rand);
  k.blob(1.15, PLOT + 0.45, -0.35, 0.7, 0.7, 0.65, vary(rock[2], rand, 0.06), rand);
  if (lod === 0) for (let i = 0; i < 5; i++) k.blob(-1.4 + i * 0.7, PLOT + 1.5 + rand() * 0.3, -1.2 + rand() * 0.3, 0.2, 0.12, 0.2, vary(PAL.moss, rand, 0.12), rand);
  // Stollen: dunkle Öffnung mit Balkenrahmen
  const ez = -0.05;
  k.box(0, PLOT + 0.65, ez, 1.0, 1.3, 0.3, 0x1e1814);
  const wood = vary(PAL.woodDark, rand, 0.05);
  for (const s of [-1, 1]) k.box(s * 0.58, PLOT + 0.7, ez + 0.12, 0.16, 1.4, 0.16, wood);
  k.box(0, PLOT + 1.45, ez + 0.12, 1.4, 0.18, 0.2, wood);
  c.lights.push(lantern(k, 0.75, PLOT + 1.2, ez + 0.32, rand, { lod, gold: tier >= 7 }));
  // Gleise und Lore
  for (const s of [-1, 1]) k.box(s * 0.25, PLOT + 0.04, 0.95, 0.05, 0.05, 2.0, PAL.iron);
  if (lod === 0) for (let i = 0; i < 6; i++) k.box(0, PLOT + 0.015, 0.1 + i * 0.34, 0.7, 0.03, 0.12, vary(PAL.wood, rand, 0.08));
  k.push(0, PLOT, 1.2);
  k.box(0, 0.42, 0, 0.7, 0.42, 0.85, vary(PAL.wood, rand, 0.06));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.push(sx * 0.3, 0.14, sz * 0.28, 0, 0, Math.PI / 2);
    k.cylinder(0, -0.04, 0, 0.12, 0.12, 0.08, lod === 1 ? 6 : 8, PAL.iron);
    k.pop();
  }
  const ore = [0x8a8f9a, 0x6f7a8f, tier >= 3 ? 0xf2c34a : 0x9a8a7a, tier >= 5 ? 0x6fd0ff : 0x7a7a7a];
  for (let i = 0; i < 5; i++) k.blob(-0.2 + (i % 3) * 0.2, 0.7, -0.2 + Math.floor(i / 3) * 0.35, 0.12, 0.1, 0.12, vary(ore[i % 4], rand, 0.06), rand);
  k.pop();
  if (tier >= 1) stuff(c, [['crate', 1.5, 1.25], ['barrel', -1.5, 1.2]]);
  if (tier >= 2) {
    // Schuppen für Werkzeug
    k.push(1.4, PLOT, 0.5);
    boardWalls(k, 0.9, 0.8, 0, 1.2, rand, PAL.woodLight, { lod });
    shedRoof(k, 0.9, 0.8, 1.2, 0.25, rand, { color: c.roof, lod, overhang: 0.12 });
    k.pop();
  }
  if (tier >= 4) {
    // Förderturm über dem Hügel
    k.push(-0.2, PLOT + 1.2, -1.1);
    for (const s of [-1, 1]) k.box(s * 0.4, 0.9, 0, 0.12, 1.8, 0.12, wood, { rotZ: -s * 0.12 });
    k.box(0, 1.75, 0, 0.9, 0.12, 0.14, wood);
    k.push(0, 1.9, 0.1, 0, Math.PI / 2);
    k.cylinder(0, -0.03, 0, 0.32, 0.32, 0.06, lod === 1 ? 8 : 14, vary(PAL.wood, rand, 0.06));
    k.pop();
    k.pop();
  }
  flourish(c, [-1.85, 1.8, 0], [1.4, PLOT + 1.5, -0.9]);
  c.door = new Vector3(0, 0, 2.2);
}

function smithy(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c, YARD_STONE);
  const bw = 2.4 + Math.min(tier, 4) * 0.05;
  k.push(-0.65, PLOT, -0.45);
  const b = cottage(c, { bw, bd: 2.1, walls: 'stone', door: { u: -bw * 0.15 }, windowSides: [0, 2, 3], chimney: null, dormer: tier >= 5 });
  k.pop();
  // Esse unter einem Pultdach rechts, mit Glut und Rauchfang
  k.push(1.3, PLOT, -0.3);
  k.box(0, 0.42, -0.3, 0.95, 0.84, 0.85, vary(PAL.stone[0], rand, 0.05));
  k.box(0, 0.86, -0.25, 0.6, 0.05, 0.5, 0xff7a2a, { glow: GLOW.fire });
  k.box(0, 1.75, -0.4, 0.85, 0.5, 0.65, vary(PAL.stone[1], rand, 0.05));
  c.smoke.push(chimney(k, 0, -0.45, 1.9, b.eave + 1.45, rand, { lod }));
  shedRoof(k, 1.3, 1.5, 1.95, 0.3, rand, { color: c.roof, lod, overhang: 0.12 });
  for (const sx of [-1, 1]) k.box(sx * 0.6, 1.0, 0.68, 0.1, 2.0, 0.1, vary(PAL.woodDark, rand, 0.05));
  // Amboss auf dem Klotz
  k.cylinder(-0.15, 0, 0.55, 0.2, 0.22, 0.4, 8, vary(PAL.log, rand, 0.06), { smooth: true, capColor: vary(PAL.logEnd, rand, 0.06) });
  k.box(-0.15, 0.5, 0.55, 0.42, 0.18, 0.18, PAL.iron);
  k.box(-0.42, 0.53, 0.55, 0.16, 0.1, 0.12, PAL.iron);
  k.pop();
  stuff(c, [['barrel', 1.75, 1.1], ['crate', -1.7, 1.45]]);
  if (tier >= 1) {
    // Hufeisen-Schild
    k.push(-1.75, PLOT, 0.85);
    k.box(0, 0.7, 0, 0.08, 1.4, 0.08, vary(PAL.woodDark, rand, 0.05));
    k.box(0.25, 1.38, 0, 0.5, 0.05, 0.05, PAL.iron);
    k.push(0.4, 1.12, 0, 0, Math.PI / 2);
    k.cylinder(0, -0.02, 0, 0.16, 0.16, 0.04, 10, tier >= 7 ? PAL.gold : PAL.iron, { caps: false });
    k.pop();
    k.pop();
  }
  if (tier >= 2) {
    // Schleifstein
    k.push(0.9, PLOT, 1.45);
    k.box(0, 0.25, 0, 0.5, 0.5, 0.1, vary(PAL.wood, rand, 0.06));
    k.push(0, 0.55, 0, 0, Math.PI / 2);
    k.cylinder(0, -0.06, 0, 0.3, 0.3, 0.12, lod === 1 ? 8 : 14, vary(0xb8ab92, rand, 0.05));
    k.pop();
    k.pop();
  }
  if (tier >= 4) stuff(c, [['logs', -0.4, 1.6, 0.05]]);
  flourish(c, [1.85, 1.8, Math.PI], [0.1, 0, 1.7]);
}

function carpenter(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  plot(c);
  k.push(-0.4, PLOT, -0.55);
  cottage(c, { bw: 2.7 + Math.min(tier, 5) * 0.05, bd: 2.0, door: { u: -0.2, double: true, h: 1.5 }, lanterns: tier >= 2, chimney: tier >= 3 ? 'stone' : null, dormer: tier >= 5 });
  k.pop();
  // Werkbank im Hof
  k.push(0.5, PLOT, 1.15, -0.1);
  k.box(0, 0.72, 0, 1.4, 0.1, 0.55, vary(PAL.woodLight, rand, 0.06));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * 0.62, 0.36, sz * 0.22, 0.08, 0.72, 0.08, vary(PAL.wood, rand, 0.06));
  if (lod === 0) {
    k.box(-0.3, 0.8, 0.05, 0.36, 0.06, 0.12, PAL.iron);
    k.box(0.35, 0.79, -0.1, 0.5, 0.04, 0.2, vary(PAL.woodLight, rand, 0.1));
    k.blob(0, 0.05, 0.1, 0.4, 0.05, 0.3, vary(0xe2c48a, rand, 0.06), rand);
  }
  k.pop();
  // Stuhl als Werkstück
  k.push(-1.45, PLOT, 1.35, 0.6);
  const wood = vary(PAL.wood, rand, 0.06);
  k.box(0, 0.42, 0, 0.42, 0.06, 0.42, wood);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * 0.18, 0.21, sz * 0.18, 0.05, 0.42, 0.05, wood);
  k.box(0, 0.68, -0.19, 0.42, 0.5, 0.05, wood);
  k.pop();
  stuff(c, [['planks', 1.45, -0.6, Math.PI / 2], ['logs', 1.45, -1.55, Math.PI / 2]]);
  if (tier >= 1) stuff(c, [['barrel', -1.75, 0.55]]);
  if (tier >= 3) lean(c, 1.45, -1.0, 0.9, 1.6, 1.5, c.roof);
  flourish(c, [1.85, 1.85, Math.PI], [-0.6, 0, 1.75]);
}

// ——— Deko ———

function pathDirt(c: Ctx): void {
  const { k, rand, lod } = c;
  const n = lod === 1 ? 2 : 5;
  for (let i = 0; i < n; i++) k.blob((rand() - 0.5) * 1.6, 0.0, (rand() - 0.5) * 1.6, 0.07 + rand() * 0.05, 0.035, 0.06, vary(pick(PAL.stone, rand), rand, 0.1), rand);
}

function pathStone(c: Ctx): void {
  const { k, rand, lod } = c;
  const n = lod === 1 ? 3 : 7;
  for (let i = 0; i < n; i++)
    k.box((rand() - 0.5) * 1.5, 0.01, (rand() - 0.5) * 1.5, 0.3 + rand() * 0.12, 0.05, 0.26 + rand() * 0.1, vary(pick(PAL.stone, rand), rand, 0.1), { rotY: rand() * 0.5 });
}

function fenceDeco(c: Ctx): void {
  const { k, rand, lod } = c;
  k.push(0, -0.55, 0);
  fence(k, [[-0.98, 0], [0, 0], [0.98, 0]], 0, rand, { h: 1.2, lod });
  k.pop();
}

function flowerbed(c: Ctx): void {
  const { k, rand, lod } = c;
  k.box(0, -0.15, 0, 1.6, 0.5, 1.6, vary(PAL.wood, rand, 0.06), { top: vary(SOIL, rand, 0.05) });
  const n = lod === 1 ? 3 : 7;
  for (let i = 0; i < n; i++) {
    const x = (rand() - 0.5) * 1.15;
    const z = (rand() - 0.5) * 1.15;
    k.blob(x, 0.18, z, 0.22, 0.12, 0.2, vary(PAL.leaf, rand, 0.12), rand);
    if (lod === 0)
      for (let f = 0; f < 3; f++)
        k.blob(x + (rand() - 0.5) * 0.25, 0.3 + rand() * 0.06, z + (rand() - 0.5) * 0.25, 0.07, 0.06, 0.07, vary(PAL.flowers[(i + f + c.variant) % 7], rand, 0.08), rand);
  }
}

function benchDeco(c: Ctx): void {
  bench(c, 0, 0, 0, -0.25);
  c.k.box(0, -0.3, 0, 1.4, 0.1, 0.5, vary(PAL.stone[1], c.rand, 0.05));
}

function scarecrow(c: Ctx): void {
  const { k, rand, lod } = c;
  const wood = vary(PAL.woodDark, rand, 0.05);
  k.box(0, 0.45, 0, 0.09, 2.0, 0.09, wood);
  k.box(0, 1.2, 0, 1.1, 0.07, 0.07, wood);
  k.box(0, 0.95, 0, 0.5, 0.6, 0.28, vary(c.cloth, rand, 0.06));
  for (const s of [-1, 1]) k.blob(s * 0.58, 1.2, 0, 0.1, 0.12, 0.1, vary(PAL.hay, rand, 0.08), rand);
  k.blob(0, 1.48, 0, 0.18, 0.2, 0.17, vary(0xe8d6a8, rand, 0.05), rand);
  k.cylinder(0, 1.6, 0, 0.32, 0.32, 0.04, lod === 1 ? 8 : 12, vary(PAL.hay, rand, 0.05));
  k.cylinder(0, 1.62, 0, 0.16, 0.12, 0.22, 8, vary(PAL.hay, rand, 0.05));
  if (lod === 0) for (const s of [-1, 1]) k.blob(s * 0.07, 1.5, 0.15, 0.025, 0.03, 0.02, 0x2a2018, rand);
}

function lanternPost(c: Ctx): void {
  const { k, rand, lod } = c;
  k.box(0, -0.2, 0, 0.36, 0.5, 0.36, vary(PAL.stone[0], rand, 0.05));
  c.lights.push(lantern(k, 0, 2.2, 0, rand, { post: true, lod }));
}

function birdhouse(c: Ctx): void {
  const { k, rand, lod } = c;
  k.box(0, 0.45, 0, 0.09, 1.9, 0.09, vary(PAL.woodDark, rand, 0.05));
  k.box(0, 1.55, 0, 0.36, 0.38, 0.32, vary(c.plaster, rand, 0.05));
  for (const s of [-1, 1]) k.box(s * 0.12, 1.83, 0, 0.3, 0.04, 0.44, vary(c.roof, rand, 0.05), { rotZ: -s * 0.6 });
  k.box(0, 1.6, 0.165, 0.1, 0.1, 0.01, 0x2a2018);
  if (lod === 0) k.box(0, 1.47, 0.22, 0.03, 0.03, 0.12, vary(PAL.woodDark, rand, 0.05));
}

function pond(c: Ctx): void {
  const { k, rand, lod } = c;
  k.box(0, (0.06 - SKIRT) / 2, 0, c.W - 0.2, 0.06 + SKIRT, c.D - 0.2, vary(PAL.stone[2], rand, 0.04).multiplyScalar(0.8), { top: vary(0x8a9a6a, rand, 0.05) });
  k.cylinder(0, 0.06, 0, 1.45, 1.45, 0.05, 16, 0x3f86ad, { glow: 0.02, smooth: true });
  const n = lod === 1 ? 10 : 18;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    k.blob(Math.cos(a) * 1.55, 0.1, Math.sin(a) * 1.55, 0.24, 0.13 + rand() * 0.06, 0.2, vary(pick(PAL.stone, rand), rand, 0.1), rand);
  }
  for (let i = 0; i < (lod === 1 ? 2 : 5); i++) {
    const a = rand() * Math.PI * 2;
    const r = 0.3 + rand() * 0.8;
    k.cylinder(Math.cos(a) * r, 0.11, Math.sin(a) * r, 0.17, 0.17, 0.02, 8, vary(0x4f9a46, rand, 0.1));
    if (i % 2 === 0) k.blob(Math.cos(a) * r, 0.16, Math.sin(a) * r, 0.05, 0.05, 0.05, 0xffa8d8, rand);
  }
  if (lod === 0) for (let i = 0; i < 6; i++) k.box(-1.2 + i * 0.08, 0.45, -1.15 + (i % 2) * 0.12, 0.025, 0.8, 0.025, vary(0x7a9a46, rand, 0.1), { rotZ: (rand() - 0.5) * 0.3 });
  c.door = new Vector3(0, 0, 2.2);
}

function roseArch(c: Ctx): void {
  const { k, rand, lod } = c;
  const wood = vary(PAL.woodLight, rand, 0.06);
  for (const s of [-1, 1]) k.box(s * 0.62, 0.55, 0, 0.1, 2.0, 0.1, wood);
  const n = lod === 1 ? 4 : 8;
  for (let i = 0; i < n; i++) {
    const a = Math.PI - (i + 0.5) * (Math.PI / n);
    const x = Math.cos(a) * 0.62;
    const y = 1.55 + Math.sin(a) * 0.5;
    k.box(x, y, 0, 0.25, 0.08, 0.1, wood, { rotZ: a - Math.PI / 2 });
    k.blob(x, y, 0, 0.16, 0.14, 0.16, vary(PAL.leafDark, rand, 0.12), rand);
    if (lod === 0) k.blob(x + (rand() - 0.5) * 0.1, y + 0.08, 0.1, 0.06, 0.06, 0.06, vary(i % 2 ? 0xe8354a : 0xff8fc4, rand, 0.06), rand);
  }
  for (const s of [-1, 1])
    for (let i = 0; i < (lod === 1 ? 1 : 3); i++) {
      k.blob(s * 0.62, 0.3 + i * 0.4, 0, 0.14, 0.18, 0.14, vary(PAL.leaf, rand, 0.12), rand);
      if (lod === 0) k.blob(s * 0.62, 0.4 + i * 0.4, 0.12, 0.055, 0.055, 0.055, 0xe8354a, rand);
    }
}

function fountainDeco(c: Ctx): void {
  const { k, rand, lod } = c;
  k.box(0, (0.1 - SKIRT) / 2, 0, c.W - 0.2, 0.1 + SKIRT, c.D - 0.2, vary(PAL.stone[2], rand, 0.04).multiplyScalar(0.8), { top: vary(YARD_STONE, rand, 0.04) });
  if (lod === 0) {
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      k.box(Math.cos(a) * 1.75, 0.12, Math.sin(a) * 1.75, 0.3, 0.04, 0.3, vary(pick(PAL.stone, rand), rand, 0.1), { rotY: -a });
    }
  }
  const seg = lod === 1 ? 8 : 16;
  k.cylinder(0, 0.1, 0, 1.45, 1.45, 0.5, seg, vary(PAL.stoneLight, rand, 0.05), { phase: Math.PI / seg });
  k.cylinder(0, 0.6, 0, 1.52, 1.52, 0.1, seg, vary(PAL.stone[1], rand, 0.05), { phase: Math.PI / seg });
  k.cylinder(0, 0.5, 0, 1.3, 1.3, 0.04, seg, 0x5b9fc4, { glow: 0.02, phase: Math.PI / seg });
  k.cylinder(0, 0.5, 0, 0.2, 0.16, 1.2, 8, vary(PAL.stone[0], rand, 0.05), { smooth: true });
  k.cylinder(0, 1.65, 0, 0.12, 0.6, 0.22, 12, vary(PAL.stoneLight, rand, 0.05), { smooth: true });
  k.cylinder(0, 1.85, 0, 0.55, 0.55, 0.03, 12, 0x5b9fc4, { glow: 0.02 });
  k.cylinder(0, 1.85, 0, 0.08, 0.06, 0.4, 8, vary(PAL.stone[0], rand, 0.05), { smooth: true });
  k.blob(0, 2.32, 0, 0.11, 0.18, 0.11, 0xa8d8f0, rand);
  if (lod === 0)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      k.box(Math.cos(a) * 0.62, 1.25, Math.sin(a) * 0.62, 0.04, 0.7, 0.04, 0xbfe6f6, { rotZ: Math.cos(a) * 0.25, rotX: -Math.sin(a) * 0.25 });
    }
  c.door = new Vector3(0, 0, 2.2);
}

function statue(c: Ctx): void {
  const { k, rand, lod } = c;
  const stone = vary(0xd8d2c4, rand, 0.04);
  k.box(0, -0.15, 0, 0.95, 0.9, 0.95, vary(PAL.stone[1], rand, 0.05));
  k.box(0, 0.33, 0, 1.05, 0.08, 1.05, vary(PAL.stoneLight, rand, 0.05));
  k.box(0, 0.05, 0.48, 0.42, 0.2, 0.02, PAL.gold);
  // Figur: Gründerin mit Laterne
  k.cylinder(0, 0.37, 0, 0.3, 0.17, 1.0, lod === 1 ? 6 : 10, stone, { smooth: true });
  k.blob(0, 1.5, 0, 0.17, 0.19, 0.17, stone, rand);
  k.blob(0, 1.6, -0.04, 0.19, 0.14, 0.18, stone, rand);
  k.box(0.22, 1.2, 0.12, 0.09, 0.55, 0.09, stone, { rotX: -0.9, rotZ: -0.3 });
  k.box(-0.2, 1.0, 0.05, 0.09, 0.5, 0.09, stone, { rotZ: 0.15 });
  k.box(0.3, 1.42, 0.38, 0.16, 0.2, 0.16, stone);
  if (lod === 0) k.cylinder(0.3, 1.52, 0.38, 0.12, 0.02, 0.1, 4, stone, { phase: Math.PI / 4 });
}

// ——— Dorfplatz ———

/** Richtung (dx, dz) → Drehung, die örtlich +x dorthin dreht */
const yawX = (dx: number, dz: number): number => Math.atan2(-dz, dx);
/** Richtung (dx, dz) → Drehung, die örtlich +z dorthin dreht */
const yawZ = (dx: number, dz: number): number => Math.atan2(dx, dz);

/** Pflaster in Kreisringen um die Linde, ein Mosaikring ab Stufe 4 und ein Band aus hellen Randplatten */
function plazaPaving(c: Ctx, half: number): void {
  const { k, rand, tier } = c;
  const inner = half - 0.32;
  const mosaic = tier >= 4;
  let ring = 0;
  for (let r = 1.5; r < inner * Math.SQRT2 + 0.1; r += 0.23, ring++) {
    const n = Math.max(12, Math.floor((Math.PI * 2 * r) / 0.25));
    const len = (Math.PI * 2 * r) / n - 0.035;
    const off = rand() * Math.PI * 2;
    const accent = ring % 4 === 3;
    for (let s = 0; s < n; s++) {
      const a = off + (s / n) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.abs(x) > inner || Math.abs(z) > inner) continue;
      let col = vary(pick(PAL.stone, rand), rand, 0.12);
      if (accent) col = vary(PAL.stoneDark, rand, 0.1);
      if (mosaic && ring === 2) col = vary(s % 2 ? PAL.stoneLight : tier >= 7 ? PAL.gold : PAL.cloth[(s >> 1) % 4], rand, 0.06).lerp(new Color(PAL.stone[1]), tier >= 7 ? 0.1 : 0.35);
      const h = 0.026 + rand() * 0.016;
      k.box(x, PLOT + h / 2, z, len, h, 0.19, col, { bottom: false, rotY: Math.PI / 2 - a + (rand() - 0.5) * 0.08 });
    }
  }
  // helle Randplatten rund um den Platz
  const band = half - 0.15;
  eachWall(c.k, band * 2, band * 2, ({ len }) => {
    let u = -len / 2;
    while (u < len / 2 - 0.05) {
      const w = Math.min(0.42 + rand() * 0.16, len / 2 - u);
      k.box(u + w / 2, PLOT + 0.02, 0, w - 0.035, 0.04, 0.26, vary(PAL.stoneLight, rand, 0.07).multiplyScalar(0.94), { bottom: false });
      u += w;
    }
  });
  // Randsteine um die Bank
  for (let s = 0; s < 22; s++) {
    const a = (s / 22) * Math.PI * 2;
    k.box(Math.cos(a) * 1.4, PLOT + 0.025, Math.sin(a) * 1.4, 0.36, 0.05, 0.12, vary(PAL.stoneLight, rand, 0.06), { bottom: false, rotY: Math.PI / 2 - a });
  }
}

/** Steinbeet in der Platzmitte: Erde für die Linde, Blumen und Gras am Rand */
function plazaBed(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  const soilTop = PLOT + PLAZA_SOIL;
  k.cylinder(0, PLOT, 0, 0.72, 0.72, PLAZA_SOIL, lod === 1 ? 8 : 16, vary(0x5a4130, rand, 0.06), { phase: 0.1 });
  if (lod === 1) {
    k.cylinder(0, PLOT, 0, 0.84, 0.84, 0.32, 8, vary(PAL.stone[1], rand, 0.05), { caps: false });
    return;
  }
  // Mauerring aus behauenen Steinen in zwei Lagen mit Deckplatten
  for (let row = 0; row < 2; row++) {
    const n = 12;
    for (let s = 0; s < n; s++) {
      const a = ((s + row * 0.5) / n) * Math.PI * 2;
      k.box(Math.cos(a) * 0.78, PLOT + 0.075 + row * 0.15, Math.sin(a) * 0.78, 0.4, 0.14, 0.13, vary(pick(PAL.stone, rand), rand, 0.1), { rotY: Math.PI / 2 - a });
    }
  }
  for (let s = 0; s < 10; s++) {
    const a = (s / 10) * Math.PI * 2 + 0.2;
    k.box(Math.cos(a) * 0.78, PLOT + 0.325, Math.sin(a) * 0.78, 0.5, 0.05, 0.19, vary(PAL.stoneLight, rand, 0.05), { bottom: false, rotY: Math.PI / 2 - a });
  }
  // Moos, Gras und Blumen am Beetrand (die Mitte bleibt frei für den Stamm)
  const blooms = tier === 0 ? [0xfff4f0, 0xffd23c] : PAL.flowers;
  const n = 8 + Math.min(tier, 6) * 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand() * 0.4;
    const d = 0.5 + rand() * 0.13;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    k.blob(x, soilTop + 0.04, z, 0.11, 0.07, 0.11, vary(i % 3 ? PAL.leaf : PAL.leafDark, rand, 0.1), rand);
    if (i % 2 === 0) k.blob(x, soilTop + 0.12, z, 0.045, 0.04, 0.045, vary(pick(blooms, rand), rand, 0.06), rand);
  }
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2;
    const d = 0.45 + rand() * 0.15;
    k.blob(Math.cos(a) * d, soilTop + 0.01, Math.sin(a) * d, 0.1, 0.025, 0.08, vary(PAL.moss, rand, 0.12), rand);
  }
}

/** Achteckige Rundbank um die Linde: Sitz nach außen, Lehne zum Baum */
function plazaBench(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  const seatY = PLOT + 0.45;
  const t8 = Math.tan(Math.PI / 8);
  const wood = PAL.woodLight;
  const frame = vary(tier >= 4 ? c.shutter : PAL.woodDark, rand, 0.05);
  if (lod === 1) {
    k.cylinder(0, seatY - 0.035, 0, 1.3, 1.3, 0.07, 8, vary(wood, rand, 0.06), { phase: Math.PI / 8 });
    k.cylinder(0, PLOT, 0, 1.1, 1.1, 0.41, 8, vary(PAL.woodDark, rand, 0.06), { phase: Math.PI / 8, caps: false });
    k.cylinder(0, seatY, 0, 0.92, 0.9, 0.45, 8, vary(wood, rand, 0.06), { phase: Math.PI / 8, caps: false });
    return;
  }
  for (let s = 0; s < 8; s++) {
    const a = ((s + 0.5) / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const rot = Math.PI / 2 - a;
    // Sitzbretter
    for (const ap of [0.99, 1.1, 1.21]) k.box(ca * ap, seatY, sa * ap, 2 * ap * t8 - 0.02, 0.06, 0.1, vary(wood, rand, 0.07), { rotY: rot });
    // Zarge unter dem Sitz und Lehne aus zwei Brettern
    k.box(ca * 1.235, seatY - 0.09, sa * 1.235, 2 * 1.235 * t8 - 0.05, 0.1, 0.04, frame, { rotY: rot });
    for (const y of [0.66, 0.84]) k.box(ca * 0.9, PLOT + y, sa * 0.9, 2 * 0.9 * t8 - 0.04, 0.11, 0.05, vary(wood, rand, 0.07), { rotY: rot });
    // Ecke: Beine, Lehnenpfosten
    const b = (s / 8) * Math.PI * 2;
    const cb = Math.cos(b) / Math.cos(Math.PI / 8);
    const sb = Math.sin(b) / Math.cos(Math.PI / 8);
    for (const ap of [1.0, 1.2]) k.box(cb * ap, PLOT + 0.21, sb * ap, 0.08, 0.42, 0.08, frame, { rotY: Math.PI / 2 - b });
    k.box(cb * 0.9, PLOT + 0.47, sb * 0.9, 0.08, 0.94, 0.08, frame, { rotY: Math.PI / 2 - b });
    if (tier >= 7) k.blob(cb * 0.9, PLOT + 0.97, sb * 0.9, 0.06, 0.06, 0.06, PAL.gold, rand);
    else k.box(cb * 0.9, PLOT + 0.955, sb * 0.9, 0.11, 0.03, 0.11, frame, { rotY: Math.PI / 2 - b });
  }
}

/** Anschlagbrett mit Zetteln und Schindeldach (vorn = örtlich +z) */
function noticeBoard(c: Ctx, x: number, z: number, rot: number): void {
  const { k, rand, lod, tier } = c;
  k.push(x, PLOT, z, rot);
  const post = vary(PAL.woodDark, rand, 0.06);
  for (const s of [-1, 1]) {
    k.box(s * 0.56, 0.98, 0, 0.1, 1.96, 0.1, post);
    k.box(s * 0.56, 0.07, 0, 0.2, 0.14, 0.2, vary(PAL.stone[1], rand, 0.06));
  }
  k.box(0, 1.2, 0, 1.02, 0.78, 0.06, vary(PAL.woodLight, rand, 0.08));
  for (const y of [0.79, 1.61]) k.box(0, y, 0.01, 1.12, 0.06, 0.1, post);
  gableRoof(k, 1.24, 0.34, 1.92, 0.2, rand, { color: tier === 0 ? PAL.thatch : c.roof, style: tier === 0 ? 'thatch' : 'shingle', lod, overhang: 0.08, gable: PAL.woodDark });
  if (lod === 0) {
    const papers: [number, number, number, number][] = [
      [-0.3, 1.36, 0.24, 0.3],
      [0.04, 1.3, 0.2, 0.26],
      [0.32, 1.38, 0.22, 0.2],
      [-0.26, 0.99, 0.26, 0.22],
      [0.12, 1.0, 0.18, 0.24],
      [0.38, 1.05, 0.14, 0.18],
    ];
    papers.forEach(([px, py, w, h], i) => {
      const tilt = (rand() - 0.5) * 0.12;
      k.box(px, py, 0.036, w, h, 0.008, vary(i % 3 === 2 ? 0xf3dfb4 : 0xf8f1e2, rand, 0.03), { rotZ: tilt });
      k.box(px, py + h / 2 - 0.04, 0.045, 0.03, 0.03, 0.012, vary(pick(PAL.cloth, rand), rand, 0.04));
      // Zeilen und Zeichen auf dem Zettel
      for (let l = 0; l < 3; l++) k.box(px - w * 0.08, py + h * 0.18 - l * 0.055, 0.042, w * (0.55 + 0.2 * rand()), 0.012, 0.004, 0x5c5248, { rotZ: tilt });
    });
  }
  k.pop();
}

/** Blumenkübel aus einem halben Fass */
function flowerTub(c: Ctx, x: number, z: number, r = 0.3): void {
  const { k, rand, lod } = c;
  const seg = lod === 1 ? 8 : 14;
  k.cylinder(x, PLOT, z, r * 0.9, r, 0.36, seg, vary(PAL.wood, rand, 0.08), { smooth: true });
  if (lod === 0) for (const y of [0.07, 0.29]) k.cylinder(x, PLOT + y, z, r * (0.92 + y * 0.25) + 0.012, r * (0.92 + y * 0.25) + 0.014, 0.035, seg, PAL.iron, { smooth: true, caps: false });
  k.cylinder(x, PLOT + 0.33, z, r - 0.03, r - 0.03, 0.01, seg, vary(0x5a4130, rand, 0.06));
  flowerPatch(c, x, z, r * 0.85, lod === 1 ? 0 : 7, PLOT + 0.3);
}

/**
 * Feste Dinge auf dem Dorfplatz als Kreise im Platz-Koordinatensystem (Mitte = 0, vor der Drehung) – dieselben
 * Stellen wie in `plaza()`: Laternen, Anschlagbrett, Kübel, Bank, Fass und Kiste, Brunnen. Für die Kollision der Figur.
 */
export function plazaObstacles(tier: number): { x: number; z: number; r: number }[] {
  const out: { x: number; z: number; r: number }[] = [];
  const corner = 2.62;
  const lanterns: [number, number][] = tier >= 2 ? [[1, -1], [-1, 1], [-1, -1], [1, 1]] : [[1, -1], [-1, 1]];
  for (const [sx, sz] of lanterns) out.push({ x: sx * corner, z: sz * corner, r: 0.14 });
  // Anschlagbrett quer zur Diagonale: zwei Pfosten und die Tafel dazwischen
  const along = (x: number, z: number, rot: number, offs: number[], r: number) => {
    for (const o of offs) out.push({ x: x + Math.cos(rot) * o, z: z - Math.sin(rot) * o, r });
  };
  along(-2.15, -2.15, yawZ(1, 1), [-0.56, 0, 0.56], 0.2);
  out.push({ x: 2.05, z: -2.15, r: 0.3 });
  if (tier >= 3) out.push({ x: -2.15, z: 2.05, r: 0.26 });
  if (tier >= 1) along(-2.0, 2.0, yawZ(1, -1), [-0.42, 0.42], 0.3);
  if (tier >= 3) out.push({ x: 2.55, z: 1.75, r: 0.28 }, { x: 1.8, z: 2.6, r: 0.3 });
  if (tier >= 5) out.push({ x: 2.1, z: 2.1, r: 0.47 });
  return out;
}

function plaza(c: Ctx): void {
  const { k, rand, tier, lod } = c;
  const half = c.W / 2 - 0.08;
  plot(c, lod === 1 ? YARD_STONE : 0x8d8578, { curb: false });
  if (lod === 0) plazaPaving(c, half);
  else for (const [r, col] of [[2.75, PAL.stone[1]], [2.05, PAL.stoneDark], [1.75, PAL.stone[3]]] as const) k.cylinder(0, PLOT, 0, r, r, 0.012 + (2.8 - r) * 0.01, 10, vary(col, rand, 0.05));
  plazaBed(c);
  plazaBench(c);

  // Ecken: Laternen (alle vier ab Stufe 2), Anschlagbrett, Kübel, Bank, Kisten, Brunnen
  const corner = 2.62;
  const lanterns: [number, number][] = tier >= 2 ? [[1, -1], [-1, 1], [-1, -1], [1, 1]] : [[1, -1], [-1, 1]];
  for (const [sx, sz] of lanterns) {
    const x = sx * corner;
    const z = sz * corner;
    k.push(x, PLOT, z, yawX(-x, -z));
    c.lights.push(lantern(k, 0, 2.3, 0, rand, { post: true, lod, gold: tier >= 7 }));
    if (lod === 0) k.cylinder(0, 2.3, 0, 0.05, 0.0, 0.16, 6, tier >= 7 ? PAL.gold : PAL.iron);
    k.pop();
  }
  if (tier >= 2) {
    // Wimpelketten rund um den Platz, an den Laternenpfosten
    const pts: [number, number][] = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[(i + 1) % 4];
      bunting(c, ax * corner, az * corner, bx * corner, bz * corner, 2.22);
    }
  }
  noticeBoard(c, -2.15, -2.15, yawZ(1, 1));
  flowerTub(c, 2.05, -2.15);
  if (tier >= 3) flowerTub(c, -2.15, 2.05, 0.26);
  if (tier >= 1) bench(c, -2.0, 2.0, yawZ(1, -1));
  if (tier >= 3) stuff(c, [['barrel', 2.55, 1.75], ['crate', 1.8, 2.6, 0.3]]);
  if (tier >= 5) smallFountain(c, 2.1, 2.1, 0.42);
  if (tier >= 3)
    for (const [x, z] of [[-1.45, -2.72], [1.45, 2.72], [2.72, -1.45], [-2.72, 1.45]] as const) flowerPatch(c, x, z, 0.22, 4);
  flourish(c, [-2.72, -0.95, Math.PI / 2], [2.7, 0.95, 0]);
  c.door = new Vector3(0, 0, c.D / 2 + 0.4);
}

/** Ersatzmodell für unbekannte Typen: schlichtes Häuschen */
function fallback(c: Ctx): void {
  plot(c);
  c.k.push(0, PLOT, -0.2);
  cottage(c, { bw: Math.min(2.4, c.W - 1.0), bd: Math.min(2.0, c.D - 1.4), door: { u: 0 } });
  c.k.pop();
}

const BUILDERS: Record<string, Builder> = {
  house,
  townhall,
  market,
  field,
  lumberjack,
  quarry,
  well,
  warehouse,
  windmill,
  bakery,
  sawmill,
  chicken_coop: chickenCoop,
  forester,
  kitchen,
  cow_barn: (c) => barn(c, false),
  sheep_pen: (c) => barn(c, true),
  fisher,
  library,
  beehive,
  weaver,
  tea_house: teaHouse,
  brickworks,
  mine,
  smithy,
  carpenter,
  path_dirt: pathDirt,
  path_stone: pathStone,
  fence: fenceDeco,
  flowerbed,
  bench: benchDeco,
  scarecrow,
  lantern_post: lanternPost,
  birdhouse,
  pond,
  rose_arch: roseArch,
  fountain: fountainDeco,
  statue,
  plaza,
};

// ——— Felder: Pflanzen in vier Wachstumsstufen ———

/** Wachstum 0…1 → Stufe 0 (Keimling) … 3 (reif) */
export function cropStage(growth: number): number {
  return growth >= 0.75 ? 3 : growth >= 0.5 ? 2 : growth >= 0.25 ? 1 : 0;
}

/** Pflanzplätze in Reihen im Feld (Modell-Raum, Mitte des Feldes) */
export function fieldPlantSpots(w: number, d: number): Vector3[] {
  const inset = 0.5;
  const step = 0.66;
  const nx = Math.max(1, Math.floor((w - 2 * inset) / step) + 1);
  const nz = Math.max(1, Math.floor((d - 2 * inset) / step) + 1);
  const out: Vector3[] = [];
  for (let iz = 0; iz < nz; iz++)
    for (let ix = 0; ix < nx; ix++) {
      const jitter = Math.sin(ix * 12.9898 + iz * 78.233) * 0.05;
      out.push(new Vector3((ix - (nx - 1) / 2) * step + jitter, SOIL_Y, (iz - (nz - 1) / 2) * step));
    }
  return out;
}

/** uv.y = relative Höhe (für das Wiegen im Wind) */
function withHeightUv(g: BufferGeometry): BufferGeometry {
  const pos = g.getAttribute('position');
  const top = Math.max(0.05, g.boundingBox!.max.y);
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) uv[i * 2 + 1] = Math.max(0, Math.min(1, pos.getY(i) / top));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  return g;
}

/** Eine Pflanze in Wachstumsstufe 0…3 (Ursprung auf dem Ackerboden) */
export function buildCropModel(cropId: string, stage: number): BufferGeometry {
  const def = CROPS[cropId];
  const look = def?.look ?? 'leafy';
  const color = def?.color ?? 0x6aa84f;
  const st = Math.max(0, Math.min(3, Math.floor(stage)));
  const k = new Kit();
  const rand = mulberry32(hashString(`${cropId}:${st}`));
  const s = [0.3, 0.55, 0.8, 1][st];
  const leafHex = cropId === 'kale' ? 0x3c7d43 : look === 'grain' && st === 3 ? 0xb8a04a : 0x5f9f3c;
  const green = () => vary(leafHex, rand, 0.12);
  if (st === 0) {
    k.box(0, 0.05, 0, 0.022, 0.1, 0.022, green());
    for (const sg of [-1, 1]) k.blob(sg * 0.05, 0.1, 0, 0.05, 0.018, 0.03, green(), rand);
    return withHeightUv(k.geometry());
  }
  switch (look) {
    case 'grain': {
      const h = [0, 0.38, 0.62, 0.82][st];
      const stalk = st === 3 ? color : st === 2 ? 0x8fb44a : 0x6aa840;
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + rand();
        const r = 0.04 + rand() * 0.07;
        k.push(Math.cos(a) * r, 0, Math.sin(a) * r, a, (rand() - 0.5) * 0.25, (rand() - 0.5) * 0.25);
        const hh = h * (0.85 + rand() * 0.25);
        k.box(0, hh / 2, 0, 0.022, hh, 0.022, vary(stalk, rand, 0.08));
        if (st >= 2) k.blob(0, hh + 0.07, 0, 0.035, 0.1, 0.035, vary(st === 3 ? color : 0xa8c25a, rand, 0.08), rand);
        k.pop();
      }
      for (let i = 0; i < 3; i++) k.box(0, h * 0.25, 0, 0.3 * s, 0.015, 0.04, vary(stalk, rand, 0.1), { rotY: i * 1.1, rotZ: 0.5 });
      break;
    }
    case 'leafy': {
      const n = cropId === 'kale' ? 8 : 6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand() * 0.4;
        k.push(0, 0.02, 0, a, -0.6);
        k.blob(0, 0.1 * s, 0.13 * s + 0.02, 0.07 * s + 0.025, 0.035 + 0.03 * s, 0.13 * s + 0.03, green(), rand);
        k.pop();
      }
      k.blob(0, 0.16 * s + 0.04, 0, 0.08 * s + 0.03, 0.12 * s + 0.03, 0.08 * s + 0.03, green(), rand);
      if (cropId === 'kale' && st >= 2) for (let i = 0; i < 5; i++) k.blob(Math.cos(i * 1.3) * 0.12, 0.22 * s + 0.05, Math.sin(i * 1.3) * 0.12, 0.07, 0.05, 0.07, vary(0x4a8f50, rand, 0.1), rand);
      if (st === 3 && cropId !== 'kale') for (let i = 0; i < 3; i++) k.blob(Math.cos(i * 2.1) * 0.08, 0.36, Math.sin(i * 2.1) * 0.08, 0.035, 0.03, 0.035, 0xf2ecff, rand);
      break;
    }
    case 'root': {
      const h = [0, 0.22, 0.34, 0.42][st];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        k.push(0, 0, 0, a, 0.35);
        k.box(0, h / 2, 0, 0.018, h, 0.018, green());
        k.blob(0, h, 0, 0.05 + 0.03 * s, 0.035, 0.05 + 0.03 * s, green(), rand);
        k.pop();
      }
      if (st === 3) k.cylinder(0, -0.04, 0, 0.06, 0.075, 0.08, 6, vary(color, rand, 0.06));
      break;
    }
    case 'bush': {
      const r = 0.15 * s + 0.06;
      k.blob(0, r * 0.8, 0, r, r * 0.75, r, green(), rand);
      k.blob(r * 0.5, r * 0.65, r * 0.3, r * 0.65, r * 0.55, r * 0.6, green(), rand);
      k.blob(-r * 0.45, r * 0.6, -r * 0.3, r * 0.6, r * 0.5, r * 0.6, green(), rand);
      const dots = st === 3 ? 7 : st === 2 && cropId === 'strawberry' ? 4 : 0;
      for (let i = 0; i < dots; i++) {
        const a = (i / Math.max(1, dots)) * Math.PI * 2 + rand();
        const hex = st === 3 ? color : 0xfff8f0;
        k.blob(Math.cos(a) * r * 0.9, r * (0.6 + rand() * 0.6), Math.sin(a) * r * 0.9, 0.035, 0.04, 0.035, vary(hex, rand, 0.06), rand);
      }
      break;
    }
    case 'flower': {
      const h = [0, 0.3, 0.5, 0.62][st];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + rand();
        const r = 0.03 + rand() * 0.07;
        k.push(Math.cos(a) * r, 0, Math.sin(a) * r, a, (rand() - 0.5) * 0.3);
        const hh = h * (0.85 + rand() * 0.3);
        k.box(0, hh / 2, 0, 0.018, hh, 0.018, green());
        k.blob(0, hh * 0.45, 0.03, 0.04, 0.015, 0.06, green(), rand);
        if (st === 2) k.blob(0, hh + 0.02, 0, 0.03, 0.045, 0.03, vary(color, rand, 0.1).multiplyScalar(0.8), rand);
        if (st === 3) {
          for (let p = 0; p < 5; p++) {
            const b = (p / 5) * Math.PI * 2;
            k.blob(Math.cos(b) * 0.045, hh + 0.02, Math.sin(b) * 0.045, 0.035, 0.012, 0.035, vary(color, rand, 0.06), rand);
          }
          k.blob(0, hh + 0.03, 0, 0.02, 0.02, 0.02, 0xffd23c, rand);
        }
        k.pop();
      }
      break;
    }
    case 'vine': {
      const spread = 0.12 + 0.22 * s;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + rand() * 0.5;
        k.box(Math.cos(a) * spread * 0.5, 0.03, Math.sin(a) * spread * 0.5, spread, 0.02, 0.02, green(), { rotY: -a });
        k.blob(Math.cos(a) * spread, 0.05 + 0.03 * s, Math.sin(a) * spread, 0.06 + 0.06 * s, 0.03 + 0.02 * s, 0.06 + 0.06 * s, green(), rand);
      }
      if (st === 2) k.blob(0.05, 0.12, 0.05, 0.05, 0.04, 0.05, 0xffd23c, rand);
      if (st === 3) {
        k.blob(0.04, 0.14, 0.04, 0.2, 0.15, 0.2, vary(color, rand, 0.05), rand);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2;
          k.blob(0.04 + Math.cos(a) * 0.1, 0.14, 0.04 + Math.sin(a) * 0.1, 0.11, 0.13, 0.11, vary(color, rand, 0.06).multiplyScalar(0.92), rand);
        }
        k.box(0.04, 0.31, 0.04, 0.03, 0.08, 0.03, vary(0x6f7a3a, rand, 0.05));
      }
      break;
    }
    case 'tall': {
      const h = [0, 0.45, 0.9, 1.3][st];
      k.cylinder(0, 0, 0, 0.035, 0.025, h, 5, vary(0x5f9f3c, rand, 0.08));
      for (let i = 0; i < 3; i++) {
        const y = h * (0.25 + i * 0.22);
        for (const sg of [-1, 1]) {
          k.push(0, y, 0, i * 1.3 + (sg > 0 ? 0 : Math.PI));
          k.blob(0.12 * s + 0.04, 0, 0, 0.1 * s + 0.04, 0.02, 0.07 * s + 0.03, green(), rand);
          k.pop();
        }
      }
      if (st === 2) k.blob(0, h + 0.04, 0, 0.07, 0.07, 0.07, green(), rand);
      if (st === 3) {
        k.push(0, h, 0.02, 0, Math.PI / 2 - 0.35);
        k.cylinder(0, -0.03, 0, 0.13, 0.13, 0.06, 10, vary(0x6a4a2a, rand, 0.06));
        for (let p = 0; p < 10; p++) {
          const b = (p / 10) * Math.PI * 2;
          k.blob(Math.cos(b) * 0.2, 0.0, Math.sin(b) * 0.2, 0.075, 0.02, 0.075, vary(color, rand, 0.05), rand);
        }
        k.pop();
      }
      break;
    }
  }
  return withHeightUv(k.geometry());
}

// ——— Baustellen ———

function scaffoldInto(k: Kit, w: number, d: number, h: number, rand: Rand): void {
  const X = w / 2 + 0.15;
  const Z = d / 2 + 0.15;
  const top = h + 0.3;
  const nx = Math.max(1, Math.round((2 * X) / 1.6));
  const nz = Math.max(1, Math.round((2 * Z) / 1.6));
  const posts: [number, number][] = [];
  for (let i = 0; i <= nx; i++) posts.push([-X + (i * 2 * X) / nx, -Z], [-X + (i * 2 * X) / nx, Z]);
  for (let i = 1; i < nz; i++) posts.push([-X, -Z + (i * 2 * Z) / nz], [X, -Z + (i * 2 * Z) / nz]);
  for (const [x, z] of posts) k.box(x, top / 2 - 0.2, z, 0.09, top + 0.4, 0.09, vary(PAL.woodLight, rand, 0.1));
  for (let y = 1.2; y < top - 0.15; y += 1.25)
    for (const s of [-1, 1]) {
      k.box(0, y, s * Z, 2 * X + 0.2, 0.06, 0.06, vary(PAL.wood, rand, 0.1));
      k.box(0, y + 0.06, s * (Z + 0.2), 2 * X, 0.05, 0.34, vary(PAL.woodLight, rand, 0.12));
      k.box(s * X, y, 0, 0.06, 0.06, 2 * Z + 0.2, vary(PAL.wood, rand, 0.1));
      k.box(s * (X + 0.2), y + 0.06, 0, 0.34, 0.05, 2 * Z, vary(PAL.woodLight, rand, 0.12));
    }
  // Streben über Kreuz vorne
  const bl = Math.hypot(2 * X, top);
  for (const s of [-1, 1]) k.box(0, top / 2, Z + 0.05, bl, 0.05, 0.04, vary(PAL.wood, rand, 0.1), { rotZ: s * Math.atan2(top, 2 * X) });
  // Leiter
  k.push(X + 0.42, 0, Z - 0.4);
  for (const s of [-1, 1]) k.box(0, top / 2, s * 0.2, 0.05, top, 0.05, vary(PAL.wood, rand, 0.08));
  for (let y = 0.3; y < top; y += 0.32) k.box(0, y, 0, 0.04, 0.04, 0.4, vary(PAL.woodLight, rand, 0.08));
  k.pop();
}

/** Baugerüst um einen Bauplatz w×d (Welteinheiten) bis zur Höhe h */
export function buildScaffold(w: number, d: number, h: number): BufferGeometry {
  const k = new Kit();
  scaffoldInto(k, w, d, h, mulberry32(hashString(`scaffold:${w.toFixed(2)}:${d.toFixed(2)}:${h.toFixed(2)}`)));
  return k.geometry();
}

/** Baustelle: Grundstück, Sockel, erste Balken, Baumaterial und Gerüst */
export function buildConstructionSite(type: string): BufferGeometry {
  const def = BUILDINGS[type];
  const [sw, sd] = def?.size ?? [2, 2];
  const W = sw * TILE;
  const D = sd * TILE;
  const k = new Kit();
  const rand = mulberry32(hashString(`site:${type}`));
  k.box(0, (PLOT - SKIRT) / 2, 0, W - 0.16, PLOT + SKIRT, D - 0.16, vary(PAL.stone[2], rand, 0.04).multiplyScalar(0.8), { top: vary(0xa88a64, rand, 0.05) });
  const bw = Math.max(0.8, W - 1.5);
  const bd = Math.max(0.8, D - 1.7);
  k.push(0, PLOT, -0.25);
  stoneFoundation(k, bw, bd, 0.3, rand, { depth: 0.12 });
  const wood = vary(PAL.woodLight, rand, 0.06);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box((sx * (bw - 0.15)) / 2, 1.15, (sz * (bd - 0.15)) / 2, 0.14, 1.7, 0.14, wood);
  k.box(0, 1.95, (-bd + 0.15) / 2, bw, 0.14, 0.14, wood);
  k.box((-bw + 0.15) / 2, 1.95, 0, 0.14, 0.14, bd, wood);
  scaffoldInto(k, bw, bd, 2.3, rand);
  k.pop();
  props(k, 'planks', -W / 2 + 0.8, PLOT, D / 2 - 0.35, 0.1, rand, 0);
  props(k, 'logs', W / 2 - 0.8, PLOT, D / 2 - 0.4, -0.1, rand, 0);
  props(k, 'sacks', 0, PLOT, D / 2 - 0.3, 0, rand, 0);
  return k.geometry();
}
