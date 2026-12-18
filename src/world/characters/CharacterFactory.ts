// Anime-Figuren: ein Mesh mit Skelett je Figur (eine Zeichnung), große Augen mit Iris-Verlauf und Glanzpunkten,
// Frisuren aus einzelnen Strähnen mit Glanzband, Kleidung in Schichten (Kragen, Gürtel, Knöpfe, Schürze …) und Zubehör.
// Gebaut in Einheitsgröße (Scheitel ≈ 1,47, Blick nach +z, linke Hand bei +x) und mit appearance.height skaliert.
// Jede Ecke hängt an genau einem Knochen; aFlat = 1 heißt „flach gemalt“ (Augen, Mund), damit Gesichter klar lesbar bleiben.
import {
  Bone,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  MeshLambertMaterial,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  type Material,
} from 'three';
import type { Appearance } from '../../core/types';
import { clamp, hashString, lerp, mulberry32, smoothstep } from '../../core/rng';

/** Maßstab der Figuren in der Welt: Modelle sind ≈ 1,45 hoch gebaut, draußen ≈ 1,1 – deutlich kleiner als die Häuser */
export const CHARACTER_SCALE = 0.75;

export const BONE_NAMES = ['root', 'hips', 'spine', 'head', 'armL', 'armR', 'legL', 'legR'] as const;
export type BoneName = (typeof BONE_NAMES)[number];
const B: Record<BoneName, number> = { root: 0, hips: 1, spine: 2, head: 3, armL: 4, armR: 5, legL: 6, legR: 7 };

/** Gelenke im Ruhezustand (Einheitsgröße, Weltlage) */
export const JOINTS: Record<BoneName, [number, number, number]> = {
  root: [0, 0, 0],
  hips: [0, 0.55, 0],
  spine: [0, 0.62, 0],
  head: [0, 0.97, 0],
  armL: [0.17, 0.89, 0],
  armR: [-0.17, 0.89, 0],
  legL: [0.08, 0.55, 0],
  legR: [-0.08, 0.55, 0],
};
const PARENT: Record<BoneName, BoneName | null> = {
  root: null,
  hips: 'root',
  spine: 'hips',
  head: 'spine',
  armL: 'spine',
  armR: 'spine',
  legL: 'hips',
  legR: 'hips',
};

export type Expression = 'happy' | 'content' | 'neutral' | 'sad';

/** Gesichtsausdruck aus der Laune (0–100) */
export function expressionFor(mood: number): Expression {
  if (mood >= 75) return 'happy';
  if (mood >= 50) return 'content';
  if (mood >= 25) return 'neutral';
  return 'sad';
}

export interface CharacterOptions {
  /** 0 volle Fassung, 1 sparsame Fassung (Ferne, schwache Geräte) */
  lod?: 0 | 1;
  expression?: Expression;
  material?: Material;
}

export interface CharacterInfo {
  triangles: number;
  /** Ebenen der Augen (Augenweiß, Iris, Pupille, Lidstrich je Auge) */
  eyeLayers: number;
  highlights: number;
  strands: number;
  /** Teilstücke des Glanzbands im Haar */
  shine: number;
  /** Scheitelhöhe (mit Haar und Hut) */
  height: number;
}

// ——— Bausatz ———

const UP = new Vector3(0, 1, 0);

interface Surface {
  c: Vector3;
  r: Vector3;
}

class Rig {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly bone: number[] = [];
  readonly flat: number[] = [];
  /** aktueller Knochen und Flachheit für neue Ecken */
  b = 0;
  f = 0;

  get triangles(): number {
    return this.pos.length / 9;
  }

  private v(p: Vector3, n: Vector3, c: Color): void {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(c.r, c.g, c.b);
    this.bone.push(this.b);
    this.flat.push(this.f);
  }

  tri(a: Vector3, na: Vector3, b: Vector3, nb: Vector3, c: Vector3, nc: Vector3, ca: Color, cb = ca, cc = ca): void {
    this.v(a, na, ca);
    this.v(b, nb, cb);
    this.v(c, nc, cc);
  }

