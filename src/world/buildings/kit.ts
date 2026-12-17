// Bausatz für Gebäude im Anime-Stil: Steinfundament aus Einzelsteinen, Fachwerk, Stein-, Balken- und Bretterwände,
// Dächer aus einzelnen Schindeln (oder Stroh) mit Moos, Turmdächer, Schornsteine, Fenster mit Läden und Blumenkästen,
// Türen, Laternen, Zäune, Banner und Kleinkram (Fässer, Kisten, Holzstapel, Heu, Säcke).
// Alles landet in einem Geometrie-Sammler mit Farbe je Ecke; Glas, Feuer und Laternen kommen in eine eigene
// Leucht-Geometrie (aGlow: 0…1 Fenster, 1 Laterne, 2 Feuer, 3 Kristall), die nachts warm leuchtet.
import { BufferAttribute, BufferGeometry, Color, Matrix3, Matrix4, Vector3 } from 'three';
import { clamp, lerp } from '../../core/rng';

export type Rand = () => number;
export type Lod = 0 | 1;

/** Farbpalette (sRGB) */
export const PAL = {
  plaster: [0xf4e8d2, 0xf7f0e2, 0xf2dfae, 0xf3d8cb, 0xdde8ef, 0xe8ecd4],
  timber: 0x5a3b29,
  wood: 0x8b5b37,
  woodLight: 0xb57d4a,
  woodDark: 0x5c3b25,
  log: 0x7d5434,
  logEnd: 0xd9b07a,
  stone: [0x9d9384, 0xab9f8c, 0x8e887e, 0xb4aa98, 0x958c80],
  stoneDark: 0x6c655c,
  stoneLight: 0xcfc6b4,
  mortar: 0x726a60,
  roof: [0xbd4532, 0x3b66b0, 0xd46f2c, 0x2b8479, 0x7d4c82, 0x4e8038],
  thatch: 0xd8b35e,
  slate: 0x56606e,
  glass: 0x3a5873,
  gold: 0xf2c34a,
  moss: 0x6e9b43,
  leaf: 0x4f9a3c,
  leafDark: 0x3a7a34,
  hay: 0xe2c062,
  sack: 0xd9c49a,
  iron: 0x4a4e56,
  shutter: [0x4f8a5c, 0x4a70aa, 0xa84b3b, 0x6a5aa0, 0x3f8f8a],
  flowers: [0xe8354a, 0xff8fc4, 0xffd23c, 0xfff4f0, 0x9a6ad8, 0x6f8cff, 0xff7a2a],
  cloth: [0xd8443c, 0x3f6fc4, 0xf0c03a, 0x3f9a5a, 0xf4ece0, 0x9a4fa0],
} as const;

/** Moos und Alter: wird nur in Stein- und Dachfarben gemischt, nie pur gezeigt */
const MOSS_TINT = new Color(PAL.moss).multiplyScalar(0.8);

/** Glimmen der Leucht-Geometrie */
export const GLOW = { lantern: 1, fire: 2, crystal: 3 } as const;

