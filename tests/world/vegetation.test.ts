import { describe, expect, it } from 'vitest';
import { Ray, Vector3, type BufferGeometry, type InstancedMesh } from 'three';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { EPOCH } from '../../src/core/clock';
import type { GameState } from '../../src/core/types';
import {
  CLOUD_LEVEL,
  GRID,
  TileKind,
  rimZ,
  tileCenter,
  worldHeight,
  worldToTile,
  generateWorld,
} from '../../src/core/worldgen';
import { buildOccupancy } from '../../src/core/placement';
import { QUALITY } from '../../src/world/quality';
import { Environment } from '../../src/world/env/Environment';
import { GroundPaint } from '../../src/world/terrain/GroundPaint';
import { BUSH_KINDS, TREE_SPECIES, TREE_STYLE, buildBush, buildTree, seasonLeafColors } from '../../src/world/vegetation/TreeFactory';
import { Forest, placeSlopeTrees, plazaLinden, treePlacement } from '../../src/world/vegetation/Forest';
import { PLAZA_SOIL, PLOT } from '../../src/world/buildings/BuildingFactory';
import { buildingPlacement } from '../../src/world/buildings/BuildingLayer';
import { castleCovers, castleSite } from '../../src/world/scenery/Castle';
import { Grass, placeGrass } from '../../src/world/vegetation/Grass';
import { FLOWER_FORMS, GroundDetails, placeGroundDetails } from '../../src/world/vegetation/GroundDetails';
import { Boulders, rockPlacement } from '../../src/world/terrain/Boulders';

const SEED = 4711;
const freshState = (): GameState => newGame({ playerName: 'Test', villageName: 'Tal', seed: SEED, now: EPOCH });
const freshGame = (): Game => new Game(freshState());

function triangles(g: BufferGeometry): number {
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3;
}

function tileKindAt(game: Game, x: number, z: number): number {
  const [i, j] = worldToTile(x, z);
  return game.map.tiles[j * GRID + i];
}

/** Freie Wiesen-Kachel weit weg von allen Bäumen und Felsen des Spielstands */
function emptyMeadow(game: Game, minDist: number): [number, number] {
  const occ = buildOccupancy(game.state);
  for (let j = 4; j < GRID - 4; j++)
    for (let i = 4; i < GRID - 4; i++) {
      if (game.map.tiles[j * GRID + i] !== TileKind.Grass || occ[j * GRID + i] !== 0) continue;
      const [x, z] = tileCenter(i, j);
      const near = [...game.state.trees, ...game.state.rocks].some((t) => {
        const [tx, tz] = tileCenter(t.i, t.j);
        return Math.hypot(tx - x, tz - z) < minDist;
      });
      if (!near) return [i, j];
    }
  throw new Error('keine freie Wiese gefunden');
}

