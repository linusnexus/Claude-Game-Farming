import { describe, expect, it } from 'vitest';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { canPlace } from '../../src/core/actions';
import { totalXpForLevel, skillLevel, villageLevel } from '../../src/core/progression';
import { GRID, regionIdAt } from '../../src/core/worldgen';
import { ORDER_REFILL_S, orderSlots } from '../../src/core/sim/orders';
import { localDateKey, weekKey } from '../../src/core/sim/goals';
import { OBSERVE_COOLDOWN_S, speciesLevel } from '../../src/core/codex';
import { ACHIEVEMENTS, DAILY_COUNT, DAILY_GIFT, GOAL_TEMPLATES, ORDER_POOL, SPECIES_LIST, WEEKLY_COUNT } from '../../src/data';
import { achievementReward, achievementTarget } from '../../src/data/achievements';
import { isKnownStat } from '../../src/data/goals';
import { validateContent } from '../../src/data/validate';

const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);
const DAY_MS = 86_400_000;

function fresh(at = T0): Game {
  return new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: at }));
}

function setLevel(game: Game, level: number): void {
  game.state.villageXp = totalXpForLevel(level);
}

function spot(game: Game, type: string): [number, number] {
  for (let j = 0; j < GRID; j++)
    for (let i = 0; i < GRID; i++)
      if (regionIdAt(game.map, i, j) === 'talgrund' && canPlace(game, type, i, j, 0).ok) return [i, j];
  throw new Error(`Kein Platz für ${type}`);
}

/** Genug von allem, was Aufträge verlangen können */
function stockUp(game: Game): void {
  for (const e of ORDER_POOL) game.state.resources[e.resource] = 500;
}

describe('Auftragstafel', () => {
  it('eine neue Partie hat 3 Startaufträge mit einfachen Waren', () => {
    const g = fresh();
    expect(g.state.orders).toHaveLength(3);
    for (const o of g.state.orders) {
      const items = Object.keys(o.items);
      expect(items.length).toBeGreaterThan(0);
      for (const id of items) expect(ORDER_POOL.find((e) => e.resource === id)!.minLevel).toBe(1);
      expect(o.reward.resources?.coins ?? 0).toBeGreaterThan(0);
      expect(o.reward.xp ?? 0).toBeGreaterThan(0);
      expect(o.client.length).toBeGreaterThan(0);
    }
    expect(new Set(g.state.orders.map((o) => o.id)).size).toBe(3);
  });

  it('Liefern gibt Taler und XP und füllt nach 90 s nach', () => {
    const g = fresh();
    setLevel(g, 5); // kein Levelaufstieg (der gäbe extra Taler)
    stockUp(g);
    const order = g.state.orders[0];
    const coins = g.state.resources.coins;
    const xp = g.state.villageXp;
    expect(g.dispatch({ type: 'deliverOrder', orderId: order.id })).toEqual({ ok: true });
    expect(g.state.resources.coins).toBe(coins + order.reward.resources!.coins!);
    expect(g.state.villageXp).toBeGreaterThan(xp);
    expect(g.state.orders).toHaveLength(2);
    expect(g.state.stats.orders).toBe(1);
    expect(ORDER_REFILL_S).toBe(90);
    g.tick(T0 + 89_000);
    expect(g.state.orders).toHaveLength(2);
    g.tick(T0 + 91_000);
    expect(g.state.orders).toHaveLength(3);
  });

  it('ohne die Waren wird nicht geliefert', () => {
    const g = fresh();
    for (const e of ORDER_POOL) g.state.resources[e.resource] = 0;
    const r = g.dispatch({ type: 'deliverOrder', orderId: g.state.orders[0].id });
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.reason).toMatch(/^Nicht genug /);
    expect(g.state.orders).toHaveLength(3);
    expect(g.dispatch({ type: 'deliverOrder', orderId: 12345 })).toEqual({
      ok: false,
      reason: 'Diesen Auftrag gibt es nicht mehr.',
    });
  });

  it('Ablehnen entfernt den Auftrag ohne Strafe und füllt ebenfalls nach', () => {
    const g = fresh();
    const coins = g.state.resources.coins;
    expect(g.dispatch({ type: 'discardOrder', orderId: g.state.orders[1].id })).toEqual({ ok: true });
    expect(g.state.orders).toHaveLength(2);
    expect(g.state.resources.coins).toBe(coins);
    g.tick(T0 + (ORDER_REFILL_S + 1) * 1000);
    expect(g.state.orders).toHaveLength(3);
  });

  it('die Tafel wächst mit dem Dorflevel von 3 auf 6 Aufträge', () => {
    const g = fresh();
    expect(orderSlots(g.state)).toBe(3);
    setLevel(g, 6);
    expect(orderSlots(g.state)).toBe(4);
    setLevel(g, 16);
    expect(orderSlots(g.state)).toBe(6);
    setLevel(g, 200);
    expect(orderSlots(g.state)).toBe(6);
    g.tick(T0 + 1000);
    expect(g.state.orders).toHaveLength(6);
  });
});

