// Gemeinsame Typen für Spiel-Logik und Inhalts-Datenbank.

/** Drehung in Vierteldrehungen (0 = Tür nach +z) */
export type Rot = 0 | 1 | 2 | 3;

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

// ——— Spielzustand ———

/** Version des Spielstand-Formats (Migrationen in save.ts) */
export const SAVE_VERSION = 3;

export interface TreeEntity {
  id: number;
  i: number;
  j: number;
  species: string;
  /** 0 = Setzling, 1 = ausgewachsen */
  growth: number;
  /** sichtbare Größe 0.85–1.25 */
  scale: number;
}

export interface RockEntity {
  id: number;
  i: number;
  j: number;
  size: number;
}

export type BuildingStatus = 'idle' | 'working' | 'storage_full' | 'missing_input' | 'no_worker' | 'constructing';

export interface Building {
  id: number;
  type: string;
  i: number;
  j: number;
  rot: 0 | 1 | 2 | 3;
  level: number;
  construction: { kind: 'build' | 'upgrade'; remaining: number; total: number } | null;
  workers: number[];
  recipe: string | null;
  /** Fortschritt des laufenden Durchgangs in Sekunden */
  progress: number;
  status: BuildingStatus;
  crop: { id: string; growth: number } | null;
  /** Felder: Bauer pflanzt automatisch nach; Werkstätten: Rezept wiederholen */
  auto: boolean;
}

export interface Wish {
  template: string;
  text: string;
  target: string;
  amount: number;
  since: number;
}

export interface Villager {
  id: number;
  name: string;
  /** Story-Figur (z. B. 'tomas'), sonst undefined */
  character?: string;
  appearance: Appearance;
  traits: string[];
  home: number | null;
  job: number | null;
  needs: { food: number; energy: number; fun: number; social: number };
  mood: number;
  xp: number;
  friendship: number;
  favoriteFood: string;
  wish: Wish | null;
  wishTimer: number;
  arrivedAt: number;
  lastFoods: string[];
}

export interface Order {
  id: number;
  client: string;
  items: Cost;
  reward: Reward;
  tier: number;
}

export interface GoalSet {
  key: string;
  goals: { template: string; target: number; base: number; claimed: boolean }[];
}

export type StoryPhase = 'intro' | 'active' | 'outro' | 'reward' | 'waiting';

export interface StoryState {
  chapter: string | null;
  phase: StoryPhase;
  delivered: string[];
  done: string[];
  seen: string[];
}

export interface ChronicleEntry {
  t: number;
  day: number;
  text: string;
  icon: string;
}

export interface GameState {
  version: number;
  id: string;
  createdAt: number;
  lastTick: number;
  playerName: string;
  villageName: string;
  seed: number;
  resources: Record<string, number>;
  buildings: Building[];
  villagers: Villager[];
  trees: TreeEntity[];
  rocks: RockEntity[];
  nextId: number;
  regions: string[];
  villageXp: number;
  skillsXp: Record<SkillId, number>;
  unlocks: string[];
  /** Abgeschlossene und laufende Forschungen (mehrere Plätze durch Forschung) */
  research: { done: string[]; active: { id: string; progress: number }[] };
  orders: Order[];
  orderRefill: number[];
  goals: { daily: GoalSet; weekly: GoalSet; giftDay: string };
  achievements: Record<string, number>;
  stats: Record<string, number>;
  market: Record<string, number>;
  story: StoryState;
  /** Naturbuch: Beobachtungen je Art (erste und letzte in ms) */
  codex: Record<string, { count: number; first: number; last: number }>;
  chronicle: ChronicleEntry[];
  flags: Record<string, number>;
  arrivalTimer: number;
  /** die eigene Spielfigur */
  player: PlayerState;
}

/** Spielfigur: Position (x, z), Blickrichtung (vorwärts = (sin, cos)), Ort und Aussehen */
export interface PlayerState {
  x: number;
  z: number;
  heading: number;
  /** null = draußen, sonst im Gebäude mit dieser Id */
  place: { building: number } | null;
  appearance: Appearance;
}

/** Wirkungen (Forschung u. a.) */
export type Effect =
  | { kind: 'speed'; target: string; amount: number }
  | { kind: 'yield'; target: string; amount: number }
  | { kind: 'unlock'; id: string }
  | {
      kind: 'storage' | 'sellPrice' | 'wellRadius' | 'offSeason' | 'mood' | 'harmony' | 'researchSlots' | 'buildSlots' | 'moveSpeed';
      amount: number;
    };
