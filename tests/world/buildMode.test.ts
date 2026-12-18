import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, type Ray } from 'three';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { canPlace, footprint } from '../../src/core/actions';
import { BUILDINGS } from '../../src/data';
import { GRID, TILE, HALF } from '../../src/core/worldgen';
import { BuildMode } from '../../src/world/interact/BuildMode';

const T0 = Date.UTC(2026, 11, 17, 12);
const W = 800;
const H = 600;

function setup(pick: (ray: Ray) => number | null = () => null) {
  const game = new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 }));
  game.state.resources.wood = 999;
  game.state.resources.stone = 999;
  game.state.resources.coins = 9999;
  const camera = new PerspectiveCamera(50, W / H, 0.1, 2000);
  const look = (i: number, j: number) => {
    const x = (i + 0.5 - HALF) * TILE;
    const z = (j + 0.5 - HALF) * TILE;
    camera.position.set(x, 60, z + 0.001);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld(true);
  };
  const mode = new BuildMode(game, {
    camera,
    viewport: () => ({ w: W, h: H }),
    pickBuilding: pick,
    placementOf: () => null,
    groundHeight: () => 0,
  });
  mode.setActive(true);
  return { game, camera, look, mode };
}

function freeSpot(g: Game, type: string): [number, number] {
  const [w, d] = footprint(BUILDINGS[type], 0);
  for (let j = 2; j < GRID - 2; j++)
    for (let i = 2; i < GRID - 2; i++) {
      const ci = i - Math.floor((w - 1) / 2);
      const cj = j - Math.floor((d - 1) / 2);
      if (canPlace(g, type, ci, cj, 0).ok) return [i, j];
    }
  throw new Error('kein Platz');
}

describe('Bau-Modus', () => {
  it('neues Gebäude erscheint in der Bildmitte', () => {
    const { mode, look } = setup();
    look(20, 24);
    mode.begin('house');
    const [w, d] = footprint(BUILDINGS.house, 0);
    expect(mode.placement.state).toMatchObject({ type: 'house', i: 20 - Math.floor((w - 1) / 2), j: 24 - Math.floor((d - 1) / 2) });
    expect(mode.group.visible).toBe(true);
  });

  it('Antippen (Touch) verschiebt nur, Klicken (Maus) baut gleich', () => {
    const { game, mode, look } = setup();
    const [ti, tj] = freeSpot(game, 'house');
    look(ti, tj);
    mode.begin('house');
    const before = game.state.buildings.length;
    mode.tap(W / 2, H / 2, 'touch');
    expect(game.state.buildings.length).toBe(before);
    expect(mode.placement.state!.ok).toBe(true);
    const results: boolean[] = [];
    mode.onResult((r) => results.push(r.ok));
    mode.tap(W / 2, H / 2, 'mouse');
    expect(game.state.buildings.length).toBe(before + 1);
    expect(results).toEqual([true]);
    expect(mode.placement.state).toBeNull();
  });

  it('Bestätigen über die Oberfläche baut an der Stelle des Geists', () => {
    const { game, mode, look } = setup();
    const [ti, tj] = freeSpot(game, 'house');
    look(ti, tj);
    mode.begin('house');
    const r = mode.confirm();
    expect(r.ok).toBe(true);
    expect(game.state.buildings.at(-1)!.type).toBe('house');
  });

  it('ohne Geist wählt Antippen ein Gebäude aus, daneben hebt es die Auswahl auf', () => {
    let hit: number | null = 7;
    const { game, mode, look } = setup(() => hit);
    const hall = game.state.buildings.find((b) => b.type === 'townhall')!;
    hit = hall.id;
    look(10, 10);
    const seen: (number | null)[] = [];
    mode.onState((s) => seen.push(s.selected));
    mode.tap(W / 2, H / 2, 'touch');
    expect(mode.selected).toBe(hall.id);
    hit = null;
    mode.tap(W / 2, H / 2, 'touch');
    expect(mode.selected).toBeNull();
    expect(seen).toEqual([hall.id, null]);
  });

  it('Tasten: R dreht, Esc bricht ab und hebt dann die Auswahl auf', () => {
    const { game, mode, look } = setup(() => null);
    look(20, 20);
    mode.begin('house');
    expect(mode.key('KeyR')).toBe(true);
    expect(mode.placement.state!.rot).toBe(1);
    expect(mode.key('Escape')).toBe(true);
    expect(mode.placement.state).toBeNull();
    mode.select(game.state.buildings[0].id);
    expect(mode.key('Escape')).toBe(true);
    expect(mode.selected).toBeNull();
    expect(mode.key('Escape')).toBe(false);
  });

  it('Abreißen entfernt das gewählte Gebäude und hebt die Auswahl auf', () => {
    const { game, mode, look } = setup();
    const [ti, tj] = freeSpot(game, 'house');
    look(ti, tj);
    mode.begin('house');
    mode.confirm();
    const b = game.state.buildings.at(-1)!;
    mode.select(b.id);
    const r = mode.demolish(b.id);
    expect(r.ok).toBe(true);
    expect(game.state.buildings.some((x) => x.id === b.id)).toBe(false);
    expect(mode.selected).toBeNull();
  });

  it('Die Dorfhalle lässt sich nicht abreißen – mit Grund', () => {
    const { game, mode } = setup();
    const hall = game.state.buildings.find((b) => b.type === 'townhall')!;
    const r = mode.demolish(hall.id);
    expect(r.ok).toBe(false);
    expect(game.state.buildings.some((x) => x.id === hall.id)).toBe(true);
  });

  it('Verlassen des Bau-Modus beendet Platzieren und Auswahl und versteckt den Geist', () => {
    const { game, mode, look } = setup();
    look(20, 20);
    mode.begin('house');
    mode.setActive(false);
    expect(mode.placement.state).toBeNull();
    mode.setActive(true);
    mode.select(game.state.buildings[0].id);
    mode.setActive(false);
    expect(mode.selected).toBeNull();
    expect(mode.group.visible).toBe(false);
  });
});
