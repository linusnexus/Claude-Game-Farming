import { describe, expect, it } from 'vitest';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { EPOCH } from '../../src/core/clock';
import { createBuilding } from '../../src/core/buildingState';
import { GRID, TileKind } from '../../src/core/worldgen';
import { findPath } from '../../src/core/pathfinding';
import { buildCostGrid, goalFor, phaseAt, villagerOffset } from '../../src/world/characters/routine';

const SEED = 4711;
const fresh = (): Game => new Game(newGame({ playerName: 'Test', villageName: 'Tal', seed: SEED, now: EPOCH }));

/** freie Graskachel ohne Baum, Fels und Gebäude */
function freeGrass(g: Game, near: { i: number; j: number }): [number, number] {
  const s = g.state;
  for (let r = 0; r < 20; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const i = near.i + di;
        const j = near.j + dj;
        if (i < 0 || j < 0 || i >= GRID || j >= GRID) continue;
        if (g.map.tiles[j * GRID + i] !== TileKind.Grass) continue;
        if (s.trees.some((t) => t.i === i && t.j === j) || s.rocks.some((t) => t.i === i && t.j === j)) continue;
        if (s.buildings.some((b) => i >= b.i - 1 && i <= b.i + 3 && j >= b.j - 1 && j <= b.j + 3)) continue;
        return [i, j];
      }
  throw new Error('keine freie Kachel');
}

