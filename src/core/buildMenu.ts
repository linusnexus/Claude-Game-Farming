// Was im Baumenü steht: alle baubaren Gebäude mit Kosten, Freischaltung und ob die Vorräte reichen.
import { BUILDINGS, type BuildingCategory } from '../data';
import type { Cost } from './types';
import type { Game } from './game';
import { buildingCost } from './formulas';
import { isUnlocked, lockReason } from './conditions';
import { missingFor, notEnough } from './helpers';

/** Reihenfolge der Reiter im Baumenü */
export const CATEGORY_ORDER: readonly BuildingCategory[] = ['housing', 'production', 'farming', 'storage', 'service', 'decoration', 'special'];

export interface BuildMenuEntry {
  id: string;
  name: string;
  description: string;
  category: BuildingCategory;
  cost: Cost;
  size: [number, number];
  unlocked: boolean;
  /** warum noch gesperrt (null, wenn frei) */
  hint: string | null;
  affordable: boolean;
  /** was fehlt („Nicht genug Holz.“), null, wenn es reicht */
  missing: string | null;
}

export function buildMenu(game: Game): BuildMenuEntry[] {
  const s = game.state;
  const out: BuildMenuEntry[] = [];
  for (const def of Object.values(BUILDINGS)) {
    if (def.permanent) continue;
    if (def.unique && s.buildings.some((b) => b.type === def.id)) continue;
    const cost = buildingCost(def, 1);
    const unlocked = isUnlocked(s, 'building', def.id);
    const lack = missingFor(s, cost);
    out.push({
      id: def.id,
      name: def.name,
      description: def.description,
      category: def.category,
      cost,
      size: [def.size[0], def.size[1]],
      unlocked,
      hint: unlocked ? null : (lockReason(s, 'building', def.id) ?? 'Noch nicht freigeschaltet.'),
      affordable: lack === null,
      missing: lack === null ? null : notEnough(lack),
    });
  }
  const rank = (e: BuildMenuEntry) => (e.unlocked ? 0 : 1000) + CATEGORY_ORDER.indexOf(e.category);
  return out.sort((a, b) => rank(a) - rank(b));
}
