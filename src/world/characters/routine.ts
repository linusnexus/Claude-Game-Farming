// Tagesablauf der Bewohner (reine Logik, ohne three.js): wann sie wo sind und wie teuer jede Kachel zu Fuß ist.
// 6–17 Uhr Arbeit, 17–21 Uhr Dorfplatz/Teehaus/Markt, 21–6 Uhr zuhause – je Bewohner um bis zu eine halbe Stunde versetzt.
import type { Building, GameState, Villager } from '../../core/types';
import { BUILDINGS } from '../../data/buildings';
import type { WorldMap } from '../../core/worldgen';
import { hash2 } from '../../core/rng';
import { WALK_COST, baseCostGrid } from '../../core/walk';
import { trailTiles } from '../../core/village';

export { WALK_COST };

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

/** Abendliche Treffpunkte: der Dorfplatz ist der liebste */
const SOCIAL_WEIGHT: Record<string, number> = { plaza: 8, tea_house: 3, market: 2, fountain: 2, townhall: 1 };

function finished(b: Building | undefined): b is Building {
  return !!b && b.construction?.kind !== 'build';
}

/** Ziel eines Bewohners in einer Phase (day: Spieltag, damit die Abendrunde jeden Tag anders ausfällt) */
export function goalFor(v: Villager, state: GameState, phase: Phase, day: number): Goal {
  const byId = (id: number | null): Building | undefined => (id === null ? undefined : state.buildings.find((b) => b.id === id));
  const hall = state.buildings.find((b) => b.type === 'townhall' && finished(b));
  const square = state.buildings.find((b) => b.type === 'plaza' && finished(b)) ?? hall;
  const stay: Goal = { building: null, place: 'stay', inside: false, activity: 'idle' };
  if (phase === 'work') {
    const job = byId(v.job);
    if (finished(job)) return { building: job.id, place: 'job', inside: false, activity: 'work' };
    // ohne Arbeit: auf der nächsten Baustelle mithelfen, sonst auf dem Dorfplatz
    const site = state.buildings.find((b) => b.construction !== null && BUILDINGS[b.type]?.buildTime > 0);
    if (site) return { building: site.id, place: 'site', inside: false, activity: 'work' };
    return square ? { building: square.id, place: 'square', inside: false, activity: 'idle' } : stay;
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

/** Kosten je Kachel (GRID², Zeile j) mit Trampelpfaden zum Dorfplatz (siehe `baseCostGrid`) */
export function buildCostGrid(map: WorldMap, state: GameState): Float32Array {
  const cost = baseCostGrid(map, state);
  for (const k of trailTiles(state, map, cost)) cost[k] = Math.min(cost[k], WALK_COST.trail);
  return cost;
}
