// Bäume: die des Spielstands im Tal (fällbar, wachsen, lassen sich antippen) und dichte Deko-Wälder an den
// Berghängen rund ums Tal – genau dort, wo das Gelände Waldflecken malt. Je Baumart und Form-Variante ein
// InstancedMesh; die Laubfarben folgen der Jahreszeit (Frühlingsgrün, Kirschblüte, Herbstrot, kahle Äste).
import { Color, Group, InstancedBufferAttribute, InstancedMesh, Object3D, Sphere, Vector3, type Ray } from 'three';
import type { Game } from '../../core/game';
import type { GameState, TreeEntity } from '../../core/types';
import { plazaOf } from '../../core/village';
import { PLAZA_SOIL, PLOT, tierFor } from '../buildings/BuildingFactory';
import { buildingPlacement } from '../buildings/BuildingLayer';
import { castleCovers, castleSite } from '../scenery/Castle';
import { clamp, hash2, lerp, mulberry32, smoothstep } from '../../core/rng';
import {
  CLOUD_LEVEL,
  rimZ,
  riverInfo,
  tileCenter,
  valleyEdgeDistance,
  worldHeight,
} from '../../core/worldgen';
import type { QualitySettings } from '../quality';
import type { EnvLike } from '../materials/toon';
import { noiseSampler, type NoiseSampler } from '../materials/noiseTexture';
import {
  TREE_SPECIES,
  buildTree,
  createTreeMaterials,
  seasonLeafColors,
  treeSpecies,
  type TreeMaterials,
  type TreeModel,
  type TreeSpecies,
} from './TreeFactory';

/** Form-Varianten je Baumart im Tal */
export const TREE_VARIANTS = 4;
/** Form-Varianten je Baumart an den Hängen */
const SLOPE_VARIANTS = 2;

const UP = new Vector3(0, 1, 0);

/** Sichtbare Größe eines jungen Baums (Wachstum 0 … 1) */
export function growthScale(growth: number): number {
  return 0.35 + 0.65 * clamp(growth, 0, 1);
}

export interface TreePlacement {
  x: number;
  y: number;
  z: number;
  rot: number;
  scale: number;
  variant: number;
}

/** Stelle, Drehung, Größe und Form eines Baums aus dem Spielstand (fest je Kachel) */
export function treePlacement(t: TreeEntity, seed: number): TreePlacement {
  const [cx, cz] = tileCenter(t.i, t.j);
  const x = cx + (hash2(t.i, t.j, seed + 611) - 0.5) * 0.8;
  const z = cz + (hash2(t.i, t.j, seed + 612) - 0.5) * 0.8;
  return {
    x,
    y: worldHeight(x, z, seed) - 0.05,
    z,
    rot: hash2(t.i, t.j, seed + 613) * Math.PI * 2,
    scale: t.scale * growthScale(t.growth),
    variant: Math.min(TREE_VARIANTS - 1, Math.floor(hash2(t.i, t.j, seed + 614) * TREE_VARIANTS)),
  };
}

/** Ein einzelner Wahrzeichen-Baum (nicht fällbar), etwa die Dorflinde */
export interface LandmarkTree {
  x: number;
  y: number;
  z: number;
  rot: number;
  scale: number;
  species: TreeSpecies;
  variant: number;
}

/**
 * Die Dorflinde im Beet der Platzmitte: ein großer Laubbaum, der mit der Optik-Stufe des Platzes wächst.
 * Erst sichtbar, wenn der Platz steht (beim Ausbau bleibt sie stehen).
 */
export function plazaLinden(state: GameState): LandmarkTree | null {
  const b = plazaOf(state);
  if (!b || b.construction?.kind === 'build') return null;
  const p = buildingPlacement(b, state.seed);
  return {
    x: p.x,
    y: p.y + PLOT + PLAZA_SOIL,
    z: p.z,
    rot: hash2(b.i, b.j, state.seed + 617) * Math.PI * 2,
    scale: 0.86 + 0.03 * tierFor(b.level),
    species: 'maple',
    variant: 1,
  };
}

