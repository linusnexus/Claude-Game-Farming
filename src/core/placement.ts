// Platzierungsregeln: Fußabdruck, Belegung, gültige Bauplätze.
import { BUILDINGS, REGIONS, type BuildingDef } from '../data';
import type { GameState } from './types';
import { GRID, TileKind, footprintHeights, inGrid, regionIdAt, type WorldMap } from './worldgen';
import { lockReason } from './conditions';

/** Größte erlaubte Höhenspanne unter einem Fußabdruck */
export const MAX_SLOPE = 2.2;
export const OCC_TREE = -1;
export const OCC_ROCK = -2;

export function footprint(def: Pick<BuildingDef, 'size'>, rot: number): [number, number] {
  return rot % 2 === 1 ? [def.size[1], def.size[0]] : [def.size[0], def.size[1]];
}

/** Belegung je Kachel: Gebäude-ID (>0), Baum (-1), Felsen (-2), frei (0) */
export function buildOccupancy(state: GameState): Int32Array {
  const occ = new Int32Array(GRID * GRID);
  for (const t of state.trees) if (inGrid(t.i, t.j)) occ[t.j * GRID + t.i] = OCC_TREE;
  for (const r of state.rocks) if (inGrid(r.i, r.j)) occ[r.j * GRID + r.i] = OCC_ROCK;
  for (const b of state.buildings) {
    const def = BUILDINGS[b.type];
    if (!def) continue;
    const [w, d] = footprint(def, b.rot);
    for (let j = b.j; j < b.j + d; j++) for (let i = b.i; i < b.i + w; i++) if (inGrid(i, j)) occ[j * GRID + i] = b.id;
  }
  return occ;
}

export function regionUnlockedAt(state: GameState, map: WorldMap, i: number, j: number): boolean {
  const id = regionIdAt(map, i, j);
  return id !== null && state.regions.includes(id);
}

export function isBridgeTile(map: WorldMap, i: number, j: number): boolean {
  const b = map.bridge;
  return j === b.j && i >= b.i && i < b.i + b.len;
}

export interface PlaceOptions {
  /** Gebäude, das gerade versetzt wird (seine Kacheln zählen als frei) */
  ignoreId?: number;
  /** Freischaltung nicht prüfen (Startdorf, Versetzen) */
  skipUnlock?: boolean;
}

export interface PlaceCheck {
  ok: boolean;
  reason?: string;
}

function fail(reason: string): PlaceCheck {
  return { ok: false, reason };
}

export function canPlaceAt(
  state: GameState,
  map: WorldMap,
  occ: Int32Array,
  type: string,
  i: number,
  j: number,
  rot: number,
  opts: PlaceOptions = {},
): PlaceCheck {
  const def = BUILDINGS[type];
  if (!def) return fail('Unbekanntes Gebäude.');
  if (!opts.skipUnlock) {
    const locked = lockReason(state, 'building', type);
    if (locked) return fail(locked);
  }
  if (def.unique && state.buildings.some((b) => b.type === type && b.id !== opts.ignoreId)) return fail('Davon kann es nur eines geben.');
  const [w, d] = footprint(def, rot);
  if (!inGrid(i, j) || !inGrid(i + w - 1, j + d - 1)) return fail('Das liegt außerhalb des Tals.');
  const unlocked = new Set<string>(state.regions);
  for (let y = j; y < j + d; y++)
    for (let x = i; x < i + w; x++) {
      const k = y * GRID + x;
      const region = regionIdAt(map, x, y);
      if (region === null || !unlocked.has(region)) return fail('Diese Gegend ist noch nicht erschlossen.');
      const kind = map.tiles[k];
      if (kind === TileKind.Water) return fail('Hier ist Wasser.');
      if (kind === TileKind.Cliff) return fail('Hier ist es zu steil.');
      if (isBridgeTile(map, x, y)) return fail('Hier verläuft die Brücke.');
      const o = occ[k];
      if (o === OCC_TREE) return fail('Ein Baum steht im Weg.');
      if (o === OCC_ROCK) return fail('Ein Felsen liegt im Weg.');
      if (o > 0 && o !== opts.ignoreId) return fail('Hier steht schon etwas.');
    }
  const span = footprintHeights(map, i, j, w, d);
  if (span.max - span.min > MAX_SLOPE) return fail('Der Boden ist hier zu uneben.');
  if (def.placement === 'nearWater') {
    let wet = false;
    for (let y = j - 1; y <= j + d && !wet; y++)
      for (let x = i - 1; x <= i + w && !wet; x++)
        if (inGrid(x, y) && map.tiles[y * GRID + x] === TileKind.Water) wet = true;
    if (!wet) return fail('Muss direkt am Wasser stehen.');
  } else if (def.placement?.startsWith('region:')) {
    const want = def.placement.slice(7);
    for (let y = j; y < j + d; y++)
      for (let x = i; x < i + w; x++)
        if (regionIdAt(map, x, y) !== want) return fail(`Nur in der Gegend „${REGIONS[want]?.name ?? want}“ möglich.`);
  }
  return { ok: true };
}
