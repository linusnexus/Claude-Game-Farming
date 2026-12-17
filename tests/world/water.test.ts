import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { generateWorld, lakeQ, PLATEAU_LEVEL, riverInfo, WATER_LEVEL, worldHeight } from '../../src/core/worldgen';
import { Environment } from '../../src/world/env/Environment';
import { buildWaterGeometry, placeShoreDetails, Water, waterLevelAt } from '../../src/world/water/Water';
import { buildFallGeometry, Waterfall } from '../../src/world/water/Waterfall';

const map = generateWorld(4711);
const seed = map.seed;

/** Punkte des Flusses im Tal (Wasserspiegel 0) und auf dem Plateau */
const valleyRiver = map.river.filter((p) => p.z > -50 && p.z < 20);
const plateauRiver = map.river.filter((p) => p.z < -90);

function verticesNear(geo: ReturnType<typeof buildWaterGeometry>, x: number, z: number, r: number): number[] {
  const pos = geo.getAttribute('position');
  const out: number[] = [];
  for (let k = 0; k < pos.count; k++) {
    if (Math.hypot(pos.getX(k) - x, pos.getZ(k) - z) < r) out.push(k);
  }
  return out;
}

describe('Wasserspiegel', () => {
  it('See und Fluss im Tal liegen auf 0, der Plateau-Fluss oben auf der Klippe', () => {
    expect(waterLevelAt(map, map.lake.x, map.lake.z)).toBe(WATER_LEVEL);
    const v = valleyRiver[Math.floor(valleyRiver.length / 2)];
    expect(waterLevelAt(map, v.x, v.z)).toBeCloseTo(WATER_LEVEL, 3);
    const p = plateauRiver[Math.floor(plateauRiver.length / 2)];
    expect(waterLevelAt(map, p.x, p.z)).toBeCloseTo(PLATEAU_LEVEL, 3);
  });

  it('trockenes Land und die beiden Wasserfälle haben keinen Wasserspiegel', () => {
    const [sx, sz] = [-25, -5];
    expect(waterLevelAt(map, sx, sz)).toBeNull();
    // Nordklippe: dort fällt der Wasserfall
    expect(waterLevelAt(map, map.waterfall.x, (map.waterfall.topZ + map.waterfall.bottomZ) / 2)).toBeNull();
    // hinter der Südkante: Überlauf ins Wolkenmeer
    expect(waterLevelAt(map, map.southFall.x, map.southFall.z + 3)).toBeNull();
  });
});

describe('Wasserfläche', () => {
  const geo = buildWaterGeometry(map);
  const pos = geo.getAttribute('position');
  const depth = geo.getAttribute('aDepth');
  const flow = geo.getAttribute('aFlow');

  it('bedeckt den See und den Fluss auf der richtigen Höhe', () => {
    const lake = verticesNear(geo, map.lake.x, map.lake.z, 1.5);
    expect(lake.length).toBeGreaterThan(0);
    for (const k of lake) expect(pos.getY(k)).toBeCloseTo(WATER_LEVEL, 3);
    const v = valleyRiver[Math.floor(valleyRiver.length / 2)];
    const river = verticesNear(geo, v.x, v.z, 1.5);
    expect(river.length).toBeGreaterThan(0);
    for (const k of river) expect(pos.getY(k)).toBeCloseTo(WATER_LEVEL, 3);
    const p = plateauRiver[Math.floor(plateauRiver.length / 2)];
    const high = verticesNear(geo, p.x, p.z, 1.5);
    expect(high.length).toBeGreaterThan(0);
    for (const k of high) expect(pos.getY(k)).toBeCloseTo(PLATEAU_LEVEL, 3);
  });

  it('liegt nicht auf trockenem Land und schwebt nirgends über dem Boden', () => {
    expect(verticesNear(geo, -25, -5, 4).length).toBe(0);
    // höchstens so tief wie die tiefste Stelle des Sees – also kein Wasserschleier über Klippen oder Schluchten
    for (let k = 0; k < pos.count; k++) {
      expect(depth.getX(k)).toBeLessThan(4);
    }
  });

  it('ist in der Seemitte tiefer als am Ufer', () => {
    const mid = verticesNear(geo, map.lake.x, map.lake.z, 1.5)[0];
    let shore = -1;
    for (let k = 0; k < pos.count; k++) {
      const q = lakeQ(pos.getX(k), pos.getZ(k), seed);
      if (q > 0.92 && q < 0.98) {
        shore = k;
        break;
      }
    }
    expect(shore).toBeGreaterThanOrEqual(0);
    expect(depth.getX(mid)).toBeGreaterThan(depth.getX(shore) + 1);
  });

  it('die Strömung zeigt flussabwärts', () => {
    const a = valleyRiver[10];
    const b = valleyRiver[14];
    const dir = new Vector3(b.x - a.x, 0, b.z - a.z).normalize();
    const near = verticesNear(geo, a.x, a.z, 1.2);
    expect(near.length).toBeGreaterThan(0);
    for (const k of near) {
      const f = new Vector3(flow.getX(k), 0, flow.getY(k));
      expect(f.length()).toBeGreaterThan(0.2);
      expect(f.normalize().dot(dir)).toBeGreaterThan(0.6);
    }
  });
});

