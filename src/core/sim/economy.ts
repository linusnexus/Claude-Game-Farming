// Markt: Preise erholen sich nach Verkäufen um 2 % je Spielstunde.
import { MARKET_RECOVERY_PER_HOUR } from '../market';
import type { SimContext } from './context';

/** Eine Spielstunde in Echtsekunden */
export const GAME_HOUR_S = 60;

export function stepEconomy(ctx: SimContext): void {
  const market = ctx.state.market;
  const k = (MARKET_RECOVERY_PER_HOUR * ctx.dt) / GAME_HOUR_S;
  for (const id of Object.keys(market)) {
    const f = market[id] + k;
    if (f >= 1) delete market[id];
    else market[id] = f;
  }
}
