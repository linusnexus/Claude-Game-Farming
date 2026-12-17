// Level-Kurve für Dorflevel und alle Fähigkeiten (bis 1000).
import type { SkillId } from './types';

export const MAX_LEVEL = 1000;

/** XP vom Level `level` zum nächsten: floor(20 · L^1.55 · 1.0035^L) */
export function xpToNext(level: number): number {
  if (level >= MAX_LEVEL) return Infinity;
  const l = Math.max(1, Math.floor(level));
  return Math.floor(20 * Math.pow(l, 1.55) * Math.pow(1.0035, l));
}

/** CUM[L] = gesamte XP, um Level L zu erreichen (CUM[1] = 0) */
const CUM: Float64Array = (() => {
  const t = new Float64Array(MAX_LEVEL + 1);
  t[0] = 0;
  t[1] = 0;
  for (let l = 1; l < MAX_LEVEL; l++) t[l + 1] = t[l] + xpToNext(l);
  return t;
})();

export function totalXpForLevel(level: number): number {
  const l = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  return CUM[l];
}

export interface LevelInfo {
  level: number;
  /** XP innerhalb des aktuellen Levels */
  into: number;
  /** XP bis zum nächsten Level (0 auf Maximallevel) */
  needed: number;
  /** 0..1 */
  progress: number;
}

export function levelFromXp(xp: number): LevelInfo {
  if (!(xp > 0)) return { level: 1, into: 0, needed: xpToNext(1), progress: 0 };
  if (xp >= CUM[MAX_LEVEL]) return { level: MAX_LEVEL, into: 0, needed: 0, progress: 1 };
  let lo = 1;
  let hi = MAX_LEVEL;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (CUM[mid] <= xp) lo = mid;
    else hi = mid - 1;
  }
  const needed = xpToNext(lo);
  const into = xp - CUM[lo];
  return { level: lo, into, needed, progress: Math.min(1, into / needed) };
}

/** +1 % je Level */
export function skillMultiplier(level: number): number {
  return 1 + 0.01 * (level - 1);
}

/** Aktuelles Dorflevel eines Spielstands */
export function villageLevel(state: { villageXp: number }): number {
  return levelFromXp(state.villageXp).level;
}

/** Aktuelles Level einer Fähigkeit */
export function skillLevel(state: { skillsXp: Partial<Record<SkillId, number>> }, id: SkillId): number {
  return levelFromXp(state.skillsXp[id] ?? 0).level;
}