describe('Baum-Modelle', () => {
  it('kennt acht Baumarten, darunter Palme und Urwaldriese', () => {
    expect([...TREE_SPECIES]).toEqual(['oak', 'pine', 'birch', 'cherry', 'maple', 'willow', 'palm', 'jungle']);
  });

  it('die Palme: schlanker, hoher Stamm, oben ein weit ausladender Wedelschopf', () => {
    for (const seed of [1, 2, 3]) {
      const m = buildTree('palm', seed, 0);
      expect(m.trunkRadius).toBeLessThan(0.3);
      expect(m.height).toBeGreaterThan(7);
      expect(m.crown.y).toBeGreaterThan(m.height * 0.7);
      const pos = m.geometry.getAttribute('position');
      const leaf = m.geometry.getAttribute('aLeaf');
      let reach = 0;
      let lowLeaf = Infinity;
      for (let k = 0; k < pos.count; k++) {
        if (leaf.getX(k) <= 0) continue;
        reach = Math.max(reach, Math.hypot(pos.getX(k) - m.crown.x, pos.getZ(k) - m.crown.z));
        lowLeaf = Math.min(lowLeaf, pos.getY(k));
      }
      expect(reach).toBeGreaterThan(3.2);
      expect(lowLeaf).toBeGreaterThan(m.height * 0.45);
    }
  });

  it('der Urwaldriese überragt die Eiche mit breitem Schirm', () => {
    const j = buildTree('jungle', 4, 0);
    const o = buildTree('oak', 4, 0);
    expect(j.height).toBeGreaterThan(o.height * 1.3);
    expect(j.crownRadius).toBeGreaterThan(o.crownRadius);
  });

  it('jede Art steht als Modell aus Holz und Blättern auf dem Boden', () => {
    for (const sp of TREE_SPECIES)
      for (const lod of [0, 1] as const) {
        const model = buildTree(sp, 3, lod);
        const g = model.geometry;
        const pos = g.getAttribute('position');
        const leaf = g.getAttribute('aLeaf');
        const hgt = g.getAttribute('aHeight');
        expect(g.getAttribute('normal').count).toBe(pos.count);
        expect(leaf.count).toBe(pos.count);
        expect(hgt.count).toBe(pos.count);
        let minY = Infinity;
        let maxY = -Infinity;
        let wood = 0;
        let leaves = 0;
        let minH = Infinity;
        let maxH = -Infinity;
        for (let k = 0; k < pos.count; k++) {
          minY = Math.min(minY, pos.getY(k));
          maxY = Math.max(maxY, pos.getY(k));
          if (leaf.getX(k) === 0) wood++;
          else leaves++;
          minH = Math.min(minH, hgt.getX(k));
          maxH = Math.max(maxH, hgt.getX(k));
        }
        expect(wood, `${sp} lod ${lod}: Holz`).toBeGreaterThan(0);
        expect(leaves, `${sp} lod ${lod}: Blätter`).toBeGreaterThan(0);
        expect(minY, `${sp}: Fuß im Boden`).toBeGreaterThan(-0.8);
        expect(minY, `${sp}: Fuß im Boden`).toBeLessThan(0.05);
        expect(maxY, `${sp}: Höhe`).toBeGreaterThan(3);
        expect(maxY, `${sp}: Höhe`).toBeLessThan(14);
        expect(model.height).toBeCloseTo(maxY, 1);
        expect(minH).toBeGreaterThanOrEqual(0);
        expect(minH).toBeLessThan(0.03);
        expect(maxH).toBeLessThanOrEqual(1);
        expect(maxH).toBeGreaterThan(0.97);
      }
  });

  it('Blatt-Normalen zeigen kugelförmig von der Krone nach außen', () => {
    for (const sp of TREE_SPECIES) {
      const model = buildTree(sp, 5, 0);
      const g = model.geometry;
      const pos = g.getAttribute('position');
      const nor = g.getAttribute('normal');
      const leaf = g.getAttribute('aLeaf');
      const p = new Vector3();
      const n = new Vector3();
      let outward = 0;
      let total = 0;
      for (let k = 0; k < pos.count; k++) {
        if (leaf.getX(k) === 0) continue;
        p.fromBufferAttribute(pos, k).sub(model.crown).normalize();
        n.fromBufferAttribute(nor, k);
        expect(Math.abs(n.length() - 1)).toBeLessThan(1e-3);
        total++;
        if (n.dot(p) > 0) outward++;
      }
      expect(outward / total, sp).toBeGreaterThan(0.9);
    }
  });

  it('die ferne Stufe (LOD 1) ist viel sparsamer', () => {
    for (const sp of TREE_SPECIES) {
      const near = triangles(buildTree(sp, 2, 0).geometry);
      const far = triangles(buildTree(sp, 2, 1).geometry);
      expect(far, sp).toBeLessThan(near * 0.35);
      expect(far, sp).toBeLessThan(260);
    }
  });

  it('gleicher Seed baut denselben Baum, ein anderer Seed eine andere Form', () => {
    for (const sp of TREE_SPECIES) {
      const a = buildTree(sp, 11, 0).geometry.getAttribute('position').array;
      const b = buildTree(sp, 11, 0).geometry.getAttribute('position').array;
      const c = buildTree(sp, 12, 0).geometry.getAttribute('position').array;
      expect(Array.from(a)).toEqual(Array.from(b));
      expect(Array.from(a)).not.toEqual(Array.from(c));
    }
  });

  it('im tiefen Winter bleibt keine volle grüne Kugel: die Kronenfüllung fällt vor den Büscheln', () => {
    // Shader: ein Büschel fällt, wenn (aLeaf − 0.5)·2 < Kahlheit − 0.01; im tiefen Winter ist die Kahlheit je Baum ≥ 0.82,
    // zu Winterbeginn ≥ 0.41. Die Füllung (Blattwert-Gruppe am Kronenmittelpunkt) muss also spätestens dann fallen.
    for (const sp of ['oak', 'birch', 'cherry', 'maple', 'willow'])
      for (let seed = 1; seed <= 8; seed++) {
        const model = buildTree(sp, seed, 0);
        const pos = model.geometry.getAttribute('position');
        const leaf = model.geometry.getAttribute('aLeaf');
        const groups = new Map<number, { sum: Vector3; n: number }>();
        const p = new Vector3();
        for (let k = 0; k < pos.count; k++) {
          const l = leaf.getX(k);
          if (l <= 0) continue;
          const g = groups.get(l) ?? { sum: new Vector3(), n: 0 };
          g.sum.add(p.fromBufferAttribute(pos, k));
          g.n++;
          groups.set(l, g);
        }
        let fill = 0;
        let best = Infinity;
        for (const [l, g] of groups) {
          const d = g.sum.divideScalar(g.n).distanceTo(model.crown);
          if (d < best) {
            best = d;
            fill = l;
          }
        }
        expect((fill - 0.5) * 2, `${sp} #${seed}`).toBeLessThan(0.4);
      }
  });

  it('Laubfarben folgen der Jahreszeit', () => {
    const summer = { spring: 0, autumn: 0 };
    const [oak] = seasonLeafColors('oak', summer);
    expect(oak.g).toBeGreaterThan(oak.r);
    expect(oak.g).toBeGreaterThan(oak.b);
    const [maple] = seasonLeafColors('maple', { spring: 0, autumn: 1 });
    expect(maple.r).toBeGreaterThan(maple.g * 1.6);
    expect(maple.r).toBeGreaterThan(maple.b * 2);
    const [birch] = seasonLeafColors('birch', { spring: 0, autumn: 1 });
    expect(birch.r).toBeGreaterThan(birch.b * 2);
    expect(birch.g).toBeGreaterThan(birch.b * 2);
    expect(birch.g).toBeGreaterThan(birch.r * 0.6);
    const [cherry] = seasonLeafColors('cherry', { spring: 1, autumn: 0 });
    expect(cherry.r).toBeGreaterThan(cherry.g * 1.25);
    expect(cherry.b).toBeGreaterThan(cherry.g);
    const [pineSummer] = seasonLeafColors('pine', summer);
    const [pineAutumn] = seasonLeafColors('pine', { spring: 0, autumn: 1 });
    expect(Math.abs(pineSummer.r - pineAutumn.r) + Math.abs(pineSummer.g - pineAutumn.g)).toBeLessThan(0.05);
    const evergreen = ['pine', 'palm', 'jungle'];
    for (const sp of TREE_SPECIES) expect(TREE_STYLE[sp].evergreen, sp).toBe(evergreen.includes(sp));
  });
});

