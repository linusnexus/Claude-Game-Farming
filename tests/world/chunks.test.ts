import { describe, expect, it } from 'vitest';
import { CHUNK, CHUNKS_PER_SIDE, WORLD_HALF, WORLD_SHORE, edgeMetric, worldHeightAt } from '../../src/core/worldmap/WorldGen';
import { REGIONS } from '../../src/core/worldmap/regions';
import { VILLAGE_OUTER, castlePlace, homeOrigin, valleyEdgeDistance, worldHeight } from '../../src/core/worldgen';
import { castleCovers } from '../../src/world/scenery/Castle';
import { ChunkManager, chunkCenter, type StreamChunk } from '../../src/world/streaming/ChunkManager';
import { TerrainChunk, chunkStep } from '../../src/world/streaming/TerrainChunk';
import { placeChunkTrees } from '../../src/world/streaming/VegetationChunk';
import { buildWaterChunkGeometry } from '../../src/world/streaming/WaterChunk';

const SEED = 4711;
const origin = homeOrigin();
const localHeight = (x: number, z: number) => worldHeight(x, z, SEED);

class Clock {
  t = 0;
  now = () => this.t;
}

class FakeChunk implements StreamChunk {
  ready = false;
  disposed = 0;
  private work: number;
  constructor(
    readonly cx: number,
    readonly cz: number,
    readonly lod: number,
    private readonly clock: Clock,
    cost: number,
  ) {
    this.work = cost;
  }
  build(deadline: number): boolean {
    while (this.work > 0 && this.clock.t < deadline) {
      this.clock.t += 1;
      this.work--;
    }
    this.ready = this.work === 0;
    return this.ready;
  }
  dispose(): void {
    this.disposed++;
  }
}

function setup(radius = 3, budgetMs = 12, cost = 5) {
  const clock = new Clock();
  const made: FakeChunk[] = [];
  const shown: FakeChunk[] = [];
  const m = new ChunkManager<FakeChunk>({
    radius,
    budgetMs,
    now: clock.now,
    lodFor: (d) => (d < 1.2 ? 0 : d < 2.2 ? 1 : 2),
    create: (cx, cz, lod) => {
      const c = new FakeChunk(cx, cz, lod, clock, cost);
      made.push(c);
      return c;
    },
    onShow: (c) => shown.push(c),
  });
  return { m, made, shown, clock };
}

function inRadius(x: number, z: number, radius: number): number {
  let n = 0;
  for (let cz = 0; cz < CHUNKS_PER_SIDE; cz++)
    for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
      const c = chunkCenter(cx, cz);
      if (Math.hypot(c.x - x, c.z - z) / CHUNK <= radius) n++;
    }
  return n;
}

