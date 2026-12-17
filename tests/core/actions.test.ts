import { describe, expect, it } from 'vitest';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { canPlace, footprint } from '../../src/core/actions';
import { evaluate, isUnlocked } from '../../src/core/conditions';
import { getModifiers } from '../../src/core/modifiers';
import { computeHarmony } from '../../src/core/harmony';
import { EventBus, type GameEvent } from '../../src/core/events';
import { gainXp, storageCap } from '../../src/core/helpers';
import { sellQuote } from '../../src/core/market';
import { GRID, TileKind, regionIdAt } from '../../src/core/worldgen';
import { totalXpForLevel } from '../../src/core/progression';
import { buildingCost, constructionTime } from '../../src/core/formulas';
import { BUILDINGS, TREE_SPECIES } from '../../src/data';
import type { Building } from '../../src/core/types';

const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);

function fresh(): Game {
  return new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 }));
}

function collect(game: Game): GameEvent[] {
  const ev: GameEvent[] = [];
  game.events.on((e) => ev.push(e));
  return ev;
}

function setLevel(game: Game, level: number): void {
  game.state.villageXp = totalXpForLevel(level);
}

function rich(game: Game): void {
  Object.assign(game.state.resources, { coins: 1e6, wood: 5000, stone: 5000, planks: 5000, bricks: 5000, iron: 500, wheat: 500 });
}

function findTile(game: Game, pred: (i: number, j: number) => boolean): [number, number] {
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) if (pred(i, j)) return [i, j];
  throw new Error('Keine passende Kachel gefunden');
}

function findSpot(game: Game, type: string, rot: 0 | 1 | 2 | 3 = 0, region = 'talgrund'): [number, number] {
  return findTile(game, (i, j) => regionIdAt(game.map, i, j) === region && canPlace(game, type, i, j, rot).ok);
}

function byType(game: Game, type: string): Building[] {
  return game.state.buildings.filter((b) => b.type === type);
}

function place(game: Game, type: string, rot: 0 | 1 | 2 | 3 = 0): Building {
  const [i, j] = findSpot(game, type, rot);
  const r = game.dispatch({ type: 'placeBuilding', building: type, i, j, rot });
  expect(r).toEqual({ ok: true });
  return game.state.buildings[game.state.buildings.length - 1];
}

function finish(b: Building): void {
  b.construction = null;
  b.status = 'idle';
}

function talgrundTree(game: Game) {
  const t = game.state.trees.find((t) => regionIdAt(game.map, t.i, t.j) === 'talgrund');
  if (!t) throw new Error('kein Baum im Talgrund');
  return t;
}

describe('neue Partie', () => {
  it('beginnt mit Start-Ressourcen, Gebäuden, Bewohnern und Natur', () => {
    const s = fresh().state;
    expect(s.resources).toMatchObject({ coins: 150, wood: 40, stone: 20, wheat: 10, bread: 10 });
    const types = s.buildings.map((b) => b.type).sort();
    expect(types).toEqual(['field', 'house', 'house', 'plaza', 'townhall']);
    expect(s.buildings.every((b) => b.construction === null && b.level === 1)).toBe(true);
    expect(s.villagers).toHaveLength(3);
    expect(s.villagers.map((v) => v.character).filter(Boolean).sort()).toEqual(['mira', 'tomas']);
    expect(s.villagers.every((v) => v.home !== null)).toBe(true);
    expect(s.regions).toEqual(['talgrund']);
    expect(s.trees.length).toBeGreaterThan(100);
    expect(s.rocks.length).toBeGreaterThan(10);
    expect(byTypeState(s.buildings, 'field')[0].crop).toEqual({ id: 'wheat', growth: 1 });
    expect(s.story).toMatchObject({ chapter: 'prolog', phase: 'intro' });
    expect(s.lastTick).toBe(T0);
    expect(s.playerName).toBe('Lina');
    expect(s.villageName).toBe('Sonnental');
  });

  it('stellt die Startgebäude überlappungsfrei auf festen Boden im Talgrund', () => {
    const g = fresh();
    const occ = g.occupancy();
    for (const b of g.state.buildings) {
      const [w, d] = footprint(BUILDINGS[b.type], b.rot);
      for (let j = b.j; j < b.j + d; j++)
        for (let i = b.i; i < b.i + w; i++) {
          expect(occ[j * GRID + i]).toBe(b.id);
          expect(g.map.tiles[j * GRID + i]).not.toBe(TileKind.Water);
          expect(regionIdAt(g.map, i, j)).toBe('talgrund');
        }
    }
  });
});