/** Farbe mit kleiner Schwankung in Helligkeit und Ton */
export function vary(hex: number, rand: Rand, amount = 0.08, out = new Color()): Color {
  out.setHex(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  out.getHSL(hsl);
  out.setHSL(
    (hsl.h + (rand() - 0.5) * amount * 0.25 + 1) % 1,
    clamp(hsl.s * (1 + (rand() - 0.5) * amount), 0, 1),
    clamp(hsl.l * (1 + (rand() - 0.5) * amount * 1.5), 0, 1),
  );
  return out;
}

export function pick<T>(list: readonly T[], rand: Rand): T {
  return list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
}

class Buffers {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly glow: number[] = [];
  readonly idx: number[] = [];
  get count(): number {
    return this.pos.length / 3;
  }
}

const _a = new Vector3();
const _n = new Vector3();
const _e1 = new Vector3();
const _e2 = new Vector3();

/**
 * Geometrie-Sammler mit Transformations-Stapel. Alle Formen werden in örtlichen Koordinaten beschrieben und mit der
 * aktuellen Matrix in Modell-Koordinaten (Ursprung: Mitte des Grundrisses auf Bodenhöhe, Tür nach +z) gebracht.
 */
export class Kit {
  private readonly main = new Buffers();
  private readonly lit = new Buffers();
  private m = new Matrix4();
  private readonly nm = new Matrix3();
  private readonly stack: Matrix4[] = [];

  /** Stapel: Verschiebung und Drehung um y, danach optional um x */
  push(x: number, y: number, z: number, rotY = 0, rotX = 0, rotZ = 0): this {
    this.stack.push(this.m.clone());
    const t = new Matrix4().makeTranslation(x, y, z);
    if (rotY) t.multiply(new Matrix4().makeRotationY(rotY));
    if (rotX) t.multiply(new Matrix4().makeRotationX(rotX));
    if (rotZ) t.multiply(new Matrix4().makeRotationZ(rotZ));
    this.m.multiply(t);
    this.nm.getNormalMatrix(this.m);
    return this;
  }

  pop(): this {
    const m = this.stack.pop();
    if (m) this.m = m;
    this.nm.getNormalMatrix(this.m);
    return this;
  }

  /** Örtlichen Punkt in Modell-Koordinaten umrechnen */
  point(x: number, y: number, z: number): Vector3 {
    return new Vector3(x, y, z).applyMatrix4(this.m);
  }

  get triangles(): number {
    return (this.main.idx.length + this.lit.idx.length) / 3;
  }

  private vert(buf: Buffers, p: Vector3, n: Vector3, c: Color, glow: number): number {
    const q = _a.copy(p).applyMatrix4(this.m);
    const nn = _n.copy(n).applyMatrix3(this.nm).normalize();
    buf.pos.push(q.x, q.y, q.z);
    buf.nor.push(nn.x, nn.y, nn.z);
    buf.col.push(c.r, c.g, c.b);
    buf.glow.push(glow);
    return buf.count - 1;
  }

  /** Viereck a-b-c-d (gegen den Uhrzeigersinn von außen gesehen) mit eigener Flächennormale */
  quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, color: Color, glow = -1): void {
    const buf = glow >= 0 ? this.lit : this.main;
    const n = new Vector3().crossVectors(_e1.subVectors(b, a), _e2.subVectors(d, a)).normalize();
    const g = Math.max(glow, 0);
    const i0 = this.vert(buf, a, n, color, g);
    const i1 = this.vert(buf, b, n, color, g);
    const i2 = this.vert(buf, c, n, color, g);
    const i3 = this.vert(buf, d, n, color, g);
    buf.idx.push(i0, i1, i2, i0, i2, i3);
  }

  /** Viereck, dessen Vorderseite sicher in Richtung `facing` zeigt (Reihenfolge wird bei Bedarf umgedreht) */
  face(a: Vector3, b: Vector3, c: Vector3, d: Vector3, color: Color, facing: Vector3, glow = -1): void {
    const n = _n.crossVectors(_e1.subVectors(b, a), _e2.subVectors(d, a));
    if (n.dot(facing) >= 0) this.quad(a, b, c, d, color, glow);
    else this.quad(a, d, c, b, color, glow);
  }

  tri(a: Vector3, b: Vector3, c: Vector3, color: Color, glow = -1): void {
    const buf = glow >= 0 ? this.lit : this.main;
    const n = new Vector3().crossVectors(_e1.subVectors(b, a), _e2.subVectors(c, a)).normalize();
    const g = Math.max(glow, 0);
    const i0 = this.vert(buf, a, n, color, g);
    const i1 = this.vert(buf, b, n, color, g);
    const i2 = this.vert(buf, c, n, color, g);
    buf.idx.push(i0, i1, i2);
  }

  /**
   * Quader mit Mittelpunkt (cx, cy, cz) und Kantenlängen; optional um y gedreht und um x/z gekippt.
   * `shade` dunkelt Seiten und Unterseite leicht ab (gemalter Look), `bottom: false` spart die Unterseite.
   */
  box(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: Color | number,
    o: { rotY?: number; rotX?: number; rotZ?: number; bottom?: boolean; glow?: number; top?: Color } = {},
  ): void {
    const c = typeof color === 'number' ? new Color(color) : color;
    const turned = !!(o.rotY || o.rotX || o.rotZ);
    if (turned) this.push(cx, cy, cz, o.rotY ?? 0, o.rotX ?? 0, o.rotZ ?? 0);
    const x0 = (turned ? 0 : cx) - sx / 2;
    const x1 = x0 + sx;
    const y0 = (turned ? 0 : cy) - sy / 2;
    const y1 = y0 + sy;
    const z0 = (turned ? 0 : cz) - sz / 2;
    const z1 = z0 + sz;
    const glow = o.glow ?? -1;
    const top = o.top ?? c;
    const p = (x: number, y: number, z: number) => new Vector3(x, y, z);
    this.quad(p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0), top, glow); // oben
    this.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), c, glow); // vorne +z
    this.quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), c, glow); // hinten
    this.quad(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), c, glow); // rechts
    this.quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), c, glow); // links
    if (o.bottom !== false) this.quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1), c, glow);
    if (turned) this.pop();
  }

  /**
   * Zylinder/Kegelstumpf entlang der örtlichen y-Achse ab Höhe y (Radius unten r0, oben r1).
   * `smooth` rundet die Mantel-Normalen (Fässer, Türme), sonst kantig.
   */
  cylinder(
    cx: number,
    y: number,
    cz: number,
    r0: number,
    r1: number,
    h: number,
    seg: number,
    color: Color | number,
    o: { smooth?: boolean; caps?: boolean; glow?: number; capColor?: Color; phase?: number } = {},
  ): void {
    const c = typeof color === 'number' ? new Color(color) : color;
    const buf = (o.glow ?? -1) >= 0 ? this.lit : this.main;
    const g = Math.max(o.glow ?? 0, 0);
    const ph = o.phase ?? 0;
    const slope = (r0 - r1) / Math.max(h, 1e-4);
    for (let k = 0; k < seg; k++) {
      const a0 = ph + (k / seg) * Math.PI * 2;
      const a1 = ph + ((k + 1) / seg) * Math.PI * 2;
      const p0 = new Vector3(cx + Math.cos(a0) * r0, y, cz + Math.sin(a0) * r0);
      const p1 = new Vector3(cx + Math.cos(a1) * r0, y, cz + Math.sin(a1) * r0);
      const p2 = new Vector3(cx + Math.cos(a1) * r1, y + h, cz + Math.sin(a1) * r1);
      const p3 = new Vector3(cx + Math.cos(a0) * r1, y + h, cz + Math.sin(a0) * r1);
      if (o.smooth) {
        const n0 = new Vector3(Math.cos(a0), slope, Math.sin(a0)).normalize();
        const n1 = new Vector3(Math.cos(a1), slope, Math.sin(a1)).normalize();
        const i0 = this.vert(buf, p0, n0, c, g);
        const i1 = this.vert(buf, p1, n1, c, g);
        const i2 = this.vert(buf, p2, n1, c, g);
        const i3 = this.vert(buf, p3, n0, c, g);
        buf.idx.push(i0, i2, i1, i0, i3, i2);
      } else this.quad(p1, p0, p3, p2, c, o.glow ?? -1);
    }
    if (o.caps !== false) {
      const cc = o.capColor ?? c;
      const top = new Vector3(cx, y + h, cz);
      const bot = new Vector3(cx, y, cz);
      for (let k = 0; k < seg; k++) {
        const a0 = ph + (k / seg) * Math.PI * 2;
        const a1 = ph + ((k + 1) / seg) * Math.PI * 2;
        if (r1 > 1e-3)
          this.tri(
            top,
            new Vector3(cx + Math.cos(a1) * r1, y + h, cz + Math.sin(a1) * r1),
            new Vector3(cx + Math.cos(a0) * r1, y + h, cz + Math.sin(a0) * r1),
            cc,
            o.glow ?? -1,
          );
        if (r0 > 1e-3)
          this.tri(
            bot,
            new Vector3(cx + Math.cos(a0) * r0, y, cz + Math.sin(a0) * r0),
            new Vector3(cx + Math.cos(a1) * r0, y, cz + Math.sin(a1) * r0),
            cc,
            o.glow ?? -1,
          );
      }
    }
  }

  /** Liegender Zylinder entlang der örtlichen x-Achse (Stämme, Rollen, Fass liegend) */
  log(cx: number, cy: number, cz: number, r: number, len: number, seg: number, color: Color | number, end: Color | number): void {
    this.push(cx, cy, cz, 0, 0, Math.PI / 2);
    this.cylinder(0, -len / 2, 0, r, r, len, seg, color, { smooth: true, capColor: typeof end === 'number' ? new Color(end) : end });
    this.pop();
  }

  /** Klumpen (Ikosaeder, leicht verbeult): Laub, Blüten, Heu, Säcke */
  blob(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, color: Color | number, rand: Rand, glow = -1): void {
    const c = typeof color === 'number' ? new Color(color) : color;
    const t = (1 + Math.sqrt(5)) / 2;
    const vs = [
      [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
      [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
      [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
    ].map(([x, y, z]) => {
      const v = new Vector3(x, y, z).normalize();
      const j = 0.88 + 0.24 * rand();
      return new Vector3(cx + v.x * rx * j, cy + v.y * ry * j, cz + v.z * rz * j);
    });
    const f = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
    ];
    for (const [a, b, d] of f) this.tri(vs[a], vs[b], vs[d], c, glow);
  }

  /** Dreiseitiges Prisma entlang x: Querschnitt-Dreieck (z0,y0)-(z1,y0)-(zm,y1) – Giebel, Dachboden */
  prism(x0: number, x1: number, z0: number, z1: number, zm: number, y0: number, y1: number, color: Color | number): void {
    const c = typeof color === 'number' ? new Color(color) : color;
    const A = (x: number) => new Vector3(x, y0, z0);
    const B = (x: number) => new Vector3(x, y0, z1);
    const T = (x: number) => new Vector3(x, y1, zm);
    this.tri(A(x1), T(x1), B(x1), c);
    this.tri(A(x0), B(x0), T(x0), c);
    this.quad(B(x0), B(x1), T(x1), T(x0), c);
    this.quad(T(x0), T(x1), A(x1), A(x0), c);
  }

  private static toGeometry(b: Buffers, glow: boolean): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(b.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(b.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(b.col), 3));
    if (glow) g.setAttribute('aGlow', new BufferAttribute(new Float32Array(b.glow), 1));
    g.setIndex(b.count > 65535 ? new BufferAttribute(new Uint32Array(b.idx), 1) : new BufferAttribute(new Uint16Array(b.idx), 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }

  geometry(): BufferGeometry {
    return Kit.toGeometry(this.main, false);
  }

  /** Leucht-Geometrie (Fenster, Laternen, Feuer) oder undefined, wenn nichts leuchtet */
  glowGeometry(): BufferGeometry | undefined {
    return this.lit.count ? Kit.toGeometry(this.lit, true) : undefined;
  }
}

// ——— Wand-Rahmen ———

export interface WallFrame {
  /** Länge der Wand */
  len: number;
  /** 0 vorne (+z), 1 rechts (+x), 2 hinten (−z), 3 links (−x) */
  side: number;
}

/**
 * Für jede Wand eines Baukörpers (Breite w, Tiefe d, Mitte cx/cz) die Matrix so setzen, dass örtlich x entlang der
 * Wand läuft, y nach oben und z aus der Wand heraus zeigt (z = 0 ist die Wandfläche).
 */
export function eachWall(k: Kit, w: number, d: number, fn: (f: WallFrame) => void, cx = 0, cz = 0, sides = [0, 1, 2, 3]): void {
  for (const side of sides) {
    const len = side % 2 === 0 ? w : d;
    const [x, z] = side === 0 ? [0, d / 2] : side === 1 ? [w / 2, 0] : side === 2 ? [0, -d / 2] : [-w / 2, 0];
    k.push(cx + x, 0, cz + z, [0, Math.PI / 2, Math.PI, -Math.PI / 2][side]);
    fn({ len, side });
    k.pop();
  }
}

// ——— Fundament und Wände ———

/** Steinfundament: Kern bis tief in den Boden (für Hanglagen), darauf Einzelsteine in Reihen rund um den Rand */
export function stoneFoundation(
  k: Kit,
  w: number,
  d: number,
  h: number,
  rand: Rand,
  o: { cx?: number; cz?: number; depth?: number; lod?: Lod; colors?: readonly number[] } = {},
): void {
  const cx = o.cx ?? 0;
  const cz = o.cz ?? 0;
  const depth = o.depth ?? 1.8;
  const cols = o.colors ?? PAL.stone;
  k.box(cx, (h - depth) / 2, cz, w, h + depth, d, vary(PAL.stoneDark, rand, 0.05), { top: vary(cols[0], rand, 0.06) });
  if (o.lod === 1) {
    // ferne Fassung: nur eine helle Kante oben
    k.box(cx, h - 0.06, cz, w + 0.08, 0.12, d + 0.08, vary(PAL.stoneLight, rand, 0.05));
    return;
  }
  const rows = Math.max(1, Math.round(h / 0.27)) + 1;
  const rh = (h + 0.3) / rows;
  eachWall(
    k,
    w,
    d,
    ({ len }) => {
      for (let r = 0; r < rows; r++) {
        const y = -0.3 + rh * (r + 0.5);
        let u = -len / 2 - 0.04 + (r % 2) * 0.12;
        while (u < len / 2 + 0.04) {
          const sw = Math.min(0.32 + rand() * 0.3, len / 2 + 0.06 - u);
          if (sw < 0.08) break;
          const top = r === rows - 1;
          const col = vary(pick(cols, rand), rand, 0.12);
          if (top && rand() < 0.2) col.lerp(MOSS_TINT, 0.45);
          k.box(u + sw / 2, y, 0.05 + rand() * 0.03, sw - 0.03, rh * (0.86 + rand() * 0.12), 0.16 + rand() * 0.04, col, {
            rotY: (rand() - 0.5) * 0.08,
            rotZ: (rand() - 0.5) * 0.08,
            bottom: false,
          });
          u += sw;
        }
      }
    },
    cx,
    cz,
  );
}

export interface WallOpts {
  cx?: number;
  cz?: number;
  lod?: Lod;
  /** Öffnungen je Wandseite (0 vorne, 1 rechts, 2 hinten, 3 links): Bereiche [u0, u1], in denen keine Balken/Steine liegen */
  openings?: Partial<Record<number, [number, number][]>>;
  /** Türen je Wandseite: dort ist auch die Schwelle unterbrochen */
  doors?: Partial<Record<number, [number, number][]>>;
}

/** liegt der Bereich [a, b] in einer Öffnung? */
function blocked(open: [number, number][] | undefined, a: number, b: number): boolean {
  return !!open?.some(([u0, u1]) => b > u0 && a < u1);
}

/** freie Abschnitte von [a, b] zwischen den Öffnungen */
function freeSpans(open: [number, number][] | undefined, a: number, b: number): [number, number][] {
  const out: [number, number][] = [];
  let x = a;
  for (const [u0, u1] of [...(open ?? [])].sort((p, q) => p[0] - q[0])) {
    if (u1 <= x || u0 >= b) continue;
    if (u0 > x) out.push([x, u0]);
    x = Math.max(x, u1);
  }
  if (b > x) out.push([x, b]);
  return out;
}

/** Fachwerk: Putzkörper und dunkle Balken (Eckpfosten, Schwelle, Rähm, Riegel, Streben, Ständer) */
export function timberWalls(k: Kit, w: number, d: number, y0: number, h: number, rand: Rand, plaster: number, o: WallOpts = {}): void {
  const cx = o.cx ?? 0;
  const cz = o.cz ?? 0;
  k.box(cx, y0 + h / 2, cz, w, h, d, vary(plaster, rand, 0.03), { bottom: false });
  const tc = vary(PAL.timber, rand, 0.06);
  const t = 0.15;
  eachWall(
    k,
    w,
    d,
    ({ len, side }) => {
      const out = 0.035;
      const open = o.openings?.[side];
      // Schwelle (unterbrochen an Türen), Rähm und Riegel (unterbrochen an Fenstern)
      for (const [a, b] of freeSpans(o.doors?.[side], -len / 2 - 0.04, len / 2 + 0.04)) {
        if (b - a > 0.05) k.box((a + b) / 2, y0 + t / 2, out, b - a, t, 0.1, tc);
      }
      k.box(0, y0 + h - t / 2, out, len + 0.08, t, 0.1, tc);
      if (o.lod !== 1)
        for (const [a, b] of freeSpans(open, -len / 2, len / 2)) if (b - a > 0.1) k.box((a + b) / 2, y0 + h * 0.48, out, b - a, t * 0.8, 0.08, tc);
      // Eckpfosten
      for (const s of [-1, 1]) k.box(s * (len / 2 - t / 2 + 0.03), y0 + h / 2, out + 0.005, t, h, 0.11, tc);
      if (o.lod === 1) return;
      // Ständer neben und zwischen den Öffnungen
      const n = Math.max(1, Math.round(len / 1.25));
      for (let s = 1; s < n; s++) {
        const u = -len / 2 + (s / n) * len;
        if (!blocked(open, u - t, u + t)) k.box(u, y0 + h / 2, out, t * 0.85, h, 0.09, tc);
      }
      for (const [u0, u1] of open ?? []) for (const u of [u0 - t / 2, u1 + t / 2]) if (Math.abs(u) < len / 2 - t) k.box(u, y0 + h / 2, out, t * 0.85, h, 0.09, tc);
      // Streben in den Ecken, wo Platz ist
      const run = Math.min(0.9, len / 4);
      const bl = Math.hypot(run, h * 0.48);
      const ang = Math.atan2(h * 0.48, run);
      for (const s of [-1, 1]) {
        const u = s * (len / 2 - run / 2 - t / 2);
        if (blocked(open, u - run / 2, u + run / 2)) continue;
        k.box(u, y0 + h * 0.24 + t / 4, out, bl, t * 0.75, 0.08, tc, { rotZ: s * ang });
      }
    },
    cx,
    cz,
  );
}

/** Steinwände: Körper aus Stein, darauf vorstehende Quader in Lagen, helle Eckquader */
export function stoneWalls(
  k: Kit,
  w: number,
  d: number,
  y0: number,
  h: number,
  rand: Rand,
  o: WallOpts & { colors?: readonly number[] } = {},
): void {
  const cx = o.cx ?? 0;
  const cz = o.cz ?? 0;
  const cols = o.colors ?? PAL.stone;
  k.box(cx, y0 + h / 2, cz, w, h, d, vary(cols[0], rand, 0.04), { bottom: false });
  const rows = Math.max(2, Math.round(h / 0.34));
  const rh = h / rows;
  eachWall(
    k,
    w,
    d,
    ({ len, side }) => {
      for (let r = 0; r < rows; r++) {
        const y = y0 + rh * (r + 0.5);
        // Eckquader abwechselnd lang und kurz
        for (const s of [-1, 1]) {
          const qw = r % 2 === 0 ? 0.55 : 0.34;
          k.box(s * (len / 2 - qw / 2 + 0.02), y, 0.04, qw, rh * 0.9, 0.12, vary(PAL.stoneLight, rand, 0.06), { bottom: false });
        }
        if (o.lod === 1) continue;
        let u = -len / 2 + 0.6 + (r % 2) * 0.2;
        while (u < len / 2 - 0.6) {
          const sw = Math.min(0.42 + rand() * 0.4, len / 2 - 0.58 - u);
          if (sw < 0.15) break;
          const free = blocked(o.openings?.[side], u, u + sw);
          if (!free && rand() < 0.82)
            k.box(u + sw / 2, y, 0.025 + rand() * 0.02, sw - 0.04, rh * (0.82 + rand() * 0.12), 0.08, vary(pick(cols, rand), rand, 0.1), {
              bottom: false,
            });
          u += sw;
        }
      }
    },
    cx,
    cz,
  );
}

/** Blockhaus: liegende Stämme mit hellen Stirnseiten, über Kreuz an den Ecken */
export function logWalls(k: Kit, w: number, d: number, y0: number, h: number, rand: Rand, o: WallOpts = {}): void {
  const cx = o.cx ?? 0;
  const cz = o.cz ?? 0;
  k.box(cx, y0 + h / 2, cz, w - 0.1, h, d - 0.1, vary(PAL.woodDark, rand, 0.05), { bottom: false });
  const r = 0.14;
  const rows = Math.max(3, Math.round(h / (r * 2)));
  const step = h / rows;
  const segs = o.lod === 1 ? 4 : 6;
  for (let i = 0; i < rows; i++) {
    const y = y0 + step * (i + 0.5);
    const along = i % 2 === 0;
    const col = vary(PAL.log, rand, 0.1);
    if (along) {
      for (const s of [-1, 1]) k.log(cx, y, cz + s * (d / 2 - r * 0.6), r, w + 0.36, segs, col, PAL.logEnd);
    } else {
      k.push(cx, 0, cz, Math.PI / 2);
      for (const s of [-1, 1]) k.log(0, y, s * (w / 2 - r * 0.6), r, d + 0.36, segs, col, PAL.logEnd);
      k.pop();
    }
  }
}

/** Bretterwand: senkrechte Bretter mit Fugen (Scheunen, Schuppen) */
export function boardWalls(k: Kit, w: number, d: number, y0: number, h: number, rand: Rand, color: number, o: WallOpts = {}): void {
  const cx = o.cx ?? 0;
  const cz = o.cz ?? 0;
  k.box(cx, y0 + h / 2, cz, w, h, d, vary(color, rand, 0.04), { bottom: false });
  const tc = vary(PAL.timber, rand, 0.05);
  eachWall(
    k,
    w,
    d,
    ({ len }) => {
      k.box(0, y0 + h - 0.08, 0.03, len + 0.06, 0.16, 0.08, tc);
      k.box(0, y0 + 0.08, 0.03, len + 0.06, 0.16, 0.08, tc);
      for (const s of [-1, 1]) k.box(s * (len / 2 - 0.06), y0 + h / 2, 0.035, 0.14, h, 0.09, tc);
      if (o.lod === 1) return;
      const n = Math.floor(len / 0.32);
      for (let b = 1; b < n; b++) {
        const u = -len / 2 + (b / n) * len;
        k.box(u, y0 + h / 2, 0.012, 0.035, h - 0.3, 0.03, vary(color, rand, 0.12).multiplyScalar(0.8));
      }
    },
    cx,
    cz,
  );
}

// ——— Dächer ———

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);
const LEFT = new Vector3(-1, 0, 0);
const RIGHT = new Vector3(1, 0, 0);
const FRONT = new Vector3(0, 0, 1);

export type RoofStyle = 'shingle' | 'thatch' | 'slate';

export interface RoofOpts {
  color: number;
  style?: RoofStyle;
  overhang?: number;
  /** Anteil bemooster Schindeln */
  moss?: number;
  lod?: Lod;
  /** Farbe der Giebeldreiecke */
  gable?: number;
  /** Fachwerk im Giebel */
  gableTimber?: boolean;
  /** goldene Firstzier (0…1) */
  gold?: number;
  cx?: number;
  cz?: number;
}

/**
 * Eine Dachfläche im örtlichen Rahmen: Fläche y = 0, z von 0 (First) bis L (Traufe), Breite halfW(s) je Abstand s
 * von der Traufe (für Walmdächer schmaler werdend). Reihen aus einzelnen Schindeln, Strohbündeln oder Schiefer.
 */
function roofSurface(k: Kit, L: number, halfW: (s: number) => number, rand: Rand, o: RoofOpts): void {
  const style = o.style ?? 'shingle';
  const base = o.color;
  // tragende Platte (von unten sichtbar an der Traufe)
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    const s0 = (i / steps) * L;
    const s1 = ((i + 1) / steps) * L;
    const w0 = halfW(s0);
    const w1 = halfW(s1);
    const under = vary(PAL.woodDark, rand, 0.04);
    const p = (x: number, y: number, z: number) => new Vector3(x, y, z);
    k.face(p(-w0, -0.12, L - s0), p(w0, -0.12, L - s0), p(w1, -0.12, L - s1), p(-w1, -0.12, L - s1), under, DOWN);
    k.face(p(-w0, -0.12, L - s0), p(-w1, -0.12, L - s1), p(-w1, 0.02, L - s1), p(-w0, 0.02, L - s0), under, LEFT);
    k.face(p(w0, -0.12, L - s0), p(w0, 0.02, L - s0), p(w1, 0.02, L - s1), p(w1, -0.12, L - s1), under, RIGHT);
    k.face(p(-w0, 0.02, L - s0), p(w0, 0.02, L - s0), p(w1, 0.02, L - s1), p(-w1, 0.02, L - s1), vary(base, rand, 0.06).multiplyScalar(0.7), UP);
  }
  // Traufkante
  k.face(
    new Vector3(-halfW(0), -0.12, L),
    new Vector3(halfW(0), -0.12, L),
    new Vector3(halfW(0), 0.02, L),
    new Vector3(-halfW(0), 0.02, L),
    vary(PAL.woodDark, rand, 0.04),
    FRONT,
  );
  const rowStep = style === 'thatch' ? 0.42 : style === 'slate' ? 0.26 : 0.3;
  const rows = Math.max(2, Math.round(L / rowStep));
  const step = L / rows;
  const moss = o.moss ?? 0.08;
  const mossTint = MOSS_TINT;
  if (o.lod === 1) {
    // ferne Fassung: ganze Reihen als Streifen
    for (let r = 0; r < rows; r++) {
      const s = r * step + step / 2;
      const hw = halfW(s);
      if (hw < 0.05) continue;
      const col = vary(base, rand, 0.05);
      if (rand() < moss * 0.6) col.lerp(mossTint, 0.4);
      k.box(0, 0.05 + 0.01 * (r % 2), L - s, hw * 2, 0.07, step * 1.25, col, { rotX: -0.1, bottom: false });
    }
    return;
  }
  const sw0 = style === 'thatch' ? 0.62 : style === 'slate' ? 0.34 : 0.4;
  for (let r = 0; r < rows; r++) {
    const s = r * step + step / 2;
    const hw = halfW(s);
    if (hw < 0.05) continue;
    const n = Math.max(1, Math.round((hw * 2) / sw0));
    const sw = (hw * 2) / n;
    const shift = (r % 2) * 0.5;
    for (let i = -1; i <= n; i++) {
      const u0 = -hw + (i + shift) * sw;
      const a = Math.max(-hw, u0);
      const b = Math.min(hw, u0 + sw);
      if (b - a < sw * 0.25) continue;
      // Moos und Alter: nur angedeutet, in die Dachfarbe gemischt (unten an der Traufe häufiger)
      const mossy = rand() < moss * (r < 2 ? 1.1 : 0.45);
      const col = vary(base, rand, style === 'thatch' ? 0.09 : 0.06);
      if (mossy) col.lerp(mossTint, style === 'thatch' ? 0.28 : 0.42);
      else if (style !== 'thatch' && rand() < 0.08) col.multiplyScalar(0.9);
      const thick = style === 'thatch' ? 0.16 : 0.05;
      k.box((a + b) / 2, thick / 2 + 0.02 + 0.006 * r, L - s + step * 0.15, b - a - (style === 'thatch' ? 0 : 0.035), thick, step * 1.4, col, {
        rotX: -(style === 'thatch' ? 0.06 : 0.11) + (rand() - 0.5) * 0.04,
        rotY: (rand() - 0.5) * 0.04,
        bottom: false,
      });
    }
  }
  // Moospolster
  if (moss > 0) {
    const pads = Math.round(moss * L * halfW(0) * 2);
    for (let p = 0; p < pads; p++) {
      const s = rand() * L * 0.8;
      const hw = halfW(s) * 0.85;
      const r = 0.12 + rand() * 0.12;
      k.blob((rand() * 2 - 1) * hw, 0.08, L - s, r * 1.4, r * 0.45, r, vary(base, rand, 0.05).lerp(mossTint, 0.6), rand);
    }
  }
}

