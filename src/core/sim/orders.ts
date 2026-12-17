// Auftragstafel: 3–6 Aufträge (wächst mit dem Dorflevel). Liefern gibt Taler und XP, Nachschub nach 90 s.
import { ORDER_CLIENTS, ORDER_POOL, RESOURCES, type OrderPoolEntry } from '../../data';
import type { Game } from '../game';
import type { Cost, GameState, Order } from '../types';
import { registerAction, no, OK } from '../actions';
import { addChronicle, bump, grantReward, missingFor, newId, notEnough, pay } from '../helpers';
import { villageLevel } from '../progression';
import { mulberry32, weightedPick } from '../rng';
import { registerSimStep } from './tick';
import type { SimContext } from './context';

/** Sekunden bis zum nächsten Auftrag nach Liefern oder Ablehnen */
export const ORDER_REFILL_S = 90;
export const MIN_ORDERS = 3;
export const MAX_ORDERS = 6;

export function orderSlots(state: { villageXp: number }): number {
  return Math.min(MAX_ORDERS, MIN_ORDERS + Math.floor((villageLevel(state) - 1) / 5));
}

/** Wie viele verschiedene Waren ein Auftrag verlangt */
function itemCount(level: number, r: number): number {
  if (level < 4) return 1;
  if (level < 10) return r < 0.4 ? 2 : 1;
  return r < 0.25 ? 3 : r < 0.65 ? 2 : 1;
}

/** Neuer Auftrag, deterministisch aus Spielstand-Startwert und Auftrags-ID */
export function createOrder(state: GameState): Order {
  const id = newId(state);
  const rand = mulberry32((Math.imul(state.seed, 2654435761) ^ Math.imul(id, 40503)) >>> 0);
  const level = villageLevel(state);
  const pool: OrderPoolEntry[] = ORDER_POOL.filter((e) => e.minLevel <= level && RESOURCES[e.resource]);
  const count = Math.min(itemCount(level, rand()), pool.length);
  const items: Cost = {};
  let value = 0;
  for (let k = 0; k < count; k++) {
    const e = weightedPick(rand, pool, (x) => x.weight);
    pool.splice(pool.indexOf(e), 1);
    const amount = Math.max(1, Math.round(e.amount * (1 + 0.08 * (level - e.minLevel)) * (0.8 + 0.4 * rand())));
    items[e.resource] = amount;
    value += RESOURCES[e.resource].basePrice * amount;
  }
  const coins = Math.max(5, Math.round(value * (1.6 + 0.2 * (count - 1))));
  const resources: Cost = { coins };
  if (count >= 3) resources.starshards = 1;
  return {
    id,
    client: ORDER_CLIENTS[Math.floor(rand() * ORDER_CLIENTS.length)],
    items,
    reward: { resources, xp: Math.round(5 + value * 0.5), skillXp: { trade: Math.max(1, Math.round(value * 0.25)) } },
    tier: count,
  };
}

/** Füllt die Tafel ohne Ereignisse (neue Partie); liefert die neuen Aufträge. */
export function fillOrders(state: GameState): Order[] {
  const added: Order[] = [];
  while (state.orders.length + state.orderRefill.length < orderSlots(state)) {
    const o = createOrder(state);
    state.orders.push(o);
    added.push(o);
  }
  return added;
}

function addOrder(game: Game): void {
  const o = createOrder(game.state);
  game.state.orders.push(o);
  game.emit({ type: 'order', id: o.id, kind: 'new' });
}

function takeOrder(state: GameState, id: number): Order | null {
  const k = state.orders.findIndex((o) => o.id === id);
  if (k < 0) return null;
  const [o] = state.orders.splice(k, 1);
  state.orderRefill.push(ORDER_REFILL_S);
  return o;
}

registerAction('deliverOrder', (game, a) => {
  const s = game.state;
  const order = s.orders.find((o) => o.id === a.orderId);
  if (!order) return no('Diesen Auftrag gibt es nicht mehr.');
  const missing = missingFor(s, order.items);
  if (missing) return no(notEnough(missing));
  pay(s, order.items);
  takeOrder(s, order.id);
  grantReward(game, order.reward);
  bump(s, 'orders');
  if (s.stats.orders === 1) addChronicle(game, `Der erste Auftrag ist erfüllt – für ${order.client}.`, 'scroll');
  game.emit({ type: 'order', id: order.id, kind: 'done' });
  game.emit({ type: 'toast', text: `Auftrag erfüllt: +${order.reward.resources?.coins ?? 0} Taler`, kind: 'reward' });
  return OK;
});

registerAction('discardOrder', (game, a) => {
  const order = takeOrder(game.state, a.orderId);
  if (!order) return no('Diesen Auftrag gibt es nicht mehr.');
  game.emit({ type: 'order', id: order.id, kind: 'discarded' });
  return OK;
});

export function stepOrders(ctx: SimContext): void {
  const s = ctx.state;
  if (s.orderRefill.length) {
    let due = 0;
    for (let k = 0; k < s.orderRefill.length; k++) {
      s.orderRefill[k] -= ctx.dt;
      if (s.orderRefill[k] <= 1e-9) due++;
    }
    if (due) {
      s.orderRefill = s.orderRefill.filter((t) => t > 1e-9);
      for (let k = 0; k < due; k++) addOrder(ctx.game);
    }
  }
  // Mehr Plätze nach einem Levelaufstieg: sofort auffüllen
  while (s.orders.length + s.orderRefill.length < orderSlots(s)) addOrder(ctx.game);
}

registerSimStep('orders', 55, stepOrders);
