import type { Reward, SkillId } from '../core/types';

export interface SkillDef {
  id: SkillId;
  name: string;
  description: string;
  /** Wofür das Bonus-Tempo gilt (Text) */
  bonus: string;
  /** Handgeschriebene Meilenstein-Belohnungen */
  milestones: Record<number, Reward>;
}

export const SKILL_IDS: readonly SkillId[] = [
  'farming',
  'woodcutting',
  'mining',
  'crafting',
  'trade',
  'research',
  'architecture',
  'husbandry',
  'cooking',
  'nature',
  'community',
  'transport',
  'decoration',
  'adventure',
];

/** Titel-Stufen: Level → Titel je Fähigkeit */
const TITLE_LEVELS = [10, 25, 50, 100, 250, 500, 1000] as const;

const base: Record<SkillId, { name: string; description: string; bonus: string; titles: string[] }> = {
  farming: {
    name: 'Landwirtschaft',
    description: 'Säen, pflegen, ernten. Jede Ernte lässt dich wachsen.',
    bonus: 'Ertrag und Wachstum der Felder',
    titles: ['Saatlehrling', 'Feldfreund', 'Erntemeisterin', 'Hüter der Felder', 'Meister der Jahreszeiten', 'Legende des Ackers', 'Ewige Ernte'],
  },
  woodcutting: {
    name: 'Holzfällerei',
    description: 'Holz schlagen und den Wald verstehen.',
    bonus: 'Holzproduktion',
    titles: ['Axtschwinger', 'Waldkenner', 'Holzmeister', 'Herr der Haine', 'Baumflüsterer', 'Legende der Wälder', 'Ewiger Forst'],
  },
  mining: {
    name: 'Bergbau',
    description: 'Stein, Lehm und Erz aus der Tiefe der Berge.',
    bonus: 'Steinbruch und Bergwerk',
    titles: ['Steinklopfer', 'Lehmgräber', 'Erzsucher', 'Bergmeister', 'Herz des Berges', 'Legende der Tiefe', 'Ewiger Fels'],
  },
  crafting: {
    name: 'Handwerk',
    description: 'Bretter, Ziegel, Stoff, Eisen und feine Waren.',
    bonus: 'Werkstätten',
    titles: ['Lehrling', 'Geselle', 'Meisterhand', 'Kunstschmied', 'Großmeister', 'Legende der Werkbank', 'Ewiges Werk'],
  },
  trade: {
    name: 'Handel',
    description: 'Gute Geschäfte am Markt und zuverlässige Lieferungen.',
    bonus: 'Verkaufspreise und Auftragsbelohnungen',
    titles: ['Feilscher', 'Marktgänger', 'Kaufmann', 'Handelsherr', 'Königin des Marktes', 'Legende des Passes', 'Ewiger Handel'],
  },
  research: {
    name: 'Forschung',
    description: 'Wissen sammeln und Neues entdecken.',
    bonus: 'Wissen und Forschungstempo',
    titles: ['Neugierig', 'Bücherwurm', 'Gelehrte', 'Weiser Kopf', 'Sternendeuter', 'Legende des Wissens', 'Ewige Bibliothek'],
  },
  architecture: {
    name: 'Architektur',
    description: 'Bauen und Ausbauen – mit jeder Stufe schöner.',
    bonus: 'Baugeschwindigkeit',
    titles: ['Bauhelfer', 'Zimmerer', 'Baumeisterin', 'Architekt', 'Erbauer des Tals', 'Legende der Dächer', 'Ewige Mauern'],
  },
  husbandry: {
    name: 'Tierzucht',
    description: 'Hühner, Kühe, Schafe und Bienen gut umsorgen.',
    bonus: 'Ställe und Imkerei',
    titles: ['Tierfreund', 'Hirtin', 'Stallmeister', 'Herdenhüter', 'Freund aller Tiere', 'Legende der Weiden', 'Ewiges Leben'],
  },
  cooking: {
    name: 'Kochkunst',
    description: 'Mehl, Brot, Kuchen, Suppe und Tee.',
    bonus: 'Küche, Bäckerei und Mühle',
    titles: ['Küchenhilfe', 'Bäckerin', 'Feinschmecker', 'Meisterkoch', 'Festtafel-Legende', 'Legende des Ofens', 'Ewiges Festmahl'],
  },
  nature: {
    name: 'Naturkunde',
    description: 'Tiere und Pflanzen beobachten, Bäume pflanzen, Harmonie pflegen.',
    bonus: 'Förster, Fischer und Entdeckungen',
    titles: ['Spaziergänger', 'Beobachterin', 'Naturforscher', 'Hüterin der Arten', 'Stimme des Waldes', 'Legende des Tals', 'Ewige Natur'],
  },
  community: {
    name: 'Gemeinschaft',
    description: 'Wünsche erfüllen, Feste feiern, Bewohner glücklich machen.',
    bonus: 'Laune und Anziehung neuer Bewohner',
    titles: ['Nachbar', 'Freundin des Dorfes', 'Festmeister', 'Herz der Gemeinschaft', 'Seele des Tals', 'Legende der Herzen', 'Ewige Freundschaft'],
  },
  transport: {
    name: 'Transport',
    description: 'Wege, Lager und Lieferungen.',
    bonus: 'Lagerplatz und Laufwege',
    titles: ['Bote', 'Wegebauer', 'Lagermeister', 'Herr der Wege', 'Lenker der Pässe', 'Legende der Straßen', 'Ewiger Weg'],
  },
  decoration: {
    name: 'Dekoration',
    description: 'Blumen, Laternen, Brunnen und schöne Plätze.',
    bonus: 'Schönheit und Laune',
    titles: ['Blumenfreund', 'Gestalterin', 'Gartenkünstler', 'Meisterin der Plätze', 'Malerin des Tals', 'Legende der Schönheit', 'Ewige Pracht'],
  },
  adventure: {
    name: 'Abenteuer',
    description: 'Neue Regionen, Geheimnisse und die Geschichte des Tals.',
    bonus: 'Entdeckungen und Sternsplitter',
    titles: ['Wanderer', 'Pfadfinderin', 'Entdecker', 'Kartografin', 'Hüter der Geheimnisse', 'Legende der Gipfel', 'Ewige Reise'],
  },
};

