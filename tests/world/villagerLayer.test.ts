import { describe, expect, it } from 'vitest';
import { Box3, Ray, Vector3 } from 'three';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { EPOCH, clockAt, type Clock } from '../../src/core/clock';
import { GRID, worldToTile } from '../../src/core/worldgen';
import { QUALITY } from '../../src/world/quality';
import { Environment } from '../../src/world/env/Environment';
import { BuildingLayer } from '../../src/world/buildings/BuildingLayer';
import { VillagerLayer } from '../../src/world/characters/VillagerLayer';
import { buildCostGrid, goalFor } from '../../src/world/characters/routine';

const SEED = 4711;
const at = (hour: number, day = 2): Clock => clockAt(EPOCH + (day * 1440 + hour * 60) * 1000);

function setup() {
  const game = new Game(newGame({ playerName: 'Test', villageName: 'Tal', seed: SEED, now: EPOCH }));
  const env = new Environment();
  const buildings = new BuildingLayer(env, game, QUALITY.low);
  buildings.sync();
  const field = game.state.buildings.find((b) => b.type === 'field')!;
  const farmer = game.state.villagers[0];
  farmer.job = field.id;
  field.workers = [farmer.id];
  const layer = new VillagerLayer(env, game, buildings, QUALITY.low);
  const camera = new Vector3(0, 40, 40);
  return { game, buildings, layer, field, farmer, camera };
}

function run(layer: VillagerLayer, clock: Clock, camera: Vector3, seconds: number, dt = 0.1): void {
  for (let t = 0; t < seconds; t += dt) layer.update(dt, clock, camera);
}

describe('Bewohner in der Welt', () => {
  it('erscheinen beim Laden gleich an ihrem Ziel: der Bauer am Feld, nachts sind alle im Haus', () => {
    const { layer, buildings, field, farmer, camera, game } = setup();
    run(layer, at(10), camera, 0.5);
    expect(layer.count).toBe(game.state.villagers.length);
    const p = layer.positionOf(farmer.id)!;
    const door = buildings.doorOf(field.id)!;
    expect(Math.hypot(p.x - door.x, p.z - door.z)).toBeLessThan(3);
    expect(layer.activityOf(farmer.id)).toBe('work');

    const night = setup();
    run(night.layer, at(23.5), night.camera, 0.5);
    expect(night.layer.visibleCount).toBe(0);
  });

  it('gehen am Abend auf erlaubten Kacheln zum Treffpunkt und unterhalten sich dort', () => {
    const { layer, game, farmer, camera } = setup();
    run(layer, at(16.5), camera, 0.5);
    const start = layer.positionOf(farmer.id)!.clone();
    const cost = buildCostGrid(game.map, game.state);
    const evening = at(19);
    let walked = false;
    for (let t = 0; t < 90; t += 0.1) {
      layer.update(0.1, evening, camera);
      const p = layer.positionOf(farmer.id)!;
      const [i, j] = worldToTile(p.x, p.z);
      expect(Number.isFinite(cost[j * GRID + i]), `Kachel ${i},${j} gesperrt`).toBe(true);
      if (layer.activityOf(farmer.id) === 'walk') walked = true;
    }
    expect(walked).toBe(true);
    const end = layer.positionOf(farmer.id)!;
    expect(end.distanceTo(start)).toBeGreaterThan(2);
    expect(layer.activityOf(farmer.id)).toBe('talk');
    // Füße auf dem Boden
    expect(Math.abs(end.y - layer.groundAt(end.x, end.z))).toBeLessThan(0.05);
  });

  it('auf dem Dorfplatz stehen sie im Kreis um die Linde, nicht vor dem Platz', () => {
    const { layer, game, camera, buildings } = setup();
    const plaza = game.state.buildings.find((b) => b.type === 'plaza')!;
    const c = buildings.placementOf(plaza.id)!;
    const clock = at(19.5);
    run(layer, clock, camera, 1);
    const there = game.state.villagers.filter((v) => goalFor(v, game.state, 'social', clock.day).building === plaza.id);
    expect(there.length).toBeGreaterThan(0);
    for (const v of there) {
      const p = layer.positionOf(v.id)!;
      expect(layer.activityOf(v.id)).toBe('talk');
      // nicht im Stamm der Linde, aber auf dem Pflaster (3×3 Kacheln = 6×6 u)
      // im freien Ring des Platz-Modells: vor der Rundbank, nicht in den Bänken und Kübeln an den Ecken
      const r = Math.hypot(p.x - c.x, p.z - c.z);
      expect(r).toBeGreaterThan(1.6);
      expect(r).toBeLessThan(2.3);
    }
  });

  it('Beine und Arme schwingen beim Gehen', () => {
    const { layer, farmer, camera } = setup();
    run(layer, at(16.5), camera, 0.5);
    const evening = at(19);
    const swings = new Set<string>();
    for (let t = 0; t < 6; t += 0.1) {
      layer.update(0.1, evening, camera);
      const legL = layer.meshOf(farmer.id)!.skeleton.getBoneByName('legL')!;
      if (layer.activityOf(farmer.id) === 'walk') swings.add(legL.rotation.x.toFixed(2));
    }
    expect(swings.size).toBeGreaterThan(5);
  });

  it('Auswahl per Strahl trifft den Bewohner, daneben nichts', () => {
    const { layer, farmer, camera } = setup();
    run(layer, at(10), camera, 0.5);
    const p = layer.positionOf(farmer.id)!;
    const eye = new Vector3(p.x + 6, p.y + 4, p.z + 6);
    const chest = new Vector3(p.x, p.y + 0.55, p.z);
    expect(layer.pick(new Ray(eye, chest.clone().sub(eye).normalize()))).toBe(farmer.id);
    const away = new Vector3(p.x + 3, p.y + 0.55, p.z - 3);
    expect(layer.pick(new Ray(eye, away.sub(eye).normalize()))).toBeNull();
  });

  it('Bewohner sind kleiner als die Häuser: etwa 1,1 Einheiten groß', () => {
    const { layer, farmer, camera } = setup();
    run(layer, at(10), camera, 0.3);
    const mesh = layer.meshOf(farmer.id)!;
    mesh.updateMatrixWorld(true);
    const box = new Box3().setFromObject(mesh, true);
    const h = (box.max.y - box.min.y) / Math.min(1.3, Math.max(0.7, farmer.appearance.height || 1));
    expect(h).toBeGreaterThan(1.0);
    expect(h).toBeLessThan(1.2);
  });

  it('neue Bewohner kommen dazu, ferne werden ausgeblendet', () => {
    const { layer, game, camera } = setup();
    run(layer, at(10), camera, 0.5);
    const before = layer.count;
    const copy = { ...game.state.villagers[1], id: game.state.nextId++, name: 'Neu', home: null, job: null };
    game.state.villagers.push(copy);
    layer.sync();
    run(layer, at(10), camera, 0.5);
    expect(layer.count).toBe(before + 1);
    const far = new Vector3(2000, 300, 2000);
    run(layer, at(10), far, 0.3);
    expect(layer.visibleCount).toBe(0);
    layer.dispose();
  });
});
