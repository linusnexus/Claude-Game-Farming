// Forschung: ~40 handgeschriebene Kernknoten in 10 Kategorien + je 100 generierte Meisterschaftsstufen.
import type { Cost, Effect } from '../core/types';
import { BUILDINGS } from './buildings';
import { CROPS } from './crops';
import { RECIPES } from './recipes';
import { RESOURCES } from './resources';
import { registerValidator } from './validate';

export type ResearchCategory =
  | 'farming'
  | 'architecture'
  | 'crafting'
  | 'husbandry'
  | 'nature'
  | 'community'
  | 'transport'
  | 'trade'
  | 'mechanics'
  | 'cooking';

export const RESEARCH_CATEGORIES: readonly { id: ResearchCategory; name: string; icon: string }[] = [
  { id: 'farming', name: 'Landwirtschaft', icon: 'wheat' },
  { id: 'architecture', name: 'Architektur', icon: 'hammer' },
  { id: 'crafting', name: 'Handwerk', icon: 'planks' },
  { id: 'husbandry', name: 'Tierzucht', icon: 'egg' },
  { id: 'nature', name: 'Natur', icon: 'leaf' },
  { id: 'community', name: 'Gemeinschaft', icon: 'heart' },
  { id: 'transport', name: 'Transport', icon: 'cart' },
  { id: 'trade', name: 'Handel', icon: 'coins' },
  { id: 'mechanics', name: 'Mechanik', icon: 'gear' },
  { id: 'cooking', name: 'Kochkunst', icon: 'bread' },
];

export interface ResearchDef {
  id: string;
  name: string;
  description: string;
  category: ResearchCategory;
  cost: { knowledge: number; resources?: Cost };
  /** Forschungszeit in Sekunden bei Tempo 1 */
  time: number;
  requires: string[];
  villageLevel: number;
  effects: Effect[];
  /** Meisterschaftsstufe 1–100 (nur generierte Knoten) */
  tier?: number;
}

const sp = (target: string, amount: number): Effect => ({ kind: 'speed', target, amount });

function node(
  category: ResearchCategory,
  id: string,
  name: string,
  description: string,
  villageLevel: number,
  knowledge: number,
  time: number,
  requires: string[],
  effects: Effect[],
  resources?: Cost,
): ResearchDef {
  return { id, name, description, category, cost: resources ? { knowledge, resources } : { knowledge }, time, requires, villageLevel, effects };
}