function buildMilestones(id: SkillId): Record<number, Reward> {
  const m: Record<number, Reward> = {};
  TITLE_LEVELS.forEach((lvl, idx) => {
    m[lvl] = {
      title: base[id].titles[idx],
      resources: { coins: Math.round(100 * Math.pow(lvl, 1.3)), starshards: Math.min(25, 2 + idx * 3) },
    };
  });
  return m;
}

export const SKILLS: Record<SkillId, SkillDef> = Object.fromEntries(
  SKILL_IDS.map((id) => [
    id,
    { id, name: base[id].name, description: base[id].description, bonus: base[id].bonus, milestones: buildMilestones(id) },
  ]),
) as Record<SkillId, SkillDef>;

/**
 * Belohnung für das Erreichen eines Levels (handgeschrieben + generiert).
 * Jedes 5. Level: Taler, jedes 10.: ein Sternsplitter, jedes 50.: drei Sternsplitter.
 */
export function skillLevelReward(id: SkillId, level: number): Reward {
  const authored = SKILLS[id].milestones[level];
  const coins = level % 5 === 0 ? Math.round(25 * level) : 0;
  const shards = (level % 10 === 0 ? 1 : 0) + (level % 50 === 0 ? 3 : 0);
  const reward: Reward = { resources: {} };
  if (coins) reward.resources!.coins = coins;
  if (shards) reward.resources!.starshards = shards;
  if (authored) {
    reward.title = authored.title;
    for (const [k, v] of Object.entries(authored.resources ?? {})) {
      reward.resources![k] = (reward.resources![k] ?? 0) + (v ?? 0);
    }
  }
  return reward;
}

/** Titel für eine Fähigkeit auf einem Level (der höchste erreichte). */
export function skillTitle(id: SkillId, level: number): string | null {
  let t: string | null = null;
  TITLE_LEVELS.forEach((lvl, idx) => {
    if (level >= lvl) t = base[id].titles[idx];
  });
  return t;
}

/** Dorflevel-Titel */
const VILLAGE_TITLES: [number, string][] = [
  [1, 'Weiler'],
  [5, 'Kleines Dorf'],
  [10, 'Dorf'],
  [20, 'Blühendes Dorf'],
  [35, 'Marktflecken'],
  [50, 'Kleinstadt'],
  [100, 'Talstadt'],
  [250, 'Juwel der Berge'],
  [500, 'Legendäres Tal'],
  [1000, 'Ewiges Wolkental'],
];

export function villageTitle(level: number): string {
  let t = VILLAGE_TITLES[0][1];
  for (const [l, name] of VILLAGE_TITLES) if (level >= l) t = name;
  return t;
}

/**
 * Belohnung für ein neues Dorflevel: Taler wachsen mit dem Level,
 * jedes 5. Level ein Sternsplitter, jedes 25. zwei weitere.
 */
export function villageLevelReward(level: number): Reward {
  const resources: Record<string, number> = { coins: Math.round(15 * Math.pow(level, 1.2)) };
  const shards = (level % 5 === 0 ? 1 : 0) + (level % 25 === 0 ? 2 : 0);
  if (shards) resources.starshards = shards;
  return { resources };
}
