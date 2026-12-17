import type { Appearance } from '../core/types';

export interface CharacterDef {
  id: string;
  name: string;
  role: string;
  appearance: Appearance;
  /** Ist die Figur ein Bewohner, der im Dorf lebt und arbeitet? */
  villager: boolean;
  /** Feste Eigenschaften für Story-Bewohner */
  traits?: string[];
  favoriteFood?: string;
}

export const CHARACTERS: Record<string, CharacterDef> = {
  tomas: {
    id: 'tomas',
    name: 'Opa Tomas',
    role: 'Der letzte Bauer des Tals',
    villager: true,
    traits: ['calm', 'naturefriend'],
    favoriteFood: 'soup',
    appearance: { skin: 0xf0c6a2, hair: 0xf2f2f4, hairStyle: 0, eyes: 0x5a4632, outfit: 5, top: 0x6d8a4b, bottom: 0x6b4f35, accessory: 6, height: 0.94 },
  },
  mira: {
    id: 'mira',
    name: 'Mira',
    role: 'Tomas’ Enkelin, voller Ideen',
    villager: true,
    traits: ['diligent', 'sociable'],
    favoriteFood: 'cake',
    appearance: { skin: 0xf8d6b8, hair: 0xe2602b, hairStyle: 3, eyes: 0x3f9a5c, outfit: 3, top: 0xfaf6ea, bottom: 0x4d8f6a, accessory: 2, height: 0.92 },
  },
  hanna: {
    id: 'hanna',
    name: 'Hanna',
    role: 'Kräuterkundige aus dem Nachbartal',
    villager: true,
    traits: ['curious', 'naturefriend'],
    favoriteFood: 'tea',
    appearance: { skin: 0xf3d0b8, hair: 0x6b4a9a, hairStyle: 2, eyes: 0x7a5cc2, outfit: 1, top: 0x9cc5a1, bottom: 0x5f6f9a, accessory: 4, height: 0.9 },
  },
  lio: {
    id: 'lio',
    name: 'Lio',
    role: 'Reisender Händler vom Pass',
    villager: false,
    appearance: { skin: 0xd9a77c, hair: 0x2d2a3a, hairStyle: 1, eyes: 0xd48a2f, outfit: 0, top: 0x8b3a52, bottom: 0x3a3f5c, accessory: 3, height: 1.0 },
  },
  elda: {
    id: 'elda',
    name: 'Großmutter Elda',
    role: 'Sie wuchs im Wolkental auf',
    villager: false,
    appearance: { skin: 0xf1d1b8, hair: 0xd8d4e8, hairStyle: 5, eyes: 0x5a7fc2, outfit: 1, top: 0x5b6fb0, bottom: 0x4a5a96, accessory: 3, height: 0.88 },
  },
  moosling: {
    id: 'moosling',
    name: 'Moosling',
    role: 'Ein kleiner Geist des Waldes',
    villager: false,
    appearance: { skin: 0x8fcf6a, hair: 0x5aa84a, hairStyle: 0, eyes: 0x202020, outfit: 4, top: 0x7cc25a, bottom: 0x6aa84a, accessory: 0, height: 0.5 },
  },
};

export interface TraitDef {
  id: string;
  name: string;
  description: string;
  /** Arbeitstempo-Faktor (z. B. 0.1 = +10 %) */
  work?: number;
  /** Zusätzliche Laune */
  mood?: number;
  /** Laune bonus bei hoher Naturharmonie */
  nature?: number;
  /** Gesellschafts-Bedürfnis steigt schneller */
  social?: number;
  /** Abwechslung beim Essen zählt doppelt */
  gourmet?: boolean;
  /** Lieblingsjahreszeit */
  season?: 0 | 1 | 2 | 3;
  /** Bonus in Tier-Gebäuden */
  animals?: number;
  /** Bonus in Werkstätten */
  craft?: number;
  /** Bonus beim Wissen */
  knowledge?: number;
}

