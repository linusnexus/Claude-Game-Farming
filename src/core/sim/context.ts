// Rahmen eines Simulationsschritts und Zwischenspeicher, die nur bei Änderungen am Dorf neu berechnet werden.
import { BUILDINGS, CROPS } from '../../data';
import type { Game } from '../game';
import type { GameState, TreeEntity, Villager } from '../types';
import type { Clock } from '../clock';
import type { Modifiers } from '../modifiers';
import { getModifiers } from '../modifiers';
import { computeHarmony } from '../harmony';
import { isComplete } from '../buildingState';
import { centerOf } from '../helpers';

export interface SimSummary {
  /** nachgerechnete Sekunden (höchstens MAX_OFFLINE_MS) */
  seconds: number;
  produced: Record<string, number>;
  /** automatisch geerntete Feldfrüchte */
  harvested: number;
  levelUps: number;
  /** Namen neuer Bewohner */
  arrivals: string[];
}

export function emptySummary(): SimSummary {
  return { seconds: 0, produced: {}, harvested: 0, levelUps: 0, arrivals: [] };
}

/** Dinge, die nur von der Anordnung des Dorfes abhängen */
export interface LayoutCache {
  layoutVersion: number;
  /** Spielzeit der Berechnung (ms) */
  stamp: number;
  harmony: number;
  /** Bäume im Umkreis je Holzfäller (ausgewachsen) bzw. Förster (alle) */
  treesNear: Map<number, number>;
  /** Felder mit Brunnen in der Nähe */
  wellFields: Set<number>;
  /** Blüten im Umkreis je Bienenstock */
  flowersNear: Map<number, number>;
  /** Schönheit im Umkreis je Wohnhaus */
  beautyNear: Map<number, number>;
  teaHouse: boolean;
  market: boolean;
  /** Bäume, die noch wachsen */
  growing: TreeEntity[];
}

export interface SimContext {
  game: Game;
  state: GameState;
  /** Ende dieses Schritts (ms) */
  now: number;
  /** Schrittlänge in Sekunden */
  dt: number;
  clock: Clock;
  mods: Modifiers;
  /** Lagerplatz je Ressource */
  cap: number;
  harmony: number;
  /** feine Live-Schritte (sonst Offline-Nachrechnung) */
  live: boolean;
  summary: SimSummary;
  layout: LayoutCache;
  villagers: Map<number, Villager>;
}

/** Zwischenspeicher wird spätestens nach dieser Spielzeit neu berechnet (wachsende Bäume, Harmonie) */
export const CACHE_MAX_AGE_MS = 300_000;
export const WELL_RADIUS = 4;
export const HOME_BEAUTY_RADIUS = 5;
export const BEEHIVE_RADIUS = 4;
/** Ab dieser Größe zählt ein Baum für den Holzfäller */
export const GROWN = 0.5;

/** Hohe Harmonie beschleunigt (bis +10 %), niedrige bremst nicht */
export function harmonyBonus(harmony: number): number {
  return 1 + Math.max(0, harmony - 50) / 500;
}

const caches = new WeakMap<Game, LayoutCache>();

export function layoutCache(game: Game, nowMs: number): LayoutCache {
  const hit = caches.get(game);
  if (hit && hit.layoutVersion === game.layoutVersion && Math.abs(nowMs - hit.stamp) <= CACHE_MAX_AGE_MS) return hit;
  const fresh = buildLayoutCache(game, nowMs);
  caches.set(game, fresh);
  return fresh;
}

function dist(a: [number, number], b: [number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** Blühende Feldfrüchte, die Bienen anlocken */
const FLOWER_CROPS = new Set(
  Object.values(CROPS)
    .filter((c) => c.look === 'flower' || c.look === 'tall')
    .map((c) => c.id),
);

function buildLayoutCache(game: Game, nowMs: number): LayoutCache {
  const s = game.state;
  const mods = getModifiers(s);
  const done = s.buildings.filter(isComplete);
  const centers = new Map(done.map((b) => [b.id, centerOf(b)]));
  const c: LayoutCache = {
    layoutVersion: game.layoutVersion,
    stamp: nowMs,
    harmony: computeHarmony(s, game.map),
    treesNear: new Map(),
    wellFields: new Set(),
    flowersNear: new Map(),
    beautyNear: new Map(),
    teaHouse: done.some((b) => b.type === 'tea_house'),
    market: done.some((b) => b.type === 'market'),
    growing: s.trees.filter((t) => t.growth < 1),
  };
  const wells = done.filter((b) => b.type === 'well').map((b) => centers.get(b.id)!);
  const wellRadius = WELL_RADIUS + mods.wellRadius;
  for (const b of done) {
    const def = BUILDINGS[b.type];
    if (!def) continue;
    const at = centers.get(b.id)!;
    if (b.type === 'lumberjack' || b.type === 'forester') {
      const r = def.radius ?? 6;
      const all = b.type === 'forester';
      let n = 0;
      for (const t of s.trees) if ((all || t.growth >= GROWN) && dist(at, [t.i + 0.5, t.j + 0.5]) <= r) n++;
      c.treesNear.set(b.id, n);
    } else if (b.type === 'field') {
      if (wells.some((w) => dist(at, w) <= wellRadius)) c.wellFields.add(b.id);
    } else if (b.type === 'beehive') {
      let n = 0;
      for (const o of done) {
        if (o.id === b.id || dist(at, centers.get(o.id)!) > BEEHIVE_RADIUS) continue;
        if (o.type === 'flowerbed' || o.type === 'rose_arch') n++;
        else if (o.type === 'field' && o.crop && FLOWER_CROPS.has(o.crop.id)) n += 2;
      }
      for (const t of s.trees) if (t.species === 'cherry' && dist(at, [t.i + 0.5, t.j + 0.5]) <= BEEHIVE_RADIUS) n++;
      c.flowersNear.set(b.id, n);
    }
    if (def.housing) {
      let beauty = 0;
      for (const o of done) {
        const ob = BUILDINGS[o.type]?.beauty ?? 0;
        if (o.id !== b.id && ob > 0 && dist(at, centers.get(o.id)!) <= HOME_BEAUTY_RADIUS) beauty += ob;
      }
      c.beautyNear.set(b.id, beauty);
    }
  }
  return c;
}