describe('Wald', () => {
  it('zeigt jeden Baum des Spielstands; gefällte verschwinden, gepflanzte erscheinen', () => {
    const game = freshGame();
    const forest = new Forest(new Environment(), game, QUALITY.medium);
    const n = game.state.trees.length;
    expect(n).toBeGreaterThan(100);
    expect(forest.treeCount).toBe(n);
    game.state.trees.splice(0, 1);
    forest.sync();
    expect(forest.treeCount).toBe(n - 1);
    const [i, j] = emptyMeadow(game, 6);
    for (let k = 0; k < 30; k++) game.state.trees.push({ id: 90000 + k, i, j, species: 'cherry', growth: 0.1, scale: 1 });
    forest.sync();
    expect(forest.treeCount).toBe(n + 29);
    forest.dispose();
  });

  it('die Dorflinde steht im Beet der Platzmitte, wächst mit dem Platz und lässt sich nicht fällen', () => {
    const game = freshGame();
    const plaza = game.state.buildings.find((b) => b.type === 'plaza')!;
    const pl = buildingPlacement(plaza, game.state.seed);
    const l = plazaLinden(game.state)!;
    expect(l).not.toBeNull();
    expect(l.x).toBeCloseTo(pl.x, 5);
    expect(l.z).toBeCloseTo(pl.z, 5);
    expect(l.y).toBeCloseTo(pl.y + PLOT + PLAZA_SOIL, 5);
    // ein großer Laubbaum, größer als ein Wohnhaus
    expect(l.scale * buildTree(l.species, 7, 1).height).toBeGreaterThan(6);
    plaza.level = 1000;
    expect(plazaLinden(game.state)!.scale).toBeGreaterThan(l.scale);
    expect(plazaLinden(game.state)!).toMatchObject({ x: l.x, z: l.z, rot: l.rot });
    // im Bau noch keine Linde
    plaza.construction = { kind: 'build', remaining: 5, total: 30 };
    expect(plazaLinden(game.state)).toBeNull();
    plaza.construction = null;
    plaza.level = 1;

    const forest = new Forest(new Environment(), game, QUALITY.medium);
    expect(forest.treeCount).toBe(game.state.trees.length);
    expect(forest.group.children.filter((m) => m.name.startsWith('linden') && (m as InstancedMesh).count === 1)).toHaveLength(1);
    expect(forest.pick(new Ray(new Vector3(l.x, 80, l.z), new Vector3(0, -1, 0)))).toBeNull();
    game.state.buildings = game.state.buildings.filter((b) => b !== plaza);
    forest.sync();
    expect(forest.group.children.filter((m) => m.name.startsWith('linden') && (m as InstancedMesh).count > 0)).toHaveLength(0);
    forest.dispose();
  });

  it('Bäume stehen auf dem Boden ihrer Kachel', () => {
    const game = freshGame();
    for (const t of game.state.trees) {
      const p = treePlacement(t, game.state.seed);
      expect(worldToTile(p.x, p.z)).toEqual([t.i, t.j]);
      expect(Math.abs(p.y - worldHeight(p.x, p.z, game.state.seed))).toBeLessThan(0.2);
      expect(p.scale).toBeGreaterThan(0.2);
    }
  });

  it('pick trifft den Baum unter dem Strahl und sonst nichts', () => {
    const game = freshGame();
    const [i, j] = emptyMeadow(game, 12);
    game.state.trees = [{ id: 501, i, j, species: 'oak', growth: 1, scale: 1 }];
    const forest = new Forest(new Environment(), game, QUALITY.low);
    const p = treePlacement(game.state.trees[0], game.state.seed);
    const down = new Vector3(0, -1, 0);
    expect(forest.pick(new Ray(new Vector3(p.x, 80, p.z), down))).toBe(501);
    // schräg von der Seite auf den Stamm
    const side = new Vector3(p.x - 30, p.y + 1.5, p.z);
    expect(forest.pick(new Ray(side, new Vector3(1, 0, 0)))).toBe(501);
    expect(forest.pick(new Ray(new Vector3(p.x + 9, 80, p.z + 9), down))).toBeNull();
    expect(forest.pick(new Ray(new Vector3(p.x, 80, p.z), new Vector3(0, 1, 0)))).toBeNull();
    forest.dispose();
  });

  it('Deko-Wälder wachsen nur an den Hängen außerhalb des Tals', () => {
    const trees = placeSlopeTrees(SEED, 3000);
    expect(trees.length).toBeGreaterThan(1500);
    expect(trees.length).toBeLessThanOrEqual(3000);
    for (const t of trees) {
      expect(Math.max(Math.abs(t.x), Math.abs(t.z))).toBeGreaterThan(64);
      expect(t.z).toBeLessThan(rimZ(t.x));
      expect(t.y).toBeGreaterThan(CLOUD_LEVEL + 5);
      expect(Math.abs(t.y - worldHeight(t.x, t.z, SEED))).toBeLessThan(0.3);
      expect(TREE_SPECIES).toContain(t.species);
    }
    expect(placeSlopeTrees(SEED, 500)).toEqual(placeSlopeTrees(SEED, 500));
  });

  it('am Schloss in der Weltmitte wächst kein Hangwald im Hof und auf der Burgwiese', () => {
    const game = freshGame();
    const site = castleSite(game.map);
    for (const seed of [4711, 42]) {
      const s = castleSite(generateWorld(seed));
      const kept = placeSlopeTrees(seed, 9000, (x, z) => castleCovers(s, x, z));
      expect(kept.filter((t) => castleCovers(s, t.x, t.z))).toHaveLength(0);
    }
    const forest = new Forest(new Environment(), game, QUALITY.high);
    expect(forest.slopeBlocked(site.x, site.z)).toBe(true);
    expect(forest.slopeBlocked(site.x + 200, site.z)).toBe(false);
    forest.dispose();
  });
});

