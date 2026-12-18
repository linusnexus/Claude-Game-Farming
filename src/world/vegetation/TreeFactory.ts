// Prozedurale Bäume im Anime-Stil: Eiche, Fichte, Birke, Kirsche, Ahorn und Weide.
// Stamm mit Wurzelansätzen, Ästen und Zweigen; Kronen aus Blattbüscheln mit kugelförmigen Normalen
// (weich schattiert wie gemalt) und Blattkarten, die über den Rand hinausragen; Fichten aus gezackten
// Etagen, Weiden mit hängenden Zweigen. Dazu Laubfarben je Jahreszeit, Büsche aus denselben Blattbüscheln
// und das Baum-Material (Wind in Weltrichtung, Laubfall im Winter, Schnee, Moos, Gegenlicht im Laub).
import { BufferAttribute, BufferGeometry, Color, DoubleSide, IcosahedronGeometry, ShaderMaterial, Vector3 } from 'three';
import { clamp, lerp, mulberry32 } from '../../core/rng';
import { ENV_PARS, envUniforms, FOCUS_LIB, TOON_LIB, type EnvLike } from '../materials/toon';

export const TREE_SPECIES = ['oak', 'pine', 'birch', 'cherry', 'maple', 'willow', 'palm', 'jungle'] as const;
export type TreeSpecies = (typeof TREE_SPECIES)[number];

/** Unbekannte Arten (z. B. aus neueren Inhalten) werden als Eiche gezeigt */
export function treeSpecies(s: string): TreeSpecies {
  return (TREE_SPECIES as readonly string[]).includes(s) ? (s as TreeSpecies) : 'oak';
}

export interface TreeStyle {
  /** behält das Laub im Winter */
  evergreen: boolean;
  bark: number;
  barkDark: number;
  /** Laubfarben (sRGB): Grundton, Lichtton, Akzent einzelner Büschel */
  summer: [number, number, number];
  spring: [number, number, number];
  autumn: [number, number, number];
  /** weiße Rinde mit dunklen Querstreifen */
  birchBark: boolean;
  /** Moos am Stammfuß und auf Ästen */
  moss: number;
}

export const TREE_STYLE: Record<TreeSpecies, TreeStyle> = {
  oak: {
    evergreen: false,
    bark: 0x6e4c36,
    barkDark: 0x45301f,
    summer: [0x2f7a3a, 0x63b04a, 0x8cc251],
    spring: [0x55a845, 0x9ed866, 0xc6ea7a],
    autumn: [0xb4561c, 0xe6a338, 0x8a3a16],
    birchBark: false,
    moss: 1,
  },
  pine: {
    evergreen: true,
    bark: 0x5c3f2f,
    barkDark: 0x3a271c,
    summer: [0x1b5a44, 0x3a8a5c, 0x2f7350],
    spring: [0x22664a, 0x4a9a64, 0x6cb870],
    autumn: [0x1b5a44, 0x3a8a5c, 0x2f7350],
    birchBark: false,
    moss: 0.6,
  },
  birch: {
    evergreen: false,
    bark: 0xeee8de,
    barkDark: 0x2c2826,
    summer: [0x4c9a3c, 0x98cf5a, 0xb8e070],
    spring: [0x78c04c, 0xbfe876, 0xdaf590],
    autumn: [0xe8c02a, 0xffe45a, 0xf09a24],
    birchBark: true,
    moss: 0.2,
  },
  cherry: {
    evergreen: false,
    bark: 0x5c3a35,
    barkDark: 0x3a2322,
    summer: [0x3f8a3e, 0x78ba54, 0x9ccc5e],
    spring: [0xf28bb5, 0xffd2e4, 0xfff4f8],
    autumn: [0xc4472c, 0xf08a3c, 0xe0b040],
    birchBark: false,
    moss: 0.5,
  },
  maple: {
    evergreen: false,
    bark: 0x6b4d3a,
    barkDark: 0x46301f,
    summer: [0x2c7c3e, 0x64b24e, 0x96c858],
    spring: [0x58a648, 0xa6d66a, 0xd0ec84],
    autumn: [0xc21f1a, 0xff6a1f, 0xffb02a],
    birchBark: false,
    moss: 0.8,
  },
  willow: {
    evergreen: false,
    bark: 0x60492f,
    barkDark: 0x3e2f22,
    summer: [0x4b903a, 0x9ccd5d, 0xbcdc72],
    spring: [0x7cc050, 0xc6e682, 0xe0f39a],
    autumn: [0xb8a032, 0xe6d25a, 0x9c7a26],
    birchBark: false,
    moss: 0.9,
  },
  palm: {
    evergreen: true,
    bark: 0xa08060,
    barkDark: 0x6a5038,
    summer: [0x3a8a3a, 0x86c84c, 0xb4dc5a],
    spring: [0x3a8a3a, 0x86c84c, 0xb4dc5a],
    autumn: [0x3a8a3a, 0x86c84c, 0xb4dc5a],
    birchBark: false,
    moss: 0,
  },
  jungle: {
    evergreen: true,
    bark: 0x6e5c48,
    barkDark: 0x3e3226,
    summer: [0x1c6630, 0x3c9a3c, 0x78c24a],
    spring: [0x1c6630, 0x3c9a3c, 0x78c24a],
    autumn: [0x1c6630, 0x3c9a3c, 0x78c24a],
    birchBark: false,
    moss: 1,
  },
};

/** Laubfarben (linear) für den aktuellen Stand der Jahreszeit: [Grundton, Lichtton, Akzent] */
export function seasonLeafColors(
  species: string,
  s: { spring: number; autumn: number },
  out: [Color, Color, Color] = [new Color(), new Color(), new Color()],
): [Color, Color, Color] {
  const st = TREE_STYLE[treeSpecies(species)];
  const tmp = new Color();
  for (let k = 0; k < 3; k++) {
    out[k].setHex(st.summer[k]);
    out[k].lerp(tmp.setHex(st.spring[k]), clamp(s.spring, 0, 1));
    out[k].lerp(tmp.setHex(st.autumn[k]), clamp(s.autumn, 0, 1));
  }
  return out;
}

