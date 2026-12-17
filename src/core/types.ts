// Gemeinsame Typen für Spiel-Logik und Inhalts-Datenbank.

export type SkillId =
  | 'farming'
  | 'woodcutting'
  | 'mining'
  | 'crafting'
  | 'trade'
  | 'research'
  | 'architecture'
  | 'husbandry'
  | 'cooking'
  | 'nature'
  | 'community'
  | 'transport'
  | 'decoration'
  | 'adventure';

/** 0 Frühling, 1 Sommer, 2 Herbst, 3 Winter */
export type Season = 0 | 1 | 2 | 3;

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'fog' | 'storm' | 'snow';

/** Menge je Ressourcen-ID */
export type Cost = Partial<Record<string, number>>;

export interface Unlock {
  villageLevel?: number;
  research?: string;
  chapter?: string;
  skill?: [SkillId, number];
}

export interface Reward {
  resources?: Cost;
  xp?: number;
  skillXp?: Partial<Record<SkillId, number>>;
  /** z. B. 'building:fountain', 'crop:moonflower', 'recipe:cake' */
  unlocks?: string[];
  title?: string;
}

export type Condition =
  | { kind: 'villageLevel'; min: number }
  | { kind: 'chapterDone'; id: string }
  | { kind: 'season'; is: Season }
  | { kind: 'harmony'; min: number }
  | { kind: 'villagers'; min: number }
  | { kind: 'building'; id: string; min: number; level?: number }
  | { kind: 'stat'; id: string; min: number }
  | { kind: 'flag'; id: string }
  | { kind: 'region'; id: string }
  | { kind: 'species'; min: number }
  | { kind: 'avgMood'; min: number }
  | { kind: 'skill'; id: SkillId; min: number };

/** Aussehen einer Figur (Farben als 0xRRGGBB, Stile als Index). */
export interface Appearance {
  skin: number;
  hair: number;
  /** 0 kurz, 1 strubbelig, 2 lang, 3 Zopf, 4 Zöpfe, 5 Dutt, 6 Pferdeschwanz, 7 Bob */
  hairStyle: number;
  eyes: number;
  /** 0 Hemd+Hose, 1 Kleid, 2 Latzhose, 3 Schürzenkleid, 4 Gewand, 5 Weste */
  outfit: number;
  top: number;
  bottom: number;
  /** 0 nichts, 1 Strohhut, 2 Blumenspange, 3 Schal, 4 Brille, 5 Stirnband, 6 Bart, 7 Mütze */
  accessory: number;
  /** relative Körpergröße, 0.85–1.1 */
  height: number;
}

export const SEASON_NAMES = ['Frühling', 'Sommer', 'Herbst', 'Winter'] as const;