/**
 * Satteldach über einem Baukörper w×d (First entlang x) ab Traufhöhe y0 mit Firsthöhe rise.
 * Mit Giebeldreiecken, Firstkappe und optional goldener Firstzier. Gibt die Firsthöhe (absolut) zurück.
 */
export function gableRoof(k: Kit, w: number, d: number, y0: number, rise: number, rand: Rand, o: RoofOpts): number {
  const cx = o.cx ?? 0;
  const cz = o.cz ?? 0;
  const oh = o.overhang ?? 0.32;
  const half = d / 2 + oh;
  const ang = Math.atan2(rise, half);
  const L = Math.hypot(half, rise);
  const W = w / 2 + oh;
  // Giebel (Dachboden) mit der Wandfarbe
  const gableTop = y0 + rise;
  const gc = vary(o.gable ?? PAL.plaster[0], rand, 0.04);
  k.prism(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, cz, y0, gableTop - (rise * oh) / half, gc);
  if (o.gableTimber && o.lod !== 1) {
    const tc = vary(PAL.timber, rand, 0.05);
    const gh = gableTop - (rise * oh) / half - y0;
    for (const s of [-1, 1]) {
      k.push(cx + s * (w / 2 + 0.03), 0, cz, s * Math.PI / 2);
      k.box(0, y0 + gh * 0.45, 0, 0.13, gh * 0.9, 0.06, tc);
      k.box(0, y0 + 0.07, 0, d * 0.96, 0.13, 0.07, tc);
      const bl = Math.hypot(d / 2, gh) * 0.92;
      const ba = Math.atan2(gh, d / 2);
      for (const t of [-1, 1]) k.box((t * d) / 4, y0 + gh / 2, 0.01, bl, 0.11, 0.06, tc, { rotZ: -t * ba });
      k.pop();
    }
  }
  for (const s of [0, 1]) {
    k.push(cx, y0 + rise, cz, s === 0 ? 0 : Math.PI, ang);
    roofSurface(k, L, () => W, rand, o);
    k.pop();
  }
  // Firstkappe
  const ridge = vary(o.style === 'thatch' ? PAL.thatch : o.color, rand, 0.05).multiplyScalar(o.style === 'thatch' ? 0.85 : 0.72);
  k.box(cx, y0 + rise + 0.06, cz, w + oh * 2 + 0.06, 0.16, 0.24, ridge, { rotX: Math.PI / 4 });
  if (o.lod !== 1) {
    // gekreuzte Giebelbretter an den Firstenden
    for (const s of [-1, 1]) {
      const x = cx + s * (w / 2 + oh + 0.02);
      for (const t of [-1, 1]) k.box(x, y0 + rise + 0.18, cz, 0.06, 0.62, 0.1, vary(PAL.woodDark, rand, 0.05), { rotX: t * 0.62 });
    }
  }
  if (o.gold) {
    const gold = new Color(PAL.gold);
    for (const s of [-1, 1]) {
      k.cylinder(cx + s * (w / 2 + oh * 0.6), y0 + rise + 0.1, cz, 0.06, 0.06, 0.4, 6, gold, { smooth: true });
      k.blob(cx + s * (w / 2 + oh * 0.6), y0 + rise + 0.58, cz, 0.13, 0.13, 0.13, gold, rand);
    }
  }
  return y0 + rise;
}