describe('Tagesablauf der Bewohner', () => {
  it('Phasen: 6–17 Arbeit, 17–21 Dorfplatz/Teehaus, 21–6 Zuhause', () => {
    expect(phaseAt(5.9)).toBe('home');
    expect(phaseAt(6)).toBe('work');
    expect(phaseAt(16.99)).toBe('work');
    expect(phaseAt(17)).toBe('social');
    expect(phaseAt(20.99)).toBe('social');
    expect(phaseAt(21)).toBe('home');
    expect(phaseAt(0)).toBe('home');
    expect(phaseAt(23.5)).toBe('home');
    // eigener Versatz: wer später dran ist, arbeitet noch
    expect(phaseAt(17.2, 0.3)).toBe('work');
    expect(phaseAt(16.8, -0.3)).toBe('social');
    expect(phaseAt(5.8, -0.3)).toBe('work');
  });

  it('Versatz je Bewohner: fest, höchstens eine halbe Stunde, verschieden', () => {
    const offs = Array.from({ length: 60 }, (_, k) => villagerOffset(k + 1));
    for (const o of offs) expect(Math.abs(o)).toBeLessThanOrEqual(0.5);
    expect(villagerOffset(7)).toBe(villagerOffset(7));
    expect(new Set(offs.map((o) => o.toFixed(3))).size).toBeGreaterThan(30);
  });

  it('tagsüber am Arbeitsplatz; ohne Arbeit auf der Baustelle oder dem Dorfplatz', () => {
    const g = fresh();
    const s = g.state;
    const v = s.villagers[0];
    const field = s.buildings.find((b) => b.type === 'field')!;
    const hall = s.buildings.find((b) => b.type === 'townhall')!;
    const plaza = s.buildings.find((b) => b.type === 'plaza')!;
    v.job = field.id;
    expect(goalFor(v, s, 'work', 0)).toMatchObject({ building: field.id, place: 'job', inside: false, activity: 'work' });
    v.job = null;
    expect(goalFor(v, s, 'work', 0)).toMatchObject({ building: plaza.id, place: 'square', inside: false, activity: 'idle' });
    // ohne Dorfplatz (alter Stand vor der Migration): vor der Dorfhalle
    const noPlaza = { ...s, buildings: s.buildings.filter((b) => b.type !== 'plaza') };
    expect(goalFor(v, noPlaza, 'work', 0)).toMatchObject({ building: hall.id, place: 'square' });
    const [i, j] = freeGrass(g, { i: 30, j: 34 });
    const site = createBuilding(s.nextId++, 'bakery', i, j, 0, { kind: 'build', remaining: 50, total: 60 }, null);
    s.buildings.push(site);
    expect(goalFor(v, s, 'work', 0)).toMatchObject({ building: site.id, place: 'site', inside: false, activity: 'work' });
    // Arbeitsplatz abgerissen → wie ohne Arbeit
    v.job = 9999;
    expect(goalFor(v, s, 'work', 0)).toMatchObject({ building: site.id, place: 'site' });
  });

  it('abends am liebsten auf den Dorfplatz, sonst ins Teehaus, auf den Markt oder zur Dorfhalle – fest je Tag und Bewohner', () => {
    const g = fresh();
    const s = g.state;
    const plaza = s.buildings.find((b) => b.type === 'plaza')!;
    for (const v of s.villagers) expect(goalFor(v, s, 'social', 3)).toMatchObject({ place: 'social', inside: false, activity: 'talk' });
    let onPlaza = 0;
    for (let day = 0; day < 40; day++) for (const v of s.villagers) if (goalFor(v, s, 'social', day).building === plaza.id) onPlaza++;
    expect(onPlaza / (40 * s.villagers.length)).toBeGreaterThan(0.6);
    s.buildings.push(createBuilding(s.nextId++, 'tea_house', 12, 12, 0, null, null), createBuilding(s.nextId++, 'market', 14, 16, 0, null, null));
    // eine Baustelle ist kein Treffpunkt
    s.buildings.push(createBuilding(s.nextId++, 'tea_house', 40, 12, 0, { kind: 'build', remaining: 9, total: 10 }, null));
    const seen = new Map<string, number>();
    for (let day = 0; day < 60; day++)
      for (const v of s.villagers) {
        const goal = goalFor(v, s, 'social', day);
        const b = s.buildings.find((x) => x.id === goal.building)!;
        expect(b.construction).toBeNull();
        seen.set(b.type, (seen.get(b.type) ?? 0) + 1);
      }
    expect(new Set(seen.keys())).toEqual(new Set(['plaza', 'tea_house', 'market', 'townhall']));
    // der Platz bleibt der beliebteste Treffpunkt
    for (const t of ['tea_house', 'market', 'townhall']) expect(seen.get('plaza')!).toBeGreaterThan(seen.get(t)!);
    expect(goalFor(s.villagers[1], s, 'social', 5)).toEqual(goalFor(s.villagers[1], s, 'social', 5));
  });

  it('nachts zuhause (drinnen); ohne Zuhause in der Dorfhalle; ohne Dorfhalle bleibt man stehen', () => {
    const g = fresh();
    const s = g.state;
    const hall = s.buildings.find((b) => b.type === 'townhall')!;
    const v = s.villagers[0];
    expect(v.home).not.toBeNull();
    expect(goalFor(v, s, 'home', 0)).toMatchObject({ building: v.home, place: 'home', inside: true, activity: 'sleep' });
    v.home = null;
    expect(goalFor(v, s, 'home', 0)).toMatchObject({ building: hall.id, place: 'home', inside: true });
    v.home = 9999;
    expect(goalFor(v, s, 'home', 0)).toMatchObject({ building: hall.id, place: 'home', inside: true });
    s.buildings = s.buildings.filter((b) => b.type !== 'townhall');
    expect(goalFor(v, s, 'home', 0)).toMatchObject({ building: null, place: 'stay', inside: false });
    // ohne Dorfhalle ist der Platz noch Treffpunkt; ohne beides bleibt man stehen
    expect(goalFor(v, s, 'social', 0)).toMatchObject({ place: 'social' });
    s.buildings = s.buildings.filter((b) => b.type !== 'plaza');
    expect(goalFor(v, s, 'social', 0)).toMatchObject({ building: null, place: 'stay' });
  });
});

