import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { findInteraction, interactionLabel, nearbyInteractions, performInteraction, type Interaction } from '../../src/world/interact/Interactions';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { regionUnlockedAt } from '../../src/core/placement';
import { TREE_SPECIES } from '../../src/data/trees';
import { CROPS } from '../../src/data/crops';
import { treePlacement } from '../../src/world/vegetation/Forest';
import { rockPlacement } from '../../src/world/terrain/Boulders';
import { buildingPlacement } from '../../src/world/buildings/BuildingLayer';

const at = (kind: Interaction['kind'], id: number, x: number, z: number, reach = 2): Interaction => ({
  kind,
  id,
  label: interactionLabel(kind, `Ding ${id}`),
  pos: new Vector3(x, 0, z),
  reach,
});

describe('Interaktion', () => {
  // Figur bei (0, 0), schaut nach Norden (−z: heading π)
  const player = { x: 0, z: 0, heading: Math.PI };

  it('das nächste Ziel vor der Figur gewinnt', () => {
    const near = at('tree', 1, 0.2, -1.2);
    const far = at('rock', 2, 0, -1.9);
    const behind = at('field', 3, 0, 0.9);
    expect(findInteraction([far, behind, near], player)).toBe(near);
    // was hinter der Figur liegt, zählt nicht, auch wenn es näher ist
    expect(findInteraction([behind, far], player)).toBe(far);
  });

  it('nichts außerhalb der Reichweite', () => {
    expect(findInteraction([at('tree', 1, 0, -2.5, 2)], player)).toBeNull();
    expect(findInteraction([], player)).toBeNull();
  });

  it('ganz nah zählt auch seitlich', () => {
    const side = at('rock', 4, 0.5, 0.05, 1.6);
    expect(findInteraction([side], player)).toBe(side);
  });

  it('Beschriftung „Eintreten · Wohnhaus“', () => {
    expect(interactionLabel('door', 'Wohnhaus')).toBe('Eintreten · Wohnhaus');
    expect(interactionLabel('tree', 'Eiche')).toBe('Fällen · Eiche');
  });
});

describe('Interaktion im Dorf', () => {
  const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);
  const setup = () => new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 }));

  it('ein ausgewachsener Baum vor der Figur bietet „Fällen“ an, die Aktion fällt ihn', () => {
    const game = setup();
    const tree = game.state.trees.find((t) => t.growth >= 1 && regionUnlockedAt(game.state, game.map, t.i, t.j))!;
    const p = treePlacement(tree, game.state.seed);
    // südlich davor, Blick nach Norden
    const player = { x: p.x, z: p.z + 1.0, heading: Math.PI };
    const found = findInteraction(nearbyInteractions(game, player.x, player.z), player)!;
    expect(found.kind).toBe('tree');
    expect(found.id).toBe(tree.id);
    expect(found.label).toBe(`Fällen · ${TREE_SPECIES[tree.species].name}`);
    expect(performInteraction(game, found)).toEqual({ ok: true });
    expect(game.state.trees.some((t) => t.id === tree.id)).toBe(false);
  });

  it('Felsen bieten „Abbauen“, reife Felder „Ernten“ – unreife nichts', () => {
    const game = setup();
    const rock = game.state.rocks.find((r) => regionUnlockedAt(game.state, game.map, r.i, r.j))!;
    const rp = rockPlacement(rock, game.state.seed);
    const atRock = nearbyInteractions(game, rp.x, rp.z + 1.5).find((c) => c.kind === 'rock' && c.id === rock.id)!;
    expect(atRock.label).toBe('Abbauen · Felsbrocken');
    const field = game.state.buildings.find((b) => b.type === 'field')!;
    const fp = buildingPlacement(field, game.state.seed);
    field.crop = { id: Object.keys(CROPS)[0], growth: 0.5 };
    expect(nearbyInteractions(game, fp.x, fp.z + 2.5).some((c) => c.kind === 'field')).toBe(false);
    field.crop.growth = 1;
    const ripe = nearbyInteractions(game, fp.x, fp.z + 2.5).find((c) => c.kind === 'field')!;
    expect(ripe.label).toBe(`Ernten · ${CROPS[field.crop.id].name}`);
    expect(findInteraction([ripe], { x: fp.x, z: fp.z + 2.4, heading: Math.PI })).toBe(ripe);
  });

  it('in noch gesperrten Gegenden: Ziel wird angeboten (gekennzeichnet), die Aktion erklärt, warum es nicht geht', () => {
    const game = setup();
    const tree = game.state.trees.find((t) => t.growth >= 1 && !regionUnlockedAt(game.state, game.map, t.i, t.j))!;
    const p = treePlacement(tree, game.state.seed);
    const player = { x: p.x, z: p.z + 1.0, heading: Math.PI };
    const found = findInteraction(nearbyInteractions(game, player.x, player.z), player)!;
    expect(found.kind).toBe('tree');
    expect(found.id).toBe(tree.id);
    expect(found.locked).toBe(true);
    expect(found.label).toMatch(/gesperrt/);
    const r = performInteraction(game, found)!;
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.reason).toMatch(/erschlossen/);
    expect(game.state.trees.some((t) => t.id === tree.id)).toBe(true);
  });

  it('weit Entferntes taucht gar nicht erst auf', () => {
    const game = setup();
    expect(nearbyInteractions(game, 500, 500)).toEqual([]);
  });
});
