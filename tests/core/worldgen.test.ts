import { describe, expect, it } from 'vitest';
import {
  CLOUD_LEVEL,
  GRID,
  NEIGHBOR_SITES,
  SEA_LEVEL,
  TileKind,
  generateWorld,
  initialRocks,
  initialTrees,
  tileCenter,
  worldHeight,
  worldToTile,
} from '../../src/core/worldgen';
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

describe('Umgebung nach der Referenzskizze', () => {
  const map = generateWorld(42);

  it('fällt hinter der Südkante tief unter das Wolkenmeer', () => {
    expect(worldHeight(0, 140, 42)).toBeLessThan(CLOUD_LEVEL);
    expect(worldHeight(-60, 120, 42)).toBeLessThan(CLOUD_LEVEL);
    expect(SEA_LEVEL).toBeLessThan(CLOUD_LEVEL);
    expect(worldHeight(400, 300, 42)).toBeGreaterThan(60);
  });

  it('hat 8 flache, getrennte Nachbar-Terrassen außerhalb des Tals', () => {
    expect(NEIGHBOR_SITES).toHaveLength(8);
    for (const s of NEIGHBOR_SITES) {
      const dist = Math.hypot(s.x, s.z);
      expect(dist).toBeGreaterThanOrEqual(90);
      expect(dist).toBeLessThanOrEqual(200);
      expect(Math.max(Math.abs(s.x), Math.abs(s.z)) - s.radius).toBeGreaterThan(64);
      let lo = Infinity;
      let hi = -Infinity;
      for (let a = 0; a < 16; a++)
        for (const rr of [0, 0.35, 0.7]) {
          const ang = (a / 16) * Math.PI * 2;
          const h = worldHeight(s.x + Math.cos(ang) * rr * s.radius, s.z + Math.sin(ang) * rr * s.radius, 42);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
      expect(hi - lo).toBeLessThan(1.5);
      expect(lo).toBeGreaterThan(4);
      expect(Math.abs(worldHeight(s.x, s.z, 42) - s.height)).toBeLessThan(0.5);
    }
    for (let a = 0; a < NEIGHBOR_SITES.length; a++)
      for (let b = a + 1; b < NEIGHBOR_SITES.length; b++) {
        const A = NEIGHBOR_SITES[a];
        const B = NEIGHBOR_SITES[b];
        expect(Math.hypot(A.x - B.x, A.z - B.z)).toBeGreaterThan(A.radius + B.radius);
      }
  });

  it('lässt den Bergsee als Wasserfall über die Südkante fallen', () => {
    const f = map.southFall;
    expect(f.top - f.bottom).toBeGreaterThan(20);
    const [i, j] = worldToTile(f.x, 63);
    expect(j).toBe(63);
    expect(map.tiles[63 * GRID + i]).toBe(TileKind.Water);
    expect(worldHeight(f.x, f.z + 14, 42)).toBeLessThan(CLOUD_LEVEL);
  });
});
