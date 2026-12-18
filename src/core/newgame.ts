// Neue Partie: Startdorf im Talgrund mit Opa Tomas, Mira und einem Nachbarn.
import { DEFAULT_APPEARANCE, createPlayer } from './player';
import { BUILDINGS, SKILL_IDS, START_REGION } from '../data';
import { SAVE_VERSION, type GameState, type Rot, type SkillId } from './types';
import { generateWorld, initialRocks, initialTrees, type WorldMap } from './worldgen';
import { buildOccupancy, canPlaceAt, footprint } from './placement';
import { createBuilding } from './buildingState';
import { createVillager } from './people';
import { housingAt } from './formulas';
import { hash2, mulberry32 } from './rng';
import { clockAt } from './clock';
import { fillOrders } from './sim/orders';
import { refreshGoals } from './sim/goals';

export interface NewGameOptions {
  playerName: string;
  villageName: string;
  seed?: number;
  now?: number;
}

export const START_RESOURCES: Record<string, number> = { coins: 150, wood: 40, stone: 20, wheat: 10, bread: 10 };

/**
 * Startdorf um den Dorfplatz: der Platz liegt mitten auf der Start-Lichtung, die übrigen Gebäude relativ zur
 * Platz-Ecke (Kacheln) mit Tür zum Platz – Dorfhalle im Norden, Wohnhäuser im Westen und Osten, Feld im Südosten.
 */
const START_LAYOUT: [type: string, di: number, dj: number][] = [
  ['townhall', 0, -3],
  ['house', -3, 0],
  ['house', 4, -1],
  ['field', 3, 4],
];

function makeId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `wk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function spiral(ci: number, cj: number, maxR: number, ok: (i: number, j: number) => boolean): [number, number] | null {
  for (let r = 0; r <= maxR; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        if (ok(ci + di, cj + dj)) return [ci + di, cj + dj];
      }
  return null;
}

/** Drehung, mit der die Tür eines Gebäudes bei (i, j) am ehesten zum Punkt (px, pj) schaut */
function facing(type: string, i: number, j: number, pi: number, pj: number): Rot {
  let best: Rot = 0;
  let bestDot = -Infinity;
  for (const rot of [0, 1, 2, 3] as Rot[]) {
    const [w, d] = footprint(BUILDINGS[type], rot);
    const [fx, fz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][rot];
    const dx = pi - (i + w / 2);
    const dz = pj - (j + d / 2);
    const len = Math.hypot(dx, dz) || 1;
    const dot = (fx * dx + fz * dz) / len;
    if (dot > bestDot + 1e-6) {
      bestDot = dot;
      best = rot;
    }
  }
  return best;
}

function placeStartBuildings(state: GameState, map: WorldMap): void {
  const plazaSpot = spiral(map.start.i - 1, map.start.j - 1, 14, (i, j) =>
    canPlaceAt(state, map, buildOccupancy(state), 'plaza', i, j, 0, { skipUnlock: true }).ok,
  );
  if (!plazaSpot) throw new Error('Kein Platz für den Dorfplatz im Startdorf');
  const [pi, pj] = plazaSpot;
  state.buildings.push(createBuilding(state.nextId++, 'plaza', pi, pj, 0, null, null));
  // Platzmitte in Kachel-Koordinaten (Mitte der 3×3-Fläche)
  const mi = pi + 1.5;
  const mj = pj + 1.5;
  for (const [type, di, dj] of START_LAYOUT) {
    const occ = buildOccupancy(state);
    const door = type !== 'field';
    let rot: Rot = 0;
    const spot = spiral(pi + di, pj + dj, 14, (i, j) => {
      rot = door ? facing(type, i, j, mi, mj) : 0;
      return canPlaceAt(state, map, occ, type, i, j, rot, { skipUnlock: true }).ok;
    });
    if (!spot) throw new Error(`Kein Platz für ${type} im Startdorf`);
    const def = BUILDINGS[type];
    state.buildings.push(createBuilding(state.nextId++, type, spot[0], spot[1], rot, null, def.recipes[0] ?? null));
  }
}

export function newGame(opts: NewGameOptions): GameState {
  const now = opts.now ?? Date.now();
  const seed = opts.seed ?? 1 + Math.floor(Math.random() * 999_999);
  const map = generateWorld(seed);
  const skillsXp = Object.fromEntries(SKILL_IDS.map((id) => [id, 0])) as Record<SkillId, number>;
  const state: GameState = {
    version: SAVE_VERSION,
    id: makeId(),
    createdAt: now,
    lastTick: now,
    playerName: opts.playerName,
    villageName: opts.villageName,
    seed,
    resources: { ...START_RESOURCES },
    buildings: [],
    villagers: [],
    trees: [],
    rocks: [],
    nextId: 1,
    regions: [START_REGION],
    villageXp: 0,
    skillsXp,
    unlocks: [],
    research: { done: [], active: [] },
    orders: [],
    orderRefill: [],
    goals: { daily: { key: '', goals: [] }, weekly: { key: '', goals: [] }, giftDay: '' },
    achievements: {},
    stats: {},
    market: {},
    story: { chapter: 'prolog', phase: 'intro', delivered: [], done: [], seen: [] },
    codex: {},
    chronicle: [],
    flags: {},
    arrivalTimer: 180,
    player: { x: 0, z: 0, heading: 0, place: null, appearance: { ...DEFAULT_APPEARANCE } },
  };

  for (const t of initialTrees(map))
    state.trees.push({ id: state.nextId++, i: t.i, j: t.j, species: t.species, growth: 1, scale: 0.85 + hash2(t.i, t.j, seed + 7) * 0.4 });
  for (const r of initialRocks(map)) state.rocks.push({ id: state.nextId++, i: r.i, j: r.j, size: r.size });

  placeStartBuildings(state, map);
  state.player = createPlayer(state);
  const field = state.buildings.find((b) => b.type === 'field');
  if (field) {
    field.crop = { id: 'wheat', growth: 1 };
    field.recipe = 'wheat';
  }

  const rand = mulberry32(seed ^ 0x5eed);
  for (const character of ['tomas', 'mira', undefined]) state.villagers.push(createVillager(state, rand, { character, now }));
  const houses = state.buildings.filter((b) => b.type === 'house');
  let h = 0;
  let used = 0;
  for (const v of state.villagers) {
    while (h < houses.length && used >= housingAt(BUILDINGS.house, houses[h].level)) {
      h++;
      used = 0;
    }
    if (h >= houses.length) break;
    v.home = houses[h].id;
    used++;
  }

  state.chronicle.push({ t: now, day: clockAt(now).day, text: `${opts.playerName} kommt mit dem Karren über den Pass ins Wolkental.`, icon: 'cart' });
  state.stats.villagers_max = state.villagers.length;
  fillOrders(state);
  refreshGoals(state, now);
  return state;
}
