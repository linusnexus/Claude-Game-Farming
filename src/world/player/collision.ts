/**
 * Boden und Hindernisse für die Spielfigur: wo sie stehen kann, wie hoch der Boden ist und wie sie an Wänden
 * entlanggleitet. Grundlage sind dieselben Kacheln wie für die Wege der Einwohner, verfeinert um die echten Formen:
 * Gebäude als etwas eingezogene Rechtecke, Felsen und Baumstämme als Kreise, die Linde mit Rundbank in der Platzmitte.
 */
import type { Game } from '../../core/game';
import { CLOUD_LEVEL, GRID, HALF, TILE, TileKind, WATER_LEVEL, homeOrigin, inGrid, regionIdAt, riverInfo } from '../../core/worldgen';
import { WORLD_BORDER, edgeMetric } from '../../core/worldmap/WorldGen';
import { footprint, isBridgeTile } from '../../core/placement';
import { BUILDINGS } from '../../data/buildings';
import { PLOT, plazaObstacles, tierFor } from '../buildings/BuildingFactory';
import { buildingBase, buildingPlacement } from '../buildings/BuildingLayer';
import { treePlacement } from '../vegetation/Forest';
import { rockPlacement } from '../terrain/Boulders';
import { bridgeDeck, deckHeightAt, type BridgeDeck } from '../terrain/Bridge';
import { HeightField } from '../terrain/HeightField';

export interface XZ {
  x: number;
  z: number;
}

export interface GroundQuery {
  /** Oberkante des begehbaren Bodens (Gelände, Pflaster, Brückendeck) */
  heightAt(x: number, z: number): number;
  /** true, wenn ein Kreis mit Radius r hier irgendwo anstößt */
  blocked(x: number, z: number, r: number): boolean;
}

/** Halbe Schulterbreite der Figur */
export const PLAYER_RADIUS = 0.28;
/** Gebäude-Grundrisse werden so weit eingezogen: Mauern stehen nicht ganz am Kachelrand */
const WALL_INSET = 0.25;
const TRUNK_RADIUS = 0.32;
const ROCK_RADIUS = 0.85;
/** Linde mit Rundbank in der Mitte des Dorfplatzes */
const PLAZA_CENTER_RADIUS = 1.32;
/** Pflaster-Oberkante über dem Grundstück */
const PAVING = 0.03;

type Shape = { c: true; x: number; z: number; r: number } | { c: false; x0: number; z0: number; x1: number; z1: number };

/** Kamera-Hindernisse: Baumstämme (Höhe), die Linde, Felsen */
const TRUNK_TOP = 5;
const LINDEN_TRUNK = 0.5;
const LINDEN_TOP = 7.5;

interface Pillar {
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
}

const MIN = -HALF * TILE;
const MAX = HALF * TILE;

export class VillageGround implements GroundQuery {
  private readonly game: Game;
  private readonly heights: HeightField;
  private readonly deck: BridgeDeck;
  /** 1 = Kachel ist nicht begehbar (Wasser, Klippe, Nebel, kaputte Brücke) */
  private tileBlock = new Uint8Array(GRID * GRID);
  /** Formen je Kachel, die in sie hineinragen */
  private buckets: Shape[][] = [];
  /** Pflasterhöhe je Kachel (NaN = Gelände) */
  private paved = new Float32Array(GRID * GRID);
  /** Kachel liegt auf einem Weg oder dem Platz (schnelleres Gehen) */
  private path = new Uint8Array(GRID * GRID);
  private bridgeOpen = false;
  /** senkrechte Hindernisse für die Kamera */
  private pillars: Pillar[] = [];
  /** Weltkoordinaten des Dorf-Ursprungs */
  private readonly origin: { x: number; z: number };

  constructor(game: Game) {
    this.game = game;
    this.heights = new HeightField(game.map.seed);
    this.origin = homeOrigin();
    this.deck = bridgeDeck(game.map);
    this.refresh();
  }

