import type { Building } from './types';

/** Fertig gebaut (auch während eines Ausbaus nutzbar)? */
export function isComplete(b: Building): boolean {
  return b.construction === null || b.construction.kind === 'upgrade';
}

/** Neues Gebäude der Stufe 1 (mit oder ohne laufenden Bau) */
export function createBuilding(
  id: number,
  type: string,
  i: number,
  j: number,
  rot: 0 | 1 | 2 | 3,
  construction: Building['construction'],
  firstRecipe: string | null,
): Building {
  return {
    id,
    type,
    i,
    j,
    rot,
    level: 1,
    construction,
    workers: [],
    recipe: firstRecipe,
    progress: 0,
    status: construction ? 'constructing' : 'idle',
    crop: null,
    auto: true,
  };
}