// ——— Geometrie-Bausteine ———

const UP = new Vector3(0, 1, 0);
const AX = new Vector3(1, 0, 0);
const AZ = new Vector3(0, 0, 1);

class Builder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly leaf: number[] = [];
  readonly col: number[] = [];
  readonly idx: number[] = [];
  /** Kronenmitte: Blatt-Normalen zeigen von hier nach außen */
  readonly crown = new Vector3();
  /** Farbe der nächsten Ecken (nur Büsche) */
  readonly color = new Color(1, 1, 1);
  private readonly ta = new Vector3();
  private readonly tb = new Vector3();
  private readonly tn = new Vector3();

  get count(): number {
    return this.pos.length / 3;
  }

  add(p: Vector3, n: Vector3, leaf: number): number {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.leaf.push(leaf);
    this.col.push(this.color.r, this.color.g, this.color.b);
    return this.count - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /** Blatt-Normale: halb vom Büschel, halb von der Kronenmitte nach außen – die Krone schattiert wie eine weiche Kugel */
  leafNormal(p: Vector3, center: Vector3): Vector3 {
    const a = this.ta.subVectors(p, center);
    if (a.lengthSq() > 1e-10) a.normalize();
    const b = this.tb.subVectors(p, this.crown);
    if (b.lengthSq() > 1e-10) b.normalize();
    const n = this.tn.addVectors(a, b);
    if (n.lengthSq() < 1e-8) n.copy(b.lengthSq() > 0 ? b : UP);
    return n.normalize();
  }
}

interface TubeOptions {
  /** Wurzelansätze am Fuß (Stärke) */
  flare?: number;
  lobes?: number;
  phase?: number;
  /** Spitze schließen (Standard: ja) */
  cap?: boolean;
}

/** Sich verjüngende Röhre entlang eines Pfades (Stamm, Ast, Wurzel, Zweig) */
function tube(b: Builder, pts: Vector3[], radii: number[], sides: number, opts: TubeOptions = {}): void {
  const t = new Vector3();
  const u = new Vector3();
  const v = new Vector3();
  const dir = new Vector3();
  const p = new Vector3();
  const prevU = new Vector3();
  const rings: number[] = [];
  for (let k = 0; k < pts.length; k++) {
    t.subVectors(pts[Math.min(pts.length - 1, k + 1)], pts[Math.max(0, k - 1)]).normalize();
    if (k > 0) u.copy(prevU).addScaledVector(t, -prevU.dot(t));
    if (k === 0 || u.lengthSq() < 1e-6) u.crossVectors(t, Math.abs(t.x) > 0.9 ? AZ : AX);
    u.normalize();
    v.crossVectors(t, u).normalize();
    prevU.copy(u);
    rings.push(b.count);
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      dir.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
      let r = radii[k];
      if (opts.flare && k < 2) {
        const lobe = Math.pow(Math.max(0, Math.cos((opts.lobes ?? 5) * a + (opts.phase ?? 0))), 3);
        r *= 1 + opts.flare * (k === 0 ? 1 : 0.35) * lobe;
      }
      p.copy(pts[k]).addScaledVector(dir, r);
      b.add(p, dir, 0);
    }
  }
  for (let k = 0; k < rings.length - 1; k++) {
    const r0 = rings[k];
    const r1 = rings[k + 1];
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      b.tri(r0 + s, r0 + s2, r1 + s2);
      b.tri(r0 + s, r1 + s2, r1 + s);
    }
  }
  if (opts.cap !== false) {
    const last = pts[pts.length - 1];
    const tip = b.add(p.copy(last).addScaledVector(t, radii[radii.length - 1] * 1.2), t, 0);
    const r1 = rings[rings.length - 1];
    for (let s = 0; s < sides; s++) b.tri(r1 + s, r1 + ((s + 1) % sides), tip);
  }
}

interface Ico {
  verts: Vector3[];
  faces: number[];
}
const icoCache = new Map<number, Ico>();

/** Einheits-Ikosaeder mit gemeinsamen Ecken (damit verschobene Ecken keine Risse öffnen) */
function unitIco(detail: number): Ico {
  const cached = icoCache.get(detail);
  if (cached) return cached;
  const g = new IcosahedronGeometry(1, detail);
  const pos = g.getAttribute('position');
  const verts: Vector3[] = [];
  const keys = new Map<string, number>();
  const faces: number[] = [];
  for (let k = 0; k < pos.count; k++) {
    const key = `${pos.getX(k).toFixed(4)},${pos.getY(k).toFixed(4)},${pos.getZ(k).toFixed(4)}`;
    let id = keys.get(key);
    if (id === undefined) {
      id = verts.length;
      keys.set(key, id);
      verts.push(new Vector3(pos.getX(k), pos.getY(k), pos.getZ(k)));
    }
    faces.push(id);
  }
  g.dispose();
  const ico = { verts, faces };
  icoCache.set(detail, ico);
  return ico;
}