describe('Laufwege', () => {
  it('Kostenraster: Wasser, Klippen, Gebäude und Felsen gesperrt, Wege billig, Bäume teuer', () => {
    const g = fresh();
    const s = g.state;
    const [pi, pj] = freeGrass(g, { i: 26, j: 36 });
    s.buildings.push(createBuilding(s.nextId++, 'path_dirt', pi, pj, 0, null, null));
    const cost = buildCostGrid(g.map, s);
    expect(cost.length).toBe(GRID * GRID);
    const at = (i: number, j: number): number => cost[j * GRID + i];
    let water = -1;
    let cliff = -1;
    for (let k = 0; k < GRID * GRID; k++) {
      if (water < 0 && g.map.tiles[k] === TileKind.Water && Math.floor(k / GRID) !== g.map.bridge.j) water = k;
      if (cliff < 0 && g.map.tiles[k] === TileKind.Cliff) cliff = k;
    }
    expect(Number.isFinite(cost[water])).toBe(false);
    if (cliff >= 0) expect(Number.isFinite(cost[cliff])).toBe(false);
    const hall = s.buildings.find((b) => b.type === 'townhall')!;
    expect(Number.isFinite(at(hall.i + 1, hall.j + 1))).toBe(false);
    const rock = s.rocks[0];
    expect(Number.isFinite(at(rock.i, rock.j))).toBe(false);
    const tree = s.trees.find((t) => g.map.tiles[t.j * GRID + t.i] === TileKind.Grass && !s.rocks.some((r) => r.i === t.i && r.j === t.j))!;
    const [gi, gj] = freeGrass(g, { i: 20, j: 40 });
    expect(at(pi, pj)).toBeLessThan(0.6);
    expect(at(gi, gj)).toBeGreaterThanOrEqual(1);
    expect(at(tree.i, tree.j)).toBeGreaterThan(2 * at(gi, gj));
  });

  it('die alte Brücke ist erst nach der Reparatur begehbar – vorher ist die Ostwiese nicht erreichbar', () => {
    const g = fresh();
    const s = g.state;
    const b = g.map.bridge;
    const west: [number, number] = [b.i - 1, b.j];
    const east: [number, number] = [b.i + b.len, b.j];
    const mid = b.i + Math.floor(b.len / 2);
    expect(g.map.tiles[b.j * GRID + mid]).toBe(TileKind.Water);
    const before = buildCostGrid(g.map, s);
    expect(Number.isFinite(before[b.j * GRID + mid])).toBe(false);
    expect(findPath((i, j) => before[j * GRID + i], west, east)).toEqual([]);
    s.flags.bridge = 1;
    const after = buildCostGrid(g.map, s);
    expect(after[b.j * GRID + mid]).toBeLessThan(0.6);
    const path = findPath((i, j) => after[j * GRID + i], west, east);
    expect(path.length).toBeGreaterThan(0);
    expect(path.some(([i, j]) => j === b.j && i === mid)).toBe(true);
  });

  it('vom Haus zum Feld und zur Dorfhalle führt ein Weg', () => {
    const g = fresh();
    const s = g.state;
    const cost = buildCostGrid(g.map, s);
    const c = (i: number, j: number): number => cost[j * GRID + i];
    const house = s.buildings.find((b) => b.type === 'house')!;
    const field = s.buildings.find((b) => b.type === 'field')!;
    const hall = s.buildings.find((b) => b.type === 'townhall')!;
    // vor der Tür (Drehung 0: Tür nach +z) liegt je eine Kachel unter dem Grundriss
    const front = (bb: typeof house, w: number, d: number): [number, number] => [bb.i + Math.floor(w / 2), bb.j + d];
    const a = front(house, 2, 2);
    expect(findPath(c, a, front(field, 2, 2)).length).toBeGreaterThan(1);
    expect(findPath(c, a, front(hall, 3, 3)).length).toBeGreaterThan(1);
  });
});
