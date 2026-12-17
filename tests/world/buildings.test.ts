import { describe, expect, it } from 'vitest';
import { Ray, Vector3, type BufferGeometry, type Object3D } from 'three';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { EPOCH } from '../../src/core/clock';
import { createBuilding } from '../../src/core/buildingState';
import { buildOccupancy, canPlaceAt, footprint } from '../../src/core/placement';
import { trailTiles } from '../../src/core/village';
import { GRID, TILE, HALF, worldHeight } from '../../src/core/worldgen';
import { BUILDINGS, BUILDING_LIST } from '../../src/data/buildings';
import { CROP_LIST } from '../../src/data/crops';
import { QUALITY } from '../../src/world/quality';
import { Environment } from '../../src/world/env/Environment';
import { GroundPaint } from '../../src/world/terrain/GroundPaint';
import {
  PLAZA_SOIL,
  PLOT,
  TIER_LEVELS,
  buildBuildingModel,
  buildCropModel,
  buildScaffold,
  cropStage,
  fieldPlantSpots,
  tierFor,
  variantCount,
} from '../../src/world/buildings/BuildingFactory';
import { BuildingLayer, buildingBase } from '../../src/world/buildings/BuildingLayer';

const SEED = 4711;
const freshGame = (): Game => new Game(newGame({ playerName: 'Test', villageName: 'Tal', seed: SEED, now: EPOCH }));

/** Alle Gebäude, die als Modell erscheinen (gepflanzte Bäume werden zu Bäumen, nicht zu Gebäuden) */
const MODEL_TYPES = BUILDING_LIST.filter((d) => !d.tree).map((d) => d.id);

function triangles(g: BufferGeometry): number {
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3;
}

function bounds(g: BufferGeometry) {
  g.computeBoundingBox();
  return g.boundingBox!;
}

/** Freien Platz für einen Gebäudetyp nahe dem Dorf suchen und das Gebäude direkt anlegen */
function addBuilding(game: Game, type: string, level = 1, construction: 'build' | null = null) {
  const s = game.state;
  const occ = buildOccupancy(s);
  for (let r = 0; r < 30; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = game.map.start.i + di;
        const j = game.map.start.j + dj;
        if (!canPlaceAt(s, game.map, occ, type, i, j, 0, { skipUnlock: true }).ok) continue;
        const b = createBuilding(s.nextId++, type, i, j, 0, construction ? { kind: 'build', remaining: 10, total: 20 } : null, null);
        b.level = level;
        s.buildings.push(b);
        return b;
      }
  throw new Error(`kein Platz für ${type}`);
}

describe('Optik-Stufen', () => {
  it('Stufen 1/5/10/25/50/100/250/500/1000 ergeben die Optik 0 … 8', () => {
    expect([...TIER_LEVELS]).toEqual([1, 5, 10, 25, 50, 100, 250, 500, 1000]);
    TIER_LEVELS.forEach((level, t) => {
      expect(tierFor(level)).toBe(t);
      if (level > 1) expect(tierFor(level - 1)).toBe(t - 1);
    });
    expect(tierFor(0)).toBe(0);
    expect(tierFor(5000)).toBe(8);
  });
});