function dirHash(d: Vector3, key: number): number {
  const s = Math.sin(d.x * 12.9898 + d.y * 78.233 + d.z * 37.719 + key * 0.731) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Blattbüschel: unregelmäßige Kugel mit flacherer Unterseite; dazu Blattkarten, die tangential auf der
 * Oberfläche liegen und über den Rand hinausragen (gezackte, blättrige Silhouette ohne Alpha-Textur).
 */
function blob(b: Builder, c: Vector3, r: Vector3, leafVal: number, rand: () => number, detail: number, cards: number): void {
  const ico = unitIco(detail);
  const key = rand() * 1000;
  const base = b.count;
  const p = new Vector3();
  for (const d of ico.verts) {
    const j = 0.84 + 0.3 * dirHash(d, key);
    p.set(d.x * r.x * j, d.y * r.y * j * (d.y < 0 ? 0.78 : 1), d.z * r.z * j).add(c);
    b.add(p, b.leafNormal(p, c), leafVal);
  }
  for (let k = 0; k < ico.faces.length; k += 3) b.tri(base + ico.faces[k], base + ico.faces[k + 1], base + ico.faces[k + 2]);

  const avg = (r.x + r.y + r.z) / 3;
  const d = new Vector3();
  const s = new Vector3();
  const t1 = new Vector3();
  const t2 = new Vector3();
  const q = new Vector3();
  const v0 = new Vector3();
  const v1 = new Vector3();
  const v2 = new Vector3();
  const v3 = new Vector3();
  const e1 = new Vector3();
  const e2 = new Vector3();
  for (let k = 0; k < cards; k++) {
    // Richtungen gleichmäßig über die Kugel (Fibonacci), unten weniger
    const yy = 1 - ((k + 0.5) / cards) * 1.75;
    const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
    const phi = k * 2.39996 + key;
    d.set(Math.cos(phi) * rr, yy, Math.sin(phi) * rr).normalize();
    s.set(d.x * r.x, d.y * r.y * (d.y < 0 ? 0.78 : 1), d.z * r.z).multiplyScalar(0.9).add(c);
    t1.crossVectors(d, Math.abs(d.y) < 0.92 ? UP : AX).normalize();
    t2.crossVectors(d, t1).normalize();
    const ang = rand() * Math.PI * 2;
    q.copy(t1).multiplyScalar(Math.cos(ang)).addScaledVector(t2, Math.sin(ang));
    t2.crossVectors(d, q).normalize();
    const len = clamp(avg * (0.4 + rand() * 0.2), 0.22, 0.7);
    const wid = len * (0.5 + rand() * 0.15);
    v0.copy(s).addScaledVector(q, -len * 0.5).addScaledVector(d, -0.1 * len);
    v2.copy(s).addScaledVector(q, len).addScaledVector(d, 0.3 * len);
    v1.copy(s).addScaledVector(q, len * 0.15).addScaledVector(t2, wid).addScaledVector(d, 0.12 * len);
    v3.copy(s).addScaledVector(q, len * 0.15).addScaledVector(t2, -wid).addScaledVector(d, 0.12 * len);
    const i0 = b.add(v0, b.leafNormal(v0, c), leafVal);
    const i1 = b.add(v1, b.leafNormal(v1, c), leafVal);
    const i2 = b.add(v2, b.leafNormal(v2, c), leafVal);
    const i3 = b.add(v3, b.leafNormal(v3, c), leafVal);
    const front = e1.subVectors(v1, v0).cross(e2.subVectors(v2, v0)).dot(d) > 0;
    if (front) {
      b.tri(i0, i1, i2);
      b.tri(i0, i2, i3);
    } else {
      b.tri(i0, i2, i1);
      b.tri(i0, i3, i2);
    }
  }
}

/** Fichten-Etage: gezackter, hängender Nadelrock (Ober- und Unterseite) */
function tier(b: Builder, y: number, R: number, H: number, points: number, leafVal: number, rand: () => number, off: Vector3): void {
  const cx = off.x;
  const cz = off.z;
  const apex = new Vector3(cx, y + H, cz);
  const under = new Vector3(cx, y + H * 0.2, cz);
  const midTop = new Vector3(cx, y + H * 0.3, cz);
  const midLow = new Vector3(cx, y + H * 0.75, cz);
  const rim: Vector3[] = [];
  const n = points * 2;
  const a0 = rand() * Math.PI * 2;
  for (let s = 0; s < n; s++) {
    const outer = s % 2 === 0;
    const a = a0 + (s / n) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    const rr = R * (outer ? 0.9 + rand() * 0.2 : 0.6 + rand() * 0.12);
    const droop = R * (outer ? 0.3 : 0.12);
    rim.push(new Vector3(cx + Math.cos(a) * rr, y - droop + (rand() - 0.5) * 0.08, cz + Math.sin(a) * rr));
  }
  const ia = b.add(apex, b.leafNormal(apex, midTop), leafVal);
  const top = rim.map((p) => b.add(p, b.leafNormal(p, midTop), leafVal));
  for (let s = 0; s < n; s++) b.tri(ia, top[(s + 1) % n], top[s]);
  const iu = b.add(under, b.leafNormal(under, midLow), leafVal);
  const low = rim.map((p) => b.add(p, b.leafNormal(p, midLow), leafVal));
  for (let s = 0; s < n; s++) b.tri(iu, low[s], low[(s + 1) % n]);
}

/** Hängender Weidenzweig: schmales, gezacktes Laubband (beidseitig sichtbar) */
function strand(b: Builder, top: Vector3, len: number, width: number, outward: Vector3, leafVal: number, rand: () => number, segs: number): void {
  const side = new Vector3().crossVectors(UP, outward).normalize().applyAxisAngle(UP, (rand() - 0.5) * 0.7);
  const p = new Vector3();
  const q = new Vector3();
  const axis = new Vector3();
  let prevL = -1;
  let prevR = -1;
  for (let k = 0; k <= segs; k++) {
    const f = k / segs;
    p.copy(top).addScaledVector(outward, Math.sin(f * 1.4) * len * 0.12);
    p.y = top.y - f * len;
    const w = width * (1 - f * 0.7) * (k % 2 === 0 ? 1 : 0.72);
    axis.set(b.crown.x, p.y, b.crown.z);
    q.copy(p).addScaledVector(side, -w);
    const l = b.add(q, b.leafNormal(q, axis), leafVal);
    q.copy(p).addScaledVector(side, w);
    const r = b.add(q, b.leafNormal(q, axis), leafVal);
    if (k > 0) {
      b.tri(prevL, prevR, r);
      b.tri(prevL, r, l);
    }
    prevL = l;
    prevR = r;
  }
}

// ——— Baumarten ———

interface CrownSpec {
  /** Höhe der Gabelung */
  trunkH: number;
  /** Stammradius am Fuß */
  trunkR: number;
  lean: number;
  wobble: number;
  crownY: number;
  /** Halbachsen der Krone */
  crown: [number, number, number];
  clusters: number;
  clusterR: [number, number];
  /** Büschel flacher (y) */
  flat: number;
  /** Abstand der Büschel von der Kronenmitte (Anteil der Halbachsen) */
  shell: number;
  roots: number;
  /** wie weit der Stamm in die Krone weiterläuft (0..1) */
  leader: number;
  /** Laubkarten je Einheit Büschelradius */
  cards: number;
}

type Broadleaf = Exclude<TreeSpecies, 'pine' | 'palm'>;

const CROWNS: Record<Broadleaf, CrownSpec> = {
  oak: { trunkH: 2.8, trunkR: 0.46, lean: 0.1, wobble: 0.14, crownY: 5.9, crown: [3.3, 2.5, 3.3], clusters: 9, clusterR: [1.35, 1.85], flat: 0.88, shell: 0.6, roots: 0.55, leader: 0.35, cards: 9 },
  maple: { trunkH: 2.6, trunkR: 0.37, lean: 0.08, wobble: 0.1, crownY: 5.7, crown: [2.7, 2.8, 2.7], clusters: 9, clusterR: [1.2, 1.6], flat: 0.92, shell: 0.58, roots: 0.4, leader: 0.5, cards: 10 },
  birch: { trunkH: 3.6, trunkR: 0.24, lean: 0.22, wobble: 0.08, crownY: 6.6, crown: [1.9, 2.8, 1.9], clusters: 10, clusterR: [0.85, 1.2], flat: 1, shell: 0.62, roots: 0.25, leader: 0.85, cards: 12 },
  cherry: { trunkH: 1.9, trunkR: 0.33, lean: 0.16, wobble: 0.22, crownY: 4.3, crown: [3.3, 1.8, 3.3], clusters: 9, clusterR: [1.15, 1.55], flat: 0.8, shell: 0.62, roots: 0.4, leader: 0.2, cards: 10 },
  jungle: { trunkH: 6.4, trunkR: 0.56, lean: 0.06, wobble: 0.22, crownY: 11, crown: [4.6, 2.2, 4.6], clusters: 11, clusterR: [1.5, 2.1], flat: 0.7, shell: 0.66, roots: 0.95, leader: 0.3, cards: 8 },
  willow: { trunkH: 2.3, trunkR: 0.44, lean: 0.12, wobble: 0.16, crownY: 5.0, crown: [2.9, 1.5, 2.9], clusters: 6, clusterR: [1.2, 1.6], flat: 0.75, shell: 0.55, roots: 0.5, leader: 0.2, cards: 8 },
};

/** Punkt auf dem Stammpfad in Höhe y (lineare Suche entlang der Stützpunkte) */
function onPath(pts: Vector3[], y: number): Vector3 {
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k];
    const c = pts[k + 1];
    if (y <= c.y || k === pts.length - 2) {
      const t = clamp((y - a.y) / Math.max(1e-4, c.y - a.y), 0, 1);
      return new Vector3().lerpVectors(a, c, t);
    }
  }
  return pts[pts.length - 1].clone();
}

