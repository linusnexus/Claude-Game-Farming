// Was jede Kachel zu Fuß kostet (reine Logik): Grundlage für Bewohner-Wege, Trampelpfade und später die Spielfigur.
import type { GameState } from './types';
import { BUILDINGS } from '../data/buildings';
import { footprint, isBridgeTile, regionUnlockedAt } from './placement';
import { GRID, TileKind, inGrid, type WorldMap } from './worldgen';

/** Kosten je Kachel zu Fuß (1 = Wiese) */
export const WALK_COST = {
  grass: 1,
  sand: 1.1,
  rock: 1.3,
  tree: 4,
  path: 0.4,
  stone: 0.35,
  bridge: 0.4,
  /** Dorfplatz (Kopfsteinpflaster) */
  plaza: 0.3,
  /** Mitte des Dorfplatzes (Linde, Rundbank) */
  plazaCenter: 3,
  /** Trampelpfad zum Dorfplatz */
  trail: 0.6,
  /** Faktor in noch gesperrten Regionen (dort gehen Bewohner nur hin, wenn sie müssen) */
  locked: 1.6,
} as const;

/**
 * Kosten je Kachel ohne Trampelpfade (GRID², Zeile j): Wasser, Klippen, Felsen und Gebäude gesperrt (∞), Wege, der
 * Dorfplatz und die reparierte Brücke billig, Wald teuer. Gesperrte Regionen kosten etwas mehr.
 */
export function baseCostGrid(map: WorldMap, state: GameState): Float32Array {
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
    const c =
      bd.type === 'path_dirt' ? WALK_COST.path : bd.type === 'path_stone' ? WALK_COST.stone : def.walkable ? WALK_COST.plaza : Infinity;
    for (let j = bd.j; j < bd.j + d; j++)
      for (let i = bd.i; i < bd.i + w; i++) {
        if (!inGrid(i, j)) continue;
        const k = j * GRID + i;
        // Wege über Wasser gibt es nicht; ein Weg auf gesperrtem Grund bleibt gesperrt
        cost[k] = Number.isFinite(c) && !Number.isFinite(cost[k]) ? Infinity : c;
      }
    // Mitte des Dorfplatzes: Linde mit Rundbank – erreichbar, aber man geht außen herum
    if (def.walkable && Number.isFinite(cost[(bd.j + (d >> 1)) * GRID + bd.i + (w >> 1)]))
      cost[(bd.j + (d >> 1)) * GRID + bd.i + (w >> 1)] = WALK_COST.plazaCenter;
  }
  return cost;
}
