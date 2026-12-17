// Naturharmonie (0–100): Bäume, Blumen, Teiche und Förster gegen Industrie.
import { BUILDINGS, REGIONS } from '../data';
import type { GameState } from './types';
import { GRID, type WorldMap } from './worldgen';
import { getModifiers } from './modifiers';
import { isComplete } from './buildingState';
import { clamp } from './rng';

export function computeHarmony(state: GameState, map: WorldMap): number {
  const unlocked = new Set<number>();
  for (const id of state.regions) if (REGIONS[id]) unlocked.add(REGIONS[id].index);
  let trees = 0;
  for (const t of state.trees) {
    if (unlocked.has(map.region[t.j * GRID + t.i])) trees += Math.min(1, t.growth);
  }
  let nature = 0;
  let industry = 0;
  for (const b of state.buildings) {
    if (!isComplete(b)) continue;
    const h = BUILDINGS[b.type]?.harmony ?? 0;
    if (!h) continue;
    const f = Math.pow(b.level, 0.3);
    if (h > 0) nature += h * f;
    else industry -= h * f;
  }
  const treeTerm = 30 * (1 - Math.exp(-trees / 60));
  const natureTerm = 25 * (1 - Math.exp(-nature / 20));
  const industryTerm = Math.min(35, industry * 1.5);
  return clamp(Math.round(40 + treeTerm + natureTerm - industryTerm + getModifiers(state).harmonyBonus), 0, 100);
}