function buildBroadleaf(b: Builder, sp: Broadleaf, rand: () => number, lod: 0 | 1): void {
  const spec = CROWNS[sp];
  const lean = new Vector3((rand() - 0.5) * 2 * spec.lean, 0, (rand() - 0.5) * 2 * spec.lean);
  // Stamm
  const n = lod === 0 ? 5 : 3;
  const topY = spec.trunkH + spec.leader * (spec.crownY - spec.trunkH);
  const wx = rand() * 6;
  const wz = rand() * 6;
  const pts: Vector3[] = [];
  const radii: number[] = [];
  for (let k = 0; k < n; k++) {
    const f = k / (n - 1);
    const y = -0.45 + f * (topY + 0.45);
    const w = Math.sin(f * Math.PI) * spec.wobble;
    pts.push(new Vector3(lean.x * y + w * Math.cos(f * 5 + wx), y, lean.z * y + w * Math.sin(f * 4 + wz)));
    radii.push(spec.trunkR * (k === 0 ? 1.25 : 1 - 0.5 * f));
  }
  tube(b, pts, radii, lod === 0 ? 8 : 5, { flare: lod === 0 ? spec.roots : 0, lobes: 5, phase: rand() * 6 });
  // Wurzeln, die in den Boden kriechen
  if (lod === 0 && spec.roots >= 0.4) {
    const nr = 4 + Math.floor(rand() * 2);
    const R = spec.trunkR;
    for (let k = 0; k < nr; k++) {
      const a = (k / nr) * Math.PI * 2 + rand() * 0.6;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const reach = 2.4 + rand() * 1.2;
      tube(
        b,
        [new Vector3(c * R * 0.55, 0.38, s * R * 0.55), new Vector3(c * R * 1.5, 0.08, s * R * 1.5), new Vector3(c * R * reach, -0.32, s * R * reach)],
        [R * 0.42, R * 0.26, R * 0.07],
        4,
      );
    }
  }

  // Krone
  const top = pts[pts.length - 1];
  const cc = new Vector3(top.x, spec.crownY, top.z);
  b.crown.copy(cc);
  const [ax, ay, az] = spec.crown;
  const centers: Vector3[] = [];
  const sizes: number[] = [];
  const ring = lod === 0 ? spec.clusters - 1 : 3;
  const grow = lod === 0 ? 1 : 1.3;
  const a0 = rand() * Math.PI * 2;
  for (let k = 0; k < ring; k++) {
    const f = (k + 0.5) / ring;
    const yy = 0.55 - f * 1.0 + (rand() - 0.5) * 0.15;
    const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
    const phi = a0 + k * 2.39996 + (rand() - 0.5) * 0.4;
    const sh = spec.shell * (0.9 + rand() * 0.2);
    centers.push(new Vector3(cc.x + Math.cos(phi) * rr * ax * sh, cc.y + yy * ay * sh, cc.z + Math.sin(phi) * rr * az * sh));
    sizes.push(lerp(spec.clusterR[0], spec.clusterR[1], rand()) * grow);
  }
  // Gipfel
  centers.push(new Vector3(cc.x + (rand() - 0.5) * 0.4, cc.y + ay * 0.5, cc.z + (rand() - 0.5) * 0.4));
  sizes.push(spec.clusterR[1] * grow);

  // Äste von Stamm zu den Büscheln, dazu feine Zweige (im Winter sichtbar)
  const branchFrom = (target: Vector3) => {
    const y = clamp(target.y - 1.2 - rand() * 0.8, spec.trunkH * 0.85, topY - 0.15);
    return onPath(pts, y);
  };
  const tmp = new Vector3();
  if (lod === 0) {
    for (let k = 0; k < ring; k++) {
      const c = centers[k];
      const start = branchFrom(c);
      const end = tmp.lerpVectors(start, c, 0.85).clone();
      const mid = new Vector3().lerpVectors(start, end, 0.5);
      mid.y += 0.35;
      const r0 = spec.trunkR * 0.46 * (1 - 0.35 * clamp((start.y - spec.trunkH) / Math.max(1, topY - spec.trunkH), 0, 1));
      tube(b, [start, mid, end], [r0, r0 * 0.62, r0 * 0.25], 5);
      for (let t = 0; t < 2; t++) {
        const d = new Vector3(rand() - 0.5, 0.35 + rand() * 0.5, rand() - 0.5).normalize();
        d.addScaledVector(new Vector3().subVectors(c, cc).normalize(), 0.8).normalize();
        tube(b, [end, end.clone().addScaledVector(d, sizes[k] * 0.75)], [r0 * 0.3, 0.015], 3);
      }
    }
  } else {
    for (let k = 0; k < ring; k++) {
      const start = branchFrom(centers[k]);
      tube(b, [start, tmp.lerpVectors(start, centers[k], 0.7).clone()], [spec.trunkR * 0.4, spec.trunkR * 0.15], 4);
    }
  }

  // Blattbüschel (Wert je Büschel: 0.5..1 – bestimmt Farbvariante und wann es im Herbst fällt)
  for (let k = 0; k < centers.length; k++) {
    const s = sizes[k];
    const r = new Vector3(s, s * spec.flat, s);
    blob(b, centers[k], r, 0.5 + 0.5 * rand(), rand, lod === 0 && s > 1.05 ? 1 : 0, lod === 0 ? Math.round(spec.cards * s) : 0);
  }
  // Füllung in der Mitte, damit man nicht durch die Krone sieht; sie fällt im Herbst als Erstes
  // (sonst bliebe im Winter mitunter eine volle Kugel im Schnee stehen)
  if (lod === 0) {
    const fill = Math.min(ax, ay) * 0.62;
    blob(b, cc, new Vector3(fill, fill * spec.flat, fill), 0.5 + 0.19 * rand(), rand, 0, 0);
  }

  // Weide: hängende Zweige rund um die Kuppel
  if (sp === 'willow') {
    const count = lod === 0 ? 30 : 8;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + rand() * 0.25;
      const out = new Vector3(Math.cos(a), 0, Math.sin(a));
      const rho = ax * (0.55 + rand() * 0.42);
      const attach = new Vector3(cc.x + out.x * rho, cc.y - ay * 0.25 - rand() * 0.45, cc.z + out.z * rho);
      const len = Math.min(2.2 + rand() * 1.3, attach.y - 0.9);
      strand(b, attach, len, 0.3 + rand() * 0.08, out, 0.5 + 0.5 * rand(), rand, lod === 0 ? 6 : 2);
    }
  }
}

