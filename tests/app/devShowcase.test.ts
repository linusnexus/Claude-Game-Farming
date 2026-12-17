import { describe, expect, it } from 'vitest';
import { SHOWCASE_LEVELS, buildShowcase } from '../../src/app/devShowcase';
import { buildOccupancy, canPlaceAt, footprint } from '../../src/core/placement';
import { GRID, generateWorld } from '../../src/core/worldgen';
import { BUILDINGS, BUILDING_LIST } from '../../src/data/buildings';

describe('Gebäude-Schau (?dev=buildings)', () => {
  const s = buildShowcase(4711);

  it('zeigt jeden Gebäudetyp, alle außer Deko in jeder Schau-Stufe', () => {
    expect(SHOWCASE_LEVELS).toEqual([1, 10, 50, 1000]);
    for (const def of BUILDING_LIST) {
      if (def.tree) continue;
      const levels = [...new Set(s.buildings.filter((b) => b.type === def.id && !b.construction).map((b) => b.level))].sort((a, b) => a - b);
      if (def.category === 'decoration') expect(levels.length, def.id).toBeGreaterThanOrEqual(1);
      else expect(levels, def.id).toEqual(SHOWCASE_LEVELS);
    }
  });

  it('hat eine Baustelle und einen Ausbau; jedes Feld trägt Pflanzen', () => {
    expect(s.buildings.some((b) => b.construction?.kind === 'build')).toBe(true);
    expect(s.buildings.some((b) => b.construction?.kind === 'upgrade')).toBe(true);
    const fields = s.buildings.filter((b) => b.type === 'field');
    expect(fields.length).toBeGreaterThan(0);
    for (const f of fields) expect(f.crop, `Feld ${f.id}`).not.toBeNull();
  });

  it('räumt Bäume und Felsen weg; jedes Gebäude steht gültig und überlappt keines', () => {
    expect(s.trees).toHaveLength(0);
    expect(s.rocks).toHaveLength(0);
    const map = generateWorld(s.seed);
    const occ = buildOccupancy(s);
    const tiles = new Set<number>();
    for (const b of s.buildings) {
      const [w, d] = footprint(BUILDINGS[b.type], b.rot);
      for (let j = b.j; j < b.j + d; j++)
        for (let i = b.i; i < b.i + w; i++) {
          expect(tiles.has(j * GRID + i), `${b.type} bei ${i},${j}`).toBe(false);
          tiles.add(j * GRID + i);
        }
      const alone = { ...s, buildings: [] };
      expect(canPlaceAt(alone, map, occ, b.type, b.i, b.j, b.rot, { skipUnlock: true, ignoreId: b.id }).ok, `${b.type} ${b.id}`).toBe(true);
    }
    expect(new Set(s.buildings.map((b) => b.id)).size).toBe(s.buildings.length);
    expect(s.nextId).toBeGreaterThan(Math.max(...s.buildings.map((b) => b.id)));
  });

  it('ist bei gleichem Seed jedes Mal gleich', () => {
    expect(JSON.stringify(buildShowcase(4711).buildings)).toBe(JSON.stringify(s.buildings));
  });
});