describe('Gras', () => {
  const game = freshGame();
  const paint = new GroundPaint();
  paint.fromWorld(game.map, game.state);

  it('Büschel stehen nur auf freien Wiesen im Tal', () => {
    const tufts = placeGrass(game.map, paint, 5000);
    expect(tufts.count).toBeGreaterThan(3000);
    expect(tufts.count).toBeLessThanOrEqual(5000);
    for (let k = 0; k < tufts.count; k++) {
      const x = tufts.pos[k * 4];
      const y = tufts.pos[k * 4 + 1];
      const z = tufts.pos[k * 4 + 2];
      expect(tileKindAt(game, x, z)).toBe(TileKind.Grass);
      expect(Math.abs(y - worldHeight(x, z, game.map.seed))).toBeLessThan(0.05);
      expect(Math.max(paint.sample('path', x, z), paint.sample('soil', x, z), paint.sample('stone', x, z))).toBeLessThan(0.5);
    }
  });

  it('gleiche Eingaben ergeben dieselben Büschel', () => {
    expect(Array.from(placeGrass(game.map, paint, 800).pos)).toEqual(Array.from(placeGrass(game.map, paint, 800).pos));
  });

  it('lässt sich bauen und freigeben', () => {
    const grass = new Grass(new Environment(), game.map, paint, QUALITY.low);
    expect(grass.count).toBeGreaterThan(QUALITY.low.grass * 0.6);
    grass.dispose();
  });
});

