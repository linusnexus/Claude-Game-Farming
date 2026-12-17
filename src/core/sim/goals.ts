// Tages- und Wochenziele, gestufte Erfolge und das tägliche Geschenk (ohne Serien-Strafe).
import {
  ACHIEVEMENTS,
  DAILY_COUNT,
  DAILY_GIFT,
  GOAL_TEMPLATES,
  WEEKLY_COUNT,
  achievementReward,
  achievementTarget,
  type AchievementDef,
  type GoalTemplate,
} from '../../data';
import type { GameState, GoalSet } from '../types';
import { registerAction, no, OK } from '../actions';
import { addChronicle, bump, grantReward } from '../helpers';
import { villageLevel } from '../progression';
import { hashString, mulberry32 } from '../rng';
import { registerSimStep } from './tick';
import type { SimContext } from './context';

type GoalEntry = GoalSet['goals'][number];
export type GoalScope = 'daily' | 'weekly';

const pad = (n: number) => String(n).padStart(2, '0');

/** Kalendertag in der Ortszeit des Geräts, z. B. „2026-12-17“ */
export function localDateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Woche (ab Montag) in Ortszeit: Datum ihres Montags */
export function weekKey(ms: number): string {
  const d = new Date(ms);
  const sinceMonday = (d.getDay() + 6) % 7;
  return localDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - sinceMonday, 12).getTime());
}

export function goalTemplate(id: string): GoalTemplate | undefined {
  return GOAL_TEMPLATES.find((t) => t.id === id);
}

export function goalTarget(t: GoalTemplate, level: number): number {
  return Math.max(1, Math.round(t.base * (1 + t.scale * (level - 1))));
}

export function goalText(t: GoalTemplate, target: number): string {
  return t.text.replace('{n}', String(target));
}

/** Zufällige, aber für Spielstand und Tag feste Auswahl an Zielen */
export function makeGoalSet(state: GameState, scope: GoalScope, key: string): GoalSet {
  const level = villageLevel(state);
  const left = GOAL_TEMPLATES.filter((t) => t.scope === scope && t.minLevel <= level);
  const count = scope === 'daily' ? DAILY_COUNT : WEEKLY_COUNT;
  const rand = mulberry32((hashString(`${scope}:${key}`) ^ Math.imul(state.seed, 2654435761)) >>> 0);
  const goals: GoalEntry[] = [];
  while (goals.length < count && left.length) {
    const t = left.splice(Math.floor(rand() * left.length), 1)[0];
    goals.push({ template: t.id, target: goalTarget(t, level), base: state.stats[t.stat] ?? 0, claimed: false });
  }
  return { key, goals };
}

/** Neue Ziele, sobald ein neuer Tag bzw. eine neue Woche beginnt. Offene alte Ziele verfallen ohne Strafe. */
export function refreshGoals(state: GameState, nowMs: number): boolean {
  let changed = false;
  const day = localDateKey(nowMs);
  if (state.goals.daily.key !== day) {
    state.goals.daily = makeGoalSet(state, 'daily', day);
    changed = true;
  }
  const week = weekKey(nowMs);
  if (state.goals.weekly.key !== week) {
    state.goals.weekly = makeGoalSet(state, 'weekly', week);
    changed = true;
  }
  return changed;
}

export function goalProgress(state: GameState, goal: GoalEntry): { value: number; target: number; done: boolean } {
  const t = goalTemplate(goal.template);
  const value = t ? Math.max(0, (state.stats[t.stat] ?? 0) - goal.base) : 0;
  return { value: Math.min(value, goal.target), target: goal.target, done: !!t && value >= goal.target };
}

registerAction('claimGoal', (game, a) => {
  const s = game.state;
  const set = a.scope === 'daily' ? s.goals.daily : a.scope === 'weekly' ? s.goals.weekly : null;
  const goal = set && Number.isInteger(a.index) ? set.goals[a.index] : undefined;
  const t = goal && goalTemplate(goal.template);
  if (!goal || !t) return no('Dieses Ziel gibt es nicht.');
  if (goal.claimed) return no('Diese Belohnung hast du schon abgeholt.');
  if (!goalProgress(s, goal).done) return no('Das Ziel ist noch nicht erreicht.');
  goal.claimed = true;
  const resources: Record<string, number> = { coins: t.reward.coins };
  if (t.reward.starshards) resources.starshards = t.reward.starshards;
  grantReward(game, { resources, xp: t.reward.xp });
  bump(s, 'goals_claimed');
  game.emit({ type: 'toast', text: `Ziel erreicht: ${goalText(t, goal.target)}`, kind: 'reward' });
  return OK;
});

// ——— Erfolge ———

/** Bereits abgeholte Stufen eines Erfolgs */
export function achievementTier(state: GameState, id: string): number {
  return state.achievements[id] ?? 0;
}

/** Erfolge, deren nächste Stufe erreicht ist */
export function claimableAchievements(state: GameState): AchievementDef[] {
  return ACHIEVEMENTS.filter((def) => {
    const tier = achievementTier(state, def.id);
    return tier < def.tiers && (state.stats[def.stat] ?? 0) >= achievementTarget(def, tier);
  });
}

registerAction('claimAchievement', (game, a) => {
  const s = game.state;
  const def = ACHIEVEMENTS.find((x) => x.id === a.id);
  if (!def) return no('Diesen Erfolg gibt es nicht.');
  const tier = achievementTier(s, def.id);
  if (tier >= def.tiers) return no('Alle Stufen sind schon erreicht.');
  if ((s.stats[def.stat] ?? 0) < achievementTarget(def, tier)) return no('Noch nicht erreicht.');
  s.achievements[def.id] = tier + 1;
  const r = achievementReward(tier);
  grantReward(game, { resources: { coins: r.coins, starshards: r.starshards }, xp: r.xp });
  bump(s, 'achievements');
  addChronicle(game, `Erfolg „${def.name}“ – Stufe ${tier + 1}.`, 'trophy');
  game.emit({ type: 'toast', text: `Erfolg: ${def.name} (Stufe ${tier + 1})`, kind: 'reward' });
  return OK;
});

// ——— Tagesgeschenk ———

export function giftAvailable(state: GameState): boolean {
  return state.goals.giftDay !== localDateKey(state.lastTick);
}

registerAction('claimGift', (game) => {
  const s = game.state;
  if (!giftAvailable(s)) return no('Das Geschenk für heute hast du schon geöffnet.');
  s.goals.giftDay = localDateKey(s.lastTick);
  grantReward(game, { resources: { coins: DAILY_GIFT.coins }, xp: DAILY_GIFT.xpPerLevel * villageLevel(s) });
  game.emit({ type: 'toast', text: `Ein kleines Geschenk: ${DAILY_GIFT.coins} Taler`, kind: 'reward' });
  return OK;
});

export function stepGoals(ctx: SimContext): void {
  const s = ctx.state;
  refreshGoals(s, ctx.now);
  if ((s.stats.villagers_max ?? 0) < s.villagers.length) s.stats.villagers_max = s.villagers.length;
}

registerSimStep('goals', 70, stepGoals);
