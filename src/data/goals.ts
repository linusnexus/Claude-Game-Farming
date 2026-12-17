/**
 * Statistiken, die der Spielkern führt (`state.stats`). Ziele, Erfolge und Story-Ziele dürfen nur diese zählen.
 * Dazu kommen je Ware/Pflanze/Gebäude: `produced:<ware>`, `sold:<ware>`, `harvest:<pflanze>`, `built:<gebäude>`.
 */
export const STAT_IDS = [
  'harvest',
  'sown',
  'produced',
  'felled',
  'mined',
  'planted_trees',
  'forested',
  'constructions',
  'upgrades',
  'decor_placed',
  'demolished',
  'sold',
  'coinsEarned',
  'bought',
  'orders',
  'observations',
  'species_seen',
  'wishes',
  'regions',
  'arrivals',
  'meals',
  'research_done',
  'villagers_max',
  'chapters',
  'achievements',
  'goals_claimed',
] as const;

export const STAT_PREFIXES = ['produced:', 'sold:', 'harvest:', 'built:'] as const;

const STAT_SET = new Set<string>(STAT_IDS);

/** Führt das Spiel diese Statistik? (Präfix-Statistiken nur mit gültiger Ware/Pflanze/Gebäude-ID, siehe validate.ts) */
export function isKnownStat(id: string): boolean {
  return STAT_SET.has(id) || STAT_PREFIXES.some((p) => id.startsWith(p) && id.length > p.length);
}

export interface GoalTemplate {
  id: string;
  scope: 'daily' | 'weekly';
  /** Text mit {n} als Platzhalter */
  text: string;
  /** Statistik, deren Zuwachs zählt */
  stat: string;
  /** Grundziel auf Dorflevel 1 */
  base: number;
  /** Zuwachs je Dorflevel (Faktor) */
  scale: number;
  minLevel: number;
  reward: { coins: number; xp: number; starshards?: number };
}

export const GOAL_TEMPLATES: GoalTemplate[] = [
  // Tagesziele
  { id: 'd_harvest', scope: 'daily', text: 'Ernte {n} Feldfrüchte', stat: 'harvest', base: 20, scale: 0.15, minLevel: 1, reward: { coins: 60, xp: 40 } },
  { id: 'd_produce', scope: 'daily', text: 'Stelle {n} Waren her', stat: 'produced', base: 30, scale: 0.2, minLevel: 1, reward: { coins: 60, xp: 40 } },
  { id: 'd_fell', scope: 'daily', text: 'Fälle {n} Bäume', stat: 'felled', base: 3, scale: 0.05, minLevel: 1, reward: { coins: 40, xp: 30 } },
  { id: 'd_plant', scope: 'daily', text: 'Pflanze {n} Bäume', stat: 'planted_trees', base: 2, scale: 0.05, minLevel: 1, reward: { coins: 40, xp: 30 } },
  { id: 'd_build', scope: 'daily', text: 'Baue oder verbessere {n} Gebäude', stat: 'constructions', base: 2, scale: 0.05, minLevel: 1, reward: { coins: 80, xp: 50 } },
  { id: 'd_orders', scope: 'daily', text: 'Erfülle {n} Aufträge', stat: 'orders', base: 2, scale: 0.03, minLevel: 2, reward: { coins: 80, xp: 60 } },
  { id: 'd_observe', scope: 'daily', text: 'Beobachte {n} Tiere oder Pflanzen', stat: 'observations', base: 3, scale: 0.05, minLevel: 1, reward: { coins: 50, xp: 40, starshards: 1 } },
  { id: 'd_bread', scope: 'daily', text: 'Backe {n} Brote', stat: 'produced:bread', base: 5, scale: 0.15, minLevel: 4, reward: { coins: 70, xp: 50 } },
  { id: 'd_wish', scope: 'daily', text: 'Erfülle {n} Wunsch eines Bewohners', stat: 'wishes', base: 1, scale: 0.02, minLevel: 3, reward: { coins: 70, xp: 60, starshards: 1 } },
  { id: 'd_sell', scope: 'daily', text: 'Verdiene {n} Taler am Markt', stat: 'coinsEarned', base: 150, scale: 0.25, minLevel: 6, reward: { coins: 50, xp: 50 } },
  // Wochenziele
  { id: 'w_harvest', scope: 'weekly', text: 'Ernte {n} Feldfrüchte', stat: 'harvest', base: 250, scale: 0.15, minLevel: 1, reward: { coins: 600, xp: 500, starshards: 2 } },
  { id: 'w_produce', scope: 'weekly', text: 'Stelle {n} Waren her', stat: 'produced', base: 400, scale: 0.2, minLevel: 1, reward: { coins: 600, xp: 500, starshards: 2 } },
  { id: 'w_orders', scope: 'weekly', text: 'Erfülle {n} Aufträge', stat: 'orders', base: 15, scale: 0.03, minLevel: 2, reward: { coins: 800, xp: 700, starshards: 3 } },
  { id: 'w_build', scope: 'weekly', text: 'Baue oder verbessere {n} Gebäude', stat: 'constructions', base: 15, scale: 0.05, minLevel: 1, reward: { coins: 700, xp: 600, starshards: 2 } },
  { id: 'w_observe', scope: 'weekly', text: 'Beobachte {n} Tiere oder Pflanzen', stat: 'observations', base: 25, scale: 0.05, minLevel: 1, reward: { coins: 500, xp: 500, starshards: 3 } },
  { id: 'w_wish', scope: 'weekly', text: 'Erfülle {n} Wünsche', stat: 'wishes', base: 6, scale: 0.02, minLevel: 3, reward: { coins: 700, xp: 600, starshards: 3 } },
  { id: 'w_plant', scope: 'weekly', text: 'Pflanze {n} Bäume', stat: 'planted_trees', base: 15, scale: 0.05, minLevel: 1, reward: { coins: 500, xp: 400, starshards: 2 } },
];

export const DAILY_COUNT = 3;
export const WEEKLY_COUNT = 5;

/** Tägliches Geschenk – ohne Serien-Strafe. */
export const DAILY_GIFT = { coins: 50, xpPerLevel: 10 };