describe('Bodendetails', () => {
  const game = freshGame();
  const paint = new GroundPaint();
  paint.fromWorld(game.map, game.state);
  const layout = placeGroundDetails(game.map, game.state, paint, 1);
  const kind = (x: number, z: number) => tileKindAt(game, x, z);
  const treePos = game.state.trees.map((t) => ({ t, p: treePlacement(t, game.state.seed) }));
  const nearestTree = (x: number, z: number, filter: (sp: string) => boolean = () => true) =>
    Math.min(...treePos.filter(({ t }) => filter(t.species)).map(({ p }) => Math.hypot(p.x - x, p.z - z)));

  it('mindestens acht Blumenformen in Dutzenden Farben', () => {
    expect(FLOWER_FORMS.length).toBeGreaterThanOrEqual(8);
    const forms = new Set(layout.flowers.map((f) => f.form));
    expect(forms.size).toBe(FLOWER_FORMS.length);
    expect(new Set(layout.flowers.map((f) => f.color)).size).toBeGreaterThanOrEqual(24);
  });

  it('Blumen und Klee wachsen auf Wiesen, nichts steht im Wasser oder an der Klippe', () => {
    for (const f of [...layout.flowers, ...layout.clover]) expect(kind(f.x, f.z)).toBe(TileKind.Grass);
    const all = [...layout.flowers, ...layout.clover, ...layout.ferns, ...layout.mushrooms, ...layout.pebbles, ...layout.bushes, ...layout.leaves];
    for (const d of all) {
      expect([TileKind.Water, TileKind.Cliff]).not.toContain(kind(d.x, d.z));
      expect(Math.abs(d.y - worldHeight(d.x, d.z, game.map.seed))).toBeLessThan(0.15);
    }
  });

  it('Farne und Pilze wachsen bei Bäumen, Laub nur unter Laubbäumen', () => {
    expect(layout.ferns.length).toBeGreaterThan(20);
    expect(layout.mushrooms.length).toBeGreaterThan(20);
    expect(layout.leaves.length).toBeGreaterThan(20);
    for (const f of layout.ferns) expect(nearestTree(f.x, f.z)).toBeLessThan(7);
    for (const m of layout.mushrooms) expect(nearestTree(m.x, m.z)).toBeLessThan(4.5);
    for (const l of layout.leaves) expect(nearestTree(l.x, l.z, (sp) => sp !== 'pine')).toBeLessThan(3.5);
  });

  it('Blütenbälle an Büschen sind als Blüten markiert (welken im Herbst), Beeren und Laub nicht', () => {
    // aTint: 1 = Laub (nimmt Instanz- und Jahreszeitfarbe an), 0 = eigene Farbe (Beeren), −1 = Blüte (nur in der Blütezeit)
    const values = (kind: number) => new Set(Array.from(buildBush(7, kind).getAttribute('aTint').array as Float32Array));
    expect(BUSH_KINDS).toBe(4);
    expect([...values(0)].sort()).toEqual([1]);
    expect([...values(1)].sort()).toEqual([0, 1]);
    for (const kind of [2, 3]) expect([...values(kind)].sort(), `Form ${kind}`).toEqual([-1, 1]);
  });

  it('Büsche stehen nicht auf Bäumen, Felsen oder Gebäuden', () => {
    expect(layout.bushes.length).toBeGreaterThan(20);
    const occ = buildOccupancy(game.state);
    for (const b of layout.bushes) {
      const [i, j] = worldToTile(b.x, b.z);
      expect(occ[j * GRID + i]).toBe(0);
      expect([TileKind.Grass, TileKind.Sand, TileKind.Rock]).toContain(kind(b.x, b.z));
    }
  });

  it('Dichte steuert die Menge; gleiche Eingaben ergeben dieselben Details', () => {
    const half = placeGroundDetails(game.map, game.state, paint, 0.5);
    expect(half.flowers.length).toBeLessThan(layout.flowers.length * 0.7);
    expect(half.ferns.length).toBeLessThan(layout.ferns.length * 0.7);
    expect(placeGroundDetails(game.map, game.state, paint, 0.5)).toEqual(half);
  });

  it('lässt sich bauen, an neue Bäume anpassen und freigeben', () => {
    const details = new GroundDetails(new Environment(), game, paint, QUALITY.medium);
    expect(details.group.children.length).toBeGreaterThanOrEqual(FLOWER_FORMS.length + 6);
    game.state.trees = game.state.trees.slice(0, 10);
    details.syncTrees();
    details.dispose();
  });
});

describe('Felsen', () => {
  it('zeigt jeden Felsen des Spielstands; abgebaute verschwinden', () => {
    const game = freshGame();
    const rocks = new Boulders(new Environment(), game, QUALITY.medium);
    const n = game.state.rocks.length;
    expect(n).toBeGreaterThan(20);
    expect(rocks.rockCount).toBe(n);
    game.state.rocks.pop();
    rocks.sync();
    expect(rocks.rockCount).toBe(n - 1);
    rocks.dispose();
  });

  it('pick trifft den Felsen unter dem Strahl', () => {
    const game = freshGame();
    const [i, j] = emptyMeadow(game, 12);
    game.state.rocks = [{ id: 777, i, j, size: 1 }];
    const rocks = new Boulders(new Environment(), game, QUALITY.low);
    const p = rockPlacement(game.state.rocks[0], game.state.seed);
    const down = new Vector3(0, -1, 0);
    expect(rocks.pick(new Ray(new Vector3(p.x, 60, p.z), down))).toBe(777);
    expect(rocks.pick(new Ray(new Vector3(p.x + 8, 60, p.z + 8), down))).toBeNull();
    rocks.dispose();
  });
});
