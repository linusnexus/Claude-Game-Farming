// Freischaltungen und Bedingungen (für Gebäude, Pflanzen, Rezepte, Story-Ziele).
import { BUILDINGS, CROPS, RECIPES } from '../data';
import type { Condition, GameState, Unlock } from './types';
import { getModifiers } from './modifiers';
import { skillLevel, villageLevel } from './progression';
import { computeHarmony } from './harmony';
import { generateWorld } from './worldgen';
import { clockAt } from './clock';
import { isComplete } from './buildingState';

export type UnlockKind = 'building' | 'crop' | 'recipe' | 'research';

export function unlockMet(state: GameState, u: Unlock | undefined): boolean {
  if (!u) return true;
  if (u.villageLevel !== undefined && villageLevel(state) < u.villageLevel) return false;
  if (u.research && !state.research.done.includes(u.research)) return false;
  if (u.chapter && !state.story.done.includes(u.chapter)) return false;
  if (u.skill && skillLevel(state, u.skill[0]) < u.skill[1]) return false;
  return true;
}

/** Kurzer Hinweis, was zum Freischalten fehlt (z. B. „Dorflevel 4“). */
export function unlockHint(u: Unlock | undefined): string {
  if (!u) return '';
  const parts: string[] = [];
  if (u.villageLevel !== undefined && u.villageLevel > 1) parts.push(`Dorflevel ${u.villageLevel}`);
  if (u.research) parts.push('Forschung');
  if (u.chapter) parts.push('Geschichte');
  if (u.skill) parts.push(`Fähigkeit Level ${u.skill[1]}`);
  return parts.join(', ');
}

function unlockOf(kind: UnlockKind, id: string): Unlock | undefined | null {
  if (kind === 'building') return BUILDINGS[id] ? BUILDINGS[id].unlock : null;
  if (kind === 'crop') return CROPS[id] ? CROPS[id].unlock : null;
  if (kind === 'recipe') return RECIPES[id] ? RECIPES[id].unlock : null;
  return null;
}

export function isUnlocked(state: GameState, kind: UnlockKind, id: string): boolean {
  const key = `${kind}:${id}`;
  if (state.unlocks.includes(key) || getModifiers(state).unlocks.has(key)) return true;
  const u = unlockOf(kind, id);
  if (u === null) return false;
  return unlockMet(state, u);
}

export function lockReason(state: GameState, kind: UnlockKind, id: string): string | null {
  if (isUnlocked(state, kind, id)) return null;
  const hint = unlockHint(unlockOf(kind, id) ?? undefined);
  return hint ? `Noch nicht freigeschaltet (${hint}).` : 'Noch nicht freigeschaltet.';
}

export interface Progress {
  done: boolean;
  value: number;
  target: number;
}

function prog(value: number, target: number): Progress {
  return { done: value >= target, value, target };
}

/** Bereits berechnete Werte (z. B. Harmonie aus dem Simulations-Zwischenspeicher) */
export interface KnownValues {
  harmony?: number;
}

/** Wertet eine Bedingung aus: erfüllt?, aktueller Wert, Zielwert. */
export function evaluate(state: GameState, cond: Condition, known: KnownValues = {}): Progress {
  switch (cond.kind) {
    case 'villageLevel':
      return prog(villageLevel(state), cond.min);
    case 'chapterDone':
      return prog(state.story.done.includes(cond.id) ? 1 : 0, 1);
    case 'season':
      return prog(clockAt(state.lastTick).season === cond.is ? 1 : 0, 1);
    case 'harmony':
      return prog(known.harmony ?? computeHarmony(state, generateWorld(state.seed)), cond.min);
    case 'villagers':
      return prog(state.villagers.length, cond.min);
    case 'building': {
      const n = state.buildings.filter((b) => b.type === cond.id && isComplete(b) && b.level >= (cond.level ?? 1)).length;
      return prog(n, cond.min);
    }
    case 'stat':
      return prog(state.stats[cond.id] ?? 0, cond.min);
    case 'flag':
      return prog(state.flags[cond.id] ? 1 : 0, 1);
    case 'region':
      return prog(state.regions.includes(cond.id) ? 1 : 0, 1);
    case 'species':
      return prog(Object.keys(state.codex).length, cond.min);
    case 'avgMood': {
      const n = state.villagers.length;
      const avg = n ? state.villagers.reduce((a, v) => a + v.mood, 0) / n : 0;
      return prog(Math.round(avg), cond.min);
    }
    case 'skill':
      return prog(skillLevel(state, cond.id), cond.min);
  }
}
