import { describe, expect, it } from 'vitest';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { canPlace } from '../../src/core/actions';
import { simulate, MAX_OFFLINE_MS } from '../../src/core/sim/tick';
import { fieldGrowthRate } from '../../src/core/sim/fields';
import { treeFactor, workerEfficiency } from '../../src/core/sim/production';
import { housingCapacity } from '../../src/core/sim/arrivals';
import { storageCap } from '../../src/core/helpers';
import { clockAt, isWet } from '../../src/core/clock';
import { GRID, regionIdAt } from '../../src/core/worldgen';
import { totalXpForLevel } from '../../src/core/progression';
import type { GameEvent } from '../../src/core/events';
import type { Building, Season } from '../../src/core/types';

const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);
const DAY_MS = 86_400_000;

function fresh(at = T0): Game {
  return new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: at }));
}

function collect(game: Game): GameEvent[] {
  const ev: GameEvent[] = [];
  game.events.on((e) => ev.push(e));
  return ev;
}

function setLevel(game: Game, level: number): void {
  game.state.villageXp = totalXpForLevel(level);
}

function byType(game: Game, type: string): Building[] {
  return game.state.buildings.filter((b) => b.type === type);
}

type TileFilter = (i: number, j: number) => boolean;

function spot(game: Game, type: string, filter: TileFilter = () => true): [number, number] {
  for (let j = 0; j < GRID; j++)
    for (let i = 0; i < GRID; i++)
      if (regionIdAt(game.map, i, j) === 'talgrund' && filter(i, j) && canPlace(game, type, i, j, 0).ok) return [i, j];
  throw new Error(`Kein Platz für ${type}`);
}

function near(b: Building, radius: number): TileFilter {
  return (i, j) => Math.hypot(i - b.i, j - b.j) <= radius;
}

/** Baut ein Gebäude kostenlos und sofort fertig */
function build(game: Game, type: string, filter?: TileFilter): Building {
  const [i, j] = spot(game, type, filter);
  const saved = { ...game.state.resources };
  Object.assign(game.state.resources, { coins: 1e6, wood: 5000, stone: 5000, planks: 5000, bricks: 5000, iron: 500 });
  expect(game.dispatch({ type: 'placeBuilding', building: type, i, j, rot: 0 })).toEqual({ ok: true });
  game.state.resources = saved;
  const b = game.state.buildings[game.state.buildings.length - 1];
  b.construction = null;
  b.status = 'idle';
  return b;
}

function worker(game: Game, b: Building, character: 'tomas' | 'mira' = 'tomas') {
  const v = game.state.villagers.find((x) => x.character === character)!;
  expect(game.dispatch({ type: 'assignWorker', buildingId: b.id, villagerId: v.id })).toEqual({ ok: true });
  return v;
}

/** Sägewerk mit Opa Tomas, Holz genau `wood` */
function sawmillGame(wood: number) {
  const g = fresh();
  setLevel(g, 4);
  const saw = build(g, 'sawmill');
  worker(g, saw);
  g.state.resources.wood = wood;
  g.state.resources.planks = 0;
  return { g, saw };
}

/** Erster Zeitpunkt ab `from` (auf ganze Minuten), an dem `seconds` lang Jahreszeit und Nässe passen */
function findWindow(season: Season, wet: boolean, seconds: number, from = T0): number {
  for (let t = from; t < from + 3 * 28 * 1_440_000; t += 60_000) {
    let ok = true;
    for (let k = 0; k <= seconds && ok; k += 10) {
      const c = clockAt(t + k * 1000);
      ok = c.season === season && isWet(c.weather) === wet;
    }
    if (ok) return t;
  }
  throw new Error('kein passendes Zeitfenster');
}