describe('Tages- und Wochenziele', () => {
  it('Datums-Schlüssel: Tag lokal, Woche ab Montag', () => {
    expect(localDateKey(new Date(2026, 11, 17, 23, 59).getTime())).toBe('2026-12-17');
    expect(localDateKey(new Date(2026, 11, 18, 0, 1).getTime())).toBe('2026-12-18');
    expect(weekKey(new Date(2026, 11, 16, 12).getTime())).toBe('2026-12-14');
    expect(weekKey(new Date(2026, 11, 20, 23).getTime())).toBe('2026-12-14');
    expect(weekKey(new Date(2026, 11, 21, 0, 30).getTime())).toBe('2026-12-21');
  });

  it('es gibt 3 Tages- und 5 Wochenziele, Tagesziele wechseln mit dem Datum', () => {
    const g = fresh();
    g.tick(T0 + 1000);
    const daily = g.state.goals.daily;
    expect(daily.key).toBe(localDateKey(T0 + 1000));
    expect(daily.goals).toHaveLength(DAILY_COUNT);
    expect(g.state.goals.weekly.goals).toHaveLength(WEEKLY_COUNT);
    expect(new Set(daily.goals.map((x) => x.template)).size).toBe(DAILY_COUNT);
    for (const goal of daily.goals) {
      const t = GOAL_TEMPLATES.find((x) => x.id === goal.template)!;
      expect(t.scope).toBe('daily');
      expect(goal.target).toBeGreaterThanOrEqual(t.base);
    }
    g.state.stats.harvest = 777;
    g.tick(T0 + DAY_MS + 1000);
    expect(g.state.goals.daily.key).toBe(localDateKey(T0 + DAY_MS + 1000));
    expect(g.state.goals.daily.key).not.toBe(daily.key);
    for (const goal of g.state.goals.daily.goals) {
      const t = GOAL_TEMPLATES.find((x) => x.id === goal.template)!;
      expect(goal.base).toBe(g.state.stats[t.stat] ?? 0);
      expect(goal.claimed).toBe(false);
    }
  });

  it('ein Ziel lässt sich erst nach Erreichen und nur einmal abholen', () => {
    const g = fresh();
    setLevel(g, 10); // kein Levelaufstieg (der gäbe extra Taler)
    g.tick(T0 + 1000);
    const goal = g.state.goals.daily.goals[0];
    const t = GOAL_TEMPLATES.find((x) => x.id === goal.template)!;
    expect(g.dispatch({ type: 'claimGoal', scope: 'daily', index: 0 })).toEqual({
      ok: false,
      reason: 'Das Ziel ist noch nicht erreicht.',
    });
    g.state.stats[t.stat] = goal.base + goal.target;
    const coins = g.state.resources.coins;
    expect(g.dispatch({ type: 'claimGoal', scope: 'daily', index: 0 })).toEqual({ ok: true });
    expect(g.state.resources.coins).toBe(coins + t.reward.coins);
    expect(g.state.goals.daily.goals[0].claimed).toBe(true);
    expect(g.dispatch({ type: 'claimGoal', scope: 'daily', index: 0 })).toEqual({
      ok: false,
      reason: 'Diese Belohnung hast du schon abgeholt.',
    });
    expect(g.dispatch({ type: 'claimGoal', scope: 'weekly', index: 99 })).toEqual({
      ok: false,
      reason: 'Dieses Ziel gibt es nicht.',
    });
  });

  it('das Tagesgeschenk gibt es einmal pro Tag – nach einer Pause ohne Strafe', () => {
    const g = fresh();
    const c0 = g.state.resources.coins;
    expect(g.dispatch({ type: 'claimGift' })).toEqual({ ok: true });
    const first = g.state.resources.coins - c0;
    expect(first).toBe(DAILY_GIFT.coins);
    expect(g.dispatch({ type: 'claimGift' })).toEqual({
      ok: false,
      reason: 'Das Geschenk für heute hast du schon geöffnet.',
    });
    g.tick(T0 + 5 * DAY_MS);
    setLevel(g, villageLevel(g.state)); // Levelanfang: kein Aufstieg durch das Geschenk
    const c1 = g.state.resources.coins;
    expect(g.dispatch({ type: 'claimGift' })).toEqual({ ok: true });
    expect(g.state.resources.coins - c1).toBe(first);
  });
});

