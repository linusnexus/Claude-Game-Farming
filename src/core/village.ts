// Natürliches Dorfzentrum (reine Logik): der Dorfplatz, die Türen davor und die Trampelpfade dorthin.
import { BUILDINGS } from '../data/buildings';
import type { Building, GameState } from './types';
import { buildOccupancy, canPlaceAt, footprint, isBridgeTile } from './placement';
import { GRID, inGrid, type WorldMap } from './worldgen';
import { findPath } from './pathfinding';
import { WALK_COST, baseCostGrid } from './walk';
import { createBuilding } from './buildingState';

/** Gebäudetypen ohne Tür (bekommen keinen Trampelpfad) */
const NO_DOOR = new Set(['field', 'well', 'beehive', 'plaza']);

export function plazaOf(state: GameState): Building | undefined {
  return state.buildings.find((b) => b.type === 'plaza');
}

/** mittlere Kachel des Dorfplatzes */
export function plazaCenter(state: GameState): { i: number; j: number } | null {
  const p = plazaOf(state);
  if (!p) return null;
  const [w, d] = footprint(BUILDINGS.plaza, p.rot);
  return { i: p.i + Math.floor(w / 2), j: p.j + Math.floor(d / 2) };
}

/** Kachel direkt vor der Tür (rot 0 → +z, 1 → −x, 2 → −z, 3 → +x) */
export function doorTile(b: Pick<Building, 'type' | 'i' | 'j' | 'rot'>): { i: number; j: number } {
  const def = BUILDINGS[b.type];
  const [w, d] = def ? footprint(def, b.rot) : [1, 1];
  switch (b.rot) {
    case 1:
      return { i: b.i - 1, j: b.j + Math.floor(d / 2) };
    case 2:
      return { i: b.i + Math.floor(w / 2), j: b.j - 1 };
    case 3:
      return { i: b.i + w, j: b.j + Math.floor(d / 2) };
    default:
      return { i: b.i + Math.floor(w / 2), j: b.j + d };
  }
}

/** hat eine Tür, zu der ein Trampelpfad führt */
export function hasDoor(type: string): boolean {
  const def = BUILDINGS[type];
  return !!def && def.category !== 'decoration' && !NO_DOOR.has(type);
}

/**
 * Trampelpfade (Kachel-Index i + j·64) von jeder Tür zum Dorfplatz. Spätere Pfade laufen bevorzugt auf früheren,
 * so bündeln sie sich wie echte Trampelpfade. Platz, gepflasterte Wege und die Brücke zählen nicht als Pfad.
 */
export function trailTiles(state: GameState, map: WorldMap, base?: Float32Array): Set<number> {
  const out = new Set<number>();
  const c = plazaCenter(state);
  if (!c) return out;
  const cost = new Float32Array(base ?? baseCostGrid(map, state));
  const p = plazaOf(state)!;
  const [pw, pd] = footprint(BUILDINGS.plaza, p.rot);
  const onPlaza = (i: number, j: number): boolean => i >= p.i && i < p.i + pw && j >= p.j && j < p.j + pd;
  const costFn = (i: number, j: number): number => (inGrid(i, j) ? cost[j * GRID + i] : Infinity);
  const doors = state.buildings
    .filter((b) => hasDoor(b.type))
    .map((b) => ({ b, t: doorTile(b) }))
    .sort((x, y) => Math.hypot(x.t.i - c.i, x.t.j - c.j) - Math.hypot(y.t.i - c.i, y.t.j - c.j) || x.b.id - y.b.id);
  for (const { t } of doors) {
    if (!Number.isFinite(costFn(t.i, t.j))) continue;
    const path = findPath(costFn, [t.i, t.j], [c.i, c.j], { minCost: 0.25, maxNodes: GRID * GRID });
    for (const [i, j] of path) {
      const k = j * GRID + i;
      if (onPlaza(i, j) || cost[k] <= WALK_COST.path || isBridgeTile(map, i, j)) continue;
      out.add(k);
      cost[k] = Math.min(cost[k], WALK_COST.trail * 0.75);
    }
  }
  return out;
}

/** Legt den Dorfplatz vor der Dorfhalle an, falls es noch keinen gibt (für ältere Spielstände). */
export function ensurePlaza(state: GameState, map: WorldMap): boolean {
  if (plazaOf(state)) return false;
  const hall = state.buildings.find((b) => b.type === 'townhall');
  let ci: number;
  let cj: number;
  if (hall) {
    const d = doorTile(hall);
    const dir = [[0, 1], [-1, 0], [0, -1], [1, 0]][hall.rot];
    // Platzmitte zwei Kacheln vor der Tür
    ci = d.i + dir[0] * 1 - 1;
    cj = d.j + dir[1] * 1 - 1;
  } else {
    ci = map.start.i - 1;
    cj = map.start.j - 1;
  }
  const occ = buildOccupancy(state);
  for (let r = 0; r <= 10; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        if (!canPlaceAt(state, map, occ, 'plaza', ci + di, cj + dj, 0, { skipUnlock: true }).ok) continue;
        state.buildings.push(createBuilding(state.nextId++, 'plaza', ci + di, cj + dj, 0, null, null));
        return true;
      }
  return false;
}
