import { describe, expect, it } from 'vitest';
import { WORLD_BORDER, WORLD_HALF, WORLD_SHORE, edgeMetric } from '../../src/core/worldmap/WorldGen';
import { Vector3 } from 'three';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { GRID, TileKind, homeOrigin, regionIdAt, tileCenter, worldHeight } from '../../src/core/worldgen';
import { BUILDINGS } from '../../src/data/buildings';
import { footprint, regionUnlockedAt } from '../../src/core/placement';
import { PLOT, plazaObstacles, tierFor } from '../../src/world/buildings/BuildingFactory';
import { buildingBase, buildingPlacement } from '../../src/world/buildings/BuildingLayer';
import { treePlacement } from '../../src/world/vegetation/Forest';
import { bridgeDeck } from '../../src/world/terrain/Bridge';
import { PLAYER_RADIUS, VillageGround, freeSpotNear, landingSpot, moveWithCollision } from '../../src/world/player/collision';

const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);

function setup(seed = 42) {
  const game = new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed, now: T0 }));
  return { game, ground: new VillageGround(game) };
}

function firstTile(game: Game, kind: TileKind): [number, number] {
  for (let k = 0; k < GRID * GRID; k++) if (game.map.tiles[k] === kind) return tileCenter(k % GRID, Math.floor(k / GRID));
  throw new Error(`keine Kachel ${kind}`);
}

