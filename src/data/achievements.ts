export interface AchievementDef {
  id: string;
  name: string;
  /** Beschreibung mit {n} */
  text: string;
  stat: string;
  /** Erste Stufe */
  start: number;
  /** Faktor zwischen Stufen */
  factor: number;
  /** Anzahl Stufen */
  tiers: number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'harvest', name: 'Erntedank', text: 'Ernte insgesamt {n} Feldfrüchte', stat: 'harvest', start: 10, factor: 10, tiers: 12 },
  { id: 'produce', name: 'Fleißige Hände', text: 'Stelle insgesamt {n} Waren her', stat: 'produced', start: 25, factor: 10, tiers: 12 },
  { id: 'felled', name: 'Holzfäller', text: 'Fälle {n} Bäume', stat: 'felled', start: 10, factor: 5, tiers: 10 },
  { id: 'planted', name: 'Waldhüter', text: 'Pflanze {n} Bäume', stat: 'planted_trees', start: 5, factor: 5, tiers: 10 },
  { id: 'builder', name: 'Baumeister', text: 'Baue oder verbessere {n} Gebäude', stat: 'constructions', start: 5, factor: 4, tiers: 12 },
  { id: 'trader', name: 'Händlerherz', text: 'Verdiene {n} Taler am Markt', stat: 'coinsEarned', start: 500, factor: 10, tiers: 12 },
  { id: 'orders', name: 'Zuverlässig', text: 'Erfülle {n} Aufträge', stat: 'orders', start: 5, factor: 5, tiers: 10 },
  { id: 'species', name: 'Naturforscherin', text: 'Entdecke {n} Arten', stat: 'species_seen', start: 5, factor: 2, tiers: 6 },
  { id: 'observe', name: 'Stiller Beobachter', text: 'Beobachte {n} Mal Tiere oder Pflanzen', stat: 'observations', start: 10, factor: 5, tiers: 10 },
  { id: 'wishes', name: 'Wunscherfüller', text: 'Erfülle {n} Wünsche', stat: 'wishes', start: 3, factor: 4, tiers: 10 },
  { id: 'villagers', name: 'Wachsendes Dorf', text: 'Erreiche {n} Bewohner', stat: 'villagers_max', start: 5, factor: 2, tiers: 8 },
  { id: 'bread', name: 'Bäckermeisterin', text: 'Backe {n} Brote', stat: 'produced:bread', start: 10, factor: 10, tiers: 10 },
  { id: 'research', name: 'Gelehrt', text: 'Schließe {n} Forschungen ab', stat: 'research_done', start: 3, factor: 3, tiers: 8 },
  { id: 'decor', name: 'Verschönerer', text: 'Platziere {n} Dekorationen', stat: 'decor_placed', start: 10, factor: 5, tiers: 10 },
  { id: 'regions', name: 'Entdecker des Tals', text: 'Erschließe {n} Regionen', stat: 'regions', start: 2, factor: 2, tiers: 2 },
];

export function achievementTarget(def: AchievementDef, tier: number): number {
  return Math.round(def.start * Math.pow(def.factor, tier));
}

export function achievementReward(tier: number): { coins: number; starshards: number; xp: number } {
  return {
    coins: Math.round(50 * Math.pow(2.2, tier)),
    starshards: Math.min(10, tier + 1),
    xp: Math.round(80 * Math.pow(2.4, tier)),
  };
}