describe('Gebäude-Modelle', () => {
  it('jeder Typ in jeder Optik-Stufe ist ein farbiges Modell, das in seinem Grundriss steht', () => {
    for (const type of MODEL_TYPES)
      for (const tier of [0, 2, 4, 8]) {
        const m = buildBuildingModel(type, tier, 1);
        const g = m.geometry;
        const n = g.getAttribute('position').count;
        expect(n, type).toBeGreaterThan(0);
        expect(g.getAttribute('normal').count).toBe(n);
        expect(g.getAttribute('color').count).toBe(n);
        const box = bounds(g);
        const [w, d] = BUILDINGS[type].size;
        const tol = 0.5;
        expect(box.min.x, `${type} ${tier}`).toBeGreaterThanOrEqual(-(w * TILE) / 2 - tol);
        expect(box.max.x, `${type} ${tier}`).toBeLessThanOrEqual((w * TILE) / 2 + tol);
        expect(box.min.z, `${type} ${tier}`).toBeGreaterThanOrEqual(-(d * TILE) / 2 - tol);
        expect(box.max.z, `${type} ${tier}`).toBeLessThanOrEqual((d * TILE) / 2 + tol);
        expect(box.min.y, `${type} ${tier}`).toBeGreaterThanOrEqual(-2.2);
        expect(m.height, type).toBeCloseTo(box.max.y, 5);
        if (!type.startsWith('path_')) expect(box.max.y, type).toBeGreaterThan(0.3);
        const door = m.door;
        expect(Math.abs(door.x)).toBeLessThanOrEqual((w * TILE) / 2 + 1.5);
        expect(Math.abs(door.z)).toBeLessThanOrEqual((d * TILE) / 2 + 1.5);
      }
  });

  it('höhere Stufen sind reicher, ab Stufe 50 hat das Wohnhaus ein zweites Stockwerk', () => {
    for (const def of BUILDING_LIST) {
      if (def.tree || def.maxLevel === 1) continue;
      const t0 = triangles(buildBuildingModel(def.id, 0, 1).geometry);
      const t8 = triangles(buildBuildingModel(def.id, 8, 1).geometry);
      expect(t8, def.id).toBeGreaterThan(t0);
    }
    const h0 = buildBuildingModel('house', 0, 1).height;
    const h4 = buildBuildingModel('house', 4, 1).height;
    expect(h4).toBeGreaterThan(h0 + 1);
  });

  it('gleicher Seed ergibt dasselbe Modell, Wohnhäuser gibt es in mehreren Dachfarben', () => {
    const a = buildBuildingModel('house', 3, 2).geometry.getAttribute('color').array;
    const b = buildBuildingModel('house', 3, 2).geometry.getAttribute('color').array;
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(variantCount('house')).toBeGreaterThanOrEqual(4);
    const looks = new Set<string>();
    for (let v = 0; v < variantCount('house'); v++) {
      const col = buildBuildingModel('house', 3, v).geometry.getAttribute('color').array as Float32Array;
      let sum = 0;
      for (let k = 0; k < col.length; k += 3) sum += col[k] * 3 + col[k + 1] * 5 + col[k + 2] * 7;
      looks.add(sum.toFixed(2));
    }
    expect(looks.size).toBe(variantCount('house'));
  });

  it('Fenster leuchten nachts, Schornsteine rauchen über dem Dach, Laternen geben Licht', () => {
    const house = buildBuildingModel('house', 2, 1);
    expect(house.windows).toBeDefined();
    expect(house.windows!.getAttribute('position').count).toBeGreaterThan(0);
    expect(house.windows!.getAttribute('aGlow').count).toBe(house.windows!.getAttribute('position').count);
    for (const type of ['house', 'bakery', 'smithy', 'kitchen']) {
      const m = buildBuildingModel(type, 2, 1);
      expect(m.smoke.length, type).toBeGreaterThan(0);
      for (const s of m.smoke) expect(s.y, type).toBeGreaterThan(m.height * 0.6);
    }
    expect(buildBuildingModel('lantern_post', 0, 1).lights.length).toBeGreaterThan(0);
    expect(buildBuildingModel('house', 2, 1).lights.length).toBeGreaterThan(0);
    expect(buildBuildingModel('townhall', 2, 1).lights.length).toBeGreaterThanOrEqual(2);
  });

  it('die Windmühle hat drehende Flügel', () => {
    const m = buildBuildingModel('windmill', 0, 1);
    expect(m.animated.map((o) => o.name)).toContain('sails');
  });

  it('unbekannte Typen werden als Ersatzmodell gezeigt statt abzustürzen', () => {
    const m = buildBuildingModel('ufo_landeplatz', 3, 1);
    expect(m.geometry.getAttribute('position').count).toBeGreaterThan(0);
  });

  it('der Dorfplatz: Pflaster, Beet für die Linde, Rundbank und ein freier Ring zum Treffen', () => {
    for (const tier of [0, 4, 8]) {
      const m = buildBuildingModel('plaza', tier, 1);
      const pos = m.geometry.getAttribute('position');
      let soil = false;
      let bench = false;
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k);
        const y = pos.getY(k);
        const z = pos.getZ(k);
        const r = Math.hypot(x, z);
        // Ring, in dem die Leute abends stehen: nichts zwischen Knie- und Kopfhöhe (Wimpel hängen höher)
        if (r > 1.4 && r < 2.35) expect(y > PLOT + 0.3 && y < 1.8, `Stufe ${tier}: Teil bei r ${r.toFixed(2)}, y ${y.toFixed(2)}`).toBe(false);
        // Mitte: Erde des Beets, aus der die Linde wächst; darüber frei für den Stamm
        if (r < 0.32) expect(y, `Stufe ${tier}: Stamm-Platz frei`).toBeLessThanOrEqual(PLOT + PLAZA_SOIL + 0.02);
        if (r < 0.6 && Math.abs(y - (PLOT + PLAZA_SOIL)) < 0.02) soil = true;
        if (r > 0.9 && r < 1.4 && Math.abs(y - (PLOT + 0.45)) < 0.06) bench = true;
      }
      expect(soil, `Stufe ${tier}: Beet`).toBe(true);
      expect(bench, `Stufe ${tier}: Rundbank`).toBe(true);
      expect(m.lights.length, `Stufe ${tier}: Laternen`).toBeGreaterThanOrEqual(2);
      // Pflaster aus einzelnen Steinen: ein dichtes, reiches Modell
      expect(triangles(m.geometry), `Stufe ${tier}`).toBeGreaterThan(5000);
    }
    // höhere Stufen schmücken weiter, die ferne Fassung ist sparsam
    expect(triangles(buildBuildingModel('plaza', 8, 1).geometry)).toBeGreaterThan(triangles(buildBuildingModel('plaza', 0, 1).geometry));
    expect(triangles(buildBuildingModel('plaza', 4, 1, 1).geometry)).toBeLessThan(triangles(buildBuildingModel('plaza', 4, 1, 0).geometry) * 0.3);
  });

  it('die ferne Fassung (LOD 1) ist deutlich sparsamer', () => {
    for (const type of ['house', 'townhall', 'market', 'windmill']) {
      const near = triangles(buildBuildingModel(type, 4, 1, 0).geometry);
      const far = triangles(buildBuildingModel(type, 4, 1, 1).geometry);
      expect(far, type).toBeLessThan(near * 0.6);
    }
  });
});

