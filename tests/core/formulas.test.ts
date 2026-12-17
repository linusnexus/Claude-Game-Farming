import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data';
import {
  buildingCost,
  buildingSpeed,
  constructionTime,
  housingAt,
  storageCapacity,
  workerSlots,
} from '../../src/core/formulas';

describe('building formulas', () => {
  it('level 1 cost equals the base cost', () => {
    expect(buildingCost(BUILDINGS.house, 1)).toEqual(BUILDINGS.house.cost);
  });

  it('upgrade cost follows base · L^1.8 · 1.004^L and grows', () => {
    const c2 = buildingCost(BUILDINGS.house, 2);
    expect(c2.wood).toBe(Math.round(20 * Math.pow(2, 1.8) * Math.pow(1.004, 2)));
    let prev = 0;
    for (let l = 2; l <= 1000; l += 37) {
      const w = buildingCost(BUILDINGS.house, l).wood!;
      expect(w).toBeGreaterThan(prev);
      expect(Number.isFinite(w)).toBe(true);
      prev = w;
    }
  });

  it('speed is L^0.6', () => {
    expect(buildingSpeed(1)).toBe(1);
    expect(buildingSpeed(32)).toBeCloseTo(Math.pow(32, 0.6), 10);
  });

  it('construction time grows with level and decorations are instant', () => {
    expect(constructionTime(BUILDINGS.house, 1)).toBe(20);
    expect(constructionTime(BUILDINGS.house, 10)).toBeCloseTo(20 * Math.pow(10, 0.85), 6);
    expect(constructionTime(BUILDINGS.path_dirt, 1)).toBe(0);
  });

  it('worker slots and housing grow with level', () => {
    expect(workerSlots(BUILDINGS.sawmill, 1)).toBe(2);
    expect(workerSlots(BUILDINGS.sawmill, 11)).toBe(3);
    expect(workerSlots(BUILDINGS.sawmill, 1000)).toBe(6);
    expect(workerSlots(BUILDINGS.house, 50)).toBe(0);
    expect(housingAt(BUILDINGS.house, 1)).toBe(2);
    expect(housingAt(BUILDINGS.house, 6)).toBe(3);
    expect(housingAt(BUILDINGS.sawmill, 6)).toBe(0);
  });

  it('storage capacity = 150 + 50·townhall + Σ 200·L^0.85 + bonus', () => {
    expect(storageCapacity(1, [], 0)).toBe(200);
    expect(storageCapacity(2, [1, 3], 10)).toBe(150 + 100 + 200 + Math.round(200 * Math.pow(3, 0.85)) + 10);
  });
});
