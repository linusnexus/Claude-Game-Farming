// Tagesablauf der Bewohner (reine Logik, ohne three.js): wann sie wo sind und wie teuer jede Kachel zu Fuß ist.
// 6–17 Uhr Arbeit, 17–21 Uhr Dorfplatz/Teehaus/Markt, 21–6 Uhr zuhause – je Bewohner um bis zu eine halbe Stunde versetzt.
import type { Building, GameState, Villager } from '../../core/types';
import { BUILDINGS } from '../../data/buildings';
import { footprint, isBridgeTile, regionUnlockedAt } from '../../core/placement';
import { GRID, TileKind, inGrid, type WorldMap } from '../../core/worldgen';
import { hash2 } from '../../core/rng';

export type Phase = 'work' | 'social' | 'home';
export type Activity = 'work' | 'talk' | 'idle' | 'sleep';

export interface Goal {
  /** Gebäude, an dessen Tür das Ziel liegt (null: bleibt, wo er ist) */
  building: number | null;
  /** job Arbeitsplatz, site Baustelle, square Dorfplatz (ohne Arbeit), social Treffpunkt, home Schlafplatz, stay stehen bleiben */
  place: 'job' | 'site' | 'square' | 'social' | 'home' | 'stay';
  /** am Ziel im Haus verschwinden */
  inside: boolean;
  activity: Activity;
}

/** Kosten je Kachel zu Fuß (1 = Wiese) */
export const WALK_COST = {
  grass: 1,
  sand: 1.1,
  rock: 1.3,
  tree: 4,
  path: 0.4,
  stone: 0.35,
  bridge: 0.4,
  /** Faktor in noch gesperrten Regionen (dort gehen Bewohner nur hin, wenn sie müssen) */
  locked: 1.6,
} as const;

/** persönlicher Versatz des Tagesablaufs in Stunden (−0,5 … +0,5), fest je Bewohner */
export function villagerOffset(id: number): number {
  return hash2(id, 77, 0x7a11) - 0.5;
}

/** Tagesphase zur Uhrzeit (Stunde mit Nachkommastellen) mit persönlichem Versatz */
export function phaseAt(hour: number, offset = 0): Phase {
  const h = (((hour - offset) % 24) + 24) % 24;
  if (h >= 6 && h < 17) return 'work';
  if (h >= 17 && h < 21) return 'social';
  return 'home';
}

const SOCIAL_WEIGHT: Record<string, number> = { tea_house: 3, market: 2, townhall: 2, fountain: 2 };

function finished(b: Building | undefined): b is Building {
  return !!b && b.construction?.kind !== 'build';
}

/** Ziel eines Bewohners in einer Phase (day: Spieltag, damit die Abendrunde jeden Tag anders ausfällt) */
export function goalFor(v: Villager, state: GameState, phase: Phase, day: number): Goal {
  const byId = (id: number | null): Building | undefined => (id === null ? undefined : state.buildings.find((b) => b.id === id));
  const hall = state.buildings.find((b) => b.type === 'townhall' && finished(b));
  const stay: Goal = { building: null, place: 'stay', inside: false, activity: 'idle' };
  if (phase === 'work') {
    const job = byId(v.job);
    if (finished(job)) return { building: job.id, place: 'job', inside: false, activity: 'work' };
    // ohne Arbeit: auf der nächsten Baustelle mithelfen, sonst auf dem Dorfplatz
    const site = state.buildings.find((b) => b.construction !== null && BUILDINGS[b.type]?.buildTime > 0);
    if (site) return { building: site.id, place: 'site', inside: false, activity: 'work' };
    return hall ? { building: hall.id, place: 'square', inside: false, activity: 'idle' } : stay;
  }
  if (phase === 'social') {
    const spots = state.buildings.filter((b) => SOCIAL_WEIGHT[b.type] && finished(b)).sort((a, b) => a.id - b.id);
    if (spots.length === 0) return stay;
    const total = spots.reduce((s, b) => s + SOCIAL_WEIGHT[b.type], 0);
    let r = hash2(v.id, day, 0x50c1) * total;
    let spot = spots[spots.length - 1];
    for (const b of spots) {
      r -= SOCIAL_WEIGHT[b.type];
      if (r < 0) {
        spot = b;
        break;
      }
    }
    return { building: spot.id, place: 'social', inside: false, activity: 'talk' };
  }
  const home = byId(v.home);
  if (finished(home)) return { building: home.id, place: 'home', inside: true, activity: 'sleep' };
  return hall ? { building: hall.id, place: 'home', inside: true, activity: 'sleep' } : stay;
}

/**
 * Kosten je Kachel (GRID², Zeile j): Wasser, Klippen, Felsen und Gebäude gesperrt (∞), Wege und die reparierte
 * Brücke billig, Wald teuer. Gesperrte Regionen kosten etwas mehr.
 */
export function buildCostGrid(map: WorldMap, state: GameState): Float32Array {
  const cost = new Float32Array(GRID * GRID);
  for (let k = 0; k < GRID * GRID; k++) {
    const kind = map.tiles[k];
    const i = k % GRID;
    const j = (k - i) / GRID;
    let c: number;
    if (kind === TileKind.Water || kind === TileKind.Cliff) c = Infinity;
    else if (kind === TileKind.Rock) c = WALK_COST.rock;
    else if (kind === TileKind.Sand) c = WALK_COST.sand;
    else c = WALK_COST.grass;
    if (Number.isFinite(c) && !regionUnlockedAt(state, map, i, j)) c *= WALK_COST.locked;
    cost[k] = c;
  }
  const bridge = (state.flags.bridge ?? 0) > 0;
  const b = map.bridge;
  for (let i = b.i; i < b.i + b.len; i++) {
    if (!inGrid(i, b.j) || !isBridgeTile(map, i, b.j)) continue;
    cost[b.j * GRID + i] = bridge ? WALK_COST.bridge : i === b.i || i === b.i + b.len - 1 ? WALK_COST.sand : Infinity;
  }
  for (const t of state.trees) if (inGrid(t.i, t.j) && Number.isFinite(cost[t.j * GRID + t.i])) cost[t.j * GRID + t.i] = WALK_COST.tree;
  for (const r of state.rocks) if (inGrid(r.i, r.j)) cost[r.j * GRID + r.i] = Infinity;
  for (const bd of state.buildings) {
    const def = BUILDINGS[bd.type];
    if (!def) continue;
    const [w, d] = footprint(def, bd.rot);
    const c = bd.type === 'path_dirt' ? WALK_COST.path : bd.type === 'path_stone' ? WALK_COST.stone : Infinity;
    for (let j = bd.j; j < bd.j + d; j++)
      for (let i = bd.i; i < bd.i + w; i++) {
        if (!inGrid(i, j)) continue;
        const k = j * GRID + i;
        // Wege über Wasser gibt es nicht; ein Weg auf gesperrtem Grund bleibt gesperrt
        cost[k] = Number.isFinite(c) && !Number.isFinite(cost[k]) ? Infinity : c;
      }
  }
  return cost;
}