export const TRAITS: TraitDef[] = [
  { id: 'diligent', name: 'Fleißig', description: 'Arbeitet 10 % schneller.', work: 0.1 },
  { id: 'dreamy', name: 'Verträumt', description: 'Arbeitet etwas langsamer, liebt aber die Natur.', work: -0.05, nature: 8 },
  { id: 'sociable', name: 'Gesellig', description: 'Blüht in Gesellschaft auf.', social: 0.5, mood: 2 },
  { id: 'naturefriend', name: 'Naturfreund', description: 'Freut sich über Bäume, Blumen und Harmonie.', nature: 10 },
  { id: 'gourmet', name: 'Feinschmecker', description: 'Abwechslung beim Essen ist ihm besonders wichtig.', gourmet: true },
  { id: 'earlybird', name: 'Frühaufsteher', description: 'Startet gut gelaunt in den Tag.', mood: 3 },
  { id: 'calm', name: 'Ruhig', description: 'Lässt sich vom Wetter nicht die Laune verderben.', mood: 4 },
  { id: 'musical', name: 'Musikalisch', description: 'Summt bei der Arbeit und hebt die Stimmung.', mood: 3, social: 0.2 },
  { id: 'curious', name: 'Neugierig', description: 'Sammelt in der Bibliothek 20 % mehr Wissen.', knowledge: 0.2 },
  { id: 'sunchild', name: 'Sonnenkind', description: 'Liebt den Sommer.', season: 1 },
  { id: 'snowlover', name: 'Schneeliebhaber', description: 'Liebt den Winter.', season: 3 },
  { id: 'springsoul', name: 'Frühlingsseele', description: 'Liebt den Frühling.', season: 0 },
  { id: 'autumnheart', name: 'Herbstherz', description: 'Liebt den Herbst.', season: 2 },
  { id: 'animallover', name: 'Tierlieb', description: '20 % schneller in Ställen und Imkerei.', animals: 0.2 },
  { id: 'crafty', name: 'Handwerkstalent', description: '15 % schneller in Werkstätten.', craft: 0.15 },
  { id: 'sleepy', name: 'Langschläfer', description: 'Etwas langsamer, aber immer ausgeruht.', work: -0.05, mood: 3 },
];

export const FIRST_NAMES: string[] = [
  'Anni', 'Ben', 'Clara', 'Emil', 'Fenja', 'Greta', 'Hugo', 'Ida', 'Jonas', 'Kira',
  'Lars', 'Mila', 'Nils', 'Ole', 'Paula', 'Quirin', 'Rosa', 'Sami', 'Tilda', 'Ute',
  'Valentin', 'Wilma', 'Xaver', 'Yara', 'Zoe', 'Aiko', 'Ren', 'Haru', 'Nami', 'Kenji',
  'Sora', 'Yuki', 'Emma', 'Finn', 'Lina', 'Theo', 'Frieda', 'Juri', 'Leni', 'Malte',
  'Nora', 'Oskar', 'Pia', 'Rasmus', 'Selma', 'Timo', 'Vera', 'Wenzel', 'Alma', 'Bruno',
  'Cleo', 'Dario', 'Elif', 'Fiete', 'Gesa', 'Henri', 'Inka', 'Jakob', 'Karla', 'Linus',
  'Matti', 'Nele', 'Otto', 'Ronja', 'Smilla', 'Tobi', 'Ylvi', 'Akira', 'Mei', 'Kaito',
  'Lotta', 'Fritzi', 'Bela', 'Edda', 'Mats', 'Runa', 'Svea', 'Kalle', 'Liv', 'Jule',
];

/** Paletten für zufällige Bewohner */
export const PALETTES = {
  skin: [0xfbe0c8, 0xf6d0b0, 0xedc19c, 0xe0ad84, 0xc98f66, 0xa86f4c, 0x8a5a3c],
  hair: [0x2b2230, 0x4a3426, 0x7a4a2a, 0xb5743a, 0xe2a75a, 0xf2d38a, 0xe2602b, 0x9a3b3b, 0x5b6fb0, 0x6b4a9a, 0x4f8f7a, 0xd9d4e8, 0xf0b0c8],
  eyes: [0x3b6fb0, 0x3f9a5c, 0x7a5cc2, 0xd48a2f, 0x5a4632, 0xc2445a, 0x2f8fa0],
  tops: [0xfaf6ea, 0xe8a0a8, 0x9cc5a1, 0x8fb0e8, 0xf2c94c, 0xd98a5a, 0xb5a0d8, 0x6d8a4b, 0x8b3a52, 0x5b6fb0, 0xf4b183],
  bottoms: [0x6b4f35, 0x3a3f5c, 0x4d8f6a, 0x5f6f9a, 0x8a6a4a, 0x2f4a5a, 0x7a5a8a],
};