describe('Kollision der Spielfigur', () => {
  it('Wasser, Klippen, Gebäude, Felsen und Baumstämme sind nicht begehbar, freie Wiese schon', () => {
    const { game, ground } = setup();
    const [wx, wz] = firstTile(game, TileKind.Water);
    expect(ground.blocked(wx, wz, PLAYER_RADIUS)).toBe(true);
    const [cx, cz] = firstTile(game, TileKind.Cliff);
    expect(ground.blocked(cx, cz, PLAYER_RADIUS)).toBe(true);
    const house = game.state.buildings.find((b) => b.type === 'house')!;
    const hp = buildingPlacement(house, game.state.seed);
    expect(ground.blocked(hp.x, hp.z, PLAYER_RADIUS)).toBe(true);
    const rock = game.state.rocks[0];
    const [rx, rz] = tileCenter(rock.i, rock.j);
    expect(ground.blocked(rx, rz, PLAYER_RADIUS)).toBe(true);
    // ein Baum im freigeschalteten Talgrund
    const tree = game.state.trees.find((t) => regionUnlockedAt(game.state, game.map, t.i, t.j))!;
    const tp = treePlacement(tree, game.state.seed);
    expect(ground.blocked(tp.x, tp.z, PLAYER_RADIUS)).toBe(true);
    // neben dem Stamm (gleiche Kachel) darf man gehen
    expect(ground.blocked(tp.x + 0.75, tp.z, 0.2) && ground.blocked(tp.x - 0.75, tp.z, 0.2)).toBe(false);
    // die Figur steht zu Beginn frei
    const p = game.state.player;
    expect(ground.blocked(p.x, p.z, PLAYER_RADIUS)).toBe(false);
    // außerhalb des Tals geht es in die große Welt weiter (eigene Tests unten), nur nicht über den Abgrund
    expect(ground.blocked(0, 140, PLAYER_RADIUS)).toBe(true);
  });

  it('noch nicht erschlossene Gegenden lassen sich zu Fuß erkunden', () => {
    const { game, ground } = setup();
    const occ = game.occupancy();
    const locked = game.map.tiles.findIndex(
      (kind, k) =>
        kind === TileKind.Grass &&
        occ[k] === 0 &&
        regionIdAt(game.map, k % GRID, Math.floor(k / GRID)) !== null &&
        !regionUnlockedAt(game.state, game.map, k % GRID, Math.floor(k / GRID)),
    );
    expect(locked).toBeGreaterThanOrEqual(0);
    const [lx, lz] = tileCenter(locked % GRID, Math.floor(locked / GRID));
    expect(ground.blocked(lx, lz, 0.2)).toBe(false);
  });

  it('über den Dorfrand hinaus lässt sich die große Welt erkunden', () => {
    const { ground } = setup();
    // sanfte Hügel zwischen Dorf und Schloss, weit draußen im Herzland, quer über den Dorfrand
    for (const [x, z] of [
      [-30, -300],
      [-700, -150],
      [600, 400],
      [-90, -40],
    ]) {
      const h = worldHeight(x, z, 42);
      const slope = Math.max(
        Math.abs(worldHeight(x + 0.8, z, 42) - worldHeight(x - 0.8, z, 42)),
        Math.abs(worldHeight(x, z + 0.8, 42) - worldHeight(x, z - 0.8, 42)),
      ) / 1.6;
      expect(slope, `(${x}, ${z})`).toBeLessThan(0.6);
      expect(h).toBeGreaterThan(0.5);
      expect(ground.blocked(x, z, PLAYER_RADIUS), `(${x}, ${z})`).toBe(false);
      expect(ground.heightAt(x, z)).toBeCloseTo(h, 1);
    }
  });

  it('Wolkenschlucht, tiefes Wasser, Felswände und der Weltrand halten die Figur auf', () => {
    const { ground } = setup();
    const o = homeOrigin();
    // Wolkenschlucht südlich des Dorfs
    expect(ground.blocked(0, 140, PLAYER_RADIUS)).toBe(true);
    // Schlosssee östlich des Plateaus
    expect(ground.blocked(560 - o.x, -90 - o.z, PLAYER_RADIUS)).toBe(true);
    // Felswand des Schlossplateaus
    let wall = 0;
    for (let a = 0; a < 24; a++) {
      const ang = (a / 24) * Math.PI * 2;
      if (ground.blocked(Math.cos(ang) * 225 - o.x, Math.sin(ang) * 225 - o.z, PLAYER_RADIUS)) wall++;
    }
    expect(wall).toBeGreaterThan(16);
    // Weltrand – 100 × so weit draußen wie das Kernland; dessen alter Rand ist offen
    expect(ground.blocked(WORLD_HALF - 60 - o.x, -o.z, PLAYER_RADIUS)).toBe(true);
    expect(ground.blocked(-o.x, -WORLD_HALF + 60 - o.z, PLAYER_RADIUS)).toBe(true);
    // am Strand und ein Stück ins flache Meer hinein kommt man, an der Grenze dahinter nicht mehr
    let sand = 0, wade = 0, border = 0, n = 0;
    for (let k = 0; k < 40; k++) {
      const side = -3000 + k * 150;
      const find = (target: number) => {
        let lo = WORLD_HALF - 1200, hi = WORLD_HALF + 100;
        for (let i = 0; i < 40; i++) {
          const mid = (lo + hi) / 2;
          if (edgeMetric(mid, side) < target) lo = mid; else hi = mid;
        }
        return lo;
      };
      n++;
      if (!ground.blocked(find(WORLD_SHORE - 100) - o.x, side - o.z, PLAYER_RADIUS)) sand++;
      if (!ground.blocked(find(WORLD_SHORE + 25) - o.x, side - o.z, PLAYER_RADIUS)) wade++;
      if (ground.blocked(find(WORLD_BORDER + 4) - o.x, side - o.z, PLAYER_RADIUS)) border++;
    }
    expect(sand / n).toBeGreaterThan(0.9);
    expect(wade / n).toBeGreaterThan(0.9);
    expect(border).toBe(n);
    // hinter dem alten Rand geht es in mehreren Richtungen weiter (in anderen liegt Meer oder Fels)
    let ways = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let open = 0;
      for (let k = 0; k < 20; k++) {
        const d = 4096 + 40 * k;
        if (!ground.blocked(dx * d + dz * 333 - o.x, dz * d + dx * 333 - o.z, PLAYER_RADIUS)) open++;
      }
      if (open > 10) ways++;
    }
    expect(ways).toBeGreaterThanOrEqual(2);
  });

  it('gleitet an einer Hauswand entlang statt stehen zu bleiben', () => {
    const { game, ground } = setup();
    const house = game.state.buildings.find((b) => b.type === 'house')!;
    const [w, d] = footprint(BUILDINGS.house, house.rot);
    const hp = buildingPlacement(house, game.state.seed);
    // knapp südlich der Südkante, dann schräg nach Nordosten gegen die Wand
    let pos = { x: hp.x, z: hp.z + (d * 2) / 2 + PLAYER_RADIUS + 0.05 };
    pos = freeSpotNear(ground, pos, PLAYER_RADIUS);
    const next = moveWithCollision(ground, pos, { x: 0.4, z: -0.4 }, PLAYER_RADIUS);
    expect(next.x).toBeGreaterThan(pos.x + 0.3);
    expect(next.z).toBeGreaterThan(hp.z + (d * 2) / 2 - 0.4);
    expect(ground.blocked(next.x, next.z, PLAYER_RADIUS)).toBe(false);
    // ein langer Schritt geradewegs in das Haus endet davor, nicht darin oder dahinter
    const into = moveWithCollision(ground, pos, { x: 0, z: -(d * 2) - 4 }, PLAYER_RADIUS);
    expect(into.z).toBeGreaterThan(hp.z);
    expect(w).toBeGreaterThan(0);
  });

  it('die Höhe folgt dem Gelände, auf dem Dorfplatz dem Pflaster', () => {
    const { game, ground } = setup();
    const p = game.state.player;
    const plaza = game.state.buildings.find((b) => b.type === 'plaza')!;
    expect(ground.heightAt(p.x, p.z)).toBeCloseTo(buildingBase(plaza, game.state.seed) + PLOT, 1);
    const [gx, gz] = firstTile(game, TileKind.Grass);
    expect(Math.abs(ground.heightAt(gx + 0.3, gz - 0.2) - worldHeight(gx + 0.3, gz - 0.2, game.state.seed))).toBeLessThan(0.05);
    expect(ground.onPath(p.x, p.z)).toBe(true);
  });

  it('über die alte Brücke kommt man schon vor der Reparatur (über die heile Bretterhälfte)', () => {
    const { game, ground } = setup();
    const deck = bridgeDeck(game.map);
    for (let x = deck.x0 + 0.5; x <= deck.x1 - 0.5; x += 0.25) {
      expect(ground.blocked(x, deck.z, PLAYER_RADIUS), `x=${x.toFixed(2)}`).toBe(false);
      expect(ground.heightAt(x, deck.z)).toBeCloseTo(deck.y(x), 5);
    }
    game.state.flags.bridge = 1;
    ground.refresh();
    const mx = (deck.x0 + deck.x1) / 2;
    expect(ground.blocked(mx, deck.z, PLAYER_RADIUS)).toBe(false);
    expect(ground.onPath(mx, deck.z)).toBe(true);
  });

  it('landingSpot findet für die Schnellreise den nächsten begehbaren Platz, auch weit draußen im Meer', () => {
    const { game, ground } = setup();
    const o = homeOrigin();
    const p = game.state.player;
    expect(landingSpot(ground, p, PLAYER_RADIUS)).toEqual({ x: p.x, z: p.z });
    // mitten im tiefen Meer hinter der Grenze: landet am Strand dahinter
    const sea = { x: WORLD_HALF - 200 - o.x, z: 5000 - o.z };
    expect(ground.blocked(sea.x, sea.z, PLAYER_RADIUS)).toBe(true);
    const out = landingSpot(ground, sea, PLAYER_RADIUS)!;
    expect(out).not.toBeNull();
    expect(ground.blocked(out.x, out.z, PLAYER_RADIUS)).toBe(false);
    expect(Math.hypot(out.x - sea.x, out.z - sea.z)).toBeLessThan(800);
  });

  it('freeSpotNear schiebt eine eingebaute Figur an den nächsten freien Platz', () => {
    const { game, ground } = setup();
    const house = game.state.buildings.find((b) => b.type === 'house')!;
    const hp = buildingPlacement(house, game.state.seed);
    const out = freeSpotNear(ground, { x: hp.x, z: hp.z }, PLAYER_RADIUS);
    expect(ground.blocked(out.x, out.z, PLAYER_RADIUS)).toBe(false);
    expect(Math.hypot(out.x - hp.x, out.z - hp.z)).toBeLessThan(4);
    // freie Figuren bleiben, wo sie sind
    const p = game.state.player;
    expect(freeSpotNear(ground, p, PLAYER_RADIUS)).toEqual({ x: p.x, z: p.z });
    // nach dem Bauen auf ihrem Platz wird sie hinausgeschoben
    game.state.buildings.push({ ...house, id: 9999, i: Math.floor(p.x / 2 + 32) - 1, j: Math.floor(p.z / 2 + 32) - 1 });
    ground.refresh();
    expect(ground.blocked(p.x, p.z, PLAYER_RADIUS)).toBe(true);
    const moved = freeSpotNear(ground, p, PLAYER_RADIUS);
    expect(ground.blocked(moved.x, moved.z, PLAYER_RADIUS)).toBe(false);
  });
});

