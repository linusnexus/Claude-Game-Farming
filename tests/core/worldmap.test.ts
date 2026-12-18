import { describe, expect, it } from 'vitest';
import {
  BIOMES,
  CASTLE_TOP,
  CHUNK,
  HEART_RADIUS,
  WORLD_CLOUD_LEVEL,
  WORLD_HALF,
  WORLD_SEED,
  WORLD_SIZE,
  biomeAt,
  worldHeightAt,
} from '../../src/core/worldmap/WorldGen';
import { HOME_PLOT, PLOT_COUNT, PLOT_RINGS, nearestPlot, plotOrigin } from '../../src/core/worldmap/plots';
import { REGIONS, regionAt } from '../../src/core/worldmap/regions';
import { CASTLE_FLAT, MEADOW_DROP } from '../../src/core/castlePlace';
import { castlePlace, generateWorld, worldHeight } from '../../src/core/worldgen';

describe('Große Welt: Maße und Seed', () => {
  it('8192 × 8192 u in Blöcken zu 256 u, fester Welt-Seed', () => {
    expect(WORLD_SIZE).toBe(8192);
    expect(WORLD_HALF).toBe(4096);
    expect(CHUNK).toBe(256);
    expect(WORLD_SIZE % CHUNK).toBe(0);
    expect(Number.isInteger(WORLD_SEED)).toBe(true);
  });

  it('Höhen sind deterministisch, endlich und in vernünftigen Grenzen', () => {
    for (let x = -WORLD_HALF; x <= WORLD_HALF; x += 509)
      for (let z = -WORLD_HALF; z <= WORLD_HALF; z += 491) {
        const h = worldHeightAt(x, z);
        expect(Number.isFinite(h)).toBe(true);
        expect(worldHeightAt(x, z)).toBe(h);
        expect(h).toBeGreaterThan(-120);
        expect(h).toBeLessThan(900);
      }
  });

  it('ohne Sprünge: im Abstand 0,1 u nie mehr als 1,2 u Höhenunterschied (Klippen ja, Stufen nein)', () => {
    for (let z = -WORLD_HALF + 37; z < WORLD_HALF; z += 397)
      for (let x = -WORLD_HALF; x < WORLD_HALF; x += 1.7) {
        const d = Math.abs(worldHeightAt(x + 0.1, z) - worldHeightAt(x, z));
        expect(d, `x ${x.toFixed(1)} z ${z}`).toBeLessThan(1.2);
      }
  });

  it('schnell genug fürs Streaming: 40 000 Abfragen unter 1,5 s', () => {
    const t0 = performance.now();
    let s = 0;
    for (let k = 0; k < 40000; k++) s += worldHeightAt(((k * 97) % 8000) - 4000, ((k * 61) % 7900) - 3950);
    expect(Number.isFinite(s)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe('Schlossplateau in der Weltmitte', () => {
  it('flache Burgwiese auf einem gewaltigen Felsplateau', () => {
    const top = worldHeightAt(0, 0);
    expect(top).toBeCloseTo(CASTLE_TOP - MEADOW_DROP, 1);
    for (let r = 0; r <= CASTLE_FLAT; r += 10)
      for (let a = 0; a < 16; a++) {
        const h = worldHeightAt(Math.cos((a / 8) * Math.PI) * r, Math.sin((a / 8) * Math.PI) * r);
        expect(Math.abs(h - top)).toBeLessThan(0.05);
      }
    // ragt weit über das Umland hinaus
    for (let a = 0; a < 16; a++) {
      const h = worldHeightAt(Math.cos((a / 8) * Math.PI) * 650, Math.sin((a / 8) * Math.PI) * 650);
      expect(h, `Richtung ${a}`).toBeLessThan(top - 100);
    }
    expect(biomeAt(0, 0)).toBe('heart');
  });
});

describe('Grundstücke in Ringen um die Mitte', () => {
  it('mindestens 50 Grundstücke in Ringen, keins überlappt, das Heim-Grundstück liegt südlich der Mitte', () => {
    expect(PLOT_COUNT).toBe(PLOT_RINGS.reduce((s, r) => s + r.count, 0));
    expect(PLOT_COUNT).toBeGreaterThanOrEqual(50);
    const home = plotOrigin(HOME_PLOT);
    expect(Math.abs(home.x)).toBeLessThan(1);
    expect(home.z).toBeGreaterThan(800);
    const all = Array.from({ length: PLOT_COUNT }, (_, i) => plotOrigin(i));
    for (let a = 0; a < all.length; a++) {
      expect(Math.hypot(all[a].x, all[a].z)).toBeGreaterThan(900);
      expect(Math.hypot(all[a].x, all[a].z)).toBeLessThan(HEART_RADIUS - 200);
      for (let b = a + 1; b < all.length; b++) expect(Math.hypot(all[a].x - all[b].x, all[a].z - all[b].z)).toBeGreaterThan(480);
    }
    expect(nearestPlot(home.x + 20, home.z - 30)).toEqual({ index: HOME_PLOT, dx: 20, dz: -30 });
  });

  it('jedes Grundstück ist flach, trocken und bebaubar', () => {
    for (let i = 0; i < PLOT_COUNT; i++) {
      const o = plotOrigin(i);
      expect(biomeAt(o.x, o.z)).toBe('heart');
      for (let dx = -56; dx <= 56; dx += 8)
        for (let dz = -56; dz <= 56; dz += 8) {
          const h = worldHeightAt(o.x + dx, o.z + dz);
          expect(h, `Grundstück ${i} (${dx}, ${dz})`).toBeGreaterThan(0.5);
          expect(h).toBeLessThan(3.2);
          expect(Math.abs(worldHeightAt(o.x + dx + 2, o.z + dz) - h)).toBeLessThan(0.6);
          expect(Math.abs(worldHeightAt(o.x + dx, o.z + dz + 2) - h)).toBeLessThan(0.6);
        }
    }
  });
});

describe('Landschaften und Regionen', () => {
  it('12 Landschaften außen, Schnee und Gletscher im Norden', () => {
    expect(BIOMES).toHaveLength(12);
    const seen = new Set<string>();
    for (let a = 0; a < 720; a++) seen.add(biomeAt(Math.cos((a / 360) * Math.PI) * 3300, Math.sin((a / 360) * Math.PI) * 3300));
    for (const b of BIOMES) expect(seen.has(b), b).toBe(true);
    expect(['snow', 'glacier']).toContain(biomeAt(0, -3400));
  });

  it('144 Regionen, je 12 pro Landschaft, eindeutige Namen und Reihenfolge', () => {
    expect(REGIONS).toHaveLength(144);
    for (const b of BIOMES) expect(REGIONS.filter((r) => r.biome === b), b).toHaveLength(12);
    expect(new Set(REGIONS.map((r) => r.id)).size).toBe(144);
    expect(new Set(REGIONS.map((r) => r.name)).size).toBe(144);
    expect(REGIONS.map((r) => r.order)).toEqual(REGIONS.map((_, k) => k));
    for (const r of REGIONS) {
      expect(r.name.length).toBeGreaterThan(3);
      expect(regionAt(r.center.x, r.center.z)?.id, r.id).toBe(r.id);
      expect(biomeAt(r.center.x, r.center.z)).toBe(r.biome);
      expect(r.unlock.rank).toBe(r.order);
      expect(r.unlock.level).toBeGreaterThanOrEqual(1);
    }
    // in der Mitte und hinter dem Weltrand liegt keine Region
    expect(regionAt(0, 0)).toBeNull();
    expect(regionAt(plotOrigin(HOME_PLOT).x, plotOrigin(HOME_PLOT).z)).toBeNull();
    expect(regionAt(WORLD_HALF + 300, 0)).toBeNull();
  });

  it('jede Region ist über die Freischalt-Reihenfolge erreichbar', () => {
    const step = 32;
    const n = WORLD_SIZE / step;
    const grid: (number | -1 | -2)[] = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = -WORLD_HALF + (i + 0.5) * step;
        const z = -WORLD_HALF + (j + 0.5) * step;
        const r = regionAt(x, z);
        // -1: Herzland (Schlossstadt und Grundstücke), -2: hinter dem Rand
        grid.push(r ? r.order : Math.hypot(x, z) < HEART_RADIUS + 600 ? -1 : -2);
      }
    const touchesHeart = new Set<number>();
    const adj = new Map<number, Set<number>>();
    const link = (a: number, b: number) => {
      if (a === b || a === -2 || b === -2) return;
      if (a === -1) touchesHeart.add(b);
      else if (b === -1) touchesHeart.add(a);
      else {
        if (!adj.has(a)) adj.set(a, new Set());
        if (!adj.has(b)) adj.set(b, new Set());
        adj.get(a)!.add(b);
        adj.get(b)!.add(a);
      }
    };
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = grid[j * n + i];
        if (i + 1 < n) link(a, grid[j * n + i + 1]);
        if (j + 1 < n) link(a, grid[(j + 1) * n + i]);
      }
    for (const r of REGIONS) {
      const earlier = [...(adj.get(r.order) ?? [])].some((o) => o < r.order);
      expect(touchesHeart.has(r.order) || earlier, `${r.id} ${r.name}`).toBe(true);
    }
  });
});

describe('Dorf auf dem Heim-Grundstück', () => {
  const seed = 4711;
  const home = plotOrigin(HOME_PLOT);

  it('fern vom Dorf folgt das Gelände der großen Welt', () => {
    for (const [x, z] of [
      [900, 0],
      [-700, -400],
      [0, -900],
      [1500, 1200],
      [-2500, 300],
    ])
      expect(worldHeight(x, z, seed)).toBeCloseTo(worldHeightAt(home.x + x, home.z + z), 5);
  });

  it('das Tal selbst bleibt, wie es war: Raster-Höhen liegen im Talgrund', () => {
    const map = generateWorld(seed);
    let lo = Infinity;
    let hi = -Infinity;
    for (const h of map.heights) {
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    expect(lo).toBeGreaterThan(-6);
    expect(hi).toBeLessThan(26);
  });

  it('das Schloss steht in der Weltmitte, das Tor zum Dorf', () => {
    const p = castlePlace(seed);
    expect(p.x).toBeCloseTo(-home.x, 5);
    expect(p.z).toBeCloseTo(-home.z, 5);
    expect(p.y).toBeCloseTo(CASTLE_TOP, 5);
    // Tor (+z des Schlosses) zeigt zum Dorf
    const tx = -p.x;
    const tz = -p.z;
    const l = Math.hypot(tx, tz);
    expect((Math.sin(p.rot) * tx + Math.cos(p.rot) * tz) / l).toBeGreaterThan(0.99);
    expect(worldHeight(p.x, p.z, seed)).toBeCloseTo(CASTLE_TOP - MEADOW_DROP, 1);
  });

  it('hinter dem Weltrand: tiefer Abgrund unter dem Wolkenmeer', () => {
    expect(worldHeightAt(WORLD_HALF + 80, 300)).toBeLessThan(WORLD_CLOUD_LEVEL);
    expect(worldHeightAt(-WORLD_HALF - 80, -900)).toBeLessThan(WORLD_CLOUD_LEVEL);
    expect(worldHeightAt(1200, WORLD_HALF + 80)).toBeLessThan(WORLD_CLOUD_LEVEL);
  });
});