  /** Nach Bauen, Abreißen, Fällen, Abbauen oder Freischalten neu einlesen */
  refresh(): void {
    const { map, state } = this.game;
    const block = new Uint8Array(GRID * GRID);
    const buckets: Shape[][] = Array.from({ length: GRID * GRID }, () => []);
    const paved = new Float32Array(GRID * GRID).fill(NaN);
    const path = new Uint8Array(GRID * GRID);
    const pillars: Pillar[] = [];
    this.bridgeOpen = (state.flags.bridge ?? 0) > 0;
    for (let k = 0; k < GRID * GRID; k++) {
      const i = k % GRID;
      const j = (k - i) / GRID;
      const kind = map.tiles[k];
      if (isBridgeTile(map, i, j)) {
        // auch die morsche Brücke trägt die Figur (über die heile Bretterhälfte); Bewohner warten auf die Reparatur
        block[k] = 0;
        if (this.bridgeOpen) path[k] = 1;
        continue;
      }
      // gesperrte Gegenden darf man zu Fuß erkunden (Bauen und Ernten bleiben dort gesperrt); nur außerhalb aller Gegenden ist Schluss
      if (kind === TileKind.Water || kind === TileKind.Cliff || regionIdAt(map, i, j) === null) block[k] = 1;
    }
    const add = (s: Shape): void => {
      const [x0, z0, x1, z1] = s.c ? [s.x - s.r, s.z - s.r, s.x + s.r, s.z + s.r] : [s.x0, s.z0, s.x1, s.z1];
      const i0 = Math.max(0, Math.floor((x0 - MIN) / TILE));
      const i1 = Math.min(GRID - 1, Math.floor((x1 - MIN) / TILE));
      const j0 = Math.max(0, Math.floor((z0 - MIN) / TILE));
      const j1 = Math.min(GRID - 1, Math.floor((z1 - MIN) / TILE));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) buckets[j * GRID + i].push(s);
    };
    for (const t of state.trees) {
      const p = treePlacement(t, state.seed);
      add({ c: true, x: p.x, z: p.z, r: TRUNK_RADIUS });
      pillars.push({ x: p.x, z: p.z, r: TRUNK_RADIUS, y0: p.y - 1, y1: p.y + TRUNK_TOP * Math.max(0.4, p.scale) });
    }
    for (const r of state.rocks) {
      const p = rockPlacement(r, state.seed);
      add({ c: true, x: p.x, z: p.z, r: ROCK_RADIUS * r.size });
      pillars.push({ x: p.x, z: p.z, r: ROCK_RADIUS * r.size * 0.8, y0: p.y - 1, y1: p.y + 1.2 * r.size });
    }
    for (const b of state.buildings) {
      const def = BUILDINGS[b.type];
      if (!def) continue;
      const [w, d] = footprint(def, b.rot);
      const x0 = (b.i - HALF) * TILE;
      const z0 = (b.j - HALF) * TILE;
      if (def.walkable || b.type === 'path_dirt' || b.type === 'path_stone') {
        const top = def.walkable ? buildingBase(b, state.seed) + PLOT + PAVING : NaN;
        for (let j = b.j; j < b.j + d; j++)
          for (let i = b.i; i < b.i + w; i++) {
            if (!inGrid(i, j)) continue;
            path[j * GRID + i] = 1;
            paved[j * GRID + i] = top;
          }
        if (def.walkable) {
          // Linde mit Rundbank in der Mitte, Laternen, Anschlagbrett und Kübel am Rand
          const pl = buildingPlacement(b, state.seed);
          add({ c: true, x: pl.x, z: pl.z, r: PLAZA_CENTER_RADIUS });
          pillars.push({ x: pl.x, z: pl.z, r: LINDEN_TRUNK, y0: pl.y - 1, y1: pl.y + LINDEN_TOP });
          const cs = Math.cos(pl.rot);
          const sn = Math.sin(pl.rot);
          for (const o of plazaObstacles(tierFor(b.level)))
            add({ c: true, x: pl.x + o.x * cs + o.z * sn, z: pl.z - o.x * sn + o.z * cs, r: o.r });
        }
        continue;
      }
      add({ c: false, x0: x0 + WALL_INSET, z0: z0 + WALL_INSET, x1: x0 + w * TILE - WALL_INSET, z1: z0 + d * TILE - WALL_INSET });
    }
    this.tileBlock = block;
    this.buckets = buckets;
    this.paved = paved;
    this.path = path;
    this.pillars = pillars;
  }

  /** Abstand von `from` bis zum ersten Stamm oder Felsen auf dem Weg nach `to` (Infinity = frei) – für die Kamera */
  cameraHit(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }): number {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz);
    const a = dx * dx + dz * dz;
    if (len === 0 || a < 1e-9) return Infinity;
    const minX = Math.min(from.x, to.x);
    const maxX = Math.max(from.x, to.x);
    const minZ = Math.min(from.z, to.z);
    const maxZ = Math.max(from.z, to.z);
    let best = Infinity;
    for (const p of this.pillars) {
      if (p.x + p.r < minX || p.x - p.r > maxX || p.z + p.r < minZ || p.z - p.r > maxZ) continue;
      // Eintritt in den senkrechten Zylinder: |from + t·d − c|² = r² (nur x/z)
      const fx = from.x - p.x;
      const fz = from.z - p.z;
      const b = fx * dx + fz * dz;
      const c = fx * fx + fz * fz - p.r * p.r;
      if (c <= 0) continue;
      const disc = b * b - a * c;
      if (disc < 0) continue;
      const t = (-b - Math.sqrt(disc)) / a;
      if (t < 0 || t > 1) continue;
      const y = from.y + dy * t;
      if (y < p.y0 || y > p.y1) continue;
      if (t * len < best) best = t * len;
    }
    return best;
  }

  /** Abgrund unter dem Wolkenmeer, tiefes Wasser, der Dorffluss vor dem Raster, Felswände und die Grenze im Meer am Weltrand */
  private worldBlocked(x: number, z: number): boolean {
    const o = this.origin;
    if (edgeMetric(x + o.x, z + o.z) > WORLD_BORDER) return true;
    const h = this.heights.at(x, z);
    if (h < CLOUD_LEVEL + 6 || h < WATER_LEVEL - MAX_WADE) return true;
    const river = riverInfo(x, z, this.game.map.seed);
    if (river.d < river.w - 0.3) return true;
    const d = 0.8;
    const sx = Math.abs(this.heights.at(x + d, z) - this.heights.at(x - d, z));
    const sz = Math.abs(this.heights.at(x, z + d) - this.heights.at(x, z - d));
    return Math.max(sx, sz) / (2 * d) > MAX_SLOPE;
  }

  heightAt(x: number, z: number): number {
    const d = deckHeightAt(this.deck, x, z);
    if (d !== null) return d;
    const k = tileIndex(x, z);
    if (k >= 0 && !Number.isNaN(this.paved[k])) return this.paved[k];
    return this.heights.at(x, z);
  }

  /** auf Weg, Platz oder Brücke: dort geht man etwas schneller */
  onPath(x: number, z: number): boolean {
    const k = tileIndex(x, z);
    return k >= 0 && this.path[k] === 1;
  }

  blocked(x: number, z: number, r: number): boolean {
    // über den Dorfrand hinaus gelten die Regeln der großen Welt
    if (x - r < MIN || z - r < MIN || x + r > MAX || z + r > MAX) {
      if (this.worldBlocked(x, z)) return true;
      if (x + r < MIN || z + r < MIN || x - r > MAX || z - r > MAX) return false;
    }
    const i0 = Math.max(0, Math.floor((x - r - MIN) / TILE));
    const i1 = Math.min(GRID - 1, Math.floor((x + r - MIN) / TILE));
    const j0 = Math.max(0, Math.floor((z - r - MIN) / TILE));
    const j1 = Math.min(GRID - 1, Math.floor((z + r - MIN) / TILE));
    const r2 = r * r;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const k = j * GRID + i;
        if (this.tileBlock[k]) {
          const tx = MIN + i * TILE;
          const tz = MIN + j * TILE;
          if (rectDist2(x, z, tx, tz, tx + TILE, tz + TILE) < r2) return true;
        }
        for (const s of this.buckets[k]) {
          if (s.c) {
            const dx = x - s.x;
            const dz = z - s.z;
            const rr = r + s.r;
            if (dx * dx + dz * dz < rr * rr) return true;
          } else if (rectDist2(x, z, s.x0, s.z0, s.x1, s.z1) < r2) return true;
        }
      }
    return false;
  }
}