function buildPine(b: Builder, rand: () => number, lod: 0 | 1): void {
  const H = 9.4 + rand() * 1.4;
  const lean = new Vector3((rand() - 0.5) * 0.012, 0, (rand() - 0.5) * 0.012);
  b.crown.set(lean.x * H * 0.55, H * 0.55, lean.z * H * 0.55);
  const at = (y: number) => new Vector3(lean.x * y, y, lean.z * y);
  tube(b, [new Vector3(0, -0.45, 0), at(H * 0.4), at(H * 0.93)], [0.36, 0.24, 0.06], lod === 0 ? 7 : 5, {
    flare: lod === 0 ? 0.35 : 0,
    lobes: 4,
    phase: rand() * 6,
  });
  const tiers = lod === 0 ? 8 : 3;
  const y0 = 1.5 + rand() * 0.4;
  const spacing = (H - y0 - 1.6) / (tiers - 1);
  for (let k = 0; k < tiers; k++) {
    const f = k / (tiers - 1);
    const y = y0 + f * (H - y0 - 1.6);
    const R = (2.55 - 1.9 * f) * (0.92 + rand() * 0.16) * (lod === 1 ? 1.08 : 1);
    const h = k === tiers - 1 ? 1.7 : Math.max(1.7, spacing * 1.3);
    tier(b, y, R, h, lod === 0 ? 11 : 6, 0.5 + 0.5 * rand(), rand, at(y));
  }
}