describe('Ufer: Seerosen, Schilf und Steine', () => {
  const d = placeShoreDetails(map, 1);

  it('Seerosen schwimmen im See auf ruhigem, nicht zu tiefem Wasser', () => {
    expect(d.lilies.length).toBeGreaterThan(10);
    for (const l of d.lilies) {
      expect(lakeQ(l.x, l.z, seed)).toBeLessThan(1);
      const depth = WATER_LEVEL - worldHeight(l.x, l.z, seed);
      expect(depth).toBeGreaterThan(0.2);
      expect(depth).toBeLessThan(2.6);
    }
  });

  it('Schilf wächst an der Uferlinie', () => {
    expect(d.reeds.length).toBeGreaterThan(20);
    for (const r of d.reeds) {
      const level = waterLevelAt(map, r.x, r.z);
      expect(level).not.toBeNull();
      const diff = worldHeight(r.x, r.z, seed) - (level as number);
      expect(diff).toBeGreaterThan(-0.6);
      expect(diff).toBeLessThan(0.5);
    }
  });

  it('Steine liegen im Flussbett unter Wasser oder am Ufer', () => {
    expect(d.stones.length).toBeGreaterThan(10);
    for (const s of d.stones) {
      const r = riverInfo(s.x, s.z, seed);
      expect(r.d).toBeLessThan(r.w + 1.2);
      expect(s.y).toBeCloseTo(worldHeight(s.x, s.z, seed), 3);
    }
  });

  it('ist bei gleicher Welt immer gleich und dünnt bei weniger Details aus', () => {
    const again = placeShoreDetails(map, 1);
    expect(again.lilies).toEqual(d.lilies);
    const few = placeShoreDetails(map, 0.4);
    expect(few.reeds.length).toBeLessThan(d.reeds.length);
  });
});

describe('Wasserfälle', () => {
  const wf = map.waterfall;
  const from = new Vector3(wf.x, wf.top, wf.topZ);
  const to = new Vector3(wf.x, wf.bottom, wf.bottomZ);

  it('der Schleier reicht von der Kante bis ins Becken', () => {
    const geo = buildFallGeometry(from, to, wf.width, seed);
    const pos = geo.getAttribute('position');
    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < pos.count; k++) {
      minY = Math.min(minY, pos.getY(k));
      maxY = Math.max(maxY, pos.getY(k));
    }
    expect(maxY).toBeGreaterThan(wf.top - 0.5);
    expect(minY).toBeLessThan(wf.bottom + 0.5);
  });

  it('der Schleier steckt nirgends im Fels', () => {
    const geo = buildFallGeometry(from, to, wf.width, seed);
    const pos = geo.getAttribute('position');
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k);
      expect(worldHeight(pos.getX(k), pos.getZ(k), seed)).toBeLessThan(y + 0.3);
    }
  });

  it('Wasser und Wasserfälle lassen sich bauen und wieder freigeben', () => {
    const env = new Environment();
    const water = new Water(env, map, 1);
    expect(water.group.children.length).toBeGreaterThan(1);
    const fall = new Waterfall(env, from, to, { width: wf.width, seed });
    expect(fall.group.children.length).toBeGreaterThan(0);
    water.dispose();
    fall.dispose();
  });
});
