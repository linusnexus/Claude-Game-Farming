// Wünsche der Bewohner: ein Lieblingsessen, Blumen vor dem Haus, ein Baum, eine Aufgabe, ein Zuhause …
import { RESOURCES, WISH_REWARD, WISH_TEMPLATES, type WishTemplate } from '../../data';
import type { GameState, Villager, Wish } from '../types';
import { registerAction, no, OK } from '../actions';
import { isComplete } from '../buildingState';
import { isUnlocked } from '../conditions';
import { addChronicle, buildingById, bump, centerOf, gainXp, grantReward, missingFor, notEnough, pay, res, villagerById } from '../helpers';
import { villageLevel } from '../progression';
import { mulberry32, weightedPick } from '../rng';
import { registerSimStep } from './tick';
import type { SimContext } from './context';

/** Kein passender Wunsch gefunden → später erneut versuchen */
export const WISH_RETRY_S = 300;
/** Pause nach einem erfüllten Wunsch: 600–1500 s */
export const WISH_PAUSE_MIN_S = 600;
export const WISH_PAUSE_SPAN_S = 900;
export const FRIENDSHIP_MAX = 100;

export function wishTemplate(id: string): WishTemplate | undefined {
  return WISH_TEMPLATES.find((t) => t.id === id);
}

function homeCenter(state: GameState, v: Villager): [number, number] | null {
  const home = v.home !== null ? buildingById(state, v.home) : undefined;
  return home ? centerOf(home) : null;
}

/** Ist die Ware dem Dorf bekannt (im Lager oder schon einmal hergestellt/geerntet)? */
function knownGood(state: GameState, id: string): boolean {
  return res(state, id) > 0 || (state.stats[`produced:${id}`] ?? 0) > 0 || (state.stats[`harvest:${id}`] ?? 0) > 0;
}

/** Ist der Wunsch erfüllt bzw. erfüllbar (Waren-Wünsche: genug im Lager)? */
export function wishMet(state: GameState, v: Villager, wish: Wish | null = v.wish): boolean {
  if (!wish) return false;
  const t = wishTemplate(wish.template);
  if (!t) return false;
  switch (t.kind) {
    case 'food':
    case 'resource':
      return res(state, wish.target) >= wish.amount;
    case 'home':
      return v.home !== null;
    case 'job':
      return v.job !== null;
    case 'building':
      return state.buildings.some((b) => b.type === wish.target && isComplete(b));
    case 'decoration': {
      const c = homeCenter(state, v);
      const r = t.radius ?? 5;
      return !!c && state.buildings.some((b) => b.type === wish.target && isComplete(b) && dist(centerOf(b), c) <= r);
    }
    case 'tree': {
      const c = homeCenter(state, v);
      const r = t.radius ?? 4;
      return !!c && state.trees.some((tr) => dist([tr.i + 0.5, tr.j + 0.5], c) <= r);
    }
  }
}

function dist(a: [number, number], b: [number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function wishText(t: WishTemplate, target: string, amount: number): string {
  return t.text.replace('{item}', RESOURCES[target]?.name ?? target).replace('{n}', String(amount));
}

/** Sucht einen passenden, noch offenen Wunsch für den Bewohner. */
export function createWish(state: GameState, v: Villager, rand: () => number, now: number): Wish | null {
  const level = villageLevel(state);
  const options: { t: WishTemplate; target: string; amount: number }[] = [];
  for (const t of WISH_TEMPLATES) {
    if (t.minLevel > level) continue;
    switch (t.kind) {
      case 'food':
      case 'resource': {
        const goods = (t.options ?? []).filter((id) => knownGood(state, id));
        if (goods.length) options.push({ t, target: goods[Math.floor(rand() * goods.length)], amount: t.amount ?? 1 });
        break;
      }
      case 'home':
        if (v.home === null) options.push({ t, target: 'home', amount: 1 });
        break;
      case 'job':
        if (v.job === null) options.push({ t, target: 'job', amount: 1 });
        break;
      case 'tree':
        if (v.home !== null) options.push({ t, target: 'tree', amount: 1 });
        break;
      case 'decoration':
      case 'building':
        if (t.target && isUnlocked(state, 'building', t.target) && (t.kind === 'building' || v.home !== null))
          options.push({ t, target: t.target, amount: 1 });
        break;
    }
  }
  // Was schon da ist, wünscht sich niemand (Waren-Wünsche ausgenommen)
  const open = options.filter((o) => o.t.kind === 'food' || o.t.kind === 'resource' || !wishMet(state, v, toWish(o, now)));
  if (!open.length) return null;
  return toWish(weightedPick(rand, open, (o) => o.t.weight), now);
}

function toWish(o: { t: WishTemplate; target: string; amount: number }, now: number): Wish {
  return { template: o.t.id, text: wishText(o.t, o.target, o.amount), target: o.target, amount: o.amount, since: now };
}

registerAction('fulfillWish', (game, a) => {
  const s = game.state;
  const v = villagerById(s, a.villagerId);
  if (!v) return no('Diesen Bewohner gibt es nicht.');
  const w = v.wish;
  if (!w) return no('Dieser Bewohner hat gerade keinen Wunsch.');
  const t = wishTemplate(w.template);
  if (t && (t.kind === 'food' || t.kind === 'resource')) {
    const cost = { [w.target]: w.amount };
    const missing = missingFor(s, cost);
    if (missing) return no(notEnough(missing));
    pay(s, cost);
  } else if (!wishMet(s, v, w)) return no('Der Wunsch ist noch nicht erfüllt.');

  const level = villageLevel(s);
  v.wish = null;
  v.friendship = Math.min(FRIENDSHIP_MAX, v.friendship + WISH_REWARD.friendship);
  v.mood = Math.min(100, v.mood + WISH_REWARD.mood);
  bump(s, 'wishes');
  const rand = mulberry32((Math.imul(v.id, 2654435761) ^ Math.imul(s.stats.wishes ?? 0, 40503) ^ s.seed) >>> 0);
  v.wishTimer = WISH_PAUSE_MIN_S + rand() * WISH_PAUSE_SPAN_S;
  grantReward(game, { resources: { coins: WISH_REWARD.coinsPerLevel * level }, xp: WISH_REWARD.xpPerLevel * level });
  gainXp(game, 'community', 5 + level);
  if (s.stats.wishes === 1) addChronicle(game, `${v.name} hat sich riesig gefreut – der erste erfüllte Wunsch.`, 'heart');
  game.emit({ type: 'villagerChanged', villager: v });
  game.emit({ type: 'toast', text: `${v.name} freut sich sehr!`, kind: 'success' });
  return OK;
});

export function stepWishes(ctx: SimContext): void {
  const s = ctx.state;
  for (const v of s.villagers) {
    if (v.wish) continue;
    v.wishTimer -= ctx.dt;
    if (v.wishTimer > 1e-9) continue;
    const rand = mulberry32((Math.imul(v.id, 2654435761) ^ Math.floor(ctx.now / 1000) ^ s.seed) >>> 0);
    const wish = createWish(s, v, rand, ctx.now);
    if (wish) {
      v.wish = wish;
      ctx.game.emit({ type: 'villagerChanged', villager: v });
    } else v.wishTimer = WISH_RETRY_S;
  }
}

registerSimStep('wishes', 45, stepWishes);