describe('ChunkManager', () => {
  it('lädt mit Ladeschranke je Bild, die nächsten Blöcke zuerst, bis alles im Radius steht', () => {
    const { m, shown } = setup();
    const pos = { x: 300, z: -500 };
    m.update(pos);
    expect(m.loaded).toBeLessThanOrEqual(3);
    expect(m.loaded).toBeGreaterThan(0);
    // der Block unter den Füßen kommt zuerst
    expect(shown[0].cx).toBe(Math.floor((pos.x + WORLD_HALF) / CHUNK));
    expect(shown[0].cz).toBe(Math.floor((pos.z + WORLD_HALF) / CHUNK));
    for (let k = 0; k < 200; k++) m.update(pos);
    expect(m.loaded).toBe(inRadius(pos.x, pos.z, 3));
  });

  it('wechselt die Detailstufe ohne Lücke: der alte Block bleibt, bis der neue fertig ist', () => {
    const { m } = setup(3, 1000);
    m.update({ x: 0, z: 0 });
    const before = m.visible().map((c) => `${c.cx},${c.cz}`);
    // ohne Zeit: nichts Neues, aber auch nichts verschwindet, was noch im Radius liegt
    m.setBudget(0);
    m.update({ x: CHUNK, z: 0 });
    const after = new Set(m.visible().map((c) => `${c.cx},${c.cz}`));
    for (const k of before) {
      const [cx, cz] = k.split(',').map(Number);
      const c = chunkCenter(cx, cz);
      if (Math.hypot(c.x - CHUNK, c.z) / CHUNK <= 3) expect(after.has(k), k).toBe(true);
    }
    m.setBudget(1000);
    for (let k = 0; k < 20; k++) m.update({ x: CHUNK, z: 0 });
    for (const c of m.visible()) {
      const cc = chunkCenter(c.cx, c.cz);
      const d = Math.hypot(cc.x - CHUNK, cc.z) / CHUNK;
      expect(c.lod).toBe(d < 1.2 ? 0 : d < 2.2 ? 1 : 2);
    }
  });

  it('gibt Blöcke außerhalb des Radius frei: der Speicher bleibt bei langen Läufen begrenzt', () => {
    const { m, made } = setup(3, 1000);
    const limit = Math.ceil(Math.PI * (3 + 1.5) ** 2);
    let maxAlive = 0;
    // 40 km kreuz und quer durch die Welt
    for (let s = 0; s <= 800; s++) {
      const t = s / 800;
      const x = Math.sin(t * 7.1) * 3900;
      const z = Math.cos(t * 5.3) * 3900;
      m.update({ x, z });
      const alive = made.filter((c) => c.disposed === 0).length;
      maxAlive = Math.max(maxAlive, alive);
      expect(alive).toBeLessThanOrEqual(limit);
      expect(m.alive).toBe(alive);
    }
    expect(made.length).toBeGreaterThan(300);
    expect(maxAlive).toBeGreaterThan(20);
    for (const c of made) expect(c.disposed).toBeLessThanOrEqual(1);
    m.dispose();
    for (const c of made) expect(c.disposed).toBe(1);
  });

  it('bleibt in den Weltgrenzen', () => {
    const { m, made } = setup(4, 1000);
    m.update({ x: WORLD_HALF - 10, z: -WORLD_HALF + 10 });
    for (const c of made) {
      expect(c.cx).toBeGreaterThanOrEqual(0);
      expect(c.cx).toBeLessThan(CHUNKS_PER_SIDE);
      expect(c.cz).toBeGreaterThanOrEqual(0);
      expect(c.cz).toBeLessThan(CHUNKS_PER_SIDE);
    }
  });
});

function build(cx: number, cz: number, lod: number): TerrainChunk {
  const c = new TerrainChunk(cx, cz, lod, { origin, height: localHeight, material: null });
  expect(c.build(Infinity, () => 0)).toBe(true);
  return c;
}

/** Randpunkte eines Blocks auf seiner Ostkante (lokales x = rechte Kante), nach z sortiert */
function eastEdge(c: TerrainChunk): [number, number, number][] {
  const pos = c.geometry!.getAttribute('position');
  const xr = chunkCenter(c.cx, c.cz).x + CHUNK / 2 - origin.x;
  const out: [number, number, number][] = [];
  for (let k = 0; k < c.gridCount; k++) if (Math.abs(pos.getX(k) - xr) < 1e-6) out.push([pos.getX(k), pos.getY(k), pos.getZ(k)]);
  return out.sort((a, b) => a[2] - b[2]);
}

function westEdge(c: TerrainChunk): [number, number, number][] {
  const pos = c.geometry!.getAttribute('position');
  const xl = chunkCenter(c.cx, c.cz).x - CHUNK / 2 - origin.x;
  const out: [number, number, number][] = [];
  for (let k = 0; k < c.gridCount; k++) if (Math.abs(pos.getX(k) - xl) < 1e-6) out.push([pos.getX(k), pos.getY(k), pos.getZ(k)]);
  return out.sort((a, b) => a[2] - b[2]);
}