describe('Felder und Baustellen', () => {
  it('Wachstum zeigt sich in vier Stufen', () => {
    expect(cropStage(0)).toBe(0);
    expect(cropStage(0.24)).toBe(0);
    expect(cropStage(0.25)).toBe(1);
    expect(cropStage(0.5)).toBe(2);
    expect(cropStage(0.75)).toBe(3);
    expect(cropStage(1)).toBe(3);
  });

  it('jede Pflanze hat in jeder Stufe ein Modell; reife Pflanzen sind größer als Keimlinge', () => {
    for (const crop of CROP_LIST) {
      const hs = [0, 1, 2, 3].map((st) => {
        const g = buildCropModel(crop.id, st);
        expect(g.getAttribute('position').count, `${crop.id} ${st}`).toBeGreaterThan(0);
        return bounds(g).max.y;
      });
      expect(hs[3], crop.id).toBeGreaterThan(hs[0]);
    }
  });

  it('Pflanzplätze liegen in Reihen im Feld', () => {
    const spots = fieldPlantSpots(4, 4);
    expect(spots.length).toBeGreaterThanOrEqual(20);
    for (const p of spots) {
      expect(Math.abs(p.x)).toBeLessThan(2);
      expect(Math.abs(p.z)).toBeLessThan(2);
    }
  });

  it('das Baugerüst umschließt den Bauplatz', () => {
    const box = bounds(buildScaffold(4, 6, 3));
    expect(box.max.x - box.min.x).toBeGreaterThanOrEqual(4);
    expect(box.max.z - box.min.z).toBeGreaterThanOrEqual(6);
    expect(box.max.y).toBeGreaterThanOrEqual(3);
  });

  it('Wege färben den Boden: Erdweg als Pfad, Steinweg als Pflaster', () => {
    const game = freshGame();
    const dirt = addBuilding(game, 'path_dirt');
    const stone = addBuilding(game, 'path_stone');
    const paint = new GroundPaint();
    paint.fromWorld(game.map, game.state);
    const at = (b: { i: number; j: number }) => [(b.i + 0.5 - HALF) * TILE, (b.j + 0.5 - HALF) * TILE] as const;
    expect(paint.sample('path', ...at(dirt))).toBeGreaterThan(0.8);
    expect(paint.sample('stone', ...at(stone))).toBeGreaterThan(0.8);
    paint.dispose();
  });

  it('der Dorfplatz franst mit Pflaster unregelmäßig in die Wiese aus, Trampelpfade führen zu den Türen', () => {
    const game = freshGame();
    const paint = new GroundPaint();
    paint.fromWorld(game.map, game.state);
    const p = game.state.buildings.find((b) => b.type === 'plaza')!;
    const [w, d] = BUILDINGS.plaza.size;
    // zum Vergleich ohne Platz: was draußen steinig ist, kommt nicht vom Platz
    const bare = new GroundPaint();
    bare.fromWorld(game.map, { ...game.state, buildings: game.state.buildings.filter((b) => b !== p) });
    const just: number[] = [];
    const mid: number[] = [];
    const far: number[] = [];
    for (let s = 0; s < 120; s++) {
      const t = (s / 120) * 4;
      const side = Math.floor(t);
      const u = t - side;
      const out = (o: number): [number, number] => {
        const e = [
          [p.i + u * w, p.j - o],
          [p.i + w + o, p.j + u * d],
          [p.i + w - u * w, p.j + d + o],
          [p.i - o, p.j + d - u * d],
        ][side];
        return [(e[0] - HALF) * TILE, (e[1] - HALF) * TILE];
      };
      just.push(paint.sample('stone', ...out(0.12)));
      mid.push(paint.sample('stone', ...out(0.55)));
      far.push(paint.sample('stone', ...out(1.5)) - bare.sample('stone', ...out(1.5)));
    }
    // knapp außerhalb noch Pflaster, in unterschiedlicher Tiefe, aber nicht weit in die Wiese
    expect(Math.min(...just)).toBeGreaterThan(0.6);
    expect(Math.max(...mid) - Math.min(...mid), 'unregelmäßiger Rand').toBeGreaterThan(0.3);
    expect(Math.max(...far), 'Pflaster reicht nicht weit').toBeLessThan(0.05);
    // gleich gemalt bei gleichem Spielstand
    const again = new GroundPaint();
    again.fromWorld(game.map, game.state);
    expect(again.data).toEqual(paint.data);

    // jeder Trampelpfad ist als festgetretene Erde gemalt
    for (const type of ['bakery', 'smithy', 'library']) addBuilding(game, type);
    paint.fromWorld(game.map, game.state);
    const trails = trailTiles(game.state, game.map);
    expect(trails.size).toBeGreaterThan(4);
    for (const k of trails) {
      const [x, z] = [((k % GRID) + 0.5 - HALF) * TILE, (Math.floor(k / GRID) + 0.5 - HALF) * TILE];
      expect(paint.sample('path', x, z), `Pfad ${k % GRID},${Math.floor(k / GRID)}`).toBeGreaterThan(0.55);
    }
    paint.dispose();
    again.dispose();
    bare.dispose();
  });
});