export interface SlopeTree {
  x: number;
  y: number;
  z: number;
  species: TreeSpecies;
  scale: number;
  rot: number;
  variant: number;
}

/** Außerhalb des Spielfelds und vor der Südkante */
function slopeSpotFree(x: number, z: number): boolean {
  if (Math.max(Math.abs(x), Math.abs(z)) <= 66) return false;
  if (z > rimZ(x) - 4) return false;
  return true;
}

/** Waldanteil an einem Hang – dieselbe Formel wie die Waldflecken im Gelände-Shader, dazu ein lichter Saum am Talrand */
export function forestMask(x: number, z: number, h: number, ny: number, noise: NoiseSampler): number {
  const big = noise(x * 0.0031, z * 0.0031, 0);
  const mid = noise(x * 0.021, z * 0.021, 1);
  const outside = smoothstep(6, 30, Math.max(Math.abs(x), Math.abs(z)) - 62);
  const alpine = smoothstep(45, 115, h + (mid - 0.5) * 30) * outside;
  const rockLow = lerp(0.3, 0.22, alpine);
  const rock = smoothstep(rockLow, rockLow + 0.18, 1 - ny + (mid - 0.5) * 0.3);
  const treeLine = 1 - smoothstep(110, 160, h + (mid - 0.5) * 50);
  const forest = outside * smoothstep(0.4, 0.62, big * 0.75 + ny * 0.45) * treeLine * (1 - rock) * smoothstep(4, 16, h);
  const edge = (1 - smoothstep(0, 40, valleyEdgeDistance(x, z))) * treeLine * (1 - rock) * 0.25;
  return clamp(Math.max(forest, edge), 0, 1);
}

/**
 * Deko-Bäume an den Hängen: ein Polargitter um das Tal wird nach Waldanteil gewichtet (nahe Hänge dichter),
 * dann werden `count` Bäume anteilig darin verstreut. Deterministisch je Seed.
 */
/** `blocked(x, z, Bodenhöhe)`: hier wächst kein Hangwald (etwa im Hof und im Burgfelsen des Schlosses) */
export function placeSlopeTrees(seed: number, count: number, blocked?: (x: number, z: number, y: number) => boolean): SlopeTree[] {
  if (count <= 0) return [];
  const noise = noiseSampler();
  const cells: { r: number; dr: number; a0: number; a1: number; w: number }[] = [];
  let total = 0;
  for (let r = 66; r < 560; ) {
    const dr = 4 + (r - 66) * 0.03;
    const n = Math.max(12, Math.round((2 * Math.PI * (r + dr / 2)) / dr));
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const rm = r + dr / 2;
      const x = Math.cos(am) * rm;
      const z = Math.sin(am) * rm;
      if (!slopeSpotFree(x, z)) continue;
      const h = worldHeight(x, z, seed);
      if (h < CLOUD_LEVEL + 10) continue;
      const hx = worldHeight(x + 1.5, z, seed) - h;
      const hz = worldHeight(x, z + 1.5, seed) - h;
      const ny = 1.5 / Math.sqrt(hx * hx + hz * hz + 2.25);
      const m = forestMask(x, z, h, ny, noise);
      if (m <= 0.02) continue;
      const w = m * (a1 - a0) * rm * dr / (1 + Math.pow((r - 66) / 140, 1.6));
      cells.push({ r, dr, a0, a1, w });
      total += w;
    }
    r += dr;
  }
  const rand = mulberry32(seed + 9001);
  const out: SlopeTree[] = [];
  if (total <= 0) return out;
  for (const c of cells) {
    const n = Math.floor((count * c.w) / total + rand());
    for (let k = 0; k < n && out.length < count; k++) {
      const a = lerp(c.a0, c.a1, rand());
      const r = c.r + rand() * c.dr;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const pick = rand();
      const scale = 0.8 + rand() * 0.55;
      const rot = rand() * Math.PI * 2;
      const variant = Math.min(SLOPE_VARIANTS - 1, Math.floor(rand() * SLOPE_VARIANTS));
      if (!slopeSpotFree(x, z)) continue;
      const h = worldHeight(x, z, seed);
      if (h < CLOUD_LEVEL + 8) continue;
      if (blocked?.(x, z, h)) continue;
      if (z < -60) {
        const ri = riverInfo(x, z, seed);
        if (ri.d < ri.w + 2.5) continue;
      }
      // tief unten Laubwald, weiter oben fast nur Fichten
      let species: TreeSpecies = 'pine';
      if (h < 45) species = pick < 0.45 ? 'pine' : pick < 0.62 ? 'oak' : pick < 0.8 ? 'birch' : pick < 0.93 ? 'maple' : 'willow';
      else if (h < 90) species = pick < 0.82 ? 'pine' : 'birch';
      out.push({ x, y: h - 0.12, z, species, scale, rot, variant });
    }
  }
  return out;
}