describe('Erfolge', () => {
  it('Stufen wachsen geometrisch: 10 / 100 / 1000 …', () => {
    const harvest = ACHIEVEMENTS.find((a) => a.id === 'harvest')!;
    expect([0, 1, 2, 3].map((t) => achievementTarget(harvest, t))).toEqual([10, 100, 1000, 10000]);
  });

  it('jede erreichte Stufe lässt sich einzeln abholen', () => {
    const g = fresh();
    setLevel(g, 30); // kein Levelaufstieg (der gäbe extra Sternsplitter)
    g.state.stats.harvest = 150;
    const shards = g.state.resources.starshards ?? 0;
    expect(g.dispatch({ type: 'claimAchievement', id: 'harvest' })).toEqual({ ok: true });
    expect(g.dispatch({ type: 'claimAchievement', id: 'harvest' })).toEqual({ ok: true });
    expect(g.dispatch({ type: 'claimAchievement', id: 'harvest' })).toEqual({ ok: false, reason: 'Noch nicht erreicht.' });
    expect(g.state.achievements.harvest).toBe(2);
    expect(g.state.resources.starshards).toBe(shards + achievementReward(0).starshards + achievementReward(1).starshards);
    expect(g.dispatch({ type: 'claimAchievement', id: 'gibtsnicht' })).toEqual({
      ok: false,
      reason: 'Diesen Erfolg gibt es nicht.',
    });
  });

  it('alle Ziele und Erfolge zählen Statistiken, die das Spiel wirklich führt', () => {
    for (const t of GOAL_TEMPLATES) expect(isKnownStat(t.stat), t.stat).toBe(true);
    for (const a of ACHIEVEMENTS) expect(isKnownStat(a.stat), a.stat).toBe(true);
    expect(isKnownStat('planted')).toBe(false);
    expect(validateContent()).toEqual([]);
  });

  it('Bäume pflanzen und Deko aufstellen werden gezählt', () => {
    const g = fresh();
    g.state.resources.coins = 1000;
    const [i, j] = spot(g, 'oak_sapling');
    expect(g.dispatch({ type: 'placeBuilding', building: 'oak_sapling', i, j, rot: 0 })).toEqual({ ok: true });
    expect(g.state.stats.planted_trees).toBe(1);
    const [fi, fj] = spot(g, 'path_dirt');
    expect(g.dispatch({ type: 'placeBuilding', building: 'path_dirt', i: fi, j: fj, rot: 0 })).toEqual({ ok: true });
    expect(g.state.stats.decor_placed).toBe(1);
  });

  it('die größte Einwohnerzahl wird festgehalten', () => {
    const g = fresh();
    g.tick(T0 + 1000);
    expect(g.state.stats.villagers_max).toBe(g.state.villagers.length);
  });
});

