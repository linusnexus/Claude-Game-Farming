import type { Season, WeatherKind } from '../core/types';

export type SpeciesGroup = 'butterfly' | 'bird' | 'fish' | 'insect' | 'mammal' | 'flower' | 'spirit';
export type Habitat = 'meadow' | 'forest' | 'water' | 'mountain' | 'village' | 'sky';

export interface SpeciesDef {
  id: string;
  name: string;
  group: SpeciesGroup;
  rarity: 1 | 2 | 3 | 4 | 5;
  seasons: Season[];
  /** Uhrzeit-Fenster [von, bis) in Stunden; von > bis bedeutet über Mitternacht */
  hours: [number, number];
  weather?: WeatherKind[];
  habitat: Habitat;
  harmonyMin: number;
  description: string;
  color: number;
  /** Zweitfarbe (Flügel-Muster, Bauch …) */
  accent?: number;
  /** Nur nach diesem Story-Flag sichtbar */
  flag?: string;
}

const ALL: Season[] = [0, 1, 2, 3];
const WARM: Season[] = [0, 1, 2];

const list: SpeciesDef[] = [
  // Schmetterlinge
  { id: 'zitronenfalter', name: 'Zitronenfalter', group: 'butterfly', rarity: 1, seasons: [0, 1], hours: [8, 18], habitat: 'meadow', harmonyMin: 0, color: 0xf7e35a, accent: 0xe8c23a, description: 'Einer der ersten Boten des Frühlings – leuchtend gelb wie ein Sonnenstrahl.' },
  { id: 'tagpfauenauge', name: 'Tagpfauenauge', group: 'butterfly', rarity: 1, seasons: WARM, hours: [9, 18], habitat: 'meadow', harmonyMin: 0, color: 0xc4442f, accent: 0x3a5bd0, description: 'Seine Flügel tragen große blaue „Augen“, die Vögel erschrecken.' },
  { id: 'kleiner_fuchs', name: 'Kleiner Fuchs', group: 'butterfly', rarity: 1, seasons: WARM, hours: [8, 18], habitat: 'village', harmonyMin: 0, color: 0xe07b39, accent: 0x2b2b2b, description: 'Ein orangefarbener Falter, der gern in Dorfgärten rastet.' },
  { id: 'blaeuling', name: 'Hauhechel-Bläuling', group: 'butterfly', rarity: 2, seasons: [1], hours: [9, 17], habitat: 'meadow', harmonyMin: 30, color: 0x6fa8ff, accent: 0xdfe8ff, description: 'Winzig und himmelblau, tanzt er über sommerliche Wiesen.' },
  { id: 'admiral', name: 'Admiral', group: 'butterfly', rarity: 2, seasons: [1, 2], hours: [9, 18], habitat: 'village', harmonyMin: 20, color: 0x2b2b2b, accent: 0xe0452f, description: 'Schwarz mit roten Bändern – ein eleganter Wanderfalter.' },
  { id: 'aurorafalter', name: 'Aurorafalter', group: 'butterfly', rarity: 2, seasons: [0], hours: [8, 17], habitat: 'meadow', harmonyMin: 30, color: 0xfdfcf6, accent: 0xff8a2a, description: 'Weiß mit orange glühenden Flügelspitzen, wie ein Sonnenaufgang.' },
  { id: 'schwalbenschwanz', name: 'Schwalbenschwanz', group: 'butterfly', rarity: 3, seasons: [1], hours: [10, 16], habitat: 'meadow', harmonyMin: 50, color: 0xf3d35c, accent: 0x1f1f1f, description: 'Groß, prächtig und selten – mit kleinen Schwänzchen an den Flügeln.' },
  { id: 'frostspanner', name: 'Frostspanner', group: 'butterfly', rarity: 3, seasons: [3], hours: [10, 15], habitat: 'forest', harmonyMin: 30, color: 0xdfe8f0, accent: 0xa8b8c8, description: 'Ein zarter Falter, der sogar im Schnee fliegt.' },
  { id: 'mondfalter', name: 'Mondfalter', group: 'butterfly', rarity: 4, seasons: [1], hours: [21, 4], habitat: 'forest', harmonyMin: 65, color: 0xbfe3ff, accent: 0x7fd4ff, description: 'Seine Flügel schimmern im Mondlicht, als wären sie aus Glas.' },
  { id: 'goldfalter', name: 'Goldener Sonnenfalter', group: 'butterfly', rarity: 5, seasons: [0, 1], hours: [6, 8], habitat: 'meadow', harmonyMin: 75, color: 0xffd700, accent: 0xfff2a8, description: 'Eine Legende des Tals: Er erscheint nur im ersten Morgenlicht, wenn die Natur im Einklang ist.' },

  // Vögel
  { id: 'rotkehlchen', name: 'Rotkehlchen', group: 'bird', rarity: 1, seasons: ALL, hours: [6, 18], habitat: 'village', harmonyMin: 0, color: 0xd9603b, accent: 0x8a6a4a, description: 'Neugierig und zutraulich, singt es auch im Winter.' },
  { id: 'kohlmeise', name: 'Kohlmeise', group: 'bird', rarity: 1, seasons: ALL, hours: [7, 18], habitat: 'forest', harmonyMin: 0, color: 0xf2d14b, accent: 0x2b2b2b, description: 'Ein fröhlicher Gast an jedem Vogelhaus.' },
  { id: 'schwalbe', name: 'Rauchschwalbe', group: 'bird', rarity: 2, seasons: [0, 1], hours: [7, 20], habitat: 'sky', harmonyMin: 20, color: 0x24304f, accent: 0xc2445a, description: 'Schießt pfeilschnell über die Felder – ein Zeichen für schönes Wetter.' },
  { id: 'graureiher', name: 'Graureiher', group: 'bird', rarity: 2, seasons: WARM, hours: [6, 19], habitat: 'water', harmonyMin: 20, color: 0x9aa3ad, accent: 0x3a3f5c, description: 'Steht reglos im flachen Wasser und wartet geduldig.' },
  { id: 'buntspecht', name: 'Buntspecht', group: 'bird', rarity: 2, seasons: ALL, hours: [8, 17], habitat: 'forest', harmonyMin: 30, color: 0x2b2b2b, accent: 0xc23b3b, description: 'Sein Klopfen hallt durch den ganzen Wald.' },
  { id: 'stieglitz', name: 'Stieglitz', group: 'bird', rarity: 2, seasons: [1, 2], hours: [8, 18], habitat: 'meadow', harmonyMin: 35, color: 0xe94f37, accent: 0xf2d14b, description: 'Bunt wie ein Malkasten, liebt er Distelsamen.' },
  { id: 'eisvogel', name: 'Eisvogel', group: 'bird', rarity: 3, seasons: WARM, hours: [6, 19], habitat: 'water', harmonyMin: 55, color: 0x2fa3d8, accent: 0xf08a2c, description: 'Ein fliegendes Juwel, das blitzschnell ins Wasser taucht.' },
  { id: 'waldkauz', name: 'Waldkauz', group: 'bird', rarity: 3, seasons: ALL, hours: [20, 5], habitat: 'forest', harmonyMin: 40, color: 0x8a6a4a, accent: 0xd9c29a, description: 'Sein „Huhu“ begleitet die stillen Nächte des Tals.' },
  { id: 'steinadler', name: 'Steinadler', group: 'bird', rarity: 4, seasons: ALL, hours: [9, 17], habitat: 'mountain', harmonyMin: 50, color: 0x6b4b2a, accent: 0xe2a75a, description: 'Majestätisch kreist er um die höchsten Gipfel.' },
  { id: 'kranich', name: 'Kranich', group: 'bird', rarity: 4, seasons: [0, 2], hours: [6, 10], habitat: 'sky', harmonyMin: 60, color: 0xcfd6dc, accent: 0xc2445a, description: 'Auf ihrer langen Reise rasten Kraniche manchmal im Tal.' },

  // Fische
  { id: 'forelle', name: 'Bachforelle', group: 'fish', rarity: 1, seasons: ALL, hours: [0, 24], habitat: 'water', harmonyMin: 0, color: 0x8a9a6a, accent: 0xd94f3a, description: 'Rote Tupfen und klares Bergwasser – die Königin der Bäche.' },
  { id: 'barsch', name: 'Flussbarsch', group: 'fish', rarity: 1, seasons: ALL, hours: [0, 24], habitat: 'water', harmonyMin: 0, color: 0x7a8a4a, accent: 0xe07a3a, description: 'Gestreift und gesellig, schwimmt er in kleinen Schwärmen.' },
  { id: 'saibling', name: 'Seesaibling', group: 'fish', rarity: 2, seasons: ALL, hours: [0, 24], habitat: 'water', harmonyMin: 20, color: 0x6a7a8a, accent: 0xf08a5a, description: 'Lebt tief im kalten Bergsee.' },
  { id: 'aesche', name: 'Äsche', group: 'fish', rarity: 3, seasons: [0, 3], hours: [0, 24], habitat: 'water', harmonyMin: 40, color: 0x9aa3ad, accent: 0x7a5cc2, description: 'Ihre große Rückenflosse schimmert violett.' },
  { id: 'hecht', name: 'Hecht', group: 'fish', rarity: 3, seasons: WARM, hours: [0, 24], habitat: 'water', harmonyMin: 30, color: 0x5a7a4a, accent: 0xd9c29a, description: 'Der stille Jäger im Schilf.' },
  { id: 'aal', name: 'Aal', group: 'fish', rarity: 3, seasons: WARM, hours: [20, 5], habitat: 'water', harmonyMin: 40, color: 0x3a4a3a, accent: 0x8a9a6a, description: 'Nur nachts wagt er sich aus seinem Versteck.' },
  { id: 'goldkoi', name: 'Goldkoi', group: 'fish', rarity: 5, seasons: ALL, hours: [5, 9], habitat: 'water', harmonyMin: 85, color: 0xf5b52a, accent: 0xffffff, description: 'Man sagt, er sei ein Kind des Wolkenkois.' },

  // Insekten
  { id: 'marienkaefer', name: 'Marienkäfer', group: 'insect', rarity: 1, seasons: [0, 1], hours: [9, 18], habitat: 'meadow', harmonyMin: 0, color: 0xd9302f, accent: 0x1f1f1f, description: 'Sieben Punkte bringen Glück, sagt Opa Tomas.' },
  { id: 'hummel', name: 'Hummel', group: 'insect', rarity: 1, seasons: [0, 1], hours: [7, 19], habitat: 'meadow', harmonyMin: 0, color: 0xf2c94c, accent: 0x2b2b2b, description: 'Brummt gemütlich von Blüte zu Blüte.' },
  { id: 'libelle', name: 'Blaugrüne Mosaikjungfer', group: 'insect', rarity: 2, seasons: [1, 2], hours: [9, 18], habitat: 'water', harmonyMin: 30, color: 0x3fbfa8, accent: 0x6fa8ff, description: 'Schwebt wie ein kleiner Hubschrauber über dem Wasser.' },
  { id: 'gluehwuermchen', name: 'Glühwürmchen', group: 'insect', rarity: 2, seasons: [1], hours: [21, 2], habitat: 'meadow', harmonyMin: 45, color: 0xd8ff6a, accent: 0xfff6a8, description: 'In warmen Sommernächten verwandeln sie die Wiese in einen Sternenhimmel.' },
  { id: 'hirschkaefer', name: 'Hirschkäfer', group: 'insect', rarity: 4, seasons: [1], hours: [19, 23], habitat: 'forest', harmonyMin: 60, color: 0x5a3a2a, accent: 0x8a5a3a, description: 'Der größte Käfer des Waldes – mit prächtigem Geweih.' },

  // Säugetiere
  { id: 'feldhase', name: 'Feldhase', group: 'mammal', rarity: 1, seasons: WARM, hours: [6, 20], habitat: 'meadow', harmonyMin: 0, color: 0xb08a5a, accent: 0xf3ead8, description: 'Hoppelt über die Wiesen und verschwindet blitzschnell.' },
  { id: 'eichhoernchen', name: 'Eichhörnchen', group: 'mammal', rarity: 1, seasons: WARM, hours: [7, 18], habitat: 'forest', harmonyMin: 0, color: 0xc0642a, accent: 0xf3ead8, description: 'Versteckt Nüsse – und vergisst die Hälfte davon.' },
  { id: 'reh', name: 'Reh', group: 'mammal', rarity: 2, seasons: ALL, hours: [5, 10], habitat: 'forest', harmonyMin: 30, color: 0xa8754a, accent: 0xf3ead8, description: 'Scheu und sanft, zeigt es sich in der Morgendämmerung.' },
  { id: 'igel', name: 'Igel', group: 'mammal', rarity: 2, seasons: WARM, hours: [19, 5], habitat: 'village', harmonyMin: 30, color: 0x7a5a3a, accent: 0xd9c29a, description: 'Schnüffelt nachts durch die Gärten des Dorfes.' },
  { id: 'fuchs', name: 'Rotfuchs', group: 'mammal', rarity: 3, seasons: ALL, hours: [18, 7], habitat: 'forest', harmonyMin: 40, color: 0xe0702a, accent: 0xffffff, description: 'Schlau und verspielt – im Winter mit dichtem Fell.' },
  { id: 'murmeltier', name: 'Murmeltier', group: 'mammal', rarity: 3, seasons: WARM, hours: [8, 17], habitat: 'mountain', harmonyMin: 40, color: 0x9a7a5a, accent: 0xd9c29a, description: 'Pfeift laut, wenn ein Adler am Himmel kreist.' },
  { id: 'fischotter', name: 'Fischotter', group: 'mammal', rarity: 4, seasons: ALL, hours: [18, 8], habitat: 'water', harmonyMin: 65, color: 0x6a4a3a, accent: 0xc9a46a, description: 'Verspielt rutscht er die Uferböschung hinunter.' },
  { id: 'gams', name: 'Gämse', group: 'mammal', rarity: 4, seasons: ALL, hours: [7, 18], habitat: 'mountain', harmonyMin: 55, color: 0x6b4f35, accent: 0xf3ead8, description: 'Klettert sicher über die steilsten Felsen.' },

  // Pflanzen
  { id: 'klatschmohn', name: 'Klatschmohn', group: 'flower', rarity: 1, seasons: [1], hours: [0, 24], habitat: 'meadow', harmonyMin: 0, color: 0xe0302a, accent: 0x1f1f1f, description: 'Leuchtend rote Tupfen im Sommerkorn.' },
  { id: 'kirschbluete', name: 'Kirschblüte', group: 'flower', rarity: 1, seasons: [0], hours: [0, 24], habitat: 'village', harmonyMin: 0, color: 0xf6b6cc, accent: 0xffffff, description: 'Für ein paar Tage im Frühling ist das Tal rosa.' },
  { id: 'lavendel', name: 'Lavendel', group: 'flower', rarity: 2, seasons: [1], hours: [0, 24], habitat: 'meadow', harmonyMin: 30, color: 0x9a7ad8, accent: 0x6a9a5a, description: 'Duftet nach Sommer und Ruhe.' },
  { id: 'schneegloeckchen', name: 'Schneeglöckchen', group: 'flower', rarity: 2, seasons: [3], hours: [0, 24], habitat: 'forest', harmonyMin: 30, color: 0xffffff, accent: 0x7ac25a, description: 'Durchbricht als erstes die Schneedecke.' },
  { id: 'seerose', name: 'Seerose', group: 'flower', rarity: 2, seasons: [1], hours: [7, 19], habitat: 'water', harmonyMin: 35, color: 0xf6d0e0, accent: 0xf2d14b, description: 'Öffnet ihre Blüte nur, wenn die Sonne scheint.' },
  { id: 'enzian', name: 'Enzian', group: 'flower', rarity: 3, seasons: [0, 1], hours: [0, 24], habitat: 'mountain', harmonyMin: 45, color: 0x2f4fd8, accent: 0x6a9a5a, description: 'Ein Blau, tiefer als der Bergsee.' },
  { id: 'edelweiss', name: 'Edelweiß', group: 'flower', rarity: 4, seasons: [1], hours: [0, 24], habitat: 'mountain', harmonyMin: 60, color: 0xf3f0e6, accent: 0xd9d070, description: 'Wächst nur dort, wo kaum jemand hinkommt.' },

  // Geister
  { id: 'moosling', name: 'Moosling', group: 'spirit', rarity: 4, seasons: ALL, hours: [16, 22], habitat: 'forest', harmonyMin: 60, color: 0x8fcf6a, accent: 0xfff6a8, flag: 'shrine', description: 'Ein kleiner Waldgeist mit einem Blatt auf dem Kopf. Er kichert, wenn man ihn entdeckt.' },
  { id: 'laternengeist', name: 'Laternengeist', group: 'spirit', rarity: 4, seasons: [2, 3], hours: [19, 24], habitat: 'village', harmonyMin: 70, color: 0xffc86b, accent: 0xfff2c8, description: 'Ein warmes Licht, das in kalten Nächten zwischen den Häusern tanzt.' },
  { id: 'wolkenkoi', name: 'Wolkenkoi', group: 'spirit', rarity: 5, seasons: ALL, hours: [5, 8], habitat: 'sky', harmonyMin: 90, color: 0xffffff, accent: 0xf5b52a, flag: 'koi', description: 'Der Hüter des Tals. Er schwimmt durch die Wolken um die Gipfel, wenn Mensch und Natur im Einklang sind.' },
];

export const SPECIES_LIST: readonly SpeciesDef[] = list;
export const SPECIES: Record<string, SpeciesDef> = Object.fromEntries(list.map((s) => [s.id, s]));

export const GROUP_NAMES: Record<SpeciesGroup, string> = {
  butterfly: 'Schmetterlinge',
  bird: 'Vögel',
  fish: 'Fische',
  insect: 'Insekten',
  mammal: 'Wildtiere',
  flower: 'Pflanzen',
  spirit: 'Talgeister',
};

/** Liegt `hour` im Fenster [from, to) (mit Mitternachts-Umbruch)? */
export function inHours(hour: number, [from, to]: [number, number]): boolean {
  if (from === 0 && to === 24) return true;
  if (from <= to) return hour >= from && hour < to;
  return hour >= from || hour < to;
}