/** steiler als das (Höhe je Strecke) geht es zu Fuß nicht weiter */
const MAX_SLOPE = 1.05;
/** so tiefes Wasser ist (noch) nicht zu durchqueren */
const MAX_WADE = 0.45;

function tileIndex(x: number, z: number): number {
  const i = Math.floor((x - MIN) / TILE);
  const j = Math.floor((z - MIN) / TILE);
  return inGrid(i, j) ? j * GRID + i : -1;
}

/** Quadrat des Abstands von (x, z) zum Rechteck (0, wenn innen) */
function rectDist2(x: number, z: number, x0: number, z0: number, x1: number, z1: number): number {
  const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0;
  const dz = z < z0 ? z0 - z : z > z1 ? z - z1 : 0;
  return dx * dx + dz * dz;
}

/**
 * Bewegt um `delta` und gleitet an Hindernissen entlang: in kleinen Teilschritten; geht der ganze Schritt nicht,
 * dann nur der Anteil entlang x oder entlang z. Eine Figur, die schon feststeckt, darf sich nur herausbewegen.
 */
export function moveWithCollision(ground: GroundQuery, pos: XZ, delta: XZ, radius: number): XZ {
  const len = Math.hypot(delta.x, delta.z);
  let x = pos.x;
  let z = pos.z;
  if (len === 0) return { x, z };
  const steps = Math.max(1, Math.ceil(len / (radius * 0.5)));
  const sx = delta.x / steps;
  const sz = delta.z / steps;
  for (let s = 0; s < steps; s++) {
    if (!ground.blocked(x + sx, z + sz, radius)) {
      x += sx;
      z += sz;
    } else if (sx !== 0 && !ground.blocked(x + sx, z, radius)) x += sx;
    else if (sz !== 0 && !ground.blocked(x, z + sz, radius)) z += sz;
    else break;
  }
  return { x, z };
}