function byTypeState(list: Building[], type: string): Building[] {
  return list.filter((b) => b.type === type);
}

describe('Platzieren', () => {
  it('lehnt Wasser ab', () => {
    const g = fresh();
    const [i, j] = findTile(g, (i, j) => regionIdAt(g.map, i, j) === 'talgrund' && g.map.tiles[j * GRID + i] === TileKind.Water);
    const r = canPlace(g, 'path_dirt', i, j, 0);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Wasser/);
  });

  it('lehnt gesperrte Regionen ab', () => {
    const g = fresh();
    const occ = g.occupancy();
    const [i, j] = findTile(
      g,
      (i, j) => regionIdAt(g.map, i, j) === 'nordwald' && g.map.tiles[j * GRID + i] === TileKind.Grass && occ[j * GRID + i] === 0,
    );
    const r = canPlace(g, 'path_dirt', i, j, 0);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/erschlossen/);
  });

  it('lehnt Bäume und Felsen im Weg ab', () => {
    const g = fresh();
    const t = talgrundTree(g);
    expect(canPlace(g, 'path_dirt', t.i, t.j, 0).reason).toMatch(/Baum/);
    const rock = g.state.rocks.find((r) => regionIdAt(g.map, r.i, r.j) === 'talgrund');
    expect(rock).toBeDefined();
    expect(canPlace(g, 'path_dirt', rock!.i, rock!.j, 0).reason).toMatch(/Fels/);
  });

  it('lehnt Überlappung und Plätze außerhalb des Tals ab', () => {
    const g = fresh();
    const house = place(g, 'house');
    const r = canPlace(g, 'house', house.i + 1, house.j, 0);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/steht schon/);
    expect(canPlace(g, 'house', GRID - 1, 20, 0).reason).toMatch(/Tal/);
    expect(canPlace(g, 'house', -1, 20, 0).ok).toBe(false);
  });

  it('dreht den Fußabdruck mit (3×2 → 2×3)', () => {
    const g = fresh();
    expect(footprint(BUILDINGS.cow_barn, 0)).toEqual([3, 2]);
    expect(footprint(BUILDINGS.cow_barn, 1)).toEqual([2, 3]);
    setLevel(g, 10);
    rich(g);
    const [i, j] = findTile(
      g,
      (i, j) =>
        regionIdAt(g.map, i, j) === 'talgrund' &&
        canPlace(g, 'cow_barn', i, j, 0).ok &&
        canPlace(g, 'cow_barn', i, j, 1).ok &&
        canPlace(g, 'path_dirt', i, j + 2, 0).ok,
    );
    expect(g.dispatch({ type: 'placeBuilding', building: 'path_dirt', i, j: j + 2, rot: 0 })).toEqual({ ok: true });
    expect(canPlace(g, 'cow_barn', i, j, 0).ok).toBe(true);
    expect(canPlace(g, 'cow_barn', i, j, 1).ok).toBe(false);
  });

  it('zieht beim gültigen Bauen die Kosten ab, startet den Bau und meldet ein Ereignis', () => {
    const g = fresh();
    const ev = collect(g);
    const v0 = g.version;
    const b = place(g, 'house');
    expect(g.state.resources.wood).toBe(20);
    expect(g.state.resources.stone).toBe(10);
    expect(b.construction).toEqual({ kind: 'build', remaining: 20, total: 20 });
    expect(b.status).toBe('constructing');
    expect(ev.some((e) => e.type === 'buildingPlaced' && e.building.id === b.id)).toBe(true);
    expect(g.version).toBeGreaterThan(v0);
  });

  it('lehnt ab, wenn Ressourcen fehlen, und zieht nichts ab', () => {
    const g = fresh();
    const ev = collect(g);
    g.state.resources.wood = 5;
    const [i, j] = findSpot(g, 'house');
    const n = g.state.buildings.length;
    const r = g.dispatch({ type: 'placeBuilding', building: 'house', i, j, rot: 0 });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toMatch(/Holz/);
    expect(g.state.resources.wood).toBe(5);
    expect(g.state.resources.stone).toBe(20);
    expect(g.state.buildings).toHaveLength(n);
    expect(ev.filter((e) => e.type === 'buildingPlaced')).toHaveLength(0);
  });

  it('erlaubt einzigartige Gebäude nur einmal und gesperrte erst ab dem Level', () => {
    const g = fresh();
    expect(canPlace(g, 'townhall', 20, 20, 0).reason).toMatch(/nur ein/);
    expect(canPlace(g, 'bakery', 20, 20, 0).reason).toMatch(/Dorflevel 4/);
  });

  it('pflanzt Setzlinge als junge Bäume', () => {
    const g = fresh();
    const ev = collect(g);
    const n = g.state.trees.length;
    const [i, j] = findSpot(g, 'oak_sapling');
    expect(g.dispatch({ type: 'placeBuilding', building: 'oak_sapling', i, j, rot: 0 })).toEqual({ ok: true });
    expect(g.state.trees).toHaveLength(n + 1);
    const t = g.state.trees[g.state.trees.length - 1];
    expect(t).toMatchObject({ i, j, species: 'oak' });
    expect(t.growth).toBeLessThan(0.5);
    expect(g.state.resources.coins).toBe(145);
    expect(ev.some((e) => e.type === 'treeAdded')).toBe(true);
    expect(g.occupancy()[j * GRID + i]).toBe(-1);
  });
});

