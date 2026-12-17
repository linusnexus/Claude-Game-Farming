import { describe, expect, it } from 'vitest';
import { GRID, TileKind, generateWorld, initialRocks, initialTrees, tileCenter, worldHeight, worldToTile } from '../../src/core/worldgen';
import { regionAt } from '../../src/data';

describe('world generation', () => {
  const map = generateWorld(42);

  it('is deterministic for the same seed', () => {
    const again = generateWorld(42);
    expect(Array.from(again.tiles)).toEqual(Array.from(map.tiles));
    expect(worldHeight(10, -5, 42)).toBe(worldHeight(10, -5, 42));
  });

  it('maps tiles to world coordinates and back', () => {
    expect(tileCenter(0, 0)).toEqual([-63, -63]);
    expect(tileCenter(32, 32)).toEqual([1, 1]);
    expect(worldToTile(1, 1)).toEqual([32, 32]);
    expect(worldToTile(-63.5, 63.9)).toEqual([0, 63]);
  });

  it('has a river with enough water tiles', () => {
    let water = 0;
    for (let k = 0; k < GRID * GRID; k++) if (map.tiles[k] === TileKind.Water) water++;
    expect(water).toBeGreaterThanOrEqual(60);
  });

  it('places the bridge across water', () => {
    const { i, j, len } = map.bridge;
    let wet = 0;
    for (let d = 0; d < len; d++) if (map.tiles[j * GRID + i + d] === TileKind.Water) wet++;
    expect(wet).toBeGreaterThan(0);
    expect(map.tiles[j * GRID + i]).not.toBe(TileKind.Water);
    expect(map.tiles[j * GRID + i + len - 1]).not.toBe(TileKind.Water);
  });

  it('leaves at least 150 free grass tiles in the start region', () => {
    const blocked = new Set<number>();
    for (const t of initialTrees(map)) blocked.add(t.j * GRID + t.i);
    for (const r of initialRocks(map)) blocked.add(r.j * GRID + r.i);
    let free = 0;
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        if (regionAt(i, j)?.id !== 'talgrund') continue;
        const k = j * GRID + i;
        if (map.tiles[k] === TileKind.Grass && !blocked.has(k)) free++;
      }
    expect(free).toBeGreaterThanOrEqual(150);
  });

  it('keeps the start clearing free of trees', () => {
    for (const t of initialTrees(map)) {
      const d = Math.hypot(t.i - 19, t.j - 29);
      expect(d).toBeGreaterThan(7);
    }
  });

  it('rises into mountains far from the valley', () => {
    expect(worldHeight(0, 0, 42)).toBeLessThan(6);
    expect(worldHeight(0, -400, 42)).toBeGreaterThan(60);
    expect(worldHeight(400, 300, 42)).toBeGreaterThan(60);
  });
});