  /** Viereck a-b-c-d (gegen den Uhrzeigersinn von außen gesehen) */
  quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, na: Vector3, nb: Vector3, nc: Vector3, nd: Vector3, col: Color, col2 = col): void {
    this.tri(a, na, b, nb, c, nc, col, col, col2);
    this.tri(a, na, c, nc, d, nd, col, col2, col2);
  }

  /** Ellipsoid (glatt), optional nur dort, wo mask(p) für alle vier Ecken eines Feldes gilt */
  ellipsoid(c: Vector3, r: Vector3, color: Color, seg: number, rings: number, mask?: (p: Vector3) => boolean): number {
    const P: Vector3[][] = [];
    const N: Vector3[][] = [];
    for (let i = 0; i <= rings; i++) {
      const lat = -Math.PI / 2 + (i / rings) * Math.PI;
      const rowP: Vector3[] = [];
      const rowN: Vector3[] = [];
      for (let j = 0; j <= seg; j++) {
        const lon = (j / seg) * Math.PI * 2;
        const x = Math.cos(lat) * Math.sin(lon);
        const y = Math.sin(lat);
        const z = Math.cos(lat) * Math.cos(lon);
        rowP.push(new Vector3(c.x + r.x * x, c.y + r.y * y, c.z + r.z * z));
        rowN.push(new Vector3(x / r.x, y / r.y, z / r.z).normalize());
      }
      P.push(rowP);
      N.push(rowN);
    }
    let n = 0;
    for (let i = 0; i < rings; i++)
      for (let j = 0; j < seg; j++) {
        const a = P[i][j];
        const b = P[i][j + 1];
        const cc = P[i + 1][j + 1];
        const d = P[i + 1][j];
        if (mask && !(mask(a) && mask(b) && mask(cc) && mask(d))) continue;
        this.quad(a, b, cc, d, N[i][j], N[i][j + 1], N[i + 1][j + 1], N[i + 1][j], color);
        n++;
      }
    return n;
  }

  /** Röhre entlang einer Linie mit Radien je Punkt (Gliedmaßen, Zöpfe), Enden geschlossen */
  tube(pts: Vector3[], radii: number[], seg: number, color: Color | Color[], opts: { scaleZ?: number; caps?: boolean } = {}): void {
    const rings: Vector3[][] = [];
    const norms: Vector3[][] = [];
    const sz = opts.scaleZ ?? 1;
    for (let k = 0; k < pts.length; k++) {
      const t = new Vector3().subVectors(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)]).normalize();
      const ref = Math.abs(t.y) > 0.9 ? new Vector3(1, 0, 0) : UP;
      const u = new Vector3().crossVectors(t, ref).normalize();
      const w = new Vector3().crossVectors(u, t).normalize();
      const ring: Vector3[] = [];
      const nr: Vector3[] = [];
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        const dir = new Vector3().addScaledVector(u, Math.cos(a)).addScaledVector(w, Math.sin(a));
        const off = dir.clone().multiplyScalar(radii[k]);
        off.z *= sz;
        ring.push(pts[k].clone().add(off));
        nr.push(new Vector3(dir.x, dir.y, dir.z / Math.max(sz, 1e-3)).normalize());
      }
      rings.push(ring);
      norms.push(nr);
    }
    const colAt = (k: number) => (Array.isArray(color) ? color[Math.min(k, color.length - 1)] : color);
    for (let k = 0; k < pts.length - 1; k++)
      for (let j = 0; j < seg; j++)
        this.quad(rings[k][j], rings[k][j + 1], rings[k + 1][j + 1], rings[k + 1][j], norms[k][j], norms[k][j + 1], norms[k + 1][j + 1], norms[k + 1][j], colAt(k), colAt(k + 1));
    if (opts.caps !== false) {
      for (const [k, sign] of [
        [0, -1],
        [pts.length - 1, 1],
      ] as const) {
        const t = new Vector3().subVectors(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)]).normalize().multiplyScalar(sign);
        for (let j = 0; j < seg; j++) {
          const a = rings[k][j];
          const b = rings[k][j + 1];
          if (sign > 0) this.tri(pts[k], t, a, t, b, t, colAt(k));
          else this.tri(pts[k], t, b, t, a, t, colAt(k));
        }
      }
    }
  }

  /** Drehkörper um die y-Achse durch c: profile [Radius, Höhe] von unten nach oben; mod(θ) verformt den Rand */
  lathe(c: Vector3, profile: [number, number][], seg: number, color: Color | ((y: number) => Color), opts: { scaleZ?: number; mod?: (theta: number, k: number) => number; closeTop?: boolean; closeBottom?: boolean } = {}): void {
    const sz = opts.scaleZ ?? 1;
    const segN: [number, number][] = [];
    for (let k = 0; k < profile.length - 1; k++) {
      const dr = profile[k + 1][0] - profile[k][0];
      const dy = profile[k + 1][1] - profile[k][1];
      const l = Math.hypot(dr, dy) || 1;
      segN.push([dy / l, -dr / l]);
    }
    const vn = profile.map((_, k) => {
      const a = segN[Math.max(0, k - 1)];
      const b = segN[Math.min(segN.length - 1, k)];
      const x = a[0] + b[0];
      const y = a[1] + b[1];
      const l = Math.hypot(x, y) || 1;
      return [x / l, y / l] as [number, number];
    });
    const colOf = (y: number) => (typeof color === 'function' ? color(y) : color);
    const P = profile.map(([r, y], k) => {
      const row: Vector3[] = [];
      for (let j = 0; j <= seg; j++) {
        const th = (j / seg) * Math.PI * 2;
        const m = opts.mod ? opts.mod(th, k) : 1;
        row.push(new Vector3(c.x + Math.sin(th) * r * m, c.y + y, c.z + Math.cos(th) * r * m * sz));
      }
      return row;
    });
    const Nn = profile.map((_, k) => {
      const row: Vector3[] = [];
      for (let j = 0; j <= seg; j++) {
        const th = (j / seg) * Math.PI * 2;
        row.push(new Vector3(Math.sin(th) * vn[k][0], vn[k][1], (Math.cos(th) * vn[k][0]) / Math.max(sz, 1e-3)).normalize());
      }
      return row;
    });
    for (let k = 0; k < profile.length - 1; k++)
      for (let j = 0; j < seg; j++)
        this.quad(P[k][j], P[k][j + 1], P[k + 1][j + 1], P[k + 1][j], Nn[k][j], Nn[k][j + 1], Nn[k + 1][j + 1], Nn[k + 1][j], colOf(profile[k][1]), colOf(profile[k + 1][1]));
    const cap = (k: number, up: boolean) => {
      const ctr = new Vector3(c.x, c.y + profile[k][1], c.z);
      const n = up ? UP : new Vector3(0, -1, 0);
      for (let j = 0; j < seg; j++) {
        if (up) this.tri(ctr, n, P[k][j], n, P[k][j + 1], n, colOf(profile[k][1]));
        else this.tri(ctr, n, P[k][j + 1], n, P[k][j], n, colOf(profile[k][1]));
      }
    };
    if (opts.closeTop) cap(profile.length - 1, true);
    if (opts.closeBottom) cap(0, false);
  }

  /** Quader (für Riemen, Schürzen, Brillenstege), um x gekippt */
  box(c: Vector3, s: Vector3, color: Color, rotX = 0, rotY = 0): void {
    const corner = (x: number, y: number, z: number) => {
      const p = new Vector3(x * s.x * 0.5, y * s.y * 0.5, z * s.z * 0.5);
      p.applyAxisAngle(new Vector3(1, 0, 0), rotX).applyAxisAngle(UP, rotY);
      return p.add(c);
    };
    const dirs: [Vector3, number[][]][] = [
      [new Vector3(0, 0, 1), [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
      [new Vector3(0, 0, -1), [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]],
      [new Vector3(1, 0, 0), [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]],
      [new Vector3(-1, 0, 0), [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]],
      [new Vector3(0, 1, 0), [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]],
      [new Vector3(0, -1, 0), [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]],
    ];
    for (const [n0, q] of dirs) {
      const n = n0.clone().applyAxisAngle(new Vector3(1, 0, 0), rotX).applyAxisAngle(UP, rotY);
      const [a, b, cc, d] = q.map(([x, y, z]) => corner(x, y, z));
      this.quad(a, b, cc, d, n, n, n, n, color);
    }
  }

  /** Punkt auf der Vorderseite eines Ellipsoids über (x, y), um `off` entlang der Normale angehoben */
  onSurface(s: Surface, x: number, y: number, off: number): [Vector3, Vector3] {
    const qx = (x - s.c.x) / s.r.x;
    const qy = (y - s.c.y) / s.r.y;
    const qz = Math.sqrt(Math.max(0.02, 1 - qx * qx - qy * qy));
    const p = new Vector3(x, y, s.c.z + s.r.z * qz);
    const n = new Vector3(qx / s.r.x, qy / s.r.y, qz / s.r.z).normalize();
    return [p.addScaledVector(n, off), n];
  }

  /** Aufgemalte Fläche (Fächer vom Mittelpunkt) auf der Kopfvorderseite */
  decal(s: Surface, shape: [number, number][], off: number, color: Color | ((x: number, y: number) => Color)): void {
    let cx = 0;
    let cy = 0;
    for (const [x, y] of shape) {
      cx += x;
      cy += y;
    }
    cx /= shape.length;
    cy /= shape.length;
    const colOf = (x: number, y: number) => (typeof color === 'function' ? color(x, y) : color);
    const [pc, nc] = this.onSurface(s, cx, cy, off);
    for (let k = 0; k < shape.length; k++) {
      const [x0, y0] = shape[k];
      const [x1, y1] = shape[(k + 1) % shape.length];
      const [p0, n0] = this.onSurface(s, x0, y0, off);
      const [p1, n1] = this.onSurface(s, x1, y1, off);
      this.tri(pc, nc, p0, n0, p1, n1, colOf(cx, cy), colOf(x0, y0), colOf(x1, y1));
    }
  }

  /** Aufgemalter Strich entlang einer Mittellinie mit halben Breiten je Punkt */
  band(s: Surface, line: [number, number][], half: number[], off: number, color: Color): void {
    const L: Vector3[] = [];
    const R: Vector3[] = [];
    const NL: Vector3[] = [];
    const NR: Vector3[] = [];
    for (let k = 0; k < line.length; k++) {
      const a = line[Math.max(0, k - 1)];
      const b = line[Math.min(line.length - 1, k + 1)];
      let tx = b[0] - a[0];
      let ty = b[1] - a[1];
      const l = Math.hypot(tx, ty) || 1;
      tx /= l;
      ty /= l;
      const [x, y] = line[k];
      const h = half[Math.min(k, half.length - 1)];
      const [pl, nl] = this.onSurface(s, x - ty * h, y + tx * h, off);
      const [pr, nr] = this.onSurface(s, x + ty * h, y - tx * h, off);
      L.push(pl);
      R.push(pr);
      NL.push(nl);
      NR.push(nr);
    }
    for (let k = 0; k < line.length - 1; k++) {
      // Wicklung nach außen (Normale zeigt vom Kopf weg)
      const n = NL[k];
      const e1 = new Vector3().subVectors(R[k], L[k]);
      const e2 = new Vector3().subVectors(L[k + 1], L[k]);
      const face = new Vector3().crossVectors(e1, e2);
      if (face.dot(n) >= 0) this.quad(L[k], R[k], R[k + 1], L[k + 1], NL[k], NR[k], NR[k + 1], NL[k + 1], color);
      else this.quad(L[k], L[k + 1], R[k + 1], R[k], NL[k], NL[k + 1], NR[k + 1], NR[k], color);
    }
  }

  /**
   * Haarsträhne: flaches, sich verjüngendes Band mit Dicke, das von `root` in Richtung `dir` wächst, von der Schwerkraft
   * gebogen wird und außerhalb der Kopfhülle `avoid` bleibt.
   */
  strand(root: Vector3, dir: Vector3, len: number, width: number, color: Color, avoid: Surface, opts: { grav?: number; segs?: number; thick?: number; curl?: Vector3; out?: number } = {}): void {
    const segs = opts.segs ?? 4;
    const grav = opts.grav ?? 0.9;
    const thick = opts.thick ?? 0.022;
    const step = len / segs;
    const pts: Vector3[] = [root.clone()];
    let d = dir.clone().normalize();
    for (let s = 1; s <= segs; s++) {
      d.addScaledVector(UP, -grav * step * 4).normalize();
      if (opts.curl) d.addScaledVector(opts.curl, step * 3).normalize();
      const p = pts[s - 1].clone().addScaledVector(d, step);
      // außerhalb der Kopfhülle halten
      const q = new Vector3((p.x - avoid.c.x) / avoid.r.x, (p.y - avoid.c.y) / avoid.r.y, (p.z - avoid.c.z) / avoid.r.z);
      const ql = q.length();
      const keep = 1.02 + (opts.out ?? 0) * (s / segs);
      if (ql < keep) {
        q.multiplyScalar(keep / Math.max(ql, 1e-4));
        p.set(avoid.c.x + q.x * avoid.r.x, avoid.c.y + q.y * avoid.r.y, avoid.c.z + q.z * avoid.r.z);
      }
      d = p.clone().sub(pts[s - 1]).normalize();
      pts.push(p);
    }
    const inner = color.clone().multiplyScalar(0.72);
    const edge = color.clone().multiplyScalar(0.88);
    const sec = pts.map((p, k) => {
      const t = new Vector3().subVectors(pts[Math.min(k + 1, segs)], pts[Math.max(k - 1, 0)]).normalize();
      const o = new Vector3().subVectors(p, avoid.c).normalize();
      const side = new Vector3().crossVectors(t, o);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      side.normalize();
      const out = new Vector3().crossVectors(side, t).normalize();
      if (out.dot(o) < 0) out.negate();
      const w = width * 0.5 * Math.pow(1 - k / segs, 0.75);
      const th = thick * 0.5 * (1 - (0.6 * k) / segs);
      return {
        o: out,
        s: side,
        fl: p.clone().addScaledVector(side, -w).addScaledVector(out, th),
        fr: p.clone().addScaledVector(side, w).addScaledVector(out, th),
        bl: p.clone().addScaledVector(side, -w).addScaledVector(out, -th),
        br: p.clone().addScaledVector(side, w).addScaledVector(out, -th),
      };
    });
    for (let k = 0; k < segs; k++) {
      const a = sec[k];
      const b = sec[k + 1];
      const no = a.o;
      const ni = a.o.clone().negate();
      const nsr = a.s;
      const nsl = a.s.clone().negate();
      this.orient(a.fl, a.fr, b.fr, b.fl, no, color);
      this.orient(a.br, a.bl, b.bl, b.br, ni, inner);
      this.orient(a.fr, a.br, b.br, b.fr, nsr, edge);
      this.orient(a.bl, a.fl, b.fl, b.bl, nsl, edge);
    }
  }

  /** Viereck, das zur Normale n hin zeigt (Wicklung wird passend gewählt) */
  orient(a: Vector3, b: Vector3, c: Vector3, d: Vector3, n: Vector3, color: Color): void {
    const face = new Vector3().crossVectors(new Vector3().subVectors(b, a), new Vector3().subVectors(d, a));
    if (face.dot(n) >= 0) this.quad(a, b, c, d, n, n, n, n, color);
    else this.quad(a, d, c, b, n, n, n, n, color);
  }

  geometry(scale: number): BufferGeometry {
    const g = new BufferGeometry();
    const pos = new Float32Array(this.pos.length);
    for (let k = 0; k < pos.length; k++) pos[k] = this.pos[k] * scale;
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    const n = this.bone.length;
    const idx = new Uint16Array(n * 4);
    const w = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) {
      idx[k * 4] = this.bone[k];
      w[k * 4] = 1;
    }
    g.setAttribute('skinIndex', new Uint16BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(w, 4));
    g.setAttribute('aFlat', new Float32BufferAttribute(this.flat, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

// ——— Farben ———

const col = (hex: number) => new Color().setHex(hex);
const mix = (a: Color, b: Color | number, t: number) => a.clone().lerp(typeof b === 'number' ? col(b) : b, t);
const SHOE = 0x5a3a2a;
const WHITE_CLOTH = 0xfaf6ea;
const LASH = 0x2a1a16;

function ellipse(cx: number, cy: number, w: number, h: number, n: number, rot = 0): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const x = Math.cos(a) * w * 0.5;
    const y = Math.sin(a) * h * 0.5;
    out.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
  }
  return out;
}

// ——— Kopf und Gesicht ———

const HEAD: Surface = { c: new Vector3(0, 1.2, 0), r: new Vector3(0.245, 0.232, 0.232) };
/** Haar-Hülle (etwas größer als der Kopf) */
const CAP: Surface = { c: new Vector3(0, 1.214, -0.008), r: new Vector3(0.268, 0.258, 0.262) };

interface Counters {
  eyeLayers: number;
  highlights: number;
  strands: number;
  shine: number;
  top: number;
}

function face(rig: Rig, a: Appearance, expr: Expression, lod: 0 | 1, cnt: Counters): void {
  const skin = col(a.skin);
  const eye = col(a.eyes);
  const brow = col(a.hair).multiplyScalar(0.55);
  const n = lod === 0 ? 16 : 9;
  rig.f = 1;
  for (const side of [1, -1]) {
    const ex = 0.093 * side;
    const ey = 1.168;
    const outer = side; // äußerer Augenwinkel zeigt von der Nase weg
    if (expr === 'happy') {
      // geschlossene, lachende Augen (^^)
      rig.band(HEAD, [[ex - 0.036, ey - 0.012], [ex - 0.018, ey + 0.008], [ex, ey + 0.014], [ex + 0.018, ey + 0.008], [ex + 0.036, ey - 0.012]], [0.004, 0.007, 0.008, 0.007, 0.004], 0.006, col(LASH));
      cnt.eyeLayers += 1;
    } else {
      const sw = 0.088;
      const sh = expr === 'sad' ? 0.094 : 0.104;
      // Augenweiß
      rig.decal(HEAD, ellipse(ex, ey, sw, sh, n), 0.003, col(0xf9fbff));
      // Iris mit Verlauf: oben dunkel, unten hell
      const iy = ey - 0.006;
      const ih = sh - 0.014;
      rig.decal(HEAD, ellipse(ex, iy, 0.068, ih, n), 0.0045, (_x, y) => {
        const t = clamp((y - (iy - ih / 2)) / ih, 0, 1);
        return t > 0.55 ? mix(eye, eye.clone().multiplyScalar(0.42), (t - 0.55) / 0.45) : mix(eye, 0xffffff, (0.55 - t) * 0.6);
      });
      // Pupille
      if (lod === 0) rig.decal(HEAD, ellipse(ex, iy + 0.004, 0.03, 0.048, 10), 0.006, eye.clone().multiplyScalar(0.16));
      // Lidstrich oben mit Wimpernschwung nach außen
      const top = ey + sh / 2;
      const ix = ex - outer * (sw / 2 + 0.004);
      const ox = ex + outer * (sw / 2 + 0.006);
      rig.band(
        HEAD,
        [
          [ix, top - 0.012],
          [ex - outer * 0.022, top - 0.002],
          [ex + outer * 0.018, top - 0.001],
          [ox, top - 0.012],
          [ox + outer * 0.016, top - (expr === 'sad' ? 0.02 : 0.002)],
        ],
        [0.003, 0.007, 0.008, 0.007, 0.003],
        0.0075,
        col(LASH),
      );
      // Unterlid (kurzer Strich außen)
      if (lod === 0) rig.band(HEAD, [[ex + outer * 0.012, ey - sh / 2 + 0.002], [ex + outer * 0.04, ey - sh / 2 + 0.012]], [0.0022, 0.0018], 0.0062, col(LASH).lerp(skin, 0.35));
      cnt.eyeLayers += lod === 0 ? 4 : 3;
      // Glanzpunkte (bei beiden Augen auf derselben Seite)
      rig.decal(HEAD, ellipse(ex - 0.015, iy + 0.021, 0.029, 0.029, lod === 0 ? 10 : 6), 0.0085, col(0xffffff));
      cnt.highlights++;
      if (lod === 0) {
        rig.decal(HEAD, ellipse(ex + 0.014, iy - 0.022, 0.013, 0.013, 6), 0.0085, col(0xffffff));
        cnt.highlights++;
      }
    }
    // Augenbrauen (Stimmung über die Neigung)
    const by = ey + 0.084;
    const inner = expr === 'sad' ? 0.016 : expr === 'happy' ? 0.004 : 0;
    const outerY = expr === 'sad' ? -0.01 : expr === 'happy' ? 0.006 : 0;
    rig.band(HEAD, [[ex - outer * 0.032, by + inner], [ex, by + 0.007], [ex + outer * 0.036, by + outerY]], [0.004, 0.0055, 0.0035], 0.004, brow);
  }
  // Mund
  const mouth = col(0x7a3030);
  if (expr === 'happy') {
    const shape: [number, number][] = [[-0.03, 1.081], [0.03, 1.081]];
    for (let k = 1; k < 8; k++) {
      const t = k / 8;
      shape.push([0.03 * Math.cos(t * Math.PI), 1.081 - 0.026 * Math.sin(t * Math.PI)]);
    }
    rig.decal(HEAD, shape, 0.004, col(0x6a2228));
    rig.decal(HEAD, ellipse(0, 1.064, 0.032, 0.012, 8), 0.005, col(0xe86a6a));
  } else if (expr === 'content') {
    rig.band(HEAD, [[-0.024, 1.081], [-0.01, 1.073], [0.01, 1.073], [0.024, 1.081]], [0.0035, 0.0045, 0.0045, 0.0035], 0.004, mouth);
  } else if (expr === 'neutral') {
    rig.band(HEAD, [[-0.017, 1.076], [0.017, 1.076]], [0.004, 0.004], 0.004, mouth);
  } else {
    rig.band(HEAD, [[-0.021, 1.069], [0, 1.077], [0.021, 1.069]], [0.0035, 0.0045, 0.0035], 0.004, mouth);
  }
  // Wangenröte und Nase
  if (lod === 0) {
    rig.f = 0.6;
    const blush = mix(skin, 0xff7f90, expr === 'sad' ? 0.25 : 0.5);
    for (const side of [1, -1]) rig.decal(HEAD, ellipse(0.128 * side, 1.108, 0.052, 0.022, 10), 0.002, blush);
    rig.f = 0.8;
    rig.decal(HEAD, ellipse(0, 1.118, 0.012, 0.008, 6), 0.002, skin.clone().multiplyScalar(0.82));
  }
  rig.f = 0;
}

// ——— Haare ———

function capPoint(az: number, el: number, s: Surface = CAP): Vector3 {
  return new Vector3(s.c.x + s.r.x * Math.cos(el) * Math.sin(az), s.c.y + s.r.y * Math.sin(el), s.c.z + s.r.z * Math.cos(el) * Math.cos(az));
}

/** Richtung „den Kopf hinunter“ entlang des Längenkreises, etwas nach außen */
function downDir(az: number, el: number, out = 0.25): Vector3 {
  const d = new Vector3(CAP.r.x * Math.sin(el) * Math.sin(az), -CAP.r.y * Math.cos(el), CAP.r.z * Math.sin(el) * Math.cos(az)).normalize();
  const o = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  return d.addScaledVector(o, out).normalize();
}

function hair(rig: Rig, a: Appearance, lod: 0 | 1, cnt: Counters): void {
  const hairC = col(a.hair);
  const rand = mulberry32(hashString(`hair:${a.hair}:${a.hairStyle}:${a.skin}`));
  const tint = () => hairC.clone().multiplyScalar(0.94 + rand() * 0.12);
  const style = a.hairStyle;
  rig.b = B.head;
  // Hülle: vorne Stirn frei, hinten je nach Frisur bis in den Nacken
  const back = style === 2 || style === 7 ? 0.99 : style === 1 ? 1.08 : 1.05;
  const line = (p: Vector3) => {
    const t = Math.abs(Math.atan2(p.x - CAP.c.x, p.z - CAP.c.z)) / Math.PI;
    return lerp(1.292, back, smoothstep(0.18, 0.72, t));
  };
  const seg = lod === 0 ? 22 : 12;
  rig.ellipsoid(CAP.c, CAP.r, hairC, seg, lod === 0 ? 16 : 9, (p) => p.y >= line(p) - 0.004);
  cnt.top = Math.max(cnt.top, CAP.c.y + CAP.r.y);
  // Glanzband: gezackter heller Ring über Stirn und Seiten
  const shineCol = mix(hairC, 0xffffff, 0.42);
  rig.f = 0.5;
  const lat0 = 0.66;
  const pieces = lod === 0 ? 22 : 10;
  for (let k = 0; k < pieces; k++) {
    if (k % 4 === 3) continue;
    const az0 = -2.0 + (k / pieces) * 4.0;
    const az1 = -2.0 + ((k + 0.92) / pieces) * 4.0;
    const drop = k % 2 ? 0.1 : 0.16;
    const S: Surface = { c: CAP.c, r: CAP.r.clone().multiplyScalar(1.018) };
    const p0 = capPoint(az0, lat0 + 0.05, S);
    const p1 = capPoint(az1, lat0 + 0.05, S);
    const p2 = capPoint((az0 + az1) / 2, lat0 - drop, S);
    const n = new Vector3().subVectors(capPoint((az0 + az1) / 2, lat0), CAP.c).normalize();
    rig.orient(p0, p1, p2, p2, n, shineCol);
    cnt.shine++;
  }
  rig.f = 0;
  const strand = (az: number, el: number, len: number, w: number, o: { grav?: number; out?: number; dir?: Vector3; curl?: Vector3; push?: number } = {}) => {
    const root = capPoint(az, el);
    const dir = o.dir ?? downDir(az, el, o.push ?? 0.25);
    rig.strand(root, dir, len * (0.92 + rand() * 0.16), w, tint(), CAP, { grav: o.grav ?? 0.9, segs: lod === 0 ? 4 : 2, out: o.out, curl: o.curl });
    cnt.strands++;
  };
  const fringe = (count: number, len: number, w: number, spiky = false) => {
    for (let k = 0; k < count; k++) {
      const t = count === 1 ? 0.5 : k / (count - 1);
      const az = lerp(-0.85, 0.85, t);
      strand(az, 0.36, len * (k % 2 ? 0.86 : 1.06), w, { grav: spiky ? 0.3 : 0.75, push: 0.32 });
    }
  };
  const sides = (len: number, w: number, n = 2) => {
    for (const s of [1, -1]) for (let k = 0; k < n; k++) strand(s * (1.22 + k * 0.26), 0.22, len * (1 - k * 0.12), w, { push: 0.12 });
  };
  const backs = (count: number, len: number, w: number, spread = 1.7) => {
    for (let k = 0; k < count; k++) {
      const t = count === 1 ? 0.5 : k / (count - 1);
      strand(Math.PI + lerp(-spread / 2, spread / 2, t) * 1.6, 0.28, len, w, { push: 0.08, grav: 1.1 });
    }
  };
  const crown = (count: number, len: number) => {
    for (let k = 0; k < count; k++) {
      const az = lerp(-0.9, 0.9, count === 1 ? 0.5 : k / (count - 1));
      strand(az * 0.6, 1.25, len, 0.09, { dir: downDir(az, 1.0, 0.05), grav: 0.5 });
    }
  };
  const L = lod === 0;
  switch (style) {
    case 1: {
      // strubbelig: Stacheln in alle Richtungen
      fringe(L ? 6 : 3, 0.13, 0.085, true);
      const spikes = L ? 12 : 6;
      for (let k = 0; k < spikes; k++) {
        const az = (k / spikes) * Math.PI * 2;
        const el = 0.55 + (k % 3) * 0.3;
        const o = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el) + 0.35, Math.cos(az) * Math.cos(el)).normalize();
        strand(az, el, 0.15, 0.09, { dir: o, grav: -0.25 });
      }
      sides(0.14, 0.07, 1);
      break;
    }
    case 2:
      // lang und offen
      fringe(L ? 6 : 3, 0.15, 0.085);
      crown(L ? 4 : 2, 0.2);
      sides(0.42, 0.075, L ? 2 : 1);
      backs(L ? 9 : 4, 0.62, 0.11);
      break;
    case 3: {
      // ein Zopf
      fringe(L ? 6 : 3, 0.14, 0.085);
      crown(L ? 4 : 2, 0.2);
      sides(0.17, 0.07, 1);
      backs(L ? 5 : 3, 0.16, 0.1);
      braid(rig, [new Vector3(0, 1.1, -0.255), new Vector3(0, 0.95, -0.27), new Vector3(0, 0.8, -0.25), new Vector3(0, 0.66, -0.22)], 0.052, hairC, a, lod, cnt);
      break;
    }
    case 4:
      // zwei Zöpfe
      fringe(L ? 6 : 3, 0.14, 0.085);
      crown(L ? 4 : 2, 0.2);
      backs(L ? 5 : 3, 0.15, 0.1);
      for (const s of [1, -1])
        braid(rig, [new Vector3(s * 0.2, 1.13, -0.13), new Vector3(s * 0.245, 1.0, -0.12), new Vector3(s * 0.25, 0.86, -0.1), new Vector3(s * 0.24, 0.74, -0.08)], 0.045, hairC, a, lod, cnt);
      break;
    case 5: {
      // Dutt
      fringe(L ? 5 : 3, 0.13, 0.085);
      crown(L ? 4 : 2, 0.22);
      sides(0.16, 0.06, 1);
      backs(L ? 5 : 3, 0.14, 0.1);
      rig.ellipsoid(new Vector3(0, 1.42, -0.14), new Vector3(0.105, 0.095, 0.1), hairC.clone().multiplyScalar(0.96), L ? 12 : 7, L ? 8 : 5);
      rig.lathe(new Vector3(0, 1.33, -0.14), [[0.07, 0.0], [0.072, 0.03]], 10, col(0xd04a4a), { scaleZ: 1 });
      cnt.top = Math.max(cnt.top, 1.42 + 0.095);
      break;
    }
    case 6: {
      // Pferdeschwanz
      fringe(L ? 6 : 3, 0.14, 0.085);
      crown(L ? 4 : 2, 0.22);
      sides(0.16, 0.065, 1);
      backs(L ? 4 : 2, 0.13, 0.1);
      const tie = new Vector3(0, 1.3, -0.262);
      rig.ellipsoid(tie, new Vector3(0.04, 0.035, 0.03), col(0xd04a4a), 8, 5);
      for (let k = 0; k < (L ? 5 : 3); k++) {
        const off = (k - 2) * 0.018;
        rig.strand(tie.clone().add(new Vector3(off, 0, -0.01)), new Vector3(off * 2, 0.3, -0.75), 0.48, 0.085, tint(), CAP, { grav: 1.5, segs: L ? 5 : 3, out: 0.06 });
        cnt.strands++;
      }
      break;
    }
    case 7:
      // Bob: gleichmäßig bis zum Kinn, gerader Pony
      fringe(L ? 7 : 4, 0.13, 0.08);
      crown(L ? 4 : 2, 0.2);
      for (let k = 0; k < (L ? 12 : 6); k++) {
        const az = 1.0 + (k / ((L ? 12 : 6) - 1)) * (Math.PI * 2 - 2.0);
        strand(az, 0.24, 0.25, 0.105, { push: 0.1, curl: new Vector3(-Math.sin(az), 0, -Math.cos(az)).multiplyScalar(0.5) });
      }
      break;
    default:
      // kurz
      fringe(L ? 5 : 3, 0.13, 0.09);
      crown(L ? 4 : 2, 0.2);
      sides(0.15, 0.07, 1);
      backs(L ? 5 : 3, 0.14, 0.1);
  }
}