const CORE: ResearchDef[] = [
  // Landwirtschaft
  node('farming', 'farm_rotation', 'Fruchtfolge', 'Wechselnde Saaten halten den Boden gesund: +10 % Ernte.', 8, 40, 90, [], [{ kind: 'yield', target: 'all', amount: 0.1 }]),
  node('farming', 'farm_irrigation', 'Bewässerungsgräben', 'Kleine Gräben tragen das Brunnenwasser weiter: Brunnen wirken 2 Felder weiter.', 10, 120, 180, ['farm_rotation'], [{ kind: 'wellRadius', amount: 2 }]),
  node('farming', 'farm_greenhouse', 'Frühbeete', 'Glasabdeckungen schützen junge Pflanzen: außerhalb der Saison wachsen sie doppelt so schnell.', 13, 300, 300, ['farm_irrigation'], [{ kind: 'offSeason', amount: 0.25 }]),
  node('farming', 'farm_moonflower', 'Mondblumen-Saat', 'Ein altes Gartenbuch verrät, wie man Mondblumen zieht.', 15, 700, 480, ['farm_greenhouse'], [
    { kind: 'unlock', id: 'crop:moonflower' },
    { kind: 'yield', target: 'moonflower', amount: 0.2 },
  ]),
  // Architektur
  node('architecture', 'arch_scaffold', 'Gerüstbau', 'Ein zweites Gerüst-Set: ein weiterer Bautrupp.', 8, 50, 120, [], [{ kind: 'buildSlots', amount: 1 }]),
  node('architecture', 'arch_cellars', 'Kellergewölbe', 'Kühle Keller unter den Häusern: +100 Lagerplatz je Ware.', 10, 150, 240, [], [{ kind: 'storage', amount: 100 }], { stone: 100 }),
  node('architecture', 'arch_masonry', 'Steinmetzkunst', 'Geschickte Hände brechen Stein schneller: Steinbruch +20 % Tempo.', 11, 200, 240, ['arch_scaffold'], [sp('quarry', 0.2)]),
  node('architecture', 'arch_guild', 'Baumeister-Gilde', 'Die besten Handwerker des Tals bauen gemeinsam: ein weiterer Bautrupp.', 18, 900, 600, ['arch_cellars', 'arch_masonry'], [{ kind: 'buildSlots', amount: 1 }]),
  // Handwerk
  node('crafting', 'craft_saws', 'Scharfe Sägen', 'Gehärtete Sägeblätter: Sägewerk +20 % Tempo.', 8, 60, 120, [], [sp('sawmill', 0.2)]),
  node('crafting', 'craft_kilns', 'Bessere Brennöfen', 'Heißere Öfen brennen Ziegel schneller: Ziegelei +20 % Tempo.', 12, 250, 240, ['craft_saws'], [sp('brickworks', 0.2)]),
  node('crafting', 'craft_bellows', 'Blasebälge', 'Mehr Luft, mehr Glut: Schmiede +20 % Tempo.', 14, 450, 300, ['craft_kilns'], [sp('smithy', 0.2)]),
  node('crafting', 'craft_finetools', 'Feinwerkzeug', 'Feine Werkzeuge für feine Arbeit: Schreinerei und Weberei +15 % Tempo.', 16, 700, 420, ['craft_bellows'], [
    sp('carpenter', 0.15),
    sp('weaver', 0.15),
  ]),
  // Tierzucht
  node('husbandry', 'hus_feed', 'Kraftfutter', 'Gutes Futter macht glückliche Tiere: Hühner- und Kuhstall +15 % Tempo.', 8, 60, 120, [], [sp('chicken_coop', 0.15), sp('cow_barn', 0.15)]),
  node('husbandry', 'hus_shearing', 'Schurkunst', 'Sanftes Scheren mit Gesang: Schafweide +20 % Tempo.', 10, 150, 180, ['hus_feed'], [sp('sheep_pen', 0.2)]),
  node('husbandry', 'hus_bees', 'Bienenkunde', 'Wer Bienen versteht, erntet mehr Honig: Bienenstöcke +25 % Tempo.', 11, 220, 240, ['hus_feed'], [sp('beehive', 0.25)]),
  node('husbandry', 'hus_dairy', 'Milchkammer', 'Kühle Milchkammern: Kuhstall und Dorfküche +10 % Tempo.', 14, 450, 360, ['hus_shearing', 'hus_bees'], [sp('cow_barn', 0.1), sp('kitchen', 0.1)]),
  // Natur
  node('nature', 'nat_nursery', 'Baumschule', 'Setzlinge aus eigener Zucht: Förster +20 % Tempo, +3 Naturharmonie.', 8, 50, 120, [], [sp('forester', 0.2), { kind: 'harmony', amount: 3 }]),
  node('nature', 'nat_meadows', 'Wildblumenwiesen', 'Bunte Wiesen statt kahler Ränder: +5 Naturharmonie.', 10, 140, 180, ['nat_nursery'], [{ kind: 'harmony', amount: 5 }]),
  node('nature', 'nat_spirits', 'Lied der Talgeister', 'Wer leise singt, hört die Talgeister antworten: +3 Laune, +3 Naturharmonie.', 13, 350, 300, ['nat_meadows'], [
    { kind: 'mood', amount: 3 },
    { kind: 'harmony', amount: 3 },
  ]),
  node('nature', 'nat_oldforest', 'Uralter Wald', 'Die alten Bäume lehren Geduld: Holzfäller +20 % Tempo, +4 Naturharmonie.', 17, 800, 480, ['nat_spirits'], [
    sp('lumberjack', 0.2),
    { kind: 'harmony', amount: 4 },
  ]),
  // Gemeinschaft
  node('community', 'com_festivals', 'Dorffeste', 'Musik, Lampions und Kuchen: +4 Laune für alle.', 8, 50, 120, [], [{ kind: 'mood', amount: 4 }]),
  node('community', 'com_school', 'Dorfschule', 'Kinder lernen lesen, Erwachsene lernen mit: Bibliothek +20 % Tempo.', 9, 100, 180, [], [sp('library', 0.2)]),
  node('community', 'com_scholars', 'Gelehrtenrunde', 'Wöchentliche Treffen der Wissbegierigen: ein zweiter Forschungsplatz.', 14, 500, 420, ['com_school'], [{ kind: 'researchSlots', amount: 1 }]),
  node('community', 'com_spirit', 'Gemeinsinn', 'Gemeinsam geht alles leichter: +4 Laune und +3 % Tempo überall.', 19, 1100, 600, ['com_festivals', 'com_scholars'], [
    { kind: 'mood', amount: 4 },
    sp('all', 0.03),
  ]),
  // Transport
  node('transport', 'trans_barrows', 'Schubkarren', 'Schneller tragen: Bewohner laufen 15 % schneller, +50 Lagerplatz.', 8, 50, 120, [], [
    { kind: 'moveSpeed', amount: 0.15 },
    { kind: 'storage', amount: 50 },
  ]),
  node('transport', 'trans_carts', 'Ochsenkarren', 'Große Karren bringen mehr ins Lager: +100 Lagerplatz je Ware.', 11, 220, 240, ['trans_barrows'], [{ kind: 'storage', amount: 100 }], { planks: 80 }),
  node('transport', 'trans_paving', 'Gepflasterte Wege', 'Feste Wege bei jedem Wetter: Bewohner laufen 15 % schneller.', 13, 350, 300, ['trans_barrows'], [{ kind: 'moveSpeed', amount: 0.15 }]),
  node('transport', 'trans_depots', 'Vorratshäuser', 'Ein Netz kleiner Vorratshäuser: +200 Lagerplatz je Ware.', 17, 850, 480, ['trans_carts', 'trans_paving'], [{ kind: 'storage', amount: 200 }]),
  // Handel
  node('trade', 'trade_scales', 'Geeichte Waagen', 'Ehrliche Waagen, bessere Preise: +5 % Verkaufspreise.', 8, 50, 120, [], [{ kind: 'sellPrice', amount: 0.05 }]),
  node('trade', 'trade_contacts', 'Handelskontakte', 'Lio erzählt anderen Händlern von deinem Dorf: +5 % Verkaufspreise.', 11, 220, 240, ['trade_scales'], [{ kind: 'sellPrice', amount: 0.05 }]),
  node('trade', 'trade_guild', 'Händlergilde', 'Gemeinsam verhandeln: +10 % Verkaufspreise.', 15, 600, 420, ['trade_contacts'], [{ kind: 'sellPrice', amount: 0.1 }]),
  node('trade', 'trade_fair', 'Jahrmarkt', 'Einmal im Jahr kommt das ganze Tal zusammen: +5 % Verkaufspreise, +2 Laune.', 19, 1100, 600, ['trade_guild', 'com_festivals'], [
    { kind: 'sellPrice', amount: 0.05 },
    { kind: 'mood', amount: 2 },
  ]),
  // Mechanik
  node('mechanics', 'mech_gears', 'Zahnräder', 'Hölzerne Zahnräder nutzen den Wind besser: Windmühle +20 % Tempo.', 8, 60, 120, [], [sp('windmill', 0.2)]),
  node('mechanics', 'mech_waterwheel', 'Wasserräder', 'Der Fluss hilft mit: Sägewerk +15 %, Windmühle +10 % Tempo.', 12, 260, 300, ['mech_gears'], [sp('sawmill', 0.15), sp('windmill', 0.1)]),
  node('mechanics', 'mech_pulleys', 'Flaschenzüge', 'Schwere Lasten werden leicht: Bergwerk und Steinbruch +15 % Tempo.', 13, 350, 300, ['mech_gears'], [sp('mine', 0.15), sp('quarry', 0.15)]),
  node('mechanics', 'mech_clockwork', 'Uhrwerke', 'Präzise Mechanik für das ganze Dorf: +5 % Tempo überall.', 20, 1200, 600, ['mech_waterwheel', 'mech_pulleys'], [sp('all', 0.05)]),
  // Kochkunst
  node('cooking', 'cook_ovens', 'Steinöfen', 'Gleichmäßige Hitze: Bäckerei +20 % Tempo.', 8, 60, 120, [], [sp('bakery', 0.2)]),
  node('cooking', 'cook_book', 'Omas Rezeptbuch', 'Großmutter Eldas Rezepte: Dorfküche +20 % Tempo.', 10, 150, 180, [], [sp('kitchen', 0.2)]),
  node('cooking', 'cook_herbs', 'Kräuterküche', 'Frische Kräuter machen jedes Essen besser: +3 Laune.', 13, 350, 300, ['cook_book'], [{ kind: 'mood', amount: 3 }]),
  node('cooking', 'cook_tea', 'Teezeremonie', 'Stille Momente bei einer Tasse Tee: Teehaus +25 % Tempo, +2 Laune.', 16, 700, 420, ['cook_herbs'], [
    sp('tea_house', 0.25),
    { kind: 'mood', amount: 2 },
  ]),
];