describe('Bauen und Aufwerten', () => {
  it('erhöht die Stufe nach der Bauzeit', () => {
    const g = fresh();
    rich(g);
    const ev = collect(g);
    const house = byType(g, 'house')[0];
    const def = BUILDINGS.house;
    const wood0 = g.state.resources.wood;
    expect(g.dispatch({ type: 'upgradeBuilding', id: house.id })).toEqual({ ok: true });
    expect(g.state.resources.wood).toBe(wood0 - (buildingCost(def, 2).wood ?? 0));
    const total = constructionTime(def, 2);
    expect(house.construction).toEqual({ kind: 'upgrade', remaining: total, total });
    expect(house.level).toBe(1);
    const r2 = g.dispatch({ type: 'upgradeBuilding', id: house.id });
    expect(r2.ok === false && r2.reason).toMatch(/gerade/);
    g.tick(T0 + (total + 1) * 1000);
    expect(house.level).toBe(2);
    expect(house.construction).toBeNull();
    expect(ev.some((e) => e.type === 'buildingChanged' && e.building.id === house.id)).toBe(true);
    expect(g.state.skillsXp.architecture).toBeGreaterThan(0);
  });

  it('arbeitet mit zwei Bautrupps; weitere Aufträge warten', () => {
    const g = fresh();
    rich(g);
    const a = place(g, 'house');
    const b = place(g, 'house');
    const c = place(g, 'house');
    g.tick(T0 + 19_000);
    expect(a.construction?.remaining).toBeCloseTo(1, 6);
    expect(b.construction?.remaining).toBeCloseTo(1, 6);
    expect(c.construction?.remaining).toBe(20);
    g.tick(T0 + 25_000);
    expect(a.construction).toBeNull();
    expect(b.construction).toBeNull();
    expect(c.construction).not.toBeNull();
    g.tick(T0 + 50_000);
    expect(c.construction).toBeNull();
    expect(c.status).toBe('idle');
    expect(g.state.stats['built:house']).toBe(3);
  });
});