describe('Gebäude-Schicht', () => {
  it('zeigt jedes Gebäude des Spielstands auf dem Boden seines Grundrisses', () => {
    const game = freshGame();
    const layer = new BuildingLayer(new Environment(), game, QUALITY.medium);
    const s = game.state;
    expect(s.buildings.length).toBeGreaterThanOrEqual(3);
    expect(layer.buildingCount).toBe(s.buildings.length);
    for (const b of s.buildings) {
      const p = layer.placementOf(b.id)!;
      const [w, d] = footprint(BUILDINGS[b.type], b.rot);
      expect(p.x).toBeCloseTo((b.i + w / 2 - HALF) * TILE, 6);
      expect(p.z).toBeCloseTo((b.j + d / 2 - HALF) * TILE, 6);
      expect(p.y).toBeCloseTo(buildingBase(b, s.seed), 6);
      // nichts schwebt: der Sockel reicht an jeder Ecke bis in den Boden
      for (const [x, z] of [
        [b.i, b.j],
        [b.i + w, b.j],
        [b.i, b.j + d],
        [b.i + w, b.j + d],
      ])
        expect(p.y - worldHeight((x - HALF) * TILE, (z - HALF) * TILE, s.seed)).toBeLessThan(2.0);
    }
    layer.dispose();
  });

  it('neue, verbesserte und abgerissene Gebäude erscheinen nach sync', () => {
    const game = freshGame();
    const layer = new BuildingLayer(new Environment(), game, QUALITY.low);
    const n = game.state.buildings.length;
    const mill = addBuilding(game, 'windmill');
    layer.sync();
    expect(layer.buildingCount).toBe(n + 1);
    const before = layer.modelKeyOf(mill.id);
    mill.level = 50;
    layer.sync();
    expect(layer.modelKeyOf(mill.id)).not.toBe(before);
    game.state.buildings = game.state.buildings.filter((b) => b.id !== mill.id);
    layer.sync();
    expect(layer.buildingCount).toBe(n);
    expect(layer.placementOf(mill.id)).toBeNull();
    layer.dispose();
  });

  it('pick trifft das Gebäude unter dem Strahl und sonst nichts', () => {
    const game = freshGame();
    const layer = new BuildingLayer(new Environment(), game, QUALITY.low);
    const down = new Vector3(0, -1, 0);
    for (const b of game.state.buildings) {
      const p = layer.placementOf(b.id)!;
      expect(layer.pick(new Ray(new Vector3(p.x, 80, p.z), down))).toBe(b.id);
    }
    const far = (GRID / 2 - 2) * TILE;
    expect(layer.pick(new Ray(new Vector3(-far, 80, -far), down))).toBeNull();
    layer.dispose();
  });

  it('Baustellen bekommen ein Gerüst, Felder zeigen ihre Pflanzen', () => {
    const game = freshGame();
    const layer = new BuildingLayer(new Environment(), game, QUALITY.low);
    expect(layer.scaffoldCount).toBe(0);
    const field = game.state.buildings.find((b) => b.type === 'field')!;
    expect(field.crop).not.toBeNull();
    expect(layer.cropCount).toBeGreaterThanOrEqual(20);
    addBuilding(game, 'bakery', 1, 'build');
    layer.sync();
    expect(layer.scaffoldCount).toBe(1);
    field.crop = null;
    layer.update(1);
    expect(layer.cropCount).toBe(0);
    field.crop = { id: 'carrot', growth: 0.1 };
    layer.update(1);
    expect(layer.cropCount).toBeGreaterThanOrEqual(20);
    layer.dispose();
  });

  it('Windmühlenflügel drehen sich, Rauch steigt aus Schornsteinen, Laternen leuchten', () => {
    const game = freshGame();
    addBuilding(game, 'windmill');
    addBuilding(game, 'bakery');
    addBuilding(game, 'lantern_post');
    const layer = new BuildingLayer(new Environment(), game, QUALITY.low);
    const sails = layer.animated.find((o: Object3D) => o.name === 'sails')!;
    expect(sails).toBeDefined();
    const before = sails.rotation.z;
    layer.update(1);
    expect(sails.rotation.z).not.toBe(before);
    expect(layer.smokeSources().length).toBeGreaterThan(0);
    expect(layer.lightSources().length).toBeGreaterThan(0);
    layer.dispose();
  });
});