export const MASTERY_TIERS = 100;

/** Wissen für Meisterschaftsstufe t: 60 · t^1,7 */
export function masteryCost(tier: number): number {
  return Math.round(60 * Math.pow(tier, 1.7));
}

/** Wirkung je Meisterschaftsstufe */
const MASTERY: Record<ResearchCategory, (t: number) => Effect[]> = {
  farming: (t) => [sp('field', 0.01), ...(t % 10 === 0 ? [{ kind: 'yield', target: 'all', amount: 0.05 } as Effect] : [])],
  architecture: (t) => [{ kind: 'storage', amount: 5 }, ...(t % 25 === 0 ? [{ kind: 'buildSlots', amount: 1 } as Effect] : [])],
  crafting: () => ['sawmill', 'brickworks', 'smithy', 'carpenter', 'weaver'].map((b) => sp(b, 0.01)),
  husbandry: () => ['chicken_coop', 'cow_barn', 'sheep_pen', 'beehive'].map((b) => sp(b, 0.01)),
  nature: () => [{ kind: 'harmony', amount: 0.2 }, sp('forester', 0.01), sp('lumberjack', 0.005)],
  community: (t) => [{ kind: 'mood', amount: 0.1 }, sp('library', 0.01), ...(t % 50 === 0 ? [{ kind: 'researchSlots', amount: 1 } as Effect] : [])],
  transport: () => [
    { kind: 'moveSpeed', amount: 0.005 },
    { kind: 'storage', amount: 3 },
  ],
  trade: () => [{ kind: 'sellPrice', amount: 0.005 }],
  mechanics: () => [sp('all', 0.003), sp('windmill', 0.01), sp('mine', 0.01)],
  cooking: () => ['bakery', 'kitchen', 'tea_house', 'windmill'].map((b) => sp(b, 0.01)),
};