describe('Produktion', () => {
  it('Sägewerk mit Arbeiter macht aus 3 Holz 2 Bretter (Rezeptzeit 30 s bei Tempo 1)', () => {
    const { g, saw } = sawmillGame(30);
    g.tick(T0 + 20_000);
    expect(saw.status).toBe('working');
    expect(g.state.resources.wood).toBe(27);
    expect(g.state.resources.planks).toBe(0);
    g.tick(T0 + 36_000);
    expect(g.state.resources.planks).toBe(2);
    expect(g.state.resources.wood).toBe(24);
  });

  it('pausiert bei vollem Lager ohne Verluste und läuft danach weiter', () => {
    const { g, saw } = sawmillGame(100);
    const cap = storageCap(g.state);
    g.tick(T0 + 20_000);
    expect(g.state.resources.wood).toBe(97);
    g.state.resources.planks = cap - 1;
    g.tick(T0 + 60_000);
    expect(saw.status).toBe('storage_full');
    expect(g.state.resources.planks).toBe(cap - 1);
    expect(g.state.resources.wood).toBe(97);
    expect(g.dispatch({ type: 'sell', resource: 'planks', amount: 10 })).toEqual({ ok: true });
    g.tick(T0 + 61_000);
    expect(g.state.resources.planks).toBe(cap - 11 + 2);
    expect(saw.status).toBe('working');
    expect(g.state.resources.wood).toBe(94);
  });

  it('beginnt bei vollem Lager gar nicht erst', () => {
    const { g, saw } = sawmillGame(100);
    g.state.resources.planks = storageCap(g.state);
    g.tick(T0 + 5_000);
    expect(saw.status).toBe('storage_full');
    expect(g.state.resources.wood).toBe(100);
  });

  it('meldet fehlende Eingaben und fehlende Arbeiter', () => {
    const { g, saw } = sawmillGame(0);
    g.tick(T0 + 5_000);
    expect(saw.status).toBe('missing_input');
    expect(g.state.resources.planks).toBe(0);
    const lj = build(g, 'lumberjack');
    g.tick(T0 + 6_000);
    expect(lj.status).toBe('no_worker');
  });

  it('erstattet beim Rezeptwechsel die schon verbrauchten Zutaten', () => {
    const g = fresh();
    setLevel(g, 6);
    const kitchen = build(g, 'kitchen');
    worker(g, kitchen);
    Object.assign(g.state.resources, { carrot: 10, potato: 10, berries: 10 });
    g.tick(T0 + 5_000);
    expect(kitchen.recipe).toBe('soup');
    expect(g.state.resources).toMatchObject({ carrot: 8, potato: 8 });
    expect(g.dispatch({ type: 'setRecipe', buildingId: kitchen.id, recipe: 'juice' })).toEqual({ ok: true });
    expect(g.state.resources).toMatchObject({ carrot: 10, potato: 10 });
    expect(kitchen.progress).toBe(0);
    g.tick(T0 + 6_000);
    expect(g.state.resources.berries).toBe(6);
  });

  it('Arbeitstempo folgt der Laune (0,6–1,4) und der Holzfäller den Bäumen in der Nähe', () => {
    expect(workerEfficiency(0)).toBeCloseTo(0.6);
    expect(workerEfficiency(50)).toBeCloseTo(1.0);
    expect(workerEfficiency(100)).toBeCloseTo(1.4);
    expect(treeFactor(0)).toBe(0.2);
    expect(treeFactor(6)).toBe(1);
    expect(treeFactor(9)).toBe(1.5);
    expect(treeFactor(40)).toBe(1.5);
  });

  it('XP aus der Produktion führen zu Level-Aufstiegen', () => {
    const { g } = sawmillGame(300);
    const ev = collect(g);
    const sum = simulate(g, T0, T0 + 600_000);
    expect(sum.produced.planks).toBeGreaterThanOrEqual(20);
    expect(ev.some((e) => e.type === 'levelUp' && e.track === 'crafting')).toBe(true);
    expect(sum.levelUps).toBeGreaterThan(0);
  });
});