function braid(rig: Rig, path: Vector3[], r: number, hairC: Color, a: Appearance, lod: 0 | 1, cnt: Counters): void {
  const links = lod === 0 ? 8 : 4;
  for (let k = 0; k < links; k++) {
    const t = k / (links - 1);
    const seg = Math.min(path.length - 2, Math.floor(t * (path.length - 1)));
    const lt = t * (path.length - 1) - seg;
    const p = path[seg].clone().lerp(path[seg + 1], lt);
    p.x += (k % 2 ? 1 : -1) * r * 0.22;
    const rr = r * (1 - t * 0.35);
    rig.ellipsoid(p, new Vector3(rr, rr * 1.15, rr * 0.9), hairC.clone().multiplyScalar(k % 2 ? 0.9 : 1), lod === 0 ? 9 : 6, lod === 0 ? 6 : 4);
  }
  const end = path[path.length - 1];
  rig.ellipsoid(end.clone().add(new Vector3(0, -0.01, 0)), new Vector3(r * 0.55, r * 0.35, r * 0.55), col(a.bottom === 0xd04a4a ? 0x3f6fc4 : 0xd04a4a), 8, 4);
  // Quaste
  rig.strand(end.clone().add(new Vector3(0, -0.02, 0)), new Vector3(0, -1, 0.05), 0.08, r * 1.3, hairC, { c: end, r: new Vector3(0.001, 0.001, 0.001) }, { grav: 0.2, segs: 2 });
  cnt.strands += 1;
}