describe('TerrainChunk', () => {
  it('Nahtstellen zwischen Blöcken gleicher Stufe sind identisch', () => {
    const a = build(17, 9, 2);
    const b = build(18, 9, 2);
    const ea = eastEdge(a);
    const wb = westEdge(b);
    expect(ea.length).toBe(CHUNK / chunkStep(2) + 1);
    expect(wb).toEqual(ea);
  });

  it('zwischen Detailstufen verdeckt die Schürze jede Lücke', () => {
    const fine = build(20, 12, 0);
    const coarse = build(21, 12, 3);
    const ef = eastEdge(fine);
    const wc = westEdge(coarse);
    const step = chunkStep(3);
    for (const [, y, z] of ef) {
      const k = Math.min(wc.length - 2, Math.floor((z - wc[0][2]) / step));
      const t = (z - wc[k][2]) / step;
      const yc = wc[k][1] * (1 - t) + wc[k + 1][1] * t;
      expect(Math.abs(y - yc)).toBeLessThan(coarse.skirt);
    }
  });

  it('baut in Scheiben: mit kleinem Zeitbudget braucht ein feiner Block mehrere Bilder', () => {
    let t = 0;
    const c = new TerrainChunk(16, 20, 0, {
      origin,
      height: (x, z) => {
        t += 0.001;
        return localHeight(x, z);
      },
      material: null,
    });
    let frames = 0;
    while (!c.build(t + 2, () => t)) frames++;
    expect(frames).toBeGreaterThan(3);
    expect(c.ready).toBe(true);
    expect(c.mesh).toBeDefined();
  });

  it('unter dem fein aufgelösten Dorfgelände bleibt der Block offen', () => {
    // Block, in dem die Dorfmitte liegt
    const cx = Math.floor((origin.x + WORLD_HALF) / CHUNK);
    const cz = Math.floor((origin.z + WORLD_HALF) / CHUNK);
    const c = build(cx, cz, 1);
    const pos = c.geometry!.getAttribute('position');
    const idx = c.geometry!.getIndex()!;
    for (let k = 0; k < idx.count; k += 3) {
      let inside = 0;
      for (let v = 0; v < 3; v++) {
        const i = idx.getX(k + v);
        if (Math.abs(pos.getX(i)) < 64 && Math.abs(pos.getZ(i)) < 64) inside++;
      }
      expect(inside).toBeLessThan(3);
    }
  });
});

describe('VegetationChunk', () => {
  const site = castlePlace(SEED);
  const ctx = {
    origin,
    seed: SEED,
    height: localHeight,
    density: 1,
    skip: (x: number, z: number) => castleCovers(site, x, z) || (Math.abs(x) < 80 && Math.abs(z) < 80),
  };
  const chunkAt = (gx: number, gz: number) => [Math.floor((gx + WORLD_HALF) / CHUNK), Math.floor((gz + WORLD_HALF) / CHUNK)] as const;

  it('Bäume je Block fest, nur auf trockenem, nicht zu steilem Land, nicht im Dorf und nicht auf der Burgwiese', () => {
    for (const [gx, gz] of [
      [origin.x, origin.z],
      [0, 0],
      [-1800, 900],
      [2600, -1900],
    ]) {
      const [cx, cz] = chunkAt(gx, gz);
      const trees = placeChunkTrees(cx, cz, ctx);
      expect(placeChunkTrees(cx, cz, ctx)).toEqual(trees);
      const c = chunkCenter(cx, cz);
      for (const t of trees) {
        const wx = t.x + origin.x;
        const wz = t.z + origin.z;
        expect(Math.abs(wx - c.x)).toBeLessThanOrEqual(CHUNK / 2);
        expect(Math.abs(wz - c.z)).toBeLessThanOrEqual(CHUNK / 2);
        expect(t.y).toBeGreaterThan(0.4);
        expect(Math.abs(t.y - localHeight(t.x, t.z))).toBeLessThan(0.3);
        expect(ctx.skip(t.x, t.z)).toBe(false);
      }
    }
  });

  it('am Weltrand: Palmen auf dem Strand, dahinter dichter Dschungel', () => {
    let palms = 0;
    let beachOther = 0;
    let jungle = 0;
    let jungleOther = 0;
    for (const gz of [-2600, 0, 3100]) {
      for (const gx of [WORLD_SHORE - 60, WORLD_SHORE - 600]) {
        const [cx, cz] = chunkAt(gx, gz);
        for (const t of placeChunkTrees(cx, cz, ctx)) {
          const e = WORLD_SHORE - edgeMetric(t.x + origin.x, t.z + origin.z);
          if (e < 0) throw new Error('Baum im Meer');
          if (e < 110) {
            if (t.species === 'palm') palms++;
            else beachOther++;
          } else if (e > 300 && e < 1100) {
            if (t.species === 'jungle' || t.species === 'palm') jungle++;
            else jungleOther++;
          }
        }
      }
    }
    expect(palms).toBeGreaterThan(8);
    expect(beachOther).toBe(0);
    expect(jungle).toBeGreaterThan(400);
    expect(jungleOther).toBe(0);
  });

  it('der Mischwald ist dichter als die Blumenwiese', () => {
    let forest = 0;
    let meadow = 0;
    for (const r of REGIONS) {
      if (r.biome !== 'forest' && r.biome !== 'meadow') continue;
      const [cx, cz] = chunkAt(r.center.x, r.center.z);
      const n = placeChunkTrees(cx, cz, ctx).length;
      if (r.biome === 'forest') forest += n;
      else meadow += n;
    }
    expect(forest).toBeGreaterThan(meadow * 1.5);
    expect(meadow).toBeGreaterThan(0);
  });
});