describe('Naturbuch', () => {
  it('Beobachten erhöht den Zähler und gibt beim ersten Mal mehr XP', () => {
    const g = fresh();
    const xp0 = g.state.skillsXp.nature ?? 0;
    expect(g.dispatch({ type: 'observeSpecies', speciesId: 'rotkehlchen' })).toEqual({ ok: true });
    const firstGain = (g.state.skillsXp.nature ?? 0) - xp0;
    expect(firstGain).toBeGreaterThan(0);
    expect(g.state.codex.rotkehlchen.count).toBe(1);
    expect(g.state.stats.observations).toBe(1);
    expect(g.state.stats.species_seen).toBe(1);
    expect(g.dispatch({ type: 'observeSpecies', speciesId: 'rotkehlchen' })).toEqual({
      ok: false,
      reason: 'Diese Art hast du gerade erst beobachtet.',
    });
    g.tick(T0 + (OBSERVE_COOLDOWN_S + 1) * 1000);
    const xp1 = g.state.skillsXp.nature ?? 0;
    expect(g.dispatch({ type: 'observeSpecies', speciesId: 'rotkehlchen' })).toEqual({ ok: true });
    expect(g.state.codex.rotkehlchen.count).toBe(2);
    expect((g.state.skillsXp.nature ?? 0) - xp1).toBeLessThan(firstGain);
    expect(g.state.stats.species_seen).toBe(1);
    expect(g.state.stats.observations).toBe(2);
  });

  it('Forschungsstufe je Art von 1 bis 10', () => {
    expect(speciesLevel(0)).toBe(0);
    expect(speciesLevel(1)).toBe(1);
    expect(speciesLevel(1_000_000)).toBe(10);
    for (let n = 1; n < 200; n++) expect(speciesLevel(n + 1)).toBeGreaterThanOrEqual(speciesLevel(n));
  });

  it('unbekannte Arten und Talgeister vor ihrem Story-Moment werden abgelehnt', () => {
    const g = fresh();
    expect(g.dispatch({ type: 'observeSpecies', speciesId: 'drache' })).toEqual({
      ok: false,
      reason: 'Diese Art gibt es nicht.',
    });
    const spirit = SPECIES_LIST.find((s) => s.flag)!;
    expect(g.dispatch({ type: 'observeSpecies', speciesId: spirit.id })).toEqual({
      ok: false,
      reason: 'Diese Art hat sich dir noch nicht gezeigt.',
    });
    g.state.flags[spirit.flag!] = 1;
    expect(g.dispatch({ type: 'observeSpecies', speciesId: spirit.id })).toEqual({ ok: true });
  });

  it('seltene Erstfunde geben Sternsplitter', () => {
    const g = fresh();
    const rare = SPECIES_LIST.find((s) => s.rarity >= 4 && !s.flag)!;
    const shards = g.state.resources.starshards ?? 0;
    expect(g.dispatch({ type: 'observeSpecies', speciesId: rare.id })).toEqual({ ok: true });
    expect(g.state.resources.starshards).toBeGreaterThan(shards);
  });
});

describe('Wünsche der Bewohner', () => {
  it('Bewohner äußern mit der Zeit einen Wunsch', () => {
    const g = fresh();
    const v = g.state.villagers[0];
    v.wish = null;
    v.wishTimer = 1;
    g.tick(T0 + 2000);
    expect(v.wish).not.toBeNull();
    expect(v.wish!.text.length).toBeGreaterThan(0);
  });

  it('einen Essenswunsch erfüllen kostet die Ware und macht froh', () => {
    const g = fresh();
    const v = g.state.villagers[0];
    v.wish = { template: 'eat', text: 'Ich hätte so gern Brot!', target: 'bread', amount: 1, since: T0 };
    v.mood = 50;
    const friendship = v.friendship;
    g.state.resources.bread = 5;
    const coins = g.state.resources.coins;
    expect(g.dispatch({ type: 'fulfillWish', villagerId: v.id })).toEqual({ ok: true });
    expect(g.state.resources.bread).toBe(4);
    expect(v.wish).toBeNull();
    expect(v.wishTimer).toBeGreaterThan(0);
    expect(v.friendship).toBeGreaterThan(friendship);
    expect(v.mood).toBeGreaterThan(50);
    expect(g.state.resources.coins).toBeGreaterThan(coins);
    expect(g.state.stats.wishes).toBe(1);
    expect(g.dispatch({ type: 'fulfillWish', villagerId: v.id })).toEqual({
      ok: false,
      reason: 'Dieser Bewohner hat gerade keinen Wunsch.',
    });
  });

  it('der Wunsch nach einem Zuhause ist erst mit Haus erfüllt', () => {
    const g = fresh();
    const v = g.state.villagers[0];
    const home = v.home;
    v.home = null;
    v.wish = { template: 'home', text: 'Ich hätte so gern ein eigenes Zuhause.', target: 'home', amount: 1, since: T0 };
    expect(g.dispatch({ type: 'fulfillWish', villagerId: v.id })).toEqual({
      ok: false,
      reason: 'Der Wunsch ist noch nicht erfüllt.',
    });
    v.home = home;
    expect(g.dispatch({ type: 'fulfillWish', villagerId: v.id })).toEqual({ ok: true });
    expect(skillLevel(g.state, 'community')).toBeGreaterThanOrEqual(1);
  });
});