describe('Bäume und Felsen', () => {
  it('fällen gibt Holz, entfernt den Baum und zählt mit', () => {
    const g = fresh();
    const ev = collect(g);
    const t = talgrundTree(g);
    const wood0 = g.state.resources.wood;
    expect(g.dispatch({ type: 'fellTree', treeId: t.id })).toEqual({ ok: true });
    expect(g.state.resources.wood).toBe(wood0 + TREE_SPECIES[t.species].wood);
    expect(g.state.trees.find((x) => x.id === t.id)).toBeUndefined();
    expect(g.state.stats.felled).toBe(1);
    expect(g.state.skillsXp.woodcutting).toBeGreaterThan(0);
    expect(ev.some((e) => e.type === 'treeRemoved' && e.id === t.id)).toBe(true);
    expect(ev.some((e) => e.type === 'gain' && e.resource === 'wood')).toBe(true);
    expect(g.occupancy()[t.j * GRID + t.i]).toBe(0);
  });

  it('lässt junge Bäume, gesperrte Gegenden und volle Lager in Ruhe', () => {
    const g = fresh();
    const t = talgrundTree(g);
    t.growth = 0.2;
    const r1 = g.dispatch({ type: 'fellTree', treeId: t.id });
    expect(r1.ok === false && r1.reason).toMatch(/jung/);
    const far = g.state.trees.find((x) => regionIdAt(g.map, x.i, x.j) === 'nordwald')!;
    const r2 = g.dispatch({ type: 'fellTree', treeId: far.id });
    expect(r2.ok === false && r2.reason).toMatch(/erschlossen/);
    t.growth = 1;
    g.state.resources.wood = storageCap(g.state);
    const r3 = g.dispatch({ type: 'fellTree', treeId: t.id });
    expect(r3.ok === false && r3.reason).toMatch(/voll/);
  });

  it('Felsen abbauen gibt Stein', () => {
    const g = fresh();
    const rock = g.state.rocks.find((r) => regionIdAt(g.map, r.i, r.j) === 'talgrund')!;
    const stone0 = g.state.resources.stone;
    expect(g.dispatch({ type: 'mineRock', rockId: rock.id })).toEqual({ ok: true });
    expect(g.state.resources.stone).toBeGreaterThan(stone0);
    expect(g.state.rocks.find((r) => r.id === rock.id)).toBeUndefined();
    expect(g.state.stats.mined).toBe(1);
  });
});

describe('Markt', () => {
  it('verkaufen gibt Taler und senkt den Preis', () => {
    const g = fresh();
    const q1 = sellQuote(g.state, 'wheat', 1, T0).value;
    const coins0 = g.state.resources.coins;
    const quote5 = sellQuote(g.state, 'wheat', 5, T0).coins;
    expect(g.dispatch({ type: 'sell', resource: 'wheat', amount: 5 })).toEqual({ ok: true });
    expect(g.state.resources.coins).toBe(coins0 + quote5);
    expect(g.state.resources.wheat).toBe(5);
    expect(g.state.market.wheat).toBeLessThan(1);
    expect(sellQuote(g.state, 'wheat', 1, T0).value).toBeLessThan(q1);
  });

  it('verkauft nur Vorhandenes und keine Währungen', () => {
    const g = fresh();
    const r = g.dispatch({ type: 'sell', resource: 'wheat', amount: 11 });
    expect(r.ok === false && r.reason).toMatch(/nur 10/);
    expect(g.dispatch({ type: 'sell', resource: 'coins', amount: 1 }).ok).toBe(false);
    expect(g.dispatch({ type: 'sell', resource: 'wheat', amount: 0 }).ok).toBe(false);
  });

  it('kaufen kostet Taler mit Aufschlag, nur Grundrohstoffe', () => {
    const g = fresh();
    const coins0 = g.state.resources.coins;
    expect(g.dispatch({ type: 'buy', resource: 'wood', amount: 10 })).toEqual({ ok: true });
    expect(g.state.resources.wood).toBe(50);
    expect(g.state.resources.coins).toBeLessThan(coins0 - 10 * 2);
    expect(g.dispatch({ type: 'buy', resource: 'bread', amount: 1 }).ok).toBe(false);
  });

  it('ein Marktplatz verbessert die Preise', () => {
    const g = fresh();
    const before = sellQuote(g.state, 'wheat', 1, T0).value;
    setLevel(g, 6);
    rich(g);
    finish(place(g, 'market'));
    expect(sellQuote(g.state, 'wheat', 1, T0).value).toBeGreaterThan(before);
  });
});