describe('WaterChunk', () => {
  it('am Strand trägt die Wasserfläche die Tiefe mit Vorzeichen: an Land negativ, so schneidet der Shader eine glatte Uferlinie', () => {
    let below = 0;
    let above = 0;
    for (const gz of [-1500, 200, 2700]) {
      const cx = Math.floor((WORLD_SHORE + WORLD_HALF) / CHUNK);
      const cz = Math.floor((gz + WORLD_HALF) / CHUNK);
      const g = buildWaterChunkGeometry(cx, cz, origin);
      expect(g).not.toBeNull();
      const dep = g!.getAttribute('aDepth');
      const pos = g!.getAttribute('position');
      for (let k = 0; k < dep.count; k++) {
        const d = dep.getX(k);
        expect(d).toBeCloseTo(-worldHeightAt(pos.getX(k) + origin.x, pos.getZ(k) + origin.z), 3);
        if (d < 0) above++;
        else below++;
      }
    }
    expect(above).toBeGreaterThan(0);
    expect(below).toBeGreaterThan(0);
  });

  it('Seen der Welt bekommen Wasser auf Höhe 0, die Wolkenschlucht am Dorf nicht', () => {
    // der Schlosssee östlich des Plateaus
    const cx = Math.floor((560 + WORLD_HALF) / CHUNK);
    const cz = Math.floor((-90 + WORLD_HALF) / CHUNK);
    const g = buildWaterChunkGeometry(cx, cz, origin);
    expect(g).not.toBeNull();
    const pos = g!.getAttribute('position');
    for (let k = 0; k < pos.count; k++) expect(pos.getY(k)).toBe(0);
    expect(worldHeightAt(560, -90)).toBeLessThan(0);
    // die Wolkenschlucht südlich des Dorfs
    const gx = Math.floor((origin.x + WORLD_HALF) / CHUNK);
    const gz = Math.floor((origin.z + 150 + WORLD_HALF) / CHUNK);
    const s = buildWaterChunkGeometry(gx, gz, origin);
    if (s) {
      const p = s.getAttribute('position');
      const index = s.getIndex()!;
      for (let n = 0; n < index.count; n++) {
        const k = index.getX(n);
        const lx = p.getX(k);
        const lz = p.getZ(k);
        expect(valleyEdgeDistance(lx, lz) + 8, `${lx}, ${lz}`).toBeGreaterThanOrEqual(VILLAGE_OUTER);
      }
    }
  });
});

describe('Maske der geladenen Blöcke als Fenster um die Figur', () => {
  it('weit draußen in der Wildnis: Fenster folgt, der Block unter der Figur ist markiert', async () => {
    const { WorldStreaming, MASK_CHUNKS } = await import('../../src/world/streaming/WorldStreaming');
    const { Environment } = await import('../../src/world/env/Environment');
    const { QUALITY } = await import('../../src/world/quality');
    const ws = new WorldStreaming({
      env: new Environment(),
      quality: { ...QUALITY.low, streamRadius: 2 },
      seed: SEED,
      origin,
      height: localHeight,
      skipTrees: () => true,
      trees: null,
      water: false,
      now: () => 0,
    });
    const gx = 150_123;
    const gz = -80_456;
    for (let k = 0; k < 5; k++) ws.update(gx - origin.x, gz - origin.z);
    expect(ws.pending).toBe(0);
    const c = ws.maskCorner;
    const span = MASK_CHUNKS * CHUNK;
    expect(gx).toBeGreaterThan(c.x + span * 0.25);
    expect(gx).toBeLessThan(c.x + span * 0.75);
    expect(gz).toBeGreaterThan(c.y + span * 0.25);
    expect(gz).toBeLessThan(c.y + span * 0.75);
    const i = Math.floor((gx - c.x) / CHUNK);
    const j = Math.floor((gz - c.y) / CHUNK);
    const data = ws.mask.image.data as Uint8Array;
    expect(ws.mask.image.width).toBe(MASK_CHUNKS);
    expect(data[j * MASK_CHUNKS + i]).toBe(255);
    // weit weg vom Fenster nichts
    expect(data[0]).toBe(0);
    ws.dispose();
  });
});