/** Pultdach (eine Fläche) über w×d: hohe Kante hinten (−z), Traufe vorne (+z); gibt die Oberkante zurück */
export function shedRoof(k: Kit, w: number, d: number, y0: number, rise: number, rand: Rand, o: RoofOpts): number {
  const cx = o.cx ?? 0;
  const cz = o.cz ?? 0;
  const oh = o.overhang ?? 0.25;
  const run = d + oh * 2;
  const ang = Math.atan2(rise, run);
  const L = Math.hypot(run, rise);
  k.push(cx, y0 + rise, cz - d / 2 - oh, 0, ang);
  roofSurface(k, L, () => w / 2 + oh, rand, o);
  k.pop();
  return y0 + rise;
}

/** Walmdach (vier Flächen), z. B. für Pavillons; `flare` hebt die Ecken an (Teehaus) */
export function hipRoof(k: Kit, w: number, d: number, y0: number, rise: number, rand: Rand, o: RoofOpts & { flare?: number }): number {
  const cx = o.cx ?? 0;
  const cz = o.cz ?? 0;
  // tiefer als breit: um 90° gedreht bauen (First immer entlang der längeren Seite)
  if (d > w) {
    k.push(cx, 0, cz, Math.PI / 2);
    hipRoof(k, d, w, y0, rise, rand, { ...o, cx: 0, cz: 0 });
    k.pop();
    return y0 + rise;
  }
  const oh = o.overhang ?? 0.4;
  const W = w / 2 + oh;
  const D = d / 2 + oh;
  const ridge = W - D;
  const ang = Math.atan2(rise, D);
  const L = Math.hypot(D, rise);
  // Längsseiten (Trapez bis zum First), Walmseiten (Dreieck) – alle mit derselben Neigung
  for (const rotY of [0, Math.PI]) {
    k.push(cx, y0 + rise, cz, rotY, ang);
    roofSurface(k, L, (s) => lerp(W, ridge, s / L), rand, o);
    k.pop();
  }
  for (const side of [1, -1]) {
    k.push(cx + side * ridge, y0 + rise, cz, (side * Math.PI) / 2, ang);
    roofSurface(k, L, (s) => lerp(D, 0, s / L), rand, o);
    k.pop();
  }
  if (ridge > 0.05) k.box(cx, y0 + rise + 0.05, cz, ridge * 2 + 0.1, 0.14, 0.22, vary(o.color, rand, 0.04).multiplyScalar(0.72), { rotX: Math.PI / 4 });
  // Füllkörper zwischen Wandkrone und Dachfläche
  const hf = (rise * oh) / D;
  k.box(cx, y0 + hf / 2, cz, w, hf, d, vary(PAL.woodDark, rand, 0.04));
  if (o.flare) {
    const col = vary(o.color, rand, 0.05).multiplyScalar(0.85);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        k.push(cx + sx * (W - 0.1), y0 + 0.08, cz + sz * (D - 0.1), Math.atan2(sx, sz));
        k.box(0, 0.12, 0.18, 0.16, 0.1, 0.5, col, { rotX: -0.55 * o.flare });
        k.pop();
      }
  }
  if (o.gold) k.blob(cx, y0 + rise + 0.3, cz, 0.16, 0.22, 0.16, PAL.gold, rand);
  return y0 + rise;
}