describe('Arbeit', () => {
  it('weist Arbeitsplätze zu und achtet auf freie Plätze', () => {
    const g = fresh();
    const field = byType(g, 'field')[0];
    const townhall = byType(g, 'townhall')[0];
    const tomas = g.state.villagers.find((v) => v.character === 'tomas')!;
    const mira = g.state.villagers.find((v) => v.character === 'mira')!;
    expect(g.dispatch({ type: 'assignWorker', buildingId: field.id, villagerId: tomas.id })).toEqual({ ok: true });
    expect(field.workers).toEqual([tomas.id]);
    expect(tomas.job).toBe(field.id);
    const r = g.dispatch({ type: 'assignWorker', buildingId: field.id, villagerId: mira.id });
    expect(r.ok === false && r.reason).toMatch(/belegt/);
    const r2 = g.dispatch({ type: 'assignWorker', buildingId: townhall.id, villagerId: mira.id });
    expect(r2.ok === false && r2.reason).toMatch(/keine Arbeitspl/);

    const lj = place(g, 'lumberjack');
    finish(lj);
    expect(g.dispatch({ type: 'assignWorker', buildingId: lj.id, villagerId: tomas.id })).toEqual({ ok: true });
    expect(field.workers).toEqual([]);
    expect(lj.workers).toEqual([tomas.id]);
    expect(g.dispatch({ type: 'unassignWorker', villagerId: tomas.id })).toEqual({ ok: true });
    expect(tomas.job).toBeNull();
    expect(lj.workers).toEqual([]);
  });
});

describe('Felder', () => {
  it('erntet nur reife Pflanzen', () => {
    const g = fresh();
    const field = byType(g, 'field')[0];
    const wheat0 = g.state.resources.wheat;
    expect(g.dispatch({ type: 'harvestField', buildingId: field.id })).toEqual({ ok: true });
    expect(g.state.resources.wheat).toBe(wheat0 + 4);
    expect(field.crop).toBeNull();
    expect(g.state.stats.harvest).toBe(4);
    expect(g.state.stats['harvest:wheat']).toBe(4);
    expect(g.state.skillsXp.farming).toBeGreaterThan(0);
    const r = g.dispatch({ type: 'harvestField', buildingId: field.id });
    expect(r.ok).toBe(false);
    field.crop = { id: 'wheat', growth: 0.5 };
    const r2 = g.dispatch({ type: 'harvestField', buildingId: field.id });
    expect(r2.ok === false && r2.reason).toMatch(/reif/);
  });

  it('pflanzt nur freigeschaltete Pflanzen auf freie Felder', () => {
    const g = fresh();
    const field = byType(g, 'field')[0];
    const r0 = g.dispatch({ type: 'plantCrop', buildingId: field.id, crop: 'wheat' });
    expect(r0.ok === false && r0.reason).toMatch(/wächst schon/);
    field.crop = null;
    const r1 = g.dispatch({ type: 'plantCrop', buildingId: field.id, crop: 'carrot' });
    expect(r1.ok === false && r1.reason).toMatch(/Dorflevel 3/);
    const coins0 = g.state.resources.coins;
    expect(g.dispatch({ type: 'plantCrop', buildingId: field.id, crop: 'wheat' })).toEqual({ ok: true });
    expect(field.crop).toEqual({ id: 'wheat', growth: 0 });
    expect(g.state.resources.coins).toBe(coins0 - 2);
    field.crop = null;
    g.state.unlocks.push('crop:carrot');
    expect(isUnlocked(g.state, 'crop', 'carrot')).toBe(true);
    expect(g.dispatch({ type: 'plantCrop', buildingId: field.id, crop: 'carrot' })).toEqual({ ok: true });
  });
});

