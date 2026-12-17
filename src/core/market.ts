// Markt: dynamische Verkaufspreise, gesuchte Waren, Kauf von Grundrohstoffen.
import { RESOURCES, RESOURCE_LIST } from '../data';
import type { GameState } from './types';
import { clockAt } from './clock';
import { getModifiers } from './modifiers';
import { skillLevel, skillMultiplier } from './progression';
import { isComplete } from './buildingState';
import { hash2 } from './rng';

/** Preisrückgang je verkaufter Einheit */
export const SELL_DECAY = 0.985;
/** Untergrenze des Marktfaktors */
export const SELL_FLOOR = 0.35;
/** Aufschlag beim Kaufen */
export const BUY_MARKUP = 2.5;
/** Bonus für die gesuchten Waren des Tages */
export const WANTED_BONUS = 1.5;
/** Erholung des Marktfaktors je Spielstunde (Task 5) */
export const MARKET_RECOVERY_PER_HOUR = 0.02;
export const BUYABLE: readonly string[] = ['wood', 'stone', 'clay', 'wheat'];

const SELLABLE = RESOURCE_LIST.filter((r) => r.category !== 'currency' && r.basePrice > 0).map((r) => r.id);

export function canSell(id: string): boolean {
  return SELLABLE.includes(id);
}

/** Zwei gesuchte Waren je Spieltag (für alle Spieler gleich) */
export function wantedGoods(day: number): string[] {
  const out: string[] = [];
  for (let k = 0; out.length < 2 && k < 20; k++) {
    const id = SELLABLE[Math.floor(hash2(day, k, 911) * SELLABLE.length)];
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** Ohne Marktplatz kauft nur der fahrende Händler (75 %); mit Marktplatz +2 % je Stufe */
export function marketBuildingFactor(state: GameState): number {
  let best = 0;
  for (const b of state.buildings) if (b.type === 'market' && isComplete(b)) best = Math.max(best, b.level);
  return best ? Math.min(3, 1 + 0.02 * (best - 1)) : 0.75;
}

/** Preis einer Einheit bei Marktfaktor 1 */
export function basePriceNow(state: GameState, id: string, nowMs: number): number {
  const def = RESOURCES[id];
  if (!def) return 0;
  const wanted = wantedGoods(clockAt(nowMs).day).includes(id) ? WANTED_BONUS : 1;
  return (
    def.basePrice *
    marketBuildingFactor(state) *
    (1 + getModifiers(state).sellBonus) *
    skillMultiplier(skillLevel(state, 'trade')) *
    wanted
  );
}

export interface SellQuote {
  /** genauer Erlös */
  value: number;
  /** ausgezahlte Taler (gerundet) */
  coins: number;
  /** Marktfaktor nach dem Verkauf */
  factorAfter: number;
}

export function sellQuote(state: GameState, id: string, amount: number, nowMs: number): SellQuote {
  const base = basePriceNow(state, id, nowMs);
  let f = state.market[id] ?? 1;
  let value = 0;
  let k = 0;
  while (k < amount && f > SELL_FLOOR) {
    value += base * f;
    f = Math.max(SELL_FLOOR, f * SELL_DECAY);
    k++;
  }
  value += (amount - k) * base * SELL_FLOOR;
  return { value, coins: Math.round(value), factorAfter: f };
}

export function buyUnitPrice(state: GameState, id: string): number {
  const def = RESOURCES[id];
  if (!def) return Infinity;
  return Math.ceil((def.basePrice * BUY_MARKUP) / Math.sqrt(skillMultiplier(skillLevel(state, 'trade'))));
}