/** Kegeldach für Türme aus Schindel-Ringen; gibt die Spitze zurück */
export function coneRoof(
  k: Kit,
  cx: number,
  cz: number,
  y0: number,
  r: number,
  h: number,
  rand: Rand,
  o: { color: number; lod?: Lod; gold?: number; seg?: number },
): Vector3 {
  const seg = o.seg ?? 10;
  k.cylinder(cx, y0, cz, r * 0.98, 0.02, h * 0.98, seg, vary(o.color, rand, 0.04).multiplyScalar(0.75), { smooth: false });
  if (o.lod !== 1) {
    const rings = Math.max(3, Math.round(h / 0.32));
    const slope = Math.atan2(h, r);
    for (let i = 0; i < rings; i++) {
      const t = (i + 0.5) / rings;
      const rr = r * (1 - t) + 0.04;
      const n = Math.max(4, Math.round((Math.PI * 2 * rr) / 0.34));
      for (let s = 0; s < n; s++) {
        const a = ((s + (i % 2) * 0.5) / n) * Math.PI * 2;
        k.push(cx + Math.cos(a) * rr, y0 + t * h, cz + Math.sin(a) * rr, Math.PI / 2 - a, slope - 0.1);
        k.box(0, 0.03, 0, Math.max(0.12, (Math.PI * 2 * rr) / n - 0.03), 0.045, (h / rings) * 1.45 / Math.sin(slope), vary(o.color, rand, 0.06).lerp(MOSS_TINT, rand() < 0.06 ? 0.4 : 0), {
          bottom: false,
        });
        k.pop();
      }
    }
  }
  const tip = new Vector3(cx, y0 + h, cz);
  if (o.gold) {
    k.cylinder(cx, y0 + h - 0.1, cz, 0.05, 0.03, 0.7, 6, PAL.gold, { smooth: true });
    k.blob(cx, y0 + h + 0.55, cz, 0.12, 0.12, 0.12, PAL.gold, rand);
    tip.y += 0.7;
  } else {
    k.cylinder(cx, y0 + h - 0.08, cz, 0.04, 0.02, 0.35, 5, PAL.woodDark);
    tip.y += 0.3;
  }
  return tip;
}