// ——— Körper und Kleidung ———

function body(rig: Rig, a: Appearance, lod: 0 | 1): void {
  const skin = col(a.skin);
  const top = col(a.top);
  const bottom = col(a.bottom);
  const shoe = col(SHOE);
  const white = col(WHITE_CLOTH);
  const o = a.outfit;
  const seg = lod === 0 ? 12 : 7;
  const dress = o === 1 || o === 3;
  const robe = o === 4;
  const shirt = o === 5 ? mix(white, top, 0.12) : top;
  // Beine und Schuhe
  for (const s of [1, -1]) {
    rig.b = s > 0 ? B.legL : B.legR;
    const hip = new Vector3(0.075 * s, 0.56, 0);
    const knee = new Vector3(0.082 * s, 0.31, 0.008);
    const ankle = new Vector3(0.085 * s, 0.1, 0);
    if (dress) {
      rig.tube([hip, knee], [0.058, 0.05], seg, skin, { caps: false });
      rig.tube([knee, ankle], [0.05, 0.042], seg, white, { caps: false });
    } else {
      const trousers = robe ? bottom.clone().multiplyScalar(0.7) : bottom;
      rig.tube([hip, knee, ankle], [0.064, 0.056, 0.05], seg, trousers, { caps: false });
      if (lod === 0) rig.lathe(new Vector3(ankle.x, 0, 0), [[0.054, 0.1], [0.056, 0.13]], seg, trousers.clone().multiplyScalar(0.85));
    }
    rig.ellipsoid(new Vector3(0.086 * s, 0.048, 0.028), new Vector3(0.058, 0.05, 0.097), shoe, lod === 0 ? 10 : 6, lod === 0 ? 6 : 4);
  }
  // Becken, Rock, Gewand
  rig.b = B.hips;
  rig.lathe(new Vector3(0, 0, 0), [[0.1, 0.5], [0.132, 0.54], [0.136, 0.6], [0.128, 0.645]], seg, dress ? skin : robe ? top : bottom, { scaleZ: 0.8, closeBottom: true });
  if (dress) {
    const skirt = o === 1 ? top : bottom;
    rig.lathe(new Vector3(0, 0, 0), [[0.275, 0.3], [0.21, 0.46], [0.15, 0.6], [0.138, 0.655]], lod === 0 ? 18 : 9, skirt, {
      scaleZ: 0.85,
      mod: (th, k) => (k === 0 ? 1 + 0.045 * Math.cos(th * 9) : 1),
    });
    if (o === 3) {
      // Schürze vorn und Schleife
      const apron = col(0xfaf3e6);
      rig.box(new Vector3(0, 0.47, 0.205), new Vector3(0.22, 0.31, 0.012), apron, -0.36);
      if (lod === 0) rig.box(new Vector3(0, 0.33, 0.258), new Vector3(0.2, 0.025, 0.014), mix(apron, 0xd04a4a, 0.6), -0.36);
    }
  }
  if (robe) {
    rig.lathe(new Vector3(0, 0, 0), [[0.29, 0.12], [0.23, 0.38], [0.165, 0.6], [0.14, 0.66]], lod === 0 ? 16 : 9, top, { scaleZ: 0.85 });
    if (lod === 0) rig.box(new Vector3(0, 0.25, 0.235), new Vector3(0.03, 0.26, 0.012), mix(top, 0xffffff, 0.35), -0.24);
  }
  // Rumpf
  rig.b = B.spine;
  rig.lathe(new Vector3(0, 0, 0), [[0.124, 0.6], [0.134, 0.68], [0.15, 0.78], [0.148, 0.86], [0.112, 0.915], [0.05, 0.95]], seg, shirt, { scaleZ: 0.74 });
  // Hals und Kragen
  rig.tube([new Vector3(0, 0.89, -0.005), new Vector3(0, 1.0, -0.012)], [0.047, 0.045], lod === 0 ? 10 : 6, skin, { caps: false });
  if (!robe) rig.lathe(new Vector3(0, 0, 0.004), [[0.062, 0.9], [0.071, 0.93]], seg, o === 0 || o === 2 ? white : mix(top, 0xffffff, 0.45), { scaleZ: 0.85 });
  else rig.lathe(new Vector3(0, 0, 0), [[0.07, 0.88], [0.08, 0.935]], seg, mix(bottom, 0xffffff, 0.15), { scaleZ: 0.85 });
  // Gürtel / Schärpe
  rig.lathe(new Vector3(0, 0, 0), [[0.129, 0.615], [0.131, 0.655]], seg, robe ? bottom : o === 3 ? mix(col(0xfaf3e6), 0xd04a4a, 0.6) : col(0x4a3426), { scaleZ: 0.76 });
  if (lod === 0) {
    if (o === 0) for (let k = 0; k < 3; k++) rig.ellipsoid(new Vector3(0, 0.7 + k * 0.065, 0.104 + k * 0.004), new Vector3(0.011, 0.011, 0.006), white, 6, 4);
    if (o === 0 || robe) rig.ellipsoid(new Vector3(0.02, 0.632, 0.098), new Vector3(0.024, 0.02, 0.008), col(0xd9b04a), 6, 4);
  }
  if (o === 2) {
    // Latz mit Trägern und Knöpfen
    rig.box(new Vector3(0, 0.73, 0.1), new Vector3(0.17, 0.17, 0.02), bottom, -0.08);
    for (const s of [1, -1]) {
      rig.box(new Vector3(0.062 * s, 0.85, 0.06), new Vector3(0.035, 0.11, 0.08), bottom, -0.75);
      rig.box(new Vector3(0.062 * s, 0.82, -0.08), new Vector3(0.035, 0.18, 0.015), bottom, 0.18);
      if (lod === 0) rig.ellipsoid(new Vector3(0.062 * s, 0.795, 0.11), new Vector3(0.013, 0.013, 0.007), col(0xd9b04a), 6, 4);
    }
  }
  if (o === 3) rig.box(new Vector3(0, 0.75, 0.105), new Vector3(0.15, 0.15, 0.012), col(0xfaf3e6), -0.12);
  if (o === 5) {
    // offene Weste über dem Hemd
    for (const s of [1, -1]) rig.box(new Vector3(0.07 * s, 0.76, 0.098), new Vector3(0.085, 0.28, 0.016), top, -0.06, 0.25 * s);
    rig.box(new Vector3(0, 0.76, -0.103), new Vector3(0.2, 0.28, 0.014), top, 0.04);
    if (lod === 0) for (let k = 0; k < 3; k++) rig.ellipsoid(new Vector3(0.035, 0.7 + k * 0.06, 0.114), new Vector3(0.009, 0.009, 0.006), col(0xd9b04a), 6, 4);
  }
  // Arme
  for (const s of [1, -1]) {
    rig.b = s > 0 ? B.armL : B.armR;
    const sleeve = o === 5 ? white : top;
    const sh = new Vector3(0.17 * s, 0.888, 0);
    const el = new Vector3(0.205 * s, 0.665, 0.006);
    const wr = new Vector3(0.215 * s, 0.505, 0.012);
    rig.ellipsoid(sh, new Vector3(0.058, 0.058, 0.055), sleeve, lod === 0 ? 10 : 6, lod === 0 ? 7 : 4);
    if (robe) {
      rig.tube([sh, el, wr.clone().add(new Vector3(0, 0.02, 0))], [0.054, 0.066, 0.078], seg, top, { caps: false });
    } else {
      rig.tube([sh, el], [0.052, 0.046], seg, sleeve, { caps: false });
      if (lod === 0) rig.lathe(new Vector3(el.x, 0, el.z), [[0.048, el.y - 0.012], [0.05, el.y + 0.012]], seg, mix(sleeve, 0xffffff, 0.3));
      rig.tube([el, wr], [0.04, 0.035], seg, o === 4 || o === 1 ? sleeve : skin, { caps: false });
    }
    rig.ellipsoid(new Vector3(0.219 * s, 0.468, 0.014), new Vector3(0.04, 0.048, 0.036), skin, lod === 0 ? 9 : 6, lod === 0 ? 6 : 4);
  }
}