describe('Gebäude verwalten', () => {
  it('versetzt Gebäude nur auf gültige Plätze', () => {
    const g = fresh();
    const house = byType(g, 'house')[0];
    const [i, j] = findSpot(g, 'house');
    expect(g.dispatch({ type: 'moveBuilding', id: house.id, i, j, rot: 1 })).toEqual({ ok: true });
    expect(house).toMatchObject({ i, j, rot: 1 });
    expect(g.occupancy()[j * GRID + i]).toBe(house.id);
    const [wi, wj] = findTile(g, (i, j) => regionIdAt(g.map, i, j) === 'talgrund' && g.map.tiles[j * GRID + i] === TileKind.Water);
    expect(g.dispatch({ type: 'moveBuilding', id: house.id, i: wi, j: wj, rot: 0 }).ok).toBe(false);
  });

  it('reißt ab mit halber Rückerstattung; die Dorfhalle bleibt', () => {
    const g = fresh();
    const house = byType(g, 'house')[0];
    const residents = g.state.villagers.filter((v) => v.home === house.id);
    expect(residents.length).toBeGreaterThan(0);
    const wood0 = g.state.resources.wood;
    expect(g.dispatch({ type: 'demolishBuilding', id: house.id })).toEqual({ ok: true });
    expect(g.state.buildings.find((b) => b.id === house.id)).toBeUndefined();
    expect(g.state.resources.wood).toBe(wood0 + 10);
    expect(residents.every((v) => v.home === null)).toBe(true);
    const th = byType(g, 'townhall')[0];
    expect(g.dispatch({ type: 'demolishBuilding', id: th.id }).ok).toBe(false);
  });

  it('wählt nur passende und freigeschaltete Rezepte', () => {
    const g = fresh();
    setLevel(g, 3);
    rich(g);
    const lj = place(g, 'lumberjack');
    expect(lj.recipe).toBe('wood');
    expect(g.dispatch({ type: 'setRecipe', buildingId: lj.id, recipe: 'planks' }).ok).toBe(false);
    const q = place(g, 'quarry');
    const r = g.dispatch({ type: 'setRecipe', buildingId: q.id, recipe: 'clay' });
    expect(r.ok === false && r.reason).toMatch(/freigeschaltet/);
    expect(g.dispatch({ type: 'setRecipe', buildingId: q.id, recipe: 'stone' })).toEqual({ ok: true });
  });

  it('erschließt Regionen ab dem nötigen Level gegen Kosten', () => {
    const g = fresh();
    const ev = collect(g);
    const r = g.dispatch({ type: 'unlockRegion', regionId: 'nordwald' });
    expect(r.ok === false && r.reason).toMatch(/Dorflevel 5/);
    setLevel(g, 5);
    g.state.resources.coins = 500;
    expect(g.dispatch({ type: 'unlockRegion', regionId: 'nordwald' })).toEqual({ ok: true });
    expect(g.state.resources.coins).toBe(300);
    expect(g.state.regions).toContain('nordwald');
    expect(ev.some((e) => e.type === 'region' && e.id === 'nordwald')).toBe(true);
    const r2 = g.dispatch({ type: 'unlockRegion', regionId: 'ostwiese' });
    expect(r2.ok === false && r2.reason).toMatch(/Geschichte/);
  });

  it('benennt Spieler und Dorf um', () => {
    const g = fresh();
    expect(g.dispatch({ type: 'rename', villageName: '  Wolkenheim ' })).toEqual({ ok: true });
    expect(g.state.villageName).toBe('Wolkenheim');
    expect(g.dispatch({ type: 'rename', playerName: '   ' }).ok).toBe(false);
  });
});

describe('Besuchsmodus', () => {
  it('nimmt im Nur-Lesen-Modus keine Aktionen an', () => {
    const s = newGame({ playerName: 'Gast', villageName: 'Fremddorf', seed: 7, now: T0 });
    const g = new Game(s, { readOnly: true });
    const t = g.state.trees[0];
    const r = g.dispatch({ type: 'fellTree', treeId: t.id });
    expect(r).toEqual({ ok: false, reason: 'Du bist nur zu Besuch.' });
    expect(g.state.trees[0]).toBe(t);
  });
});