interface Bucket {
  key: string;
  model: TreeModel;
  mesh: InstancedMesh;
  capacity: number;
  /** Bäume des Spielstands (sonst Deko am Hang) */
  valley: boolean;
}

interface PickVolume {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Kronen-Kugel */
  crown: Sphere;
  /** Stamm: senkrechter Zylinder bis zur Kronenmitte */
  trunkR: number;
  trunkTop: number;
}

export class Forest {
  readonly group = new Group();
  private readonly env: EnvLike;
  private readonly game: Game;
  private readonly lod: 0 | 1;
  private readonly mats = new Map<TreeSpecies, TreeMaterials>();
  private readonly models = new Map<string, TreeModel>();
  private readonly buckets = new Map<string, Bucket>();
  private picks: PickVolume[] = [];
  private lastSpring = -1;
  private lastAutumn = -1;
  /** Hier wächst kein Hangwald: Hof und Burgfelsen des Schlosses */
  readonly slopeBlocked: (x: number, z: number) => boolean;

  constructor(env: EnvLike, game: Game, quality: QualitySettings) {
    this.env = env;
    this.game = game;
    this.lod = quality.treeLod;
    this.group.name = 'forest';
    const site = castleSite(game.map);
    this.slopeBlocked = (x, z) => castleCovers(site, x, z);
    for (const sp of TREE_SPECIES) this.mats.set(sp, createTreeMaterials(env, sp));
    this.buildSlopes(quality.farTrees);
    this.sync();
    this.update();
  }

  /** Anzahl der gezeigten Bäume des Spielstands */
  get treeCount(): number {
    let n = 0;
    for (const b of this.buckets.values()) if (b.valley) n += b.mesh.count;
    return n;
  }

