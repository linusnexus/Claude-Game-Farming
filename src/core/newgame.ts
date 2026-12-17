// Neue Partie: Startdorf im Talgrund mit Opa Tomas, Mira und einem Nachbarn.
import { BUILDINGS, SKILL_IDS, START_REGION } from '../data';
import { SAVE_VERSION, type GameState, type SkillId } from './types';
import { generateWorld, initialRocks, initialTrees, type WorldMap } from './worldgen';
import { buildOccupancy, canPlaceAt } from './placement';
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

/** Startgebäude relativ zur Start-Lichtung (bevorzugte Lage, wird bei Bedarf verschoben) */
const START_LAYOUT: [string, number, number][] = [
  ['townhall', 0, -3],
  ['house', -4, -2],
  ['house', -4, 1],
  ['field', 3, 1],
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

function placeStartBuildings(state: GameState, map: WorldMap): void {
  for (const [type, di, dj] of START_LAYOUT) {
    const occ = buildOccupancy(state);
    const spot = spiral(map.start.i + di, map.start.j + dj, 14, (i, j) =>
      canPlaceAt(state, map, occ, type, i, j, 0, { skipUnlock: true }).ok,
    );
    if (!spot) throw new Error(`Kein Platz für ${type} im Startdorf`);
    const def = BUILDINGS[type];
    state.buildings.push(createBuilding(state.nextId++, type, spot[0], spot[1], 0, null, def.recipes[0] ?? null));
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
  };

  for (const t of initialTrees(map))
    state.trees.push({ id: state.nextId++, i: t.i, j: t.j, species: t.species, growth: 1, scale: 0.85 + hash2(t.i, t.j, seed + 7) * 0.4 });
  for (const r of initialRocks(map)) state.rocks.push({ id: state.nextId++, i: r.i, j: r.j, size: r.size });

  placeStartBuildings(state, map);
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
