import { describe, expect, it } from 'vitest';
import { MAX_LEVEL, levelFromXp, skillMultiplier, totalXpForLevel, xpToNext } from '../../src/core/progression';

describe('progression curve', () => {
  it('first level needs 20 XP', () => {
    expect(xpToNext(1)).toBe(20);
  });

  it('matches the spec formula', () => {
    for (const l of [2, 10, 100, 500, 999]) {
      expect(xpToNext(l)).toBe(Math.floor(20 * Math.pow(l, 1.55) * Math.pow(1.0035, l)));
    }
  });

  it('is strictly increasing up to level 999', () => {
    for (let l = 1; l < 999; l++) expect(xpToNext(l + 1)).toBeGreaterThan(xpToNext(l));
  });

  it('levelFromXp inverts totalXpForLevel', () => {
    for (const n of [1, 2, 10, 100, 999, 1000]) {
      expect(levelFromXp(totalXpForLevel(n)).level).toBe(n);
    }
    expect(levelFromXp(totalXpForLevel(10) - 1).level).toBe(9);
  });

  it('caps at the max level', () => {
    expect(MAX_LEVEL).toBe(1000);
    const top = levelFromXp(1e300);
    expect(top.level).toBe(1000);
    expect(top.progress).toBe(1);
    expect(Number.isFinite(totalXpForLevel(1000))).toBe(true);
  });

  it('reports progress inside a level', () => {
    const half = totalXpForLevel(5) + Math.floor(xpToNext(5) / 2);
    const p = levelFromXp(half);
    expect(p.level).toBe(5);
    expect(p.progress).toBeGreaterThan(0.45);
    expect(p.progress).toBeLessThan(0.55);
  });

  it('skill multiplier grows 1 % per level', () => {
    expect(skillMultiplier(1)).toBe(1);
    expect(skillMultiplier(101)).toBeCloseTo(2, 10);
  });
});