// ——— Bauteile ———

/** Schornstein aus Stein mit Abdeckplatte; gibt den Rauchpunkt zurück */
export function chimney(k: Kit, x: number, z: number, yBase: number, yTop: number, rand: Rand, o: { lod?: Lod; brick?: boolean } = {}): Vector3 {
  const s = 0.48;
  const body = o.brick ? 0xa5523c : PAL.stone[1];
  if (o.lod === 1) k.box(x, (yBase + yTop) / 2, z, s, yTop - yBase, s, vary(body, rand, 0.06));
  else {
    k.box(x, (yBase + yTop) / 2, z, s - 0.04, yTop - yBase, s - 0.04, vary(PAL.mortar, rand, 0.05));
    const rows = Math.max(2, Math.round((yTop - yBase) / 0.2));
    const rh = (yTop - yBase) / rows;
    for (let r = 0; r < rows; r++) {
      const y = yBase + rh * (r + 0.5);
      for (const side of [0, 1, 2, 3]) {
        const along = side % 2 === 0;
        const off = (side < 2 ? 1 : -1) * (s / 2 - 0.05);
        const w0 = s * (0.48 + rand() * 0.1);
        const sx = along ? w0 : 0.12;
        const sz = along ? 0.12 : w0;
        const shift = (r % 2 === 0 ? 1 : -1) * 0.1;
        k.box(x + (along ? shift : off), y, z + (along ? off : shift), sx, rh * 0.88, sz, vary(o.brick ? body : pick(PAL.stone, rand), rand, 0.1), { bottom: false });
      }
    }
  }
  k.box(x, yTop + 0.05, z, s + 0.12, 0.1, s + 0.12, vary(PAL.stoneDark, rand, 0.05));
  return k.point(x, yTop + 0.25, z);
}

export interface WindowOpts {
  w?: number;
  h?: number;
  shutters?: number | null;
  flowerBox?: boolean;
  lod?: Lod;
  /** Rundbogen-Fenster (Bibliothek, Burg) */
  arch?: boolean;
  frame?: number;
  /** Abstand vor der Wandfläche (Blockhaus, Steinwand) */
  z?: number;
}

/** Fenster im Wandrahmen bei (u, v): Rahmen, Glas (leuchtet nachts), Sprossen, Läden, Blumenkasten */
export function windowSet(k: Kit, u: number, v: number, rand: Rand, o: WindowOpts = {}): void {
  k.push(0, 0, o.z ?? 0);
  windowParts(k, u, v, rand, o);
  k.pop();
}