describe('Felder', () => {
  it('Weizen reift in 120 s in der Saison, im Winter viermal langsamer, Regen und Brunnen beschleunigen', () => {
    const spring = findWindow(0, false, 140);
    const g = fresh(spring);
    const field = byType(g, 'field')[0];
    field.crop = { id: 'wheat', growth: 0 };
    const rate = fieldGrowthRate(g, field, clockAt(spring));
    expect(rate * 120).toBeGreaterThanOrEqual(1);
    expect(rate * 120).toBeLessThanOrEqual(1.1);
    expect(fieldGrowthRate(g, field, clockAt(findWindow(3, false, 10)))).toBeCloseTo(rate / 4, 8);
    expect(fieldGrowthRate(g, field, clockAt(findWindow(0, true, 10)))).toBeCloseTo(rate * 1.5, 8);

    g.tick(spring + 100_000);
    expect(field.crop.growth).toBeCloseTo(rate * 100, 4);
    expect(field.crop.growth).toBeLessThan(1);
    g.tick(spring + 125_000);
    expect(field.crop.growth).toBe(1);

    setLevel(g, 2);
    build(g, 'well', near(field, 2));
    expect(fieldGrowthRate(g, field, clockAt(spring))).toBeCloseTo(rate * 1.25, 8);
  });

  it('ein Bauer erntet reife Felder und pflanzt nach', () => {
    const g = fresh();
    const field = byType(g, 'field')[0];
    worker(g, field);
    const wheat0 = g.state.resources.wheat;
    const coins0 = g.state.resources.coins;
    const sum = simulate(g, T0, T0 + 1_000);
    expect(g.state.resources.wheat).toBe(wheat0 + 4);
    expect(g.state.resources.coins).toBe(coins0 - 2);
    expect(field.crop?.id).toBe('wheat');
    expect(field.crop!.growth).toBeLessThan(0.05);
    expect(sum.harvested).toBe(4);
    expect(g.state.stats['harvest:wheat']).toBe(4);
  });

  it('ohne Bauer bleibt die reife Ernte stehen', () => {
    const g = fresh();
    const field = byType(g, 'field')[0];
    const wheat0 = g.state.resources.wheat;
    g.tick(T0 + 30_000);
    expect(field.crop).toEqual({ id: 'wheat', growth: 1 });
    expect(g.state.resources.wheat).toBe(wheat0);
  });
});

describe('Bewohner', () => {
  it('essen bei Hunger unter 60 aus dem Lager', () => {
    const g = fresh();
    const mira = g.state.villagers.find((v) => v.character === 'mira')!;
    mira.needs.food = 50;
    g.tick(T0 + 1_000);
    expect(g.state.resources.bread).toBe(9);
    expect(mira.needs.food).toBeGreaterThan(85);
    expect(mira.lastFoods).toContain('bread');
  });

  it('Abwechslung beim Essen hebt die Laune', () => {
    const moodWith = (foods: string[]) => {
      const g = fresh();
      const mira = g.state.villagers.find((v) => v.character === 'mira')!;
      mira.lastFoods = foods;
      g.tick(T0 + 1_000);
      return mira.mood;
    };
    expect(moodWith(['bread', 'soup', 'fish'])).toBeGreaterThan(moodWith(['bread', 'bread', 'bread']));
  });

  it('Hunger sinkt in 960 s um 100 Punkte', () => {
    const g = fresh();
    g.state.resources.bread = 0;
    const v = g.state.villagers[0];
    v.needs.food = 100;
    g.tick(T0 + 96_000);
    expect(v.needs.food).toBeCloseTo(90, 5);
  });
});

describe('Zuzug', () => {
  it('neue Bewohner kommen nur, wenn Wohnraum frei ist', () => {
    const g = fresh();
    const ev = collect(g);
    expect(housingCapacity(g.state)).toBe(4);
    const sum = simulate(g, T0, T0 + 200_000);
    expect(g.state.villagers).toHaveLength(4);
    expect(sum.arrivals).toHaveLength(1);
    expect(ev.some((e) => e.type === 'villagerArrived')).toBe(true);
    const newcomer = g.state.villagers[3];
    expect(newcomer.home).not.toBeNull();

    simulate(g, g.state.lastTick, g.state.lastTick + 3_000_000);
    expect(g.state.villagers).toHaveLength(4);

    build(g, 'house');
    simulate(g, g.state.lastTick, g.state.lastTick + 300_000);
    expect(g.state.villagers).toHaveLength(5);
    expect(g.state.villagers.every((v) => v.home !== null)).toBe(true);
  });
});

