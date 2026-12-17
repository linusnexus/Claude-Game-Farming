// Bewohner: Bedürfnisse, Essen aus dem Lager, Laune (wirkt aufs Arbeitstempo).
import { RESOURCES, TRAITS } from '../../data';
import type { Villager } from '../types';
import { FOODS } from '../people';
import { bump, res } from '../helpers';
import { clamp } from '../rng';
import type { SimContext } from './context';

/** Hunger: −100 in 960 s */
export const HUNGER_PER_S = 100 / 960;
/** Gegessen wird unter diesem Wert */
export const EAT_BELOW = 60;
export const ENERGY_NIGHT_GAIN = 100 / 480;
export const ENERGY_WORK_LOSS = 100 / 1440;
export const ENERGY_IDLE_LOSS = 100 / 2880;
/** Freude und Gemeinschaft gleiten in 1800 s um 100 Punkte zum Zielwert */
export const NEED_DRIFT = 100 / 1800;
export const LAST_FOODS = 5;
export const HOMELESS_MOOD = -10;

const TRAIT = new Map(TRAITS.map((t) => [t.id, t]));

function drift(value: number, target: number, step: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}

/** Abwechslung: +3 je weiterer Speise unter den letzten Mahlzeiten (Feinschmecker doppelt), Lieblingsessen +4 */
export function varietyBonus(v: Villager): number {
  const unique = new Set(v.lastFoods).size;
  const gourmet = v.traits.some((t) => TRAIT.get(t)?.gourmet);
  return Math.max(0, unique - 1) * 3 * (gourmet ? 2 : 1) + (v.lastFoods.includes(v.favoriteFood) ? 4 : 0);
}

/** Laune = 0,35 Essen + 0,2 Energie + 0,25 Freude + 0,2 Gemeinschaft + Eigenschaften, Forschung, Abwechslung */
export function moodTarget(ctx: SimContext, v: Villager): number {
  const n = v.needs;
  let m = 0.35 * n.food + 0.2 * n.energy + 0.25 * n.fun + 0.2 * n.social;
  for (const id of v.traits) {
    const t = TRAIT.get(id);
    if (!t) continue;
    m += t.mood ?? 0;
    if (t.nature) m += (t.nature * Math.max(0, ctx.harmony - 50)) / 50;
    if (t.season !== undefined && t.season === ctx.clock.season) m += 6;
  }
  m += ctx.mods.moodBonus + varietyBonus(v);
  if (v.home === null) m += HOMELESS_MOOD;
  return clamp(m, 0, 100);
}

function funTarget(ctx: SimContext, v: Villager): number {
  if (v.home === null) return 25;
  const beauty = ctx.layout.beautyNear.get(v.home) ?? 0;
  return clamp(35 + Math.min(40, beauty * 3) + (ctx.layout.teaHouse ? 15 : 0), 0, 100);
}

function socialTarget(ctx: SimContext, count: number): number {
  return clamp(30 + Math.min(40, 6 * (count - 1)) + (ctx.layout.teaHouse ? 10 : 0) + (ctx.layout.market ? 10 : 0), 0, 100);
}

/** Fertige Speisen vor Rohkost, Lieblingsessen bevorzugt, zuletzt Gegessenes gemieden */
function chooseFood(ctx: SimContext, v: Villager): string | null {
  let best: string | null = null;
  let bestScore = -Infinity;
  for (const id of FOODS) {
    if (res(ctx.state, id) < 1) continue;
    const def = RESOURCES[id];
    const f = def.food!;
    let score = f.nutrition + f.joy + (def.category === 'food' ? 20 : 0);
    if (id === v.favoriteFood) score += 30;
    const k = v.lastFoods.lastIndexOf(id);
    if (k >= 0) score -= (25 * (k + 1)) / v.lastFoods.length;
    if (score > bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}

function eat(ctx: SimContext, v: Villager): boolean {
  const id = chooseFood(ctx, v);
  if (!id) return false;
  const f = RESOURCES[id].food!;
  ctx.state.resources[id] = res(ctx.state, id) - 1;
  v.needs.food = Math.min(100, v.needs.food + f.nutrition);
  v.needs.fun = Math.min(100, v.needs.fun + f.joy * 0.5);
  v.lastFoods.push(id);
  if (v.lastFoods.length > LAST_FOODS) v.lastFoods.splice(0, v.lastFoods.length - LAST_FOODS);
  bump(ctx.state, 'meals');
  return true;
}

export function stepVillagers(ctx: SimContext): void {
  const dt = ctx.dt;
  const count = ctx.state.villagers.length;
  const social = socialTarget(ctx, count);
  for (const v of ctx.state.villagers) {
    const n = v.needs;
    n.food = Math.max(0, n.food - dt * HUNGER_PER_S);
    for (let k = 0; k < 4 && n.food < EAT_BELOW; k++) if (!eat(ctx, v)) break;
    if (ctx.clock.isNight && v.home !== null) n.energy = Math.min(100, n.energy + dt * ENERGY_NIGHT_GAIN);
    else n.energy = Math.max(0, n.energy - dt * (v.job !== null ? ENERGY_WORK_LOSS : ENERGY_IDLE_LOSS));
    n.fun = drift(n.fun, funTarget(ctx, v), dt * NEED_DRIFT);
    const extra = v.traits.reduce((a, t) => a + (TRAIT.get(t)?.social ?? 0), 0);
    n.social = drift(n.social, social, dt * NEED_DRIFT * (1 + extra));
    v.mood = Math.round(moodTarget(ctx, v));
  }
}
