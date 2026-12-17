import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import { GRID, HALF, TILE, generateWorld, riverInfo, worldHeight } from '../../src/core/worldgen';
import { bridgeDeck, buildBridgeGeometry, deckHeightAt } from '../../src/world/terrain/Bridge';

const tris = (g: BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

describe('Die alte Brücke', () => {
  for (const seed of [4711, 99]) {
    it(`Brückendeck liegt auf beiden Ufern auf und wölbt sich über den Fluss (Seed ${seed})`, () => {
      const map = generateWorld(seed);
      const b = map.bridge;
      const deck = bridgeDeck(map);
      expect(deck.x0).toBeCloseTo((b.i - HALF) * TILE);
      expect(deck.x1).toBeCloseTo((b.i + b.len - HALF) * TILE);
      expect(deck.z).toBeCloseTo((b.j - HALF) * TILE + TILE / 2);
      for (const x of [deck.x0 + 0.3, deck.x1 - 0.3]) {
        const ground = worldHeight(x, deck.z, seed);
        expect(deck.y(x)).toBeGreaterThan(ground - 0.05);
        expect(deck.y(x)).toBeLessThan(ground + 0.45);
      }
      const mid = (deck.x0 + deck.x1) / 2;
      expect(deck.y(mid)).toBeGreaterThan(riverInfo(mid, deck.z, seed).level + 0.8);
      expect(deckHeightAt(deck, mid, deck.z + 0.6)).toBeCloseTo(deck.y(mid));
      expect(deckHeightAt(deck, mid, deck.z + deck.width)).toBeNull();
      expect(deckHeightAt(deck, deck.x1 + 1, deck.z)).toBeNull();
      // alle Brückenkacheln liegen in Reihe b.j
      expect(Math.floor(deck.z / TILE) + HALF).toBe(b.j);
      expect(b.i + b.len).toBeLessThanOrEqual(GRID);
    });
  }

  it('morsch vor der Reparatur (Lücke, fehlende Bretter, keine Laternen), danach heil mit Laternen', () => {
    const map = generateWorld(4711);
    const deck = bridgeDeck(map);
    const broken = buildBridgeGeometry(map, false, 0);
    const fixed = buildBridgeGeometry(map, true, 0);
    expect(broken.info.gap).not.toBeNull();
    const [g0, g1] = broken.info.gap!;
    expect(g0).toBeLessThan((deck.x0 + deck.x1) / 2);
    expect(g1).toBeGreaterThan((deck.x0 + deck.x1) / 2);
    expect(fixed.info.gap).toBeNull();
    expect(fixed.info.planks).toBeGreaterThan(broken.info.planks);
    expect(fixed.info.lanterns).toBeGreaterThanOrEqual(2);
    expect(broken.info.lanterns).toBe(0);
    expect(fixed.glow).toBeDefined();
    expect(broken.glow).toBeUndefined();
    // gleiche Eingabe → gleiche Form
    expect(tris(buildBridgeGeometry(map, false, 0).main)).toBe(tris(broken.main));
    // innerhalb des Brückenstreifens, Pfeiler reichen bis ins Flussbett
    for (const g of [broken.main, fixed.main]) {
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      expect(bb.min.x).toBeGreaterThan(deck.x0 - 1.6);
      expect(bb.max.x).toBeLessThan(deck.x1 + 1.6);
      expect(bb.min.z).toBeGreaterThan(deck.z - 2.2);
      expect(bb.max.z).toBeLessThan(deck.z + 2.2);
      expect(bb.min.y).toBeLessThan(-0.8);
    }
    // sparsame Form für die Ferne
    expect(tris(buildBridgeGeometry(map, true, 1).main)).toBeLessThan(tris(fixed.main));
  });
});
