// Bewohner in der Welt: jede Figur ein SkinnedMesh (Anime-Figur aus CharacterFactory) mit eigenem Skelett.
// Tagesablauf aus routine.ts: tagsüber am Arbeitsplatz (oder auf einer Baustelle / dem Dorfplatz), abends in
// Gruppen vor Teehaus, Markt oder Dorfhalle, nachts im Haus (unsichtbar). Wege per A* über ein Kostenraster
// (Wege billig, Wald teuer, Wasser und Gebäude gesperrt, Brücke erst nach der Reparatur), mit Kurven geglättet
// und je Figur etwas seitlich versetzt. Bewegungen (Gehen, Stehen, Arbeiten, Plaudern) entstehen aus Knochen-
// Drehungen. Ferne Figuren bekommen die sparsame Form oder werden ausgeblendet.
import { Group, Ray, Sphere, Vector3, type Bone, type ShaderMaterial, type SkinnedMesh } from 'three';
import type { Game } from '../../core/game';
import type { Clock } from '../../core/clock';
import type { Appearance, Building, Villager } from '../../core/types';
import { GRID, HALF, TILE, inGrid, tileCenter, worldHeight, worldToTile } from '../../core/worldgen';
import { footprint } from '../../core/placement';
import { hash2 } from '../../core/rng';
import { BUILDINGS } from '../../data/buildings';
import { createToonMaterial, type EnvLike } from '../materials/toon';
import type { QualitySettings } from '../quality';
import { buildingPlacement, type BuildingPlacement } from '../buildings/BuildingLayer';
import { bridgeDeck, deckHeightAt, type BridgeDeck } from '../terrain/Bridge';
import { boneMap, buildCharacter, buildCharacterGeometry, expressionFor, type BoneName, type Expression } from './CharacterFactory';
import { findPath, nearestPassable, type Tile } from '../../core/pathfinding';
import { buildCostGrid, goalFor, phaseAt, villagerOffset, type Goal } from './routine';

export type VillagerActivity = 'walk' | 'work' | 'talk' | 'idle' | 'sleep';

/** Wo Gebäude stehen und wo ihre Tür ist (BuildingLayer) */
export interface BuildingLocator {
  doorOf(id: number): Vector3 | null;
  placementOf(id: number): BuildingPlacement | null;
}

const WALK_SPEED = 1.5;
const PLAN_EVERY = 1;
const FAR_HIDE = 150;
const LOD_FAR = 44;
const LOD_NEAR = 38;
const SPAWN_PER_FRAME = 6;
/** Arbeit im Stehen mit beiden Händen (Feld, Ställe) statt Hämmern/Hacken */
const TEND_JOBS = new Set(['field', 'chicken_coop', 'cow_barn', 'sheep_pen', 'beehive', 'forester', 'fisher']);
const GOLDEN = 2.39996;

/** Geländehöhe aus einem 1-Einheiten-Raster über dem Tal (bilinear), außerhalb direkt */
class HeightField {
  private readonly n = GRID * TILE + 1;
  private readonly min = -HALF * TILE;
  private readonly h: Float32Array;
  private readonly seed: number;

  constructor(seed: number) {
    this.seed = seed;
    const n = this.n;
    this.h = new Float32Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) this.h[r * n + c] = worldHeight(this.min + c, this.min + r, seed);
  }

  at(x: number, z: number): number {
    const n = this.n;
    const fx = x - this.min;
    const fz = z - this.min;
    if (!(fx >= 0 && fz >= 0 && fx < n - 1 && fz < n - 1)) return worldHeight(x, z, this.seed);
    const c = Math.floor(fx);
    const r = Math.floor(fz);
    const tx = fx - c;
    const tz = fz - r;
    const k = r * n + c;
    const h = this.h;
    return (h[k] * (1 - tx) + h[k + 1] * tx) * (1 - tz) + (h[k + n] * (1 - tx) + h[k + n + 1] * tx) * tz;
  }
}

interface Spot {
  pos: Vector3;
  /** Blickrichtung am Ziel (Gier-Winkel) */
  face: number | null;
  /** Mitte der Gruppe (Plaudern, Schlendern) */
  center: Vector3 | null;
}