  /** Nach Fällen, Pflanzen oder Wachsen: Instanzen aus dem Spielstand neu setzen */
  sync(): void {
    const seed = this.game.state.seed;
    const groups = new Map<string, { sp: TreeSpecies; variant: number; items: { t: TreeEntity; p: TreePlacement }[] }>();
    for (const t of this.game.state.trees) {
      const sp = treeSpecies(t.species);
      const p = treePlacement(t, seed);
      const key = `${sp}:${p.variant}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { sp, variant: p.variant, items: [] }));
      g.items.push({ t, p });
    }
    for (const b of this.buckets.values()) if (b.valley && !groups.has(b.key)) b.mesh.count = 0;

    this.picks = [];
    const o = new Object3D();
    const color = new Color();
    const cw = new Vector3();
    for (const [key, g] of groups) {
      const bucket = this.bucket(key, g.sp, g.variant, g.items.length, true);
      const m = bucket.model;
      g.items.forEach(({ t, p }, k) => {
        o.position.set(p.x, p.y, p.z);
        o.rotation.set(0, p.rot, 0);
        o.scale.setScalar(p.scale);
        o.updateMatrix();
        bucket.mesh.setMatrixAt(k, o.matrix);
        const r1 = hash2(t.i, t.j, seed + 615);
        const r2 = hash2(t.i, t.j, seed + 616);
        bucket.mesh.setColorAt(k, color.setRGB(0.9 + 0.18 * r1, 0.92 + 0.14 * r2, 0.9 + 0.12 * r1));
        cw.copy(m.crown).applyAxisAngle(UP, p.rot).multiplyScalar(p.scale);
        this.picks.push({
          id: t.id,
          x: p.x,
          y: p.y,
          z: p.z,
          crown: new Sphere(new Vector3(p.x + cw.x, p.y + cw.y, p.z + cw.z), m.crownRadius * p.scale),
          trunkR: Math.max(0.35, m.trunkRadius * p.scale * 1.3),
          trunkTop: p.y + cw.y,
        });
      });
      bucket.mesh.count = g.items.length;
      bucket.mesh.instanceMatrix.needsUpdate = true;
      if (bucket.mesh.instanceColor) bucket.mesh.instanceColor.needsUpdate = true;
      bucket.mesh.computeBoundingSphere();
    }
    this.syncLinden();
  }

  /** Die Dorflinde: eigene Instanz mit Schatten, nicht antippbar (sie lässt sich nicht fällen) */
  private syncLinden(): void {
    const l = plazaLinden(this.game.state);
    let b = this.buckets.get('linden');
    if (!l) {
      if (b) b.mesh.count = 0;
      return;
    }
    if (!b) {
      const model = this.model(l.species, l.variant, this.lod);
      const mats = this.mats.get(l.species)!;
      const mesh = new InstancedMesh(model.geometry, mats.material, 1);
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(3).fill(1), 3);
      mesh.customDepthMaterial = mats.depth;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'linden';
      this.group.add(mesh);
      b = { key: 'linden', model, mesh, capacity: 1, valley: false };
      this.buckets.set('linden', b);
    }
    const o = new Object3D();
    o.position.set(l.x, l.y, l.z);
    o.rotation.set(0, l.rot, 0);
    o.scale.setScalar(l.scale);
    o.updateMatrix();
    b.mesh.setMatrixAt(0, o.matrix);
    // Linden-Grün: etwas heller und gelblicher als der Ahorn
    b.mesh.setColorAt(0, new Color(1.04, 1.1, 0.86));
    b.mesh.count = 1;
    b.mesh.instanceMatrix.needsUpdate = true;
    if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true;
    b.mesh.computeBoundingSphere();
  }

  /** Baum des Spielstands unter dem Strahl (nächster Treffer), sonst null */
  pick(ray: Ray): number | null {
    let best = Infinity;
    let id: number | null = null;
    const hit = new Vector3();
    for (const v of this.picks) {
      if (ray.intersectSphere(v.crown, hit)) {
        const d = hit.distanceTo(ray.origin);
        if (d < best) {
          best = d;
          id = v.id;
        }
      }
      const t = rayVerticalCylinder(ray, v.x, v.z, v.trunkR, v.y, v.trunkTop);
      if (t !== null && t < best) {
        best = t;
        id = v.id;
      }
    }
    return id;
  }

  /** Laubfarben an die Jahreszeit anpassen (billig: nur bei Änderung) */
  update(): void {
    const u = this.env.uniforms;
    const spring = u.uSpring.value;
    const autumn = u.uAutumn.value;
    if (Math.abs(spring - this.lastSpring) < 0.002 && Math.abs(autumn - this.lastAutumn) < 0.002) return;
    this.lastSpring = spring;
    this.lastAutumn = autumn;
    for (const [sp, m] of this.mats) seasonLeafColors(sp, { spring, autumn }, m.colors);
  }

  dispose(): void {
    for (const b of this.buckets.values()) {
      this.group.remove(b.mesh);
      b.mesh.dispose();
    }
    this.buckets.clear();
    for (const m of this.models.values()) m.geometry.dispose();
    this.models.clear();
    for (const m of this.mats.values()) {
      m.material.dispose();
      m.depth.dispose();
    }
    this.mats.clear();
    this.picks = [];
  }

  /** Fernform einer Baumart (für die Wälder der großen Welt; teilt Geometrie mit den Hangwäldern) */
  farModel(sp: TreeSpecies, variant: number): TreeModel {
    return this.model(sp, variant, 1);
  }

  /** Materialien einer Baumart (Jahreszeitfarben folgen Forest.update) */
  materialsOf(sp: TreeSpecies): TreeMaterials {
    return this.mats.get(sp)!;
  }

  // ——— intern ———

  private model(sp: TreeSpecies, variant: number, lod: 0 | 1): TreeModel {
    const key = `${sp}:${variant}:${lod}`;
    let m = this.models.get(key);
    if (!m) {
      m = buildTree(sp, variant * 101 + 7, lod);
      this.models.set(key, m);
    }
    return m;
  }

  private bucket(key: string, sp: TreeSpecies, variant: number, need: number, valley: boolean): Bucket {
    const existing = this.buckets.get(key);
    if (existing && existing.capacity >= need) return existing;
    const model = existing?.model ?? this.model(sp, variant, valley ? this.lod : 1);
    if (existing) {
      this.group.remove(existing.mesh);
      existing.mesh.dispose();
    }
    const capacity = valley ? Math.ceil(Math.max(need, 4) * 1.3) + 4 : need;
    const mats = this.mats.get(sp)!;
    const mesh = new InstancedMesh(model.geometry, mats.material, capacity);
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    mesh.customDepthMaterial = mats.depth;
    mesh.castShadow = valley;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.name = `${valley ? 'trees' : 'slope-trees'}-${key}`;
    this.group.add(mesh);
    const b: Bucket = { key, model, mesh, capacity, valley };
    this.buckets.set(key, b);
    return b;
  }

  private buildSlopes(count: number): void {
    const trees = placeSlopeTrees(this.game.state.seed, count, this.slopeBlocked);
    const groups = new Map<string, SlopeTree[]>();
    for (const t of trees) {
      const key = `slope:${t.species}:${t.variant}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(t);
    }
    const o = new Object3D();
    const color = new Color();
    const rand = mulberry32(this.game.state.seed + 9002);
    for (const [key, list] of groups) {
      const b = this.bucket(key, list[0].species, list[0].variant, list.length, false);
      list.forEach((t, k) => {
        o.position.set(t.x, t.y, t.z);
        o.rotation.set(0, t.rot, 0);
        o.scale.setScalar(t.scale);
        o.updateMatrix();
        b.mesh.setMatrixAt(k, o.matrix);
        const r = rand();
        b.mesh.setColorAt(k, color.setRGB(0.86 + 0.2 * r, 0.9 + 0.14 * rand(), 0.88 + 0.14 * r));
      });
      b.mesh.count = list.length;
      b.mesh.instanceMatrix.needsUpdate = true;
      if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true;
      b.mesh.computeBoundingSphere();
    }
  }
}

/** Abstand entlang des Strahls bis zu einem senkrechten Zylinder (Stamm), sonst null */
export function rayVerticalCylinder(ray: Ray, cx: number, cz: number, r: number, y0: number, y1: number): number | null {
  const o = ray.origin;
  const d = ray.direction;
  const ox = o.x - cx;
  const oz = o.z - cz;
  const a = d.x * d.x + d.z * d.z;
  const c = ox * ox + oz * oz - r * r;
  if (a < 1e-9) {
    if (c > 0) return null;
    const t = d.y < 0 ? (y1 - o.y) / d.y : (y0 - o.y) / d.y;
    return t >= 0 ? t : null;
  }
  const b = 2 * (d.x * ox + d.z * oz);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
    if (t < 0) continue;
    const y = o.y + t * d.y;
    if (y >= y0 && y <= y1) return t;
  }
  return null;
}