describe('Bedingungen', () => {
  it('wertet Level, Statistiken, Gebäude, Regionen, Bewohner und Flags aus', () => {
    const g = fresh();
    expect(evaluate(g.state, { kind: 'villageLevel', min: 3 })).toEqual({ done: false, value: 1, target: 3 });
    expect(evaluate(g.state, { kind: 'building', id: 'house', min: 2 }).done).toBe(true);
    expect(evaluate(g.state, { kind: 'region', id: 'talgrund' }).done).toBe(true);
    expect(evaluate(g.state, { kind: 'region', id: 'nordwald' }).done).toBe(false);
    expect(evaluate(g.state, { kind: 'villagers', min: 3 }).done).toBe(true);
    expect(evaluate(g.state, { kind: 'flag', id: 'bridge' }).done).toBe(false);
    g.state.flags.bridge = 1;
    expect(evaluate(g.state, { kind: 'flag', id: 'bridge' }).done).toBe(true);
    g.dispatch({ type: 'fellTree', treeId: talgrundTree(g).id });
    g.dispatch({ type: 'fellTree', treeId: talgrundTree(g).id });
    expect(evaluate(g.state, { kind: 'stat', id: 'felled', min: 3 })).toEqual({ done: false, value: 2, target: 3 });
    expect(evaluate(g.state, { kind: 'skill', id: 'woodcutting', min: 1 }).done).toBe(true);
  });
});

describe('Modifikatoren und Harmonie', () => {
  it('liefert neutrale Grundwerte', () => {
    const m = getModifiers(fresh().state);
    expect(m.speed('bakery')).toBe(1);
    expect(m.yield('wheat')).toBe(1);
    expect(m).toMatchObject({ storageBonus: 0, sellBonus: 0, wellRadius: 0, offSeason: 0.25, buildSlots: 2, researchSlots: 1 });
  });

  it('Harmonie sinkt durch Abholzen und Industrie und steigt durch Blumen', () => {
    const g = fresh();
    const h0 = computeHarmony(g.state, g.map);
    expect(h0).toBeGreaterThanOrEqual(45);
    expect(h0).toBeLessThanOrEqual(85);
    for (let k = 0; k < 25; k++) g.dispatch({ type: 'fellTree', treeId: talgrundTree(g).id });
    const h1 = computeHarmony(g.state, g.map);
    expect(h1).toBeLessThan(h0);
    setLevel(g, 3);
    rich(g);
    for (let k = 0; k < 6; k++) place(g, 'flowerbed');
    const h2 = computeHarmony(g.state, g.map);
    expect(h2).toBeGreaterThan(h1);
    finish(place(g, 'quarry'));
    expect(computeHarmony(g.state, g.map)).toBeLessThan(h2);
  });
});

describe('Fortschritt', () => {
  it('Level-Aufstiege melden Ereignisse und geben Belohnungen', () => {
    const g = fresh();
    const ev = collect(g);
    const coins0 = g.state.resources.coins;
    gainXp(g, 'farming', totalXpForLevel(5));
    const ups = ev.filter((e) => e.type === 'levelUp' && e.track === 'farming');
    expect(ups.map((e) => (e.type === 'levelUp' ? e.level : 0))).toEqual([2, 3, 4, 5]);
    expect(ev.some((e) => e.type === 'levelUp' && e.track === 'village')).toBe(true);
    expect(g.state.resources.coins).toBeGreaterThanOrEqual(coins0 + 125);
  });
});

describe('EventBus', () => {
  it('verteilt Ereignisse und lässt sich abbestellen', () => {
    const bus = new EventBus<{ type: 'a'; n: number }>();
    const got: number[] = [];
    const off = bus.on((e) => got.push(e.n));
    bus.emit({ type: 'a', n: 1 });
    off();
    bus.emit({ type: 'a', n: 2 });
    expect(got).toEqual([1]);
  });
});