interface Agent {
  id: number;
  mesh: SkinnedMesh;
  bones: Record<BoneName, Bone>;
  hipsY: number;
  look: string;
  expr: Expression;
  lod: 0 | 1;
  height: number;
  placed: boolean;
  inside: boolean;
  goal: Goal;
  goalKey: string;
  pos: Vector3;
  heading: number;
  want: number;
  face: number | null;
  center: Vector3 | null;
  path: Vector3[] | null;
  cum: number[];
  s: number;
  speed: number;
  lane: number;
  pace: number;
  mode: 'work' | 'talk' | 'idle';
  style: 'chop' | 'tend';
  t: number;
  phase: number;
  walk: number;
  wander: number;
  wanderN: number;
}

const lookKey = (a: Appearance): string =>
  [a.skin, a.hair, a.hairStyle, a.eyes, a.outfit, a.top, a.bottom, a.accessory, a.height.toFixed(3)].join(',');

/** Kurven glätten (Chaikin), Endpunkte bleiben */
function chaikin(pts: Vector3[]): Vector3[] {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    if (k > 0) out.push(a.clone().lerp(b, 0.25));
    if (k < pts.length - 2) out.push(a.clone().lerp(b, 0.75));
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** kürzeste Drehung von a nach b um höchstens step */
function turn(a: number, b: number, step: number): number {
  let d = b - a;
  d = ((((d + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
  return Math.abs(d) <= step ? b : a + Math.sign(d) * step;
}

const yawTo = (from: Vector3, to: Vector3): number => Math.atan2(to.x - from.x, to.z - from.z);

export class VillagerLayer {
  readonly group = new Group();
  private readonly game: Game;
  private readonly locator: BuildingLocator;
  private readonly material: ShaderMaterial;
  private readonly shadows: boolean;
  private readonly fixedLod: 0 | 1 | null;
  private readonly agents = new Map<number, Agent>();
  private readonly pending: { id: number; arrive: boolean }[] = [];
  private readonly heights: HeightField;
  private readonly deck: BridgeDeck;
  private cost: Float32Array;
  private costDirty = false;
  private retarget = false;
  private bridgeOpen: boolean;
  private planTimer = 0;
  private started = false;
  private shown = 0;
  private readonly costFn = (i: number, j: number): number => (inGrid(i, j) ? this.cost[j * GRID + i] : Infinity);

  constructor(env: EnvLike, game: Game, locator: BuildingLocator, quality: QualitySettings) {
    this.game = game;
    this.locator = locator;
    this.shadows = quality.shadows > 0;
    this.fixedLod = quality.treeLod === 1 ? 1 : null;
    this.material = createToonMaterial(env, { vertexColors: true, flat: true, rim: 1.2 });
    this.heights = new HeightField(game.state.seed);
    this.deck = bridgeDeck(game.map);
    this.bridgeOpen = (game.state.flags.bridge ?? 0) > 0;
    this.cost = buildCostGrid(game.map, game.state);
    this.group.name = 'villagers';
    this.sync();
  }

  /** alle Bewohner (auch die im Haus) */
  get count(): number {
    return this.agents.size;
  }

  /** sichtbare Bewohner */
  get visibleCount(): number {
    return this.shown;
  }

  /** Bewohner aus dem Spielstand übernehmen (Ankunft, neues Aussehen) */
  sync(): void {
    const s = this.game.state;
    const ids = new Set(s.villagers.map((v) => v.id));
    for (const [id, a] of this.agents) if (!ids.has(id)) this.remove(a);
    for (const v of s.villagers) {
      const a = this.agents.get(v.id);
      if (!a) {
        if (!this.pending.some((p) => p.id === v.id)) this.pending.push({ id: v.id, arrive: this.started });
      } else if (lookKey(v.appearance) !== a.look) this.reshape(a, v, a.expr, true);
    }
  }

  /** Gebäude, Bäume oder Felsen haben sich geändert: Kostenraster neu, bei Gebäuden auch neue Ziele */
  markDirty(buildings = true): void {
    this.costDirty = true;
    if (buildings) this.retarget = true;
  }

  groundAt(x: number, z: number): number {
    if (this.bridgeOpen) {
      const d = deckHeightAt(this.deck, x, z);
      if (d !== null) return d;
    }
    return this.heights.at(x, z);
  }

  positionOf(id: number): Vector3 | null {
    const a = this.agents.get(id);
    return a && a.placed ? a.pos.clone() : null;
  }

  activityOf(id: number): VillagerActivity | null {
    const a = this.agents.get(id);
    if (!a) return null;
    if (a.inside) return 'sleep';
    if (a.path) return 'walk';
    return a.mode;
  }

  meshOf(id: number): SkinnedMesh | null {
    return this.agents.get(id)?.mesh ?? null;
  }

  update(dt: number, clock: Clock, camera?: Vector3): void {
    this.started = true;
    const open = (this.game.state.flags.bridge ?? 0) > 0;
    if (open !== this.bridgeOpen) {
      this.bridgeOpen = open;
      this.costDirty = true;
    }
    if (this.costDirty) {
      this.cost = buildCostGrid(this.game.map, this.game.state);
      this.costDirty = false;
      this.planTimer = 0;
    }
    if (this.retarget) {
      for (const a of this.agents.values()) a.goalKey = '';
      this.retarget = false;
      this.planTimer = 0;
    }
    for (let budget = SPAWN_PER_FRAME; budget > 0 && this.pending.length; budget--) {
      const p = this.pending.shift()!;
      const v = this.game.state.villagers.find((x) => x.id === p.id);
      if (v && !this.agents.has(v.id)) this.create(v, p.arrive);
      if (this.pending.length === 0 || budget === 1) this.planTimer = 0;
    }
    this.planTimer -= dt;
    if (this.planTimer <= 0) {
      this.planTimer = PLAN_EVERY;
      this.plan(clock);
    }
    this.shown = 0;
    for (const a of this.agents.values()) {
      this.step(a, dt);
      this.view(a, camera);
      if (a.mesh.visible) {
        this.animate(a, dt);
        this.shown++;
      }
    }
  }

  /** nächster getroffener Bewohner (Körper und Kopf als Kugeln) */
  pick(ray: Ray): number | null {
    const sphere = new Sphere();
    const hit = new Vector3();
    let best: number | null = null;
    let bestD = Infinity;
    for (const a of this.agents.values()) {
      if (!a.mesh.visible) continue;
      for (const [cy, r] of [
        [0.6, 0.45],
        [1.2, 0.34],
      ]) {
        sphere.center.set(a.pos.x, a.pos.y + cy * a.height, a.pos.z);
        sphere.radius = r * a.height;
        if (!ray.intersectSphere(sphere, hit)) continue;
        const d = hit.distanceTo(ray.origin);
        if (d < bestD) {
          bestD = d;
          best = a.id;
        }
      }
    }
    return best;
  }

  dispose(): void {
    for (const a of [...this.agents.values()]) this.remove(a);
    this.pending.length = 0;
    this.material.dispose();
  }

  // ——— intern ———

  private create(v: Villager, arrive: boolean): void {
    const expr = expressionFor(v.mood);
    const lod = this.fixedLod ?? 0;
    const mesh = buildCharacter(v.appearance, { lod, expression: expr, material: this.material });
    this.dress(mesh, v.id);
    const bones = boneMap(mesh);
    const a: Agent = {
      id: v.id,
      mesh,
      bones,
      hipsY: bones.hips.position.y,
      look: lookKey(v.appearance),
      expr,
      lod,
      height: Math.min(1.3, Math.max(0.7, v.appearance.height || 1)),
      placed: false,
      inside: false,
      goal: { building: null, place: 'stay', inside: false, activity: 'idle' },
      goalKey: '',
      pos: new Vector3(),
      heading: hash2(v.id, 3) * Math.PI * 2,
      want: 0,
      face: null,
      center: null,
      path: null,
      cum: [],
      s: 0,
      speed: 0,
      lane: (hash2(v.id, 11) - 0.5) * 0.6,
      pace: 0.9 + hash2(v.id, 13) * 0.2,
      mode: 'idle',
      style: 'chop',
      t: hash2(v.id, 17) * 10,
      phase: 0,
      walk: 0,
      wander: 2 + hash2(v.id, 19) * 6,
      wanderN: 0,
    };
    a.want = a.heading;
    if (arrive) {
      // Neuankömmlinge kommen an der Dorfhalle an und gehen von dort los
      const hall = this.game.state.buildings.find((b) => b.type === 'townhall');
      const spot = hall ? this.anchor(hall).front : this.startPoint();
      a.pos.copy(this.passable(spot));
      a.placed = true;
    }
    this.agents.set(v.id, a);
    this.group.add(mesh);
  }

  private dress(mesh: SkinnedMesh, id: number): void {
    mesh.name = `villager:${id}`;
    mesh.userData.villager = id;
    mesh.castShadow = this.shadows;
    mesh.receiveShadow = true;
    const sphere = mesh.geometry.boundingSphere!.clone();
    mesh.boundingSphere = sphere;
    mesh.visible = false;
  }

  /** neue Form (Laune, Detailstufe, Aussehen); Skelett bleibt, außer die Größe ändert sich */
  private reshape(a: Agent, v: Villager, expr: Expression, look = false): void {
    if (look) {
      const keep = { pos: a.pos.clone(), heading: a.heading };
      this.remove(a);
      this.create(v, false);
      const b = this.agents.get(v.id)!;
      Object.assign(b, { placed: a.placed, inside: a.inside, goal: a.goal, goalKey: '', heading: keep.heading, want: keep.heading });
      b.pos.copy(keep.pos);
      return;
    }
    const old = a.mesh.geometry;
    const { geometry } = buildCharacterGeometry(v.appearance, { lod: a.lod, expression: expr });
    geometry.boundingSphere!.radius *= 1.35;
    a.mesh.geometry = geometry;
    a.mesh.boundingSphere = geometry.boundingSphere!.clone();
    a.expr = expr;
    old.dispose();
  }

  private setLod(a: Agent, lod: 0 | 1): void {
    if (a.lod === lod) return;
    const v = this.game.state.villagers.find((x) => x.id === a.id);
    if (!v) return;
    a.lod = lod;
    this.reshape(a, v, a.expr);
  }

  private remove(a: Agent): void {
    this.group.remove(a.mesh);
    a.mesh.geometry.dispose();
    a.mesh.skeleton.dispose();
    this.agents.delete(a.id);
  }

  private startPoint(): Vector3 {
    const [x, z] = tileCenter(this.game.map.start.i, this.game.map.start.j);
    return new Vector3(x, 0, z);
  }

  /** Lage, Blickrichtung und Vorplatz eines Gebäudes */
  private anchor(b: Building): { center: Vector3; out: Vector3; side: Vector3; front: Vector3; halfDepth: number; halfWidth: number } {
    const place = this.locator.placementOf(b.id) ?? buildingPlacement(b, this.game.state.seed);
    const center = new Vector3(place.x, 0, place.z);
    const out = new Vector3(Math.sin(place.rot), 0, Math.cos(place.rot));
    const side = new Vector3(out.z, 0, -out.x);
    const def = BUILDINGS[b.type];
    const [w, d] = def ? footprint(def, b.rot) : [1, 1];
    const alongX = Math.abs(out.x) > 0.5;
    const halfDepth = ((alongX ? w : d) * TILE) / 2;
    const halfWidth = ((alongX ? d : w) * TILE) / 2;
    const door = this.locator.doorOf(b.id) ?? center.clone().addScaledVector(out, halfDepth + 0.4);
    const rel = door.clone().sub(center);
    const front = center
      .clone()
      .addScaledVector(out, Math.max(rel.dot(out), halfDepth) + 0.7)
      .addScaledVector(side, rel.dot(side));
    front.y = 0;
    return { center, out, side, front, halfDepth, halfWidth };
  }

  private passable(p: Vector3): Vector3 {
    const [i, j] = worldToTile(p.x, p.z);
    if (Number.isFinite(this.costFn(i, j))) return p.clone();
    const t = nearestPassable(this.costFn, [i, j], 8);
    if (!t) return p.clone();
    const [x, z] = tileCenter(t[0], t[1]);
    return new Vector3(x, 0, z);
  }

  private spotFor(g: Goal, slot: number): Spot | null {
    if (g.building === null) return null;
    const b = this.game.state.buildings.find((x) => x.id === g.building);
    if (!b) return null;
    const an = this.anchor(b);
    let pos: Vector3;
    let face: number | null = null;
    let center: Vector3 | null = null;
    switch (g.place) {
      case 'job': {
        const lateral = (slot % 2 ? 1 : -1) * (0.45 + 0.75 * Math.floor(slot / 2));
        pos = an.front.clone().addScaledVector(an.side, Math.max(-an.halfWidth, Math.min(an.halfWidth, lateral)));
        face = Math.atan2(-an.out.x, -an.out.z);
        break;
      }
      case 'site': {
        const ang = slot * GOLDEN + 0.6;
        const r = Math.max(an.halfDepth, an.halfWidth) + 0.7;
        pos = an.center.clone().add(new Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r));
        pos = this.passable(pos);
        face = yawTo(pos, an.center);
        return { pos, face, center: null };
      }
      case 'social':
      case 'square': {
        if (BUILDINGS[b.type]?.walkable) {
          // Dorfplatz: im Kreis um Linde und Rundbank, auf dem Pflaster
          center = an.center.clone();
          const ang = slot * GOLDEN + hash2(b.id, 3) * Math.PI * 2;
          const r = 1.65 + 0.32 * (slot % 3);
          pos = center.clone().add(new Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r));
          return { pos, face: yawTo(pos, center), center };
        }
        center = an.front.clone().addScaledVector(an.out, 1.6);
        const ang = slot * GOLDEN + hash2(b.id, 3) * Math.PI * 2;
        const r = 0.95 + 0.32 * Math.floor(slot / 5);
        pos = center.clone().add(new Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r));
        pos = this.passable(pos);
        face = yawTo(pos, center);
        return { pos, face, center };
      }
      case 'home':
        pos = an.front.clone();
        face = Math.atan2(-an.out.x, -an.out.z);
        break;
      default:
        return null;
    }
    return { pos: this.passable(pos), face, center };
  }

  private plan(clock: Clock): void {
    const s = this.game.state;
    const goals = new Map<number, Goal>();
    const groups = new Map<string, number[]>();
    for (const v of s.villagers) {
      if (!this.agents.has(v.id)) continue;
      const g = goalFor(v, s, phaseAt(clock.hourF, villagerOffset(v.id)), clock.day);
      goals.set(v.id, g);
      const key = `${g.building}:${g.place}`;
      const list = groups.get(key);
      if (list) list.push(v.id);
      else groups.set(key, [v.id]);
    }
    for (const v of s.villagers) {
      const a = this.agents.get(v.id);
      const g = goals.get(v.id);
      if (!a || !g) continue;
      const expr = expressionFor(v.mood);
      if (expr !== a.expr) this.reshape(a, v, expr);
      const slot = groups.get(`${g.building}:${g.place}`)!.indexOf(v.id);
      const key = `${g.building}:${g.place}:${slot}`;
      if (key === a.goalKey && a.placed) continue;
      a.goalKey = key;
      a.goal = g;
      const b = g.building === null ? undefined : s.buildings.find((x) => x.id === g.building);
      a.style = g.place === 'job' && b && TEND_JOBS.has(b.type) ? 'tend' : 'chop';
      const spot = this.spotFor(g, slot);
      a.face = spot?.face ?? null;
      a.center = spot?.center ?? null;
      if (!a.placed) {
        // beim Laden: gleich am Ziel
        a.pos.copy(spot?.pos ?? this.passable(this.startPoint()));
        a.heading = a.want = spot?.face ?? a.heading;
        a.placed = true;
        this.arrive(a);
        continue;
      }
      if (a.inside) a.inside = false;
      if (spot) this.routeTo(a, spot.pos);
      else {
        a.path = null;
        a.mode = 'idle';
      }
    }
  }

  private routeTo(a: Agent, dest: Vector3): void {
    const from: Tile = worldToTile(a.pos.x, a.pos.z);
    const to: Tile = worldToTile(dest.x, dest.z);
    const s0 = Number.isFinite(this.costFn(from[0], from[1])) ? from : nearestPassable(this.costFn, from, 8);
    const s1 = Number.isFinite(this.costFn(to[0], to[1])) ? to : nearestPassable(this.costFn, to, 8);
    if (!s0 || !s1) return this.snap(a, dest);
    const tiles = s0[0] === s1[0] && s0[1] === s1[1] ? [s0] : findPath(this.costFn, s0, s1);
    if (tiles.length === 0) return this.snap(a, dest);
    let pts: Vector3[] = [new Vector3(a.pos.x, 0, a.pos.z)];
    for (let k = 1; k < tiles.length - 1; k++) {
      const [x, z] = tileCenter(tiles[k][0], tiles[k][1]);
      pts.push(new Vector3(x, 0, z));
    }
    pts.push(new Vector3(dest.x, 0, dest.z));
    pts = chaikin(chaikin(pts));
    const cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + pts[k].distanceTo(pts[k - 1]));
    if (cum[cum.length - 1] < 0.05) return this.snap(a, dest);
    a.path = pts;
    a.cum = cum;
    a.s = 0;
  }

  private snap(a: Agent, dest: Vector3): void {
    a.pos.set(dest.x, a.pos.y, dest.z);
    this.arrive(a);
  }

  private arrive(a: Agent): void {
    a.path = null;
    a.speed = 0;
    if (a.goal.inside) {
      a.inside = true;
      a.mode = 'idle';
      return;
    }
    a.mode = a.goal.activity === 'work' ? 'work' : a.goal.activity === 'talk' ? 'talk' : 'idle';
  }

  /** Punkt und Richtung auf dem Weg bei Strecke s */
  private sample(a: Agent, s: number, p: Vector3, t: Vector3): void {
    const pts = a.path!;
    const cum = a.cum;
    let k = 1;
    while (k < cum.length - 1 && cum[k] < s) k++;
    const seg = cum[k] - cum[k - 1];
    const f = seg > 1e-6 ? (s - cum[k - 1]) / seg : 1;
    p.copy(pts[k - 1]).lerp(pts[k], Math.min(1, Math.max(0, f)));
    t.copy(pts[k]).sub(pts[k - 1]);
    if (t.lengthSq() < 1e-10) t.set(Math.sin(a.heading), 0, Math.cos(a.heading));
    t.normalize();
  }

  private readonly tmpP = new Vector3();
  private readonly tmpT = new Vector3();

  private step(a: Agent, dt: number): void {
    if (!a.placed || a.inside) return;
    if (a.path) {
      const L = a.cum[a.cum.length - 1];
      const [i, j] = worldToTile(a.pos.x, a.pos.z);
      const c = this.costFn(i, j);
      const mult = c <= 0.5 ? 1.3 : c >= 3 && Number.isFinite(c) ? 0.7 : 1;
      a.speed += (WALK_SPEED * a.pace * mult - a.speed) * Math.min(1, dt * 3);
      a.s = Math.min(L, a.s + a.speed * dt);
      this.sample(a, a.s, this.tmpP, this.tmpT);
      const env = Math.max(0, Math.min(1, a.s / 1.5, (L - a.s) / 1.5));
      const t = this.tmpT;
      a.pos.set(this.tmpP.x + t.z * a.lane * env, a.pos.y, this.tmpP.z - t.x * a.lane * env);
      a.want = Math.atan2(t.x, t.z);
      if (a.s >= L - 1e-4) this.arrive(a);
    } else {
      if (a.face !== null) a.want = a.face;
      // ohne Arbeit auf dem Dorfplatz: umherschlendern
      if (a.goal.place === 'square' && a.center) {
        a.wander -= dt;
        if (a.wander <= 0) {
          a.wanderN++;
          a.wander = 8 + hash2(a.id, a.wanderN, 5) * 14;
          const ang = hash2(a.id, a.wanderN, 7) * Math.PI * 2;
          const r = 1 + hash2(a.id, a.wanderN, 9) * 3.5;
          const dest = this.passable(a.center.clone().add(new Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r)));
          a.face = yawTo(dest, a.center);
          this.routeTo(a, dest);
        }
      }
    }
    a.heading = turn(a.heading, a.want, (a.path ? 7 : 3) * dt);
  }

  private view(a: Agent, camera?: Vector3): void {
    let vis = a.placed && !a.inside;
    if (vis) {
      a.pos.y = this.groundAt(a.pos.x, a.pos.z);
      a.mesh.position.copy(a.pos);
      a.mesh.rotation.y = a.heading;
      if (camera) {
        const d = camera.distanceTo(a.pos);
        vis = d < FAR_HIDE;
        if (this.fixedLod === null) {
          if (a.lod === 0 && d > LOD_FAR) this.setLod(a, 1);
          else if (a.lod === 1 && d < LOD_NEAR) this.setLod(a, 0);
        }
      }
    }
    a.mesh.visible = vis;
  }

  /** Knochen-Bewegung: Gehen, Stehen, Arbeiten, Plaudern (weich überblendet) */
  private animate(a: Agent, dt: number): void {
    const B = a.bones;
    a.t += dt;
    const t = a.t;
    const walking = a.path !== null;
    a.walk += ((walking ? 1 : 0) - a.walk) * Math.min(1, dt * 5);
    const w = a.walk;
    // Schrittlänge etwa eine Körpergröße
    a.phase += ((Math.PI * 2 * Math.max(a.speed, walking ? 0.6 : 0)) / (1.05 * a.height)) * dt;
    const sw = Math.sin(a.phase);
    const cw = Math.cos(a.phase);
    let legL = 0;
    let legR = 0;
    let armLx = 0.04;
    let armRx = 0.04;
    let armLz = 0.1;
    let armRz = -0.1;
    let spineX = 0;
    let spineY = 0;
    let headX = 0;
    let headY = 0;
    const seed = a.id * 1.7;
    if (a.mode === 'work') {
      if (a.style === 'tend') {
        const k = Math.sin(t * 2.4 + seed);
        armLx = armRx = -0.8 + 0.3 * k;
        armLz = 0.18;
        armRz = -0.18;
        spineX = 0.32 + 0.08 * k;
        headX = 0.18;
      } else {
        // Ausholen langsam, Schlag schnell
        const c = (t * 0.9 + seed) % 1;
        const raise = c < 0.7 ? c / 0.7 : 1 - (c - 0.7) / 0.15;
        const r = Math.max(0, Math.min(1, raise));
        armRx = -0.55 - 1.75 * r * r;
        armLx = -0.6;
        armLz = 0.2;
        spineX = 0.18 - 0.08 * r;
        headX = 0.12;
      }
    } else if (a.mode === 'talk') {
      const speaking = Math.sin(t * 0.45 + seed) > 0.1;
      if (speaking) {
        armRx = -0.45 - 0.35 * Math.max(0, Math.sin(t * 2.3 + seed));
        armRz = -0.25;
        headX = 0.06 * Math.sin(t * 3.1);
        headY = 0.08 * Math.sin(t * 0.9 + seed);
      } else {
        armLx = armRx = 0.14;
        headY = 0.18 * Math.sin(t * 0.33 + seed);
        headX = -0.04;
      }
      spineX = 0.02 * Math.sin(t * 1.6);
    } else {
      headY = 0.4 * Math.sin(t * 0.27 + seed);
      headX = 0.05 * Math.sin(t * 0.6 + seed);
      spineX = 0.015 * Math.sin(t * 1.7);
      armLz = 0.1 + 0.02 * Math.sin(t * 1.7);
      armRz = -armLz;
    }
    // Gehen darüberblenden
    const mix = (x: number, y: number): number => x + (y - x) * w;
    legL = mix(legL, -0.55 * sw);
    legR = mix(legR, 0.55 * sw);
    armLx = mix(armLx, 0.45 * sw);
    armRx = mix(armRx, -0.45 * sw);
    armLz = mix(armLz, 0.08);
    armRz = mix(armRz, -0.08);
    spineX = mix(spineX, 0.07);
    spineY = mix(spineY, 0.1 * sw);
    headX = mix(headX, -0.04);
    headY = mix(headY, -0.06 * sw);
    B.legL.rotation.set(legL, 0, 0);
    B.legR.rotation.set(legR, 0, 0);
    B.armL.rotation.set(armLx, 0, armLz);
    B.armR.rotation.set(armRx, 0, armRz);
    B.spine.rotation.set(spineX, spineY, 0);
    B.head.rotation.set(headX, headY, 0);
    B.hips.position.y = a.hipsY + w * Math.abs(cw) * 0.035 * a.height;
    B.hips.rotation.set(0, 0, w * 0.04 * sw);
  }
}
