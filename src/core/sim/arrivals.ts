// Zuzug: neue Bewohner kommen, solange Wohnraum frei ist; Obdachlose ziehen in freie Häuser.
import { BUILDINGS } from '../../data';
import type { Game } from '../game';
import type { GameState } from '../types';
import { housingAt } from '../formulas';
import { isComplete } from '../buildingState';
import { createVillager } from '../people';
import { addChronicle, bump, gainXp } from '../helpers';
import { mulberry32 } from '../rng';
import type { SimContext } from './context';

export const ARRIVAL_BASE_S = 180;

/** Wartezeit bis zum nächsten Neuankömmling (wächst mit dem Dorf) */
export function nextArrivalDelay(villagers: number): number {
  return ARRIVAL_BASE_S * (1 + 0.1 * villagers);
}

export function housingCapacity(state: GameState): number {
  let n = 0;
  for (const b of state.buildings) {
    const def = BUILDINGS[b.type];
    if (def?.housing && isComplete(b)) n += housingAt(def, b.level);
  }
  return n;
}

/** Bewohner ohne Zuhause ziehen in Häuser mit freiem Platz */
export function assignHomes(game: Game): void {
  const s = game.state;
  if (!s.villagers.some((v) => v.home === null)) return;
  const used = new Map<number, number>();
  for (const v of s.villagers) if (v.home !== null) used.set(v.home, (used.get(v.home) ?? 0) + 1);
  for (const v of s.villagers) {
    if (v.home !== null) continue;
    const home = s.buildings.find((b) => {
      const def = BUILDINGS[b.type];
      return def?.housing && isComplete(b) && (used.get(b.id) ?? 0) < housingAt(def, b.level);
    });
    if (!home) return;
    v.home = home.id;
    used.set(home.id, (used.get(home.id) ?? 0) + 1);
    game.emit({ type: 'villagerChanged', villager: v });
  }
}

function arrive(ctx: SimContext): void {
  const s = ctx.state;
  const rand = mulberry32(((s.seed * 31) ^ (s.nextId * 7919) ^ (s.villagers.length * 104729)) >>> 0);
  const v = createVillager(s, rand, { now: ctx.now });
  s.villagers.push(v);
  ctx.villagers.set(v.id, v);
  assignHomes(ctx.game);
  bump(s, 'arrivals');
  ctx.summary.arrivals.push(v.name);
  addChronicle(ctx.game, `${v.name} ist ins Wolkental gezogen.`, 'heart');
  ctx.game.emit({ type: 'villagerArrived', villager: v });
  gainXp(ctx.game, 'community', 10);
}

export function stepArrivals(ctx: SimContext): void {
  const s = ctx.state;
  assignHomes(ctx.game);
  if (s.villagers.length >= housingCapacity(s)) return;
  s.arrivalTimer -= ctx.dt;
  if (s.arrivalTimer > 1e-9) return;
  arrive(ctx);
  s.arrivalTimer = nextArrivalDelay(s.villagers.length);
}