// ——— Zubehör ———

function accessory(rig: Rig, a: Appearance, lod: 0 | 1, cnt: Counters): void {
  const acc = a.accessory;
  const seg = lod === 0 ? 16 : 9;
  if (acc === 1) {
    // Strohhut mit Band
    rig.b = B.head;
    const straw = col(0xe8c46a);
    rig.lathe(new Vector3(0, 1.385, -0.01), [[0.4, 0.0], [0.4, 0.012], [0.22, 0.03], [0.2, 0.05], [0.19, 0.14], [0.15, 0.17]], seg, (y) => (y > 0.045 && y < 0.075 ? col(0xc4443a) : straw), { closeTop: true, closeBottom: true });
    cnt.top = Math.max(cnt.top, 1.385 + 0.17);
  } else if (acc === 2) {
    // Blumenspange
    rig.b = B.head;
    const c = new Vector3(0.2, 1.33, 0.1);
    const petal = col(a.top === 0xfaf6ea ? 0xff8fc4 : 0xffffff);
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * Math.PI * 2;
      rig.ellipsoid(c.clone().add(new Vector3(0.01, Math.cos(ang) * 0.03, Math.sin(ang) * 0.03)), new Vector3(0.014, 0.022, 0.022), petal, 6, 4);
    }
    rig.ellipsoid(c.clone().add(new Vector3(0.016, 0, 0)), new Vector3(0.012, 0.014, 0.014), col(0xffd23c), 6, 4);
  } else if (acc === 3) {
    // Schal
    rig.b = B.spine;
    const sc = col(a.bottom === 0xd04a4a ? 0x3f6fc4 : 0xd04a4a);
    rig.lathe(new Vector3(0, 0, 0.01), [[0.085, 0.86], [0.1, 0.9], [0.075, 0.96]], seg, sc, { scaleZ: 0.9 });
    rig.box(new Vector3(0.05, 0.8, 0.105), new Vector3(0.05, 0.14, 0.02), sc.clone().multiplyScalar(0.92), -0.15);
  } else if (acc === 4) {
    // runde Brille
    rig.b = B.head;
    rig.f = 1;
    const rim = col(0x6a4a2a);
    for (const s of [1, -1]) {
      const pts: [number, number][] = [];
      for (let k = 0; k <= 12; k++) {
        const ang = (k / 12) * Math.PI * 2;
        pts.push([0.093 * s + Math.cos(ang) * 0.052, 1.166 + Math.sin(ang) * 0.052]);
      }
      rig.band(HEAD, pts, [0.004], 0.03, rim);
    }
    rig.band(HEAD, [[-0.042, 1.172], [0, 1.178], [0.042, 1.172]], [0.004], 0.032, rim);
    rig.f = 0;
  } else if (acc === 5) {
    // Stirnband
    rig.b = B.head;
    const band = col(a.bottom === 0xd04a4a ? 0x3f6fc4 : 0xd04a4a);
    rig.lathe(new Vector3(0, 0, -0.008), [[0.275, 1.29], [0.276, 1.335]], seg + 6, band, { scaleZ: 0.98 });
    rig.ellipsoid(new Vector3(0.2, 1.32, -0.18), new Vector3(0.035, 0.03, 0.03), band, 6, 4);
  } else if (acc === 6) {
    // Bart mit Schnurrbart
    rig.b = B.head;
    const beard = col(a.hair).multiplyScalar(0.92);
    rig.f = 0.2;
    const shape: [number, number][] = [];
    for (let k = 0; k <= 12; k++) {
      const ang = Math.PI + (k / 12) * Math.PI;
      shape.push([Math.cos(ang) * 0.17, 1.1 + Math.sin(ang) * 0.1]);
    }
    shape.push([0.1, 1.09], [0.04, 1.06], [-0.04, 1.06], [-0.1, 1.09]);
    rig.decal(HEAD, shape, 0.012, beard);
    rig.band(HEAD, [[-0.05, 1.083], [-0.02, 1.09], [0.02, 1.09], [0.05, 1.083]], [0.006, 0.01, 0.01, 0.006], 0.016, beard.clone().multiplyScalar(0.85));
    rig.f = 0;
  } else if (acc === 7) {
    // Strickmütze mit Bommel
    rig.b = B.head;
    const knit = col(a.bottom);
    const S: Surface = { c: CAP.c, r: CAP.r.clone().multiplyScalar(1.07) };
    rig.ellipsoid(S.c, S.r, knit, seg, lod === 0 ? 10 : 6, (p) => p.y > 1.27);
    rig.lathe(new Vector3(0, 0, -0.008), [[0.28, 1.25], [0.285, 1.31]], seg, knit.clone().multiplyScalar(0.85), { scaleZ: 1 });
    rig.ellipsoid(new Vector3(0, 1.5, -0.01), new Vector3(0.05, 0.05, 0.05), mix(knit, 0xffffff, 0.6), 8, 6);
    cnt.top = Math.max(cnt.top, 1.55);
  }
}

