import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  BUILDINGS,
  CHARACTERS,
  CROPS,
  FIRST_NAMES,
  GOAL_TEMPLATES,
  ORDER_POOL,
  RECIPES,
  REGIONS,
  RESOURCES,
  SKILL_IDS,
  SPECIES,
  TRAITS,
  WISH_TEMPLATES,
  validateContent,
} from '../../src/data';

describe('content database', () => {
  it('validateContent returns no errors', () => {
    expect(validateContent()).toEqual([]);
  });

  it('every recipe input and output is a known resource', () => {
    for (const r of Object.values(RECIPES)) {
      for (const id of [...Object.keys(r.inputs), ...Object.keys(r.outputs)]) {
        expect(RESOURCES[id], `${r.id} → ${id}`).toBeDefined();
      }
    }
  });

  it('every building recipe exists and points back to the building', () => {
    for (const b of Object.values(BUILDINGS)) {
      for (const rid of b.recipes) {
        expect(RECIPES[rid], `${b.id} → ${rid}`).toBeDefined();
        expect(RECIPES[rid].building).toBe(b.id);
      }
    }
  });

  it('every crop produces a known resource', () => {
    for (const c of Object.values(CROPS)) expect(RESOURCES[c.resource]).toBeDefined();
  });

  it('has the planned amount of content', () => {
    expect(SKILL_IDS.length).toBe(14);
    expect(Object.keys(RESOURCES).length).toBeGreaterThanOrEqual(38);
    const buildings = Object.values(BUILDINGS);
    expect(buildings.filter((b) => b.category !== 'decoration').length).toBeGreaterThanOrEqual(25);
    expect(buildings.filter((b) => b.category === 'decoration').length).toBeGreaterThanOrEqual(12);
    expect(Object.keys(RECIPES).length).toBeGreaterThanOrEqual(25);
    expect(Object.keys(CROPS).length).toBeGreaterThanOrEqual(11);
    expect(Object.keys(REGIONS).length).toBe(7);
    expect(Object.keys(SPECIES).length).toBeGreaterThanOrEqual(40);
    expect(FIRST_NAMES.length).toBeGreaterThanOrEqual(60);
    expect(TRAITS.length).toBeGreaterThanOrEqual(12);
    expect(ORDER_POOL.length).toBeGreaterThanOrEqual(20);
    expect(GOAL_TEMPLATES.length).toBeGreaterThanOrEqual(8);
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(10);
    expect(WISH_TEMPLATES.length).toBeGreaterThanOrEqual(8);
    expect(Object.keys(CHARACTERS)).toEqual(expect.arrayContaining(['tomas', 'mira', 'lio', 'elda']));
  });

  it('region rects are inside the 64×64 grid and do not overlap', () => {
    const owner = new Map<number, string>();
    for (const r of Object.values(REGIONS)) {
      const [i0, j0, i1, j1] = r.rect;
      expect(i0).toBeGreaterThanOrEqual(0);
      expect(j0).toBeGreaterThanOrEqual(0);
      expect(i1).toBeLessThanOrEqual(63);
      expect(j1).toBeLessThanOrEqual(63);
      expect(i0).toBeLessThanOrEqual(i1);
      expect(j0).toBeLessThanOrEqual(j1);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const k = j * 64 + i;
          expect(owner.get(k), `${r.id} overlaps ${owner.get(k)} at ${i},${j}`).toBeUndefined();
          owner.set(k, r.id);
        }
    }
  });

  it('species hours are valid clock hours', () => {
    for (const s of Object.values(SPECIES)) {
      expect(s.hours[0]).toBeGreaterThanOrEqual(0);
      expect(s.hours[1]).toBeLessThanOrEqual(24);
      expect(s.seasons.length).toBeGreaterThan(0);
    }
  });
});