/** Palmwedel: gefiederte, in der Mitte geknickte Blattbahn, die vom Schopf aufsteigt und weit überhängt */
function frond(b: Builder, top: Vector3, dir: Vector3, len: number, leafVal: number, rand: () => number, segs: number): void {
  const side = new Vector3().crossVectors(UP, dir).normalize();
  const rise = 0.4 + rand() * 0.15;
  const droop = 0.75 + rand() * 0.2;
  const spine = new Vector3();
  const q = new Vector3();
  const axis = new Vector3();
  let prev: [number, number, number] | null = null;
  for (let k = 0; k <= segs; k++) {
    const f = k / segs;
    spine.copy(top).addScaledVector(dir, len * f);
    spine.y += len * (rise * f - droop * f * f);
    // Fiederblätter: breit in der Mitte, gezackt, zur Spitze schmal
    const w = (0.12 + 0.62 * Math.sin(Math.PI * Math.pow(f, 0.75))) * (k % 2 === 0 ? 1 : 0.68) * (k === segs ? 0.1 : 1);
    axis.copy(spine).y -= 0.6;
    const c = b.add(q.copy(spine).setY(spine.y + 0.06 * (1 - f)), b.leafNormal(spine, axis), leafVal);
    q.copy(spine).addScaledVector(side, -w);
    q.y -= w * 0.28;
    const l = b.add(q, b.leafNormal(q, axis), leafVal);
    q.copy(spine).addScaledVector(side, w);
    q.y -= w * 0.28;
    const r = b.add(q, b.leafNormal(q, axis), leafVal);
    if (prev) {
      const [pl, pc, pr] = prev;
      b.tri(pl, pc, c);
      b.tri(pl, c, l);
      b.tri(pc, pr, r);
      b.tri(pc, r, c);
    }
    prev = [l, c, r];
  }
}

function buildPalm(b: Builder, rand: () => number, lod: 0 | 1): void {
  const H = 8.2 + rand() * 2.2;
  const a = rand() * Math.PI * 2;
  const bend = 0.9 + rand() * 1.4;
  const lx = Math.cos(a);
  const lz = Math.sin(a);
  // geschwungener, geringelter Stamm
  const n = lod === 0 ? 14 : 3;
  const pts: Vector3[] = [];
  const radii: number[] = [];
  for (let k = 0; k < n; k++) {
    const f = k / (n - 1);
    const off = bend * Math.pow(f, 1.7);
    pts.push(new Vector3(lx * off, -0.4 + f * (H + 0.4), lz * off));
    radii.push((0.27 - 0.1 * f) * (lod === 0 && k % 2 === 1 ? 0.9 : 1) * (k === 0 ? 1.2 : 1));
  }
  tube(b, pts, radii, lod === 0 ? 7 : 5, { flare: lod === 0 ? 0.25 : 0, lobes: 5, phase: rand() * 6 });
  const top = pts[n - 1];
  b.crown.copy(top);
  // Kokosnüsse unter dem Schopf
  if (lod === 0) {
    for (let k = 0; k < 3; k++) {
      const ca = a + (k / 3) * Math.PI * 2 + rand() * 0.5;
      const c = new Vector3(top.x + Math.cos(ca) * 0.24, top.y - 0.28, top.z + Math.sin(ca) * 0.24);
      tube(b, [c.clone().setY(c.y - 0.16), c.clone().setY(c.y + 0.12)], [0.15, 0.13], 5);
    }
  }
  // Wedel rundum, dazu ein kleiner Schopf, der die Ansätze verdeckt
  const count = lod === 0 ? 10 : 6;
  const a0 = rand() * Math.PI * 2;
  for (let k = 0; k < count; k++) {
    const fa = a0 + (k / count) * Math.PI * 2 + (rand() - 0.5) * 0.35;
    const dir = new Vector3(Math.cos(fa), 0, Math.sin(fa));
    frond(b, top, dir, 3.6 + rand() * 1.0, 0.5 + 0.5 * rand(), rand, lod === 0 ? 9 : 3);
  }
  blob(b, top.clone().setY(top.y + 0.1), new Vector3(0.5, 0.35, 0.5), 0.75, rand, 0, 0);
}

export interface TreeModel {
  geometry: BufferGeometry;
  /** Höhe über dem Fuß (Einheiten bei Maßstab 1) */
  height: number;
  /** Kronenmitte (lokal) */
  crown: Vector3;
  /** Kugel um die Krone (für das Antippen) */
  crownRadius: number;
  trunkRadius: number;
}

/**
 * Baut einen Baum. lod 0: Blattbüschel mit Blattkarten, Äste, Zweige und Wurzeln; lod 1: sparsame Fernform.
 * Attribute: position, normal, aLeaf (0 = Holz, 0.5..1 = Blattbüschel mit eigenem Zufallswert), aHeight (0 Fuß … 1 Spitze).
 */
export function buildTree(species: string, seed: number, lod: 0 | 1): TreeModel {
  const sp = treeSpecies(species);
  const rand = mulberry32((Math.imul(seed | 0, 7919) + TREE_SPECIES.indexOf(sp) * 104729 + lod * 15485863) >>> 0);
  const b = new Builder();
  if (sp === 'pine') buildPine(b, rand, lod);
  else if (sp === 'palm') buildPalm(b, rand, lod);
  else buildBroadleaf(b, sp, rand, lod);
  const geometry = finish(b, false);
  const pos = geometry.getAttribute('position');
  let maxY = 0;
  let crownRadius = 1;
  const p = new Vector3();
  for (let k = 0; k < pos.count; k++) {
    maxY = Math.max(maxY, pos.getY(k));
    if (b.leaf[k] > 0) crownRadius = Math.max(crownRadius, p.fromBufferAttribute(pos, k).distanceTo(b.crown));
  }
  return {
    geometry,
    height: maxY,
    crown: b.crown.clone(),
    crownRadius: crownRadius * 0.85,
    trunkRadius: sp === 'pine' ? 0.36 : sp === 'palm' ? 0.27 : CROWNS[sp].trunkR,
  };
}