describe('Simulation über lange Zeit', () => {
  it('rechnet 30 Tage Abwesenheit schnell nach, begrenzt auf 14 Tage, mit Lagergrenze', () => {
    const g = fresh();
    setLevel(g, 6);
    worker(g, byType(g, 'field')[0], 'tomas');
    worker(g, build(g, 'sawmill'), 'mira');
    const third = g.state.villagers.find((v) => !v.character)!;
    const lj = build(g, 'lumberjack');
    expect(g.dispatch({ type: 'assignWorker', buildingId: lj.id, villagerId: third.id })).toEqual({ ok: true });
    build(g, 'quarry');
    const t = performance.now();
    const sum = simulate(g, T0, T0 + 30 * DAY_MS);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(sum.seconds).toBe(MAX_OFFLINE_MS / 1000);
    expect(sum.seconds).toBe(14 * 86_400);
    expect(g.state.lastTick).toBe(T0 + 30 * DAY_MS);
    expect(sum.produced.coins).toBeGreaterThan(0);
    expect(sum.harvested).toBeGreaterThan(0);
    const cap = storageCap(g.state);
    for (const id of ['wood', 'stone', 'planks', 'wheat']) expect(g.state.resources[id]).toBeLessThanOrEqual(cap);
    expect(g.state.resources.planks).toBeGreaterThan(100);
  });

  it('schließt Bauaufträge ab und meldet sie', () => {
    const g = fresh();
    const ev = collect(g);
    const [i, j] = spot(g, 'house');
    g.dispatch({ type: 'placeBuilding', building: 'house', i, j, rot: 0 });
    const house = g.state.buildings[g.state.buildings.length - 1];
    simulate(g, T0, T0 + 600_000);
    expect(house.construction).toBeNull();
    expect(ev.some((e) => e.type === 'buildingChanged' && e.building.id === house.id)).toBe(true);
  });

  it('der Markt erholt sich um 2 % je Spielstunde', () => {
    const g = fresh();
    g.state.market.wheat = 0.5;
    g.tick(T0 + 60_000);
    expect(g.state.market.wheat).toBeCloseTo(0.52, 6);
    g.tick(T0 + 60_000 + 60 * 60_000);
    expect(g.state.market.wheat).toBeUndefined();
  });

  it('junge Bäume wachsen heran', () => {
    const g = fresh();
    const [i, j] = spot(g, 'oak_sapling');
    g.dispatch({ type: 'placeBuilding', building: 'oak_sapling', i, j, rot: 0 });
    const tree = g.state.trees[g.state.trees.length - 1];
    const g0 = tree.growth;
    simulate(g, T0, T0 + 300_000);
    expect(tree.growth).toBeGreaterThan(g0 + 0.1);
    simulate(g, g.state.lastTick, g.state.lastTick + 10_000_000);
    expect(tree.growth).toBe(1);
  });

  it('der Förster pflanzt neue Bäume und sammelt Beeren', () => {
    const g = fresh();
    setLevel(g, 5);
    const sparse: TileFilter = (i, j) => g.state.trees.filter((t) => Math.hypot(t.i - i - 1, t.j - j - 1) <= 6).length < 5;
    const forester = build(g, 'forester', sparse);
    worker(g, forester);
    const n0 = g.state.trees.length;
    const sum = simulate(g, T0, T0 + 1_200_000);
    expect(sum.produced.berries).toBeGreaterThan(0);
    expect(g.state.trees.length).toBeGreaterThan(n0);
  });
});