/** Steht die Figur frei, bleibt sie; sonst der nächste freie Platz auf Ringen um sie herum */
/** Landeplatz der Schnellreise: der nächste begehbare Platz bis `maxDist` Meter vom Ziel, sonst null */
export function landingSpot(ground: GroundQuery, pos: XZ, radius: number, maxDist = 3000): XZ | null {
  if (!ground.blocked(pos.x, pos.z, radius)) return { x: pos.x, z: pos.z };
  for (let d = 2; d <= maxDist; d += Math.max(2, d * 0.04)) {
    const n = Math.min(96, Math.max(8, Math.ceil((Math.PI * 2 * d) / Math.max(2, d * 0.04))));
    for (let s = 0; s < n; s++) {
      const a = (s / n) * Math.PI * 2;
      const x = pos.x + Math.sin(a) * d;
      const z = pos.z + Math.cos(a) * d;
      if (!ground.blocked(x, z, radius)) return { x, z };
    }
  }
  return null;
}

export function freeSpotNear(ground: GroundQuery, pos: XZ, radius: number): XZ {
  if (!ground.blocked(pos.x, pos.z, radius)) return { x: pos.x, z: pos.z };
  for (let d = 0.5; d <= 40; d += 0.5) {
    const n = Math.max(8, Math.ceil((Math.PI * 2 * d) / 0.5));
    for (let s = 0; s < n; s++) {
      const a = (s / n) * Math.PI * 2;
      const x = pos.x + Math.sin(a) * d;
      const z = pos.z + Math.cos(a) * d;
      if (!ground.blocked(x, z, radius)) return { x, z };
    }
  }
  return { x: pos.x, z: pos.z };
}