describe('Dorfplatz und Kamera-Hindernisse', () => {
  it('Laternen, Anschlagbrett und Kübel auf dem Platz sind fest, das Pflaster dazwischen frei', () => {
    const { game, ground } = setup();
    const plaza = game.state.buildings.find((b) => b.type === 'plaza')!;
    const p = buildingPlacement(plaza, game.state.seed);
    const world = (lx: number, lz: number) => ({
      x: p.x + lx * Math.cos(p.rot) + lz * Math.sin(p.rot),
      z: p.z - lx * Math.sin(p.rot) + lz * Math.cos(p.rot),
    });
    for (const o of plazaObstacles(tierFor(plaza.level))) {
      const w = world(o.x, o.z);
      expect(ground.blocked(w.x, w.z, 0.1), `Hindernis bei ${o.x}, ${o.z}`).toBe(true);
    }
    const board = world(-2.15, -2.15);
    expect(ground.blocked(board.x, board.z, PLAYER_RADIUS)).toBe(true);
    const free = world(0, 2.2);
    expect(ground.blocked(free.x, free.z, PLAYER_RADIUS)).toBe(false);
  });

  it('Baumstämme und die Linde halten die Kamera auf, darüber ist frei', () => {
    const { game, ground } = setup();
    const tree = game.state.trees[0];
    const tp = treePlacement(tree, game.state.seed);
    const y = worldHeight(tp.x, tp.z, game.state.seed);
    const from = new Vector3(tp.x - 4, y + 1.5, tp.z);
    const hit = ground.cameraHit(from, new Vector3(tp.x + 4, y + 1.5, tp.z));
    expect(hit).toBeGreaterThan(3);
    expect(hit).toBeLessThan(4);
    expect(ground.cameraHit(new Vector3(tp.x - 4, y + 12, tp.z), new Vector3(tp.x + 4, y + 12, tp.z))).toBe(Infinity);
    const plaza = game.state.buildings.find((b) => b.type === 'plaza')!;
    const pp = buildingPlacement(plaza, game.state.seed);
    const linden = ground.cameraHit(new Vector3(pp.x, pp.y + 2, pp.z + 6), new Vector3(pp.x, pp.y + 2, pp.z - 6));
    expect(linden).toBeLessThan(6);
    expect(linden).toBeGreaterThan(4.5);
  });
});