function num(x: number): string {
  return String(Math.round(x * 10) / 10).replace('.', ',');
}

/** Wirkung als kurzer deutscher Text */
export function describeEffect(e: Effect): string {
  switch (e.kind) {
    case 'speed': {
      const p = num(e.amount * 100);
      if (e.target === 'all') return `+${p} % Tempo überall`;
      if (e.target === 'field') return `Felder wachsen ${p} % schneller`;
      if (e.target === 'research') return `Forschung ${p} % schneller`;
      return `${BUILDINGS[e.target]?.name ?? e.target}: +${p} % Tempo`;
    }
    case 'yield':
      return e.target === 'all' ? `+${num(e.amount * 100)} % Ernte` : `${CROPS[e.target]?.name ?? e.target}: +${num(e.amount * 100)} % Ernte`;
    case 'unlock': {
      const [kind, id] = e.id.split(':');
      const name = kind === 'crop' ? CROPS[id]?.name : kind === 'building' ? BUILDINGS[id]?.name : RECIPES[id]?.name;
      return `Schaltet ${name ?? id} frei`;
    }
    case 'storage':
      return `+${num(e.amount)} Lagerplatz je Ware`;
    case 'sellPrice':
      return `+${num(e.amount * 100)} % Verkaufspreise`;
    case 'wellRadius':
      return `Brunnen wirken ${num(e.amount)} Felder weiter`;
    case 'offSeason':
      return `Außerhalb der Saison +${num(e.amount * 100)} % Wachstum`;
    case 'mood':
      return `+${num(e.amount)} Laune für alle`;
    case 'harmony':
      return `+${num(e.amount)} Naturharmonie`;
    case 'researchSlots':
      return `+${num(e.amount)} Forschungsplatz`;
    case 'buildSlots':
      return `+${num(e.amount)} Bautrupp`;
    case 'moveSpeed':
      return `Bewohner laufen ${num(e.amount * 100)} % schneller`;
  }
}

