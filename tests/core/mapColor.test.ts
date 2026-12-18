import { describe, expect, it } from 'vitest';
import { WORLD_HALF, WORLD_SHORE, biomeAt, edgeMetric } from '../../src/core/worldmap/WorldGen';
import { MAP_TILE, MapTileBaker, mapColorAt, tileKey } from '../../src/core/worldmap/mapColor';

const rgb = (x: number, z: number) => {
  const c: [number, number, number] = [0, 0, 0];
  mapColorAt(x, z, 8, c);
  return c;
};

/** x auf der Achse z, an der edgeMetric den Wert target hat */
function atEdge(target: number, z: number): number {
  let lo = WORLD_HALF - 3000;
  let hi = WORLD_HALF + 100;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (edgeMetric(mid, z) < target) lo = mid;
    else hi = mid;
  }
  return lo;
}

describe('Kartenfarben', () => {
  it('tiefes Meer blau, Lagune türkis, Strand sandfarben, Dschungel sattgrün', () => {
    const deep = rgb(WORLD_HALF + 50, 0);
    expect(deep[2]).toBeGreaterThan(deep[0] + 60);
    expect(deep[2]).toBeGreaterThan(deep[1]);
    const lagoon = rgb(atEdge(WORLD_SHORE + 40, 0), 0);
    expect(lagoon[1]).toBeGreaterThan(150);
    expect(lagoon[2]).toBeGreaterThan(150);
    expect(lagoon[0]).toBeLessThan(110);
    const sand = rgb(atEdge(WORLD_SHORE - 50, 0), 0);
    expect(sand[0]).toBeGreaterThan(190);
    expect(sand[0]).toBeGreaterThan(sand[2] + 40);
    const jx = atEdge(WORLD_SHORE - 700, 0);
    expect(biomeAt(jx, 0)).toBe('jungle');
    const jungle = rgb(jx, 0);
    expect(jungle[1]).toBeGreaterThan(jungle[0] + 30);
    expect(jungle[1]).toBeGreaterThan(jungle[2] + 20);
  });

  it('jede Farbe liegt im Bereich 0–255 und ist fest', () => {
    for (let k = 0; k < 200; k++) {
      const x = (k * 7919) % 20000 - 10000;
      const z = (k * 104729) % 20000 - 10000;
      const a = rgb(x, z);
      expect(rgb(x, z)).toEqual(a);
      for (const v of a) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(255);
      }
    }
  });
});

describe('MapTileBaker', () => {
  it('backt Kacheln im Zeitbudget über mehrere Aufrufe, fertig ist fertig', () => {
    let t = 0;
    const baker = new MapTileBaker(() => t, 16);
    const tile = baker.request(64, 0, 0);
    expect(tile.done).toBe(false);
    expect(tile.pixels.length).toBe(MAP_TILE * MAP_TILE * 4);
    let calls = 0;
    // jede Zeile „kostet“ 1 ms: mit 8 ms Budget braucht eine Kachel mehrere Aufrufe
    baker.onRow = () => {
      t += 1;
    };
    while (!tile.done && calls < 100) {
      baker.bake(8);
      calls++;
    }
    expect(tile.done).toBe(true);
    expect(calls).toBeGreaterThan(3);
    expect(baker.request(64, 0, 0)).toBe(tile);
    // jedes Pixel deckend
    for (let k = 3; k < tile.pixels.length; k += 4) expect(tile.pixels[k]).toBe(255);
  });

  it('die zuletzt angefragte Kachel kommt zuerst dran, alte Kacheln fallen bei voller Ablage heraus', () => {
    let t = 0;
    const baker = new MapTileBaker(() => t, 3);
    baker.onRow = () => {
      t += 1;
    };
    const a = baker.request(4096, 0, 0);
    const b = baker.request(4096, 1, 0);
    baker.bake(1);
    expect(b.row).toBeGreaterThan(0);
    expect(a.row).toBe(0);
    baker.request(4096, 2, 0);
    baker.request(4096, 3, 0);
    expect(baker.size).toBe(3);
    expect(baker.peek(tileKey(4096, 0, 0))).toBeUndefined();
  });
});