function windowParts(k: Kit, u: number, v: number, rand: Rand, o: WindowOpts): void {
  const w = o.w ?? 0.62;
  const h = o.h ?? 0.78;
  const fc = vary(o.frame ?? PAL.woodLight, rand, 0.06);
  const glow = 0.05 + rand() * 0.9;
  // Glas (leicht zurückgesetzt) und Rahmen
  k.box(u, v, 0.03, w, h, 0.04, vary(PAL.glass, rand, 0.12), { glow, bottom: false });
  if (o.arch) {
    // Rundbogen: Glasscheibe als Halbkreis oben auf
    k.push(u, v + h / 2, 0.01, 0, Math.PI / 2);
    k.cylinder(0, 0, 0, w / 2, w / 2, 0.04, 8, vary(PAL.glass, rand, 0.1), { glow });
    k.pop();
  }
  const ft = 0.08;
  k.box(u, v + h / 2 + ft / 2 + (o.arch ? w / 2 : 0), 0.06, w + ft * 2, ft, 0.09, fc);
  k.box(u, v - h / 2 - ft / 2, 0.08, w + ft * 2 + 0.08, ft * 1.2, 0.16, fc);
  for (const s of [-1, 1]) k.box(u + s * (w / 2 + ft / 2), v, 0.06, ft, h, 0.09, fc);
  if (o.lod === 1) return;
  // Sprossen
  k.box(u, v, 0.055, 0.04, h, 0.03, fc);
  k.box(u, v + h * 0.08, 0.055, w, 0.04, 0.03, fc);
  // Fensterläden (aufgeklappt)
  if (o.shutters != null) {
    const sc = vary(o.shutters, rand, 0.06);
    // aufgeklappt, nach außen gedreht
    const sw = w * 0.46;
    for (const s of [-1, 1]) {
      k.push(u + s * (w / 2 + ft + 0.02), v, 0.07, -s * 0.85);
      k.box((s * sw) / 2, 0, 0.02, sw, h + 0.04, 0.04, sc);
      k.box((s * sw) / 2, h * 0.22, 0.045, sw * 0.84, 0.05, 0.02, sc.clone().multiplyScalar(0.8));
      k.box((s * sw) / 2, -h * 0.22, 0.045, sw * 0.84, 0.05, 0.02, sc.clone().multiplyScalar(0.8));
      k.pop();
    }
  }
  // Blumenkasten
  if (o.flowerBox) {
    const by = v - h / 2 - ft - 0.1;
    k.box(u, by, 0.17, w + 0.14, 0.16, 0.2, vary(PAL.wood, rand, 0.08));
    k.blob(u, by + 0.12, 0.17, (w + 0.1) / 2, 0.1, 0.1, vary(PAL.leaf, rand, 0.1), rand);
    const n = 4;
    for (let f = 0; f < n; f++) {
      const fu = u - w / 2 + ((f + 0.5) / n) * w;
      k.blob(fu, by + 0.2 + rand() * 0.05, 0.2 + rand() * 0.04, 0.065, 0.06, 0.065, vary(pick(PAL.flowers, rand), rand, 0.08), rand);
    }
  }
}

/** Tür im Wandrahmen bei u: Rahmen, Bretter, Griff, Trittstein; gibt den Platz vor der Tür (Modell-Koordinaten) zurück */
export function door(
  k: Kit,
  u: number,
  y0: number,
  rand: Rand,
  o: { w?: number; h?: number; color?: number; lod?: Lod; arch?: boolean; canopy?: number | null; double?: boolean; z?: number } = {},
): Vector3 {
  k.push(0, 0, o.z ?? 0);
  const p = doorParts(k, u, y0, rand, o);
  k.pop();
  return p;
}

function doorParts(
  k: Kit,
  u: number,
  y0: number,
  rand: Rand,
  o: { w?: number; h?: number; color?: number; lod?: Lod; arch?: boolean; canopy?: number | null; double?: boolean },
): Vector3 {
  const w = o.w ?? 0.82;
  const h = o.h ?? 1.42;
  const dc = vary(o.color ?? PAL.wood, rand, 0.06);
  const fc = vary(PAL.timber, rand, 0.05);
  k.box(u, y0 + h / 2, 0.03, w, h, 0.06, dc);
  if (o.arch) {
    k.push(u, y0 + h, 0.03, 0, Math.PI / 2);
    k.cylinder(0, -0.03, 0, w / 2, w / 2, 0.06, 8, dc);
    k.pop();
  }
  k.box(u, y0 + h + 0.06, 0.06, w + 0.2, 0.12, 0.1, fc);
  for (const s of [-1, 1]) k.box(u + s * (w / 2 + 0.05), y0 + h / 2, 0.06, 0.1, h, 0.1, fc);
  if (o.lod !== 1) {
    const planks = o.double ? 6 : 4;
    for (let p = 1; p < planks; p++) k.box(u - w / 2 + (p / planks) * w, y0 + h / 2, 0.065, 0.025, h - 0.08, 0.02, dc.clone().multiplyScalar(0.78));
    k.box(u, y0 + h * 0.3, 0.07, w - 0.06, 0.06, 0.02, dc.clone().multiplyScalar(0.8));
    k.box(u, y0 + h * 0.75, 0.07, w - 0.06, 0.06, 0.02, dc.clone().multiplyScalar(0.8));
    k.blob(u + (o.double ? 0.08 : w * 0.32), y0 + h * 0.48, 0.09, 0.04, 0.04, 0.03, PAL.gold, rand);
    if (o.double) k.blob(u - 0.08, y0 + h * 0.48, 0.09, 0.04, 0.04, 0.03, PAL.gold, rand);
  }
  // Stufen hinunter zum Boden (Sockelhöhe y0)
  const steps = Math.max(1, Math.round(y0 / 0.17));
  for (let s = 0; s < steps; s++) {
    const top = y0 - 0.02 - (s * y0) / steps;
    k.box(u, (top - 0.45) / 2, 0.2 + s * 0.24, w + 0.34 - s * 0.04, top + 0.45, 0.26 + (s === steps - 1 ? 0.06 : 0), vary(PAL.stoneLight, rand, 0.07), {
      bottom: false,
    });
  }
  if (o.canopy != null) {
    const cc = vary(o.canopy, rand, 0.05);
    k.box(u, y0 + h + 0.32, 0.34, w + 0.6, 0.06, 0.62, cc, { rotX: 0.32 });
    for (const s of [-1, 1]) k.box(u + s * (w / 2 + 0.18), y0 + h + 0.12, 0.42, 0.06, 0.36, 0.06, fc, { rotX: 0.6 });
  }
  return k.point(u, 0, 0.45 + steps * 0.24);
}

/** Laterne (an der Wand mit Halter oder auf einem Pfosten); gibt den Lichtpunkt zurück */
export function lantern(k: Kit, x: number, y: number, z: number, rand: Rand, o: { post?: boolean; lod?: Lod; gold?: boolean } = {}): Vector3 {
  const metal = o.gold ? PAL.gold : PAL.iron;
  if (o.post) {
    k.box(x, y / 2, z, 0.14, y, 0.14, vary(PAL.woodDark, rand, 0.06));
    k.box(x, 0.1, z, 0.3, 0.2, 0.3, vary(PAL.stone[0], rand, 0.06));
    k.box(x + 0.15, y - 0.04, z, 0.4, 0.06, 0.06, metal);
    x += 0.32;
    y -= 0.22;
  } else {
    k.box(x, y + 0.12, z - 0.12, 0.05, 0.05, 0.28, metal);
  }
  k.box(x, y, z, 0.2, 0.26, 0.2, vary(0xffd890, rand, 0.05), { glow: GLOW.lantern });
  if (o.lod !== 1) for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(x + sx * 0.1, y, z + sz * 0.1, 0.03, 0.28, 0.03, metal);
  k.cylinder(x, y + 0.13, z, 0.17, 0.02, 0.14, 4, metal, { phase: Math.PI / 4 });
  k.box(x, y - 0.15, z, 0.16, 0.04, 0.16, metal);
  return k.point(x, y, z);
}

/** Zaun entlang einer Punktfolge (x, z): Pfosten und zwei Latten */
export function fence(k: Kit, pts: [number, number][], y: number, rand: Rand, o: { h?: number; color?: number; lod?: Lod } = {}): void {
  const h = o.h ?? 0.62;
  const c = o.color ?? PAL.woodLight;
  for (const [x, z] of pts) {
    k.box(x, y + h / 2, z, 0.1, h + 0.06, 0.1, vary(c, rand, 0.1));
    if (o.lod !== 1) k.box(x, y + h + 0.04, z, 0.12, 0.05, 0.12, vary(c, rand, 0.1).multiplyScalar(0.85));
  }
  for (let i = 1; i < pts.length; i++) {
    const [x0, z0] = pts[i - 1];
    const [x1, z1] = pts[i];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const rot = Math.atan2(-(z1 - z0), x1 - x0);
    for (const t of o.lod === 1 ? [0.62] : [0.38, 0.75])
      k.box((x0 + x1) / 2, y + h * t, (z0 + z1) / 2, len, 0.07, 0.04, vary(c, rand, 0.1), { rotY: rot });
  }
}