function mastery(): ResearchDef[] {
  const out: ResearchDef[] = [];
  for (const c of RESEARCH_CATEGORIES) {
    const core = CORE.filter((r) => r.category === c.id).map((r) => r.id);
    for (let t = 1; t <= MASTERY_TIERS; t++) {
      const effects = MASTERY[c.id](t);
      out.push({
        id: `${c.id}_m${t}`,
        name: `Meisterschaft ${c.name} ${t}`,
        description: effects.map(describeEffect).join(', ') + '.',
        category: c.id,
        cost: { knowledge: masteryCost(t) },
        time: Math.round(120 * Math.pow(t, 0.8)),
        requires: t === 1 ? core : [`${c.id}_m${t - 1}`],
        villageLevel: 15 + 5 * t,
        effects,
        tier: t,
      });
    }
  }
  return out;
}

let ALL: ResearchDef[] | null = null;
let BY_ID: Map<string, ResearchDef> | null = null;

export function allResearch(): ResearchDef[] {
  if (!ALL) ALL = [...CORE, ...mastery()];
  return ALL;
}

export function researchById(id: string): ResearchDef | undefined {
  if (!BY_ID) BY_ID = new Map(allResearch().map((r) => [r.id, r]));
  return BY_ID.get(id);
}

/** Querverweise der Forschung prüfen (Teil von validateContent) */
export function validateResearch(): string[] {
  const errors: string[] = [];
  const all = allResearch();
  const ids = new Set<string>();
  for (const r of all) {
    if (ids.has(r.id)) errors.push(`Forschung: doppelte ID ${r.id}`);
    ids.add(r.id);
  }
  for (const r of all) {
    for (const q of r.requires) if (!ids.has(q)) errors.push(`Forschung ${r.id}: unbekannte Voraussetzung ${q}`);
    for (const id of Object.keys(r.cost.resources ?? {})) if (!RESOURCES[id]) errors.push(`Forschung ${r.id}: unbekannte Ressource ${id}`);
    for (const e of r.effects) {
      if (e.kind === 'speed' && !['all', 'field', 'research'].includes(e.target) && !BUILDINGS[e.target])
        errors.push(`Forschung ${r.id}: unbekanntes Tempo-Ziel ${e.target}`);
      if (e.kind === 'yield' && e.target !== 'all' && !CROPS[e.target]) errors.push(`Forschung ${r.id}: unbekannte Pflanze ${e.target}`);
      if (e.kind === 'unlock') {
        const [kind, id] = e.id.split(':');
        const ok = kind === 'crop' ? CROPS[id] : kind === 'building' ? BUILDINGS[id] : kind === 'recipe' ? RECIPES[id] : undefined;
        if (!ok) errors.push(`Forschung ${r.id}: unbekannte Freischaltung ${e.id}`);
      }
    }
  }
  return errors;
}

registerValidator(validateResearch);