// ——— Zusammenbau ———

export function buildCharacterGeometry(a: Appearance, opts: CharacterOptions = {}): { geometry: BufferGeometry; info: CharacterInfo } {
  const lod = opts.lod ?? 0;
  const expr = opts.expression ?? 'content';
  const rig = new Rig();
  const cnt: Counters = { eyeLayers: 0, highlights: 0, strands: 0, shine: 0, top: 0 };
  body(rig, a, lod);
  // Kopf mit Ohren (Gesicht etwas flacher schattiert, damit es nicht halb im Schatten liegt)
  rig.b = B.head;
  rig.f = 0.3;
  rig.ellipsoid(HEAD.c, HEAD.r, col(a.skin), lod === 0 ? 18 : 10, lod === 0 ? 14 : 8);
  rig.f = 0;
  for (const s of [1, -1]) rig.ellipsoid(new Vector3(0.237 * s, 1.165, -0.012), new Vector3(0.034, 0.054, 0.034), col(a.skin).multiplyScalar(0.96), lod === 0 ? 7 : 5, lod === 0 ? 5 : 3);
  face(rig, a, expr, lod, cnt);
  hair(rig, a, lod, cnt);
  accessory(rig, a, lod, cnt);
  const h = clamp(a.height || 1, 0.7, 1.3);
  const geometry = rig.geometry(h);
  return {
    geometry,
    info: {
      triangles: rig.triangles,
      eyeLayers: cnt.eyeLayers,
      highlights: cnt.highlights,
      strands: cnt.strands,
      shine: cnt.shine,
      height: Math.max(cnt.top, HEAD.c.y + HEAD.r.y) * h,
    },
  };
}