/** Fahnenstange mit Banner (Wappen in Gold) */
export function banner(k: Kit, x: number, y: number, z: number, color: number, rand: Rand, o: { h?: number; lod?: Lod; rotY?: number } = {}): void {
  const h = o.h ?? 2.2;
  k.push(x, y, z, o.rotY ?? 0);
  k.cylinder(0, 0, 0, 0.045, 0.04, h, 6, PAL.woodDark, { smooth: true });
  k.blob(0, h + 0.04, 0, 0.07, 0.07, 0.07, PAL.gold, rand);
  const c = vary(color, rand, 0.04);
  k.box(0.32, h - 0.45, 0, 0.56, 0.8, 0.03, c);
  if (o.lod !== 1) {
    for (const s of [-1, 1]) k.box(0.32 + s * 0.14, h - 0.92, 0, 0.26, 0.16, 0.03, c, { rotZ: s * 0.5 });
    k.blob(0.32, h - 0.42, 0.03, 0.1, 0.1, 0.02, PAL.gold, rand);
  }
  k.pop();
}

/** Leuchtender Kristall (höchste Stufen) */
export function crystal(k: Kit, x: number, y: number, z: number, size: number, rand: Rand): Vector3 {
  k.cylinder(x, y, z, size * 0.35, 0.01, size, 5, 0x9ff2ff, { glow: GLOW.crystal, phase: rand() });
  k.cylinder(x, y - size * 0.3, z, 0.01, size * 0.35, size * 0.3, 5, 0x9ff2ff, { glow: GLOW.crystal, phase: rand() });
  return k.point(x, y + size * 0.3, z);
}

export type PropKind = 'barrel' | 'crate' | 'logs' | 'hay' | 'sacks' | 'firewood' | 'planks' | 'pot' | 'bucket' | 'bush';

/** Kleinkram rund ums Haus */
export function props(k: Kit, kind: PropKind, x: number, y: number, z: number, rotY: number, rand: Rand, lod: Lod = 0): void {
  k.push(x, y, z, rotY);
  switch (kind) {
    case 'barrel': {
      const c = vary(PAL.wood, rand, 0.1);
      k.cylinder(0, 0, 0, 0.24, 0.24, 0.62, lod === 1 ? 6 : 10, c, { smooth: true, capColor: c.clone().multiplyScalar(0.8) });
      if (lod !== 1) for (const t of [0.12, 0.5]) k.cylinder(0, t, 0, 0.255, 0.255, 0.05, 10, PAL.iron, { smooth: true, caps: false });
      break;
    }
    case 'crate': {
      const c = vary(PAL.woodLight, rand, 0.1);
      const s = 0.42 + rand() * 0.12;
      k.box(0, s / 2, 0, s, s, s, c);
      if (lod !== 1) {
        const e = c.clone().multiplyScalar(0.72);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box((sx * s) / 2, s / 2, (sz * s) / 2, 0.05, s + 0.01, 0.05, e);
        k.box(0, s / 2, s / 2 + 0.005, s, 0.05, 0.02, e, { rotZ: 0.75 });
      }
      break;
    }
    case 'logs': {
      const c = vary(PAL.log, rand, 0.1);
      const rows = [3, 2, 1];
      rows.forEach((n, r) => {
        for (let i = 0; i < n; i++) k.log(0, 0.14 + r * 0.24, (i - (n - 1) / 2) * 0.27, 0.13, 1.1 + rand() * 0.2, lod === 1 ? 5 : 7, c, PAL.logEnd);
      });
      break;
    }
    case 'firewood': {
      k.box(0, 0.35, 0, 0.9, 0.7, 0.4, vary(PAL.woodDark, rand, 0.05));
      if (lod !== 1)
        for (let r = 0; r < 3; r++)
          for (let i = 0; i < 5; i++)
            k.box(-0.36 + i * 0.18, 0.12 + r * 0.22, 0.2, 0.16, 0.18, 0.04, vary(PAL.logEnd, rand, 0.15));
      k.box(0, 0.75, 0, 1.02, 0.06, 0.52, vary(PAL.woodDark, rand, 0.05), { rotX: 0.2 });
      break;
    }
    case 'planks': {
      for (let i = 0; i < 5; i++) k.box((rand() - 0.5) * 0.06, 0.05 + i * 0.07, 0, 1.3, 0.06, 0.42, vary(PAL.woodLight, rand, 0.12), { rotY: (rand() - 0.5) * 0.08 });
      break;
    }
    case 'hay': {
      const c = vary(PAL.hay, rand, 0.08);
      k.push(0, 0.32, 0, 0, 0, Math.PI / 2);
      k.cylinder(0, -0.42, 0, 0.32, 0.32, 0.84, lod === 1 ? 6 : 10, c, { smooth: true, capColor: c.clone().multiplyScalar(1.08) });
      k.pop();
      if (lod !== 1) for (const t of [-0.2, 0.2]) k.box(t, 0.32, 0, 0.04, 0.66, 0.66, vary(0xb08a3a, rand, 0.05));
      break;
    }
    case 'sacks': {
      for (let i = 0; i < 3; i++) {
        const sx = (i - 1) * 0.32;
        k.blob(sx, 0.22, (rand() - 0.5) * 0.1, 0.17, 0.22, 0.15, vary(PAL.sack, rand, 0.08), rand);
        if (lod !== 1) k.blob(sx, 0.45, 0, 0.06, 0.05, 0.06, vary(0x9a7a4a, rand, 0.05), rand);
      }
      break;
    }
    case 'pot': {
      k.cylinder(0, 0, 0, 0.16, 0.22, 0.3, 8, vary(0xb5603c, rand, 0.06), { smooth: true });
      k.blob(0, 0.42, 0, 0.24, 0.2, 0.24, vary(PAL.leaf, rand, 0.12), rand);
      if (lod !== 1) for (let f = 0; f < 3; f++) k.blob((rand() - 0.5) * 0.3, 0.52, (rand() - 0.5) * 0.3, 0.06, 0.06, 0.06, pick(PAL.flowers, rand), rand);
      break;
    }
    case 'bucket': {
      k.cylinder(0, 0, 0, 0.13, 0.16, 0.24, 8, vary(PAL.wood, rand, 0.08), { smooth: true });
      k.cylinder(0, 0.18, 0, 0.165, 0.165, 0.03, 8, PAL.iron, { caps: false });
      break;
    }
    case 'bush': {
      k.blob(0, 0.32, 0, 0.42, 0.34, 0.4, vary(PAL.leaf, rand, 0.12), rand);
      k.blob(0.18, 0.46, 0.1, 0.26, 0.22, 0.24, vary(PAL.leafDark, rand, 0.12), rand);
      if (lod !== 1) for (let f = 0; f < 4; f++) k.blob((rand() - 0.5) * 0.6, 0.45 + rand() * 0.15, (rand() - 0.5) * 0.5, 0.06, 0.06, 0.06, pick(PAL.flowers, rand), rand);
      break;
    }
  }
  k.pop();
}