function finish(b: Builder, plant: boolean): BufferGeometry {
  const count = b.count;
  let maxY = 1e-3;
  for (let k = 0; k < count; k++) maxY = Math.max(maxY, b.pos[k * 3 + 1]);
  const height = new Float32Array(count);
  for (let k = 0; k < count; k++) height[k] = clamp(b.pos[k * 3 + 1] / maxY, 0, 1);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(b.pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(b.nor), 3));
  if (plant) {
    g.setAttribute('color', new BufferAttribute(new Float32Array(b.col), 3));
    // 1 = Laub (Instanz- und Jahreszeitfarbe), 0 = eigene Farbe, −1 = Blüte (welkt im Herbst)
    g.setAttribute('aTint', new BufferAttribute(new Float32Array(b.leaf.map((l) => Math.sign(l))), 1));
    g.setAttribute('aTip', new BufferAttribute(height, 1));
  } else {
    g.setAttribute('aLeaf', new BufferAttribute(new Float32Array(b.leaf), 1));
    g.setAttribute('aHeight', new BufferAttribute(height, 1));
  }
  g.setIndex(count > 65535 ? new BufferAttribute(new Uint32Array(b.idx), 1) : new BufferAttribute(new Uint16Array(b.idx), 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Busch-Formen: 0 rund und grün, 1 mit roten Beeren, 2 blaue Blütenbälle, 3 rosa Blütenbälle (Blüten welken im Herbst) */
export const BUSH_KINDS = 4;

/**
 * Busch aus Blattbüscheln (Attribute für das Pflanzen-Material: color, aTint = Laub nimmt die Instanzfarbe an,
 * aTip = Höhe für den Wind). Etwa 1,8 Einheiten breit.
 */
export function buildBush(seed: number, kind: number): BufferGeometry {
  const rand = mulberry32((Math.imul(seed | 0, 31) + kind * 977 + 5) >>> 0);
  const b = new Builder();
  const R = 0.78 + rand() * 0.2;
  b.crown.set(0, R * 0.62, 0);
  b.color.setRGB(1, 1, 1);
  const n = 4;
  const a0 = rand() * Math.PI * 2;
  const centers: Vector3[] = [new Vector3(0, R * 0.78, 0)];
  for (let k = 0; k < n; k++) {
    const a = a0 + (k / n) * Math.PI * 2 + (rand() - 0.5) * 0.5;
    centers.push(new Vector3(Math.cos(a) * R * 0.48, R * (0.42 + rand() * 0.18), Math.sin(a) * R * 0.48));
  }
  for (const c of centers) {
    const s = R * (0.5 + rand() * 0.12);
    blob(b, c, new Vector3(s, s * 0.85, s), 1, rand, 1, 7);
  }
  // Beeren oder Blütenbälle (eigene Farbe, nehmen die Instanzfarbe nicht an)
  if (kind > 0) {
    const dots = kind === 1 ? 16 : 7;
    const col = kind === 1 ? 0xd8202a : kind === 2 ? 0x6f8cff : 0xff8fc4;
    b.color.setHex(col);
    for (let k = 0; k < dots; k++) {
      const yy = 0.85 - (k / dots) * 1.2;
      const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
      const phi = k * 2.39996 + a0;
      const d = new Vector3(Math.cos(phi) * rr, yy, Math.sin(phi) * rr);
      const c = new Vector3(d.x * R * 0.95, R * 0.62 + d.y * R * 0.72, d.z * R * 0.95);
      const s = kind === 1 ? 0.055 : 0.2 + rand() * 0.05;
      // Beeren bleiben das ganze Jahr, Blütenbälle (−1) nur in der Blütezeit
      blob(b, c, new Vector3(s, s, s), kind === 1 ? 0 : -1, rand, kind === 1 ? 0 : 1, 0);
    }
  }
  return finish(b, true);
}

// ——— Material ———

/** Bewegung (Wind in Weltrichtung, flatternde Blätter) und Laubfall – gleich für Bild und Schatten */
const TREE_MOTION = /* glsl */ `
attribute float aLeaf;
attribute float aHeight;
uniform float uDeciduous;
float treeHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void treeMotion(inout vec3 pos) {
  vec4 basePos = vec4(0.0, 0.0, 0.0, 1.0);
  #ifdef USE_INSTANCING
    basePos = instanceMatrix * basePos;
  #endif
  basePos = modelMatrix * basePos;
  float rnd = treeHash(basePos.xz);
  // Laubfall: ganze Blattbüschel verschwinden nach und nach, jeder Baum ein wenig anders
  if (aLeaf > 0.0) {
    float bare = uWinterBare * uDeciduous * (0.82 + 0.36 * rnd);
    if ((aLeaf - 0.5) * 2.0 < bare - 0.01) pos = vec3(0.0, -3.0, 0.0);
  }
  float phase = dot(basePos.xz, vec2(0.071, 0.053));
  float gust = texture2D(uNoise, basePos.xz * 0.004 + uCloudOffset * 0.02).r;
  float sway = sin(uTime * 1.1 + phase) * 0.7 + sin(uTime * 2.3 + phase * 1.7) * 0.3;
  vec2 w = vec2(0.8, 0.45) * (sway * 0.22 + (gust - 0.3) * 0.45) * aHeight * aHeight * uWind;
  #ifdef USE_INSTANCING
    // Windrichtung ist eine Weltrichtung: in den gedrehten, skalierten Baum umrechnen
    mat3 im = mat3(instanceMatrix);
    pos += transpose(im) * vec3(w.x, 0.0, w.y) / max(length(im[0]), 1e-3);
  #else
    pos.xz += w;
  #endif
  float flutter = step(0.001, aLeaf) * sin(uTime * 6.0 + dot(position, vec3(3.1, 2.3, 2.7)) + rnd * 6.28) * 0.035 * uWind;
  pos += vec3(flutter, flutter * 0.6, flutter * 0.7);
}
`;

const TREE_VERTEX = /* glsl */ `
#include <common>
#include <color_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
${ENV_PARS}
${TREE_MOTION}
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocal;
varying float vLeaf;
varying float vHeight;

void main() {
  #include <color_vertex>
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  treeMotion(transformed);
  vLocal = position;
  vLeaf = aLeaf;
  vHeight = aHeight;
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

const TREE_FRAGMENT = /* glsl */ `
uniform vec3 uBark;
uniform vec3 uBarkDark;
uniform vec3 uLeafA;
uniform vec3 uLeafB;
uniform vec3 uLeafC;
uniform float uBirch;
uniform float uMoss;
uniform float uDeciduous;
#include <common>
#include <packing>
#include <color_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${ENV_PARS}
${TOON_LIB}
${FOCUS_LIB}
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocal;
varying float vLeaf;
varying float vHeight;

void main() {
  #include <logdepthbuf_fragment>
  // Laub und Stämme zwischen Kamera und Spielfigur gerastert ausblenden
  if (focusFade(vWorldPos) > ditherIGN()) discard;
  vec3 n = normalize(vWorldNormal);
  vec3 v = normalize(cameraPosition - vWorldPos);
  float sh = getShadowMask() * cloudShadow(vWorldPos) * duskLight(vWorldPos);
  vec3 albedo;
  float rim = 0.6;
  if (vLeaf > 0.0) {
    // Laub: Grund- und Lichtton je nach Lage, einzelne Büschel in der Akzentfarbe
    float t = fract(vLeaf * 17.31);
    float light = clamp(0.3 + 0.45 * n.y + 0.35 * (t - 0.5), 0.0, 1.0);
    albedo = mix(uLeafA, uLeafB, smoothstep(0.2, 0.9, light));
    albedo = mix(albedo, uLeafC, step(0.8, t) * 0.75);
    // was im Winter hängen bleibt, ist trockenes, braunes Laub (wie bei Eichen) – bis der Frühling neu austreibt
    float dry = uDeciduous * smoothstep(0.45, 0.85, uWinterBare) * (1.0 - uSpring);
    albedo = mix(albedo, mix(RGB(132, 82, 46), RGB(190, 134, 74), light), dry * 0.9);
    albedo *= 0.8 + 0.2 * smoothstep(0.3, 0.8, vHeight);
    rim = 1.0;
  } else {
    // Rinde: senkrechte Streifen, Birke weiß mit dunklen Querstrichen, Moos am Fuß und auf Ästen
    float ang = atan(vLocal.z, vLocal.x);
    float streak = noiseA(vec2(ang * 0.08 + vLocal.y * 0.02, vLocal.y * 0.09));
    albedo = mix(uBarkDark, uBark, smoothstep(0.25, 0.75, streak + 0.15));
    if (uBirch > 0.5) {
      float dash = smoothstep(0.6, 0.66, noiseB(vec2(ang * 0.05, vLocal.y * 0.32)));
      albedo = mix(uBark, uBarkDark, dash * 0.9);
      albedo = mix(albedo, uBarkDark * 1.6, (1.0 - smoothstep(0.0, 0.08, vHeight)) * 0.7);
    }
    float mossy = uMoss * smoothstep(0.5, 0.75, noiseA(vWorldPos.xz * 0.21 + vLocal.y * 0.13));
    mossy *= max(1.0 - smoothstep(0.02, 0.2, vHeight), smoothstep(0.55, 0.85, n.y));
    albedo = mix(albedo, RGB(86, 128, 54), mossy * 0.8);
  }
  #if defined( USE_INSTANCING_COLOR )
    albedo *= vColor;
  #endif
  albedo *= 1.0 - uWet * 0.15;
  float sn = uSnow * smoothstep(0.3, 0.72, n.y + (noiseA(vWorldPos.xz * 0.07) - 0.5) * 0.45);
  albedo = mix(albedo, RGB(246, 250, 255), sn);
  vec3 col = toonShade(albedo, n, v, sh, rim);
  if (vLeaf > 0.0) {
    // Gegenlicht scheint durch das Laub
    float back = pow(max(dot(-v, uSunDir), 0.0), 3.0);
    col += albedo * uSunColor * back * 0.45 * (1.0 - uNight) * (0.4 + 0.6 * sh) * (1.0 - sn);
  }
  col = applyAtmosphere(col, vWorldPos);
  gl_FragColor = vec4(col, 1.0);
}
`;

const TREE_DEPTH_VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${ENV_PARS}
${TREE_MOTION}
void main() {
  #include <begin_vertex>
  treeMotion(transformed);
  #include <project_vertex>
  #include <logdepthbuf_vertex>
}
`;

const TREE_DEPTH_FRAGMENT = /* glsl */ `
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4(1.0);
}
`;

export interface TreeMaterials {
  material: ShaderMaterial;
  /** Schatten-Material mit derselben Bewegung und demselben Laubfall */
  depth: ShaderMaterial;
  /** Laubfarben (die Uniforms zeigen auf diese Objekte): [Grundton, Lichtton, Akzent] */
  colors: [Color, Color, Color];
}

export function createTreeMaterials(env: EnvLike, species: TreeSpecies): TreeMaterials {
  const st = TREE_STYLE[species];
  const colors = seasonLeafColors(species, { spring: 0, autumn: 0 });
  const deciduous = { value: st.evergreen ? 0 : 1 };
  const material = new ShaderMaterial({
    uniforms: envUniforms(env, {
      uBark: { value: new Color(st.bark) },
      uBarkDark: { value: new Color(st.barkDark) },
      uLeafA: { value: colors[0] },
      uLeafB: { value: colors[1] },
      uLeafC: { value: colors[2] },
      uBirch: { value: st.birchBark ? 1 : 0 },
      uMoss: { value: st.moss },
      uDeciduous: deciduous,
    }),
    vertexShader: TREE_VERTEX,
    fragmentShader: TREE_FRAGMENT,
    lights: true,
    fog: false,
    side: DoubleSide,
  });
  const depth = new ShaderMaterial({
    uniforms: { ...env.uniforms, uDeciduous: deciduous },
    vertexShader: TREE_DEPTH_VERTEX,
    fragmentShader: TREE_DEPTH_FRAGMENT,
    side: DoubleSide,
  });
  return { material, depth, colors };
}