/** Skelett in Ruhelage (Gelenke mit der Körpergröße skaliert) */
export function buildSkeleton(height: number): Bone[] {
  const h = clamp(height || 1, 0.7, 1.3);
  const bones = BONE_NAMES.map((name) => {
    const b = new Bone();
    b.name = name;
    return b;
  });
  BONE_NAMES.forEach((name, k) => {
    const parent = PARENT[name];
    const [x, y, z] = JOINTS[name];
    if (parent) {
      const [px, py, pz] = JOINTS[parent];
      bones[k].position.set((x - px) * h, (y - py) * h, (z - pz) * h);
      bones[B[parent]].add(bones[k]);
    } else bones[k].position.set(x * h, y * h, z * h);
  });
  return bones;
}

let defaultMaterial: Material | null = null;

/** Figur als SkinnedMesh (eine Zeichnung) mit den Knochen root, hips, spine, head, armL, armR, legL, legR */
export function buildCharacter(a: Appearance, opts: CharacterOptions = {}): SkinnedMesh {
  const { geometry, info } = buildCharacterGeometry(a, opts);
  const material = opts.material ?? (defaultMaterial ??= new MeshLambertMaterial({ vertexColors: true }));
  const mesh = new SkinnedMesh(geometry, material);
  mesh.name = 'character';
  const bones = buildSkeleton(a.height);
  mesh.add(bones[0]);
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  // Hüllkugel großzügig (Arme und Beine bewegen sich)
  geometry.boundingSphere!.radius *= 1.35;
  mesh.userData.info = info;
  return mesh;
}

/** Knochen einer Figur nach Namen */
export function boneMap(mesh: SkinnedMesh): Record<BoneName, Bone> {
  const out = {} as Record<BoneName, Bone>;
  for (const b of mesh.skeleton.bones) out[b.name as BoneName] = b;
  return out;
}
