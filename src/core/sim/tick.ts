// Zeit vorrücken: live in Schritten ≤ 1 s, Nachrechnen (Abwesenheit) in 60-s-Schritten, höchstens 14 Tage.
import type { Game } from '../game';
import { clockAt } from '../clock';
import { getModifiers } from '../modifiers';
import { storageCap } from '../helpers';
import { emptySummary, layoutCache, type SimContext, type SimSummary } from './context';
import { stepConstruction } from './construction';
import { stepProduction } from './production';
import { stepFields, stepTrees } from './fields';
import { stepVillagers } from './villagers';
import { stepEconomy } from './economy';
import { stepArrivals } from './arrivals';

export type { SimSummary } from './context';

export const MAX_OFFLINE_MS = 14 * 86_400_000;
export const LIVE_STEP_MS = 1_000;
export const OFFLINE_STEP_MS = 60_000;
/** Bis zu dieser Spanne wird fein (live) gerechnet */
export const LIVE_SPAN_MS = 120_000;

export type SimStep = (ctx: SimContext) => void;

const steps: { name: string; order: number; fn: SimStep }[] = [];

/** Teilsystem anmelden (spätere Module: Forschung, Ziele, Geschichte …); gleicher Name ersetzt */
export function registerSimStep(name: string, order: number, fn: SimStep): void {
  const k = steps.findIndex((s) => s.name === name);
  if (k >= 0) steps.splice(k, 1);
  steps.push({ name, order, fn });
  steps.sort((a, b) => a.order - b.order);
}

registerSimStep('construction', 10, (ctx) => stepConstruction(ctx.game, ctx.dt));
registerSimStep('production', 20, stepProduction);
registerSimStep('fields', 30, stepFields);
registerSimStep('trees', 35, stepTrees);
registerSimStep('villagers', 40, stepVillagers);
registerSimStep('economy', 50, stepEconomy);
registerSimStep('arrivals', 60, stepArrivals);

function runStep(game: Game, summary: SimSummary, dt: number, now: number, live: boolean): void {
  const s = game.state;
  s.lastTick = now;
  const layout = layoutCache(game, now);
  const ctx: SimContext = {
    game,
    state: s,
    now,
    dt,
    clock: clockAt(now),
    mods: getModifiers(s),
    cap: storageCap(s),
    harmony: layout.harmony,
    live,
    summary,
    layout,
    villagers: new Map(s.villagers.map((v) => [v.id, v])),
  };
  for (const step of steps) step.fn(ctx);
}

/** Rechnet die Spielwelt von `fromMs` bis `toMs` (höchstens 14 Tage) und setzt `lastTick = toMs`. */
export function simulate(game: Game, fromMs: number, toMs: number): SimSummary {
  const summary = emptySummary();
  if (!(toMs > fromMs)) return summary;
  const span = Math.min(toMs - fromMs, MAX_OFFLINE_MS);
  const live = span <= LIVE_SPAN_MS;
  const stepMs = live ? LIVE_STEP_MS : OFFLINE_STEP_MS;
  const end = fromMs + span;
  const wasQuiet = game.quiet;
  game.quiet = wasQuiet || !live;
  const off = game.events.on((e) => {
    if (e.type === 'levelUp') summary.levelUps++;
  });
  try {
    for (let t = fromMs; t < end; ) {
      const next = Math.min(end, t + stepMs);
      runStep(game, summary, (next - t) / 1000, next, live);
      t = next;
    }
  } finally {
    off();
    game.quiet = wasQuiet;
  }
  game.state.lastTick = toMs;
  summary.seconds = span / 1000;
  return summary;
}
