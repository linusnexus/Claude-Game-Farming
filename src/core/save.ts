// Spielstand als JSON mit Versionsnummer. Ältere Stände werden Schritt für Schritt migriert,
// fehlende neuere Felder mit Standardwerten ergänzt, kaputte Stände mit SaveError abgelehnt.
import { SKILL_IDS, START_REGION } from '../data';
import type { Game } from './game';
import type { SimSummary } from './sim/context';
import { SAVE_VERSION, type GameState, type StoryPhase } from './types';
import { generateWorld } from './worldgen';
import { ensurePlaza } from './village';
import { normalizePlayer } from './player';

export type SaveErrorKind = 'corrupt' | 'invalid' | 'future';

export class SaveError extends Error {
  constructor(
    message: string,
    readonly kind: SaveErrorKind = 'corrupt',
  ) {
    super(message);
    this.name = 'SaveError';
  }
}

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

export function deserialize(text: string): GameState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SaveError('Der Spielstand ist beschädigt.');
  }
  return migrate(raw);
}

type Raw = Record<string, unknown>;

function isObject(v: unknown): v is Raw {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Migration von Version n auf n + 1 (Schlüssel = Ausgangsversion) */
const MIGRATIONS: Record<number, (raw: Raw) => Raw> = {
  // 0 → 1: Prototyp-Format vor SAVE_VERSION
  0: (raw) => {
    const out: Raw = { ...raw, version: 1 };
    if (Array.isArray(raw.research)) out.research = { done: raw.research, active: [] };
    if (isObject(raw.codex)) {
      const codex: Raw = {};
      for (const [id, v] of Object.entries(raw.codex)) codex[id] = isNum(v) ? { count: v, first: 0, last: 0 } : v;
      out.codex = codex;
    }
    if (isObject(raw.stats)) {
      const stats: Raw = { ...raw.stats };
      for (const [from, to] of [
        ['planted', 'planted_trees'],
        ['decorations', 'decor_placed'],
      ]) {
        if (from in stats) {
          stats[to] = (isNum(stats[to]) ? (stats[to] as number) : 0) + (isNum(stats[from]) ? (stats[from] as number) : 0);
          delete stats[from];
        }
      }
      out.stats = stats;
    }
    return out;
  },
  // 1 → 2: Dorfplatz (wird nach dem Normalisieren angelegt, braucht die Karte)
  1: (raw) => ({ ...raw, version: 2 }),
  // 2 → 3: eigene Spielfigur (wird nach dem Normalisieren auf den Dorfplatz gestellt)
  2: (raw) => ({ ...raw, version: 3 }),
};

/** Bringt einen geparsten Stand (beliebiger alter Version) auf SAVE_VERSION. */
export function migrate(input: unknown): GameState {
  if (!isObject(input)) throw new SaveError('Der Spielstand ist beschädigt.');
  let raw: Raw = input;
  let version = isNum(raw.version) ? raw.version : 0;
  const from = version;
  if (version > SAVE_VERSION) throw new SaveError('Dieser Spielstand stammt aus einer neueren Version des Spiels.', 'future');
  while (version < SAVE_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) throw new SaveError(`Spielstand-Version ${version} wird nicht unterstützt.`, 'invalid');
    raw = step(raw);
    version = isNum(raw.version) ? raw.version : version + 1;
  }
  const state = normalize(raw);
  if (from < 2) ensurePlaza(state, generateWorld(state.seed));
  state.player = normalizePlayer(state, raw.player);
  return state;
}

const PHASES: readonly StoryPhase[] = ['intro', 'active', 'outro', 'reward', 'waiting'];

function obj<T>(v: unknown, fallback: T): T {
  return isObject(v) ? (v as T) : fallback;
}

function arr<T>(v: unknown, fallback: T[] = []): T[] {
  return Array.isArray(v) ? (v as T[]) : fallback;
}

/** Prüft die tragenden Felder und ergänzt alles, was neuere Versionen hinzugefügt haben. */
function normalize(raw: Raw): GameState {
  for (const key of ['buildings', 'villagers', 'trees', 'rocks'])
    if (!Array.isArray(raw[key])) throw new SaveError('Der Spielstand ist unvollständig.', 'invalid');
  if (!isObject(raw.resources) || !isNum(raw.seed) || !isNum(raw.lastTick))
    throw new SaveError('Der Spielstand ist unvollständig.', 'invalid');

  const s = raw as unknown as GameState;
  s.version = SAVE_VERSION;
  s.id = typeof raw.id === 'string' ? raw.id : `stand-${s.seed}`;
  s.createdAt = isNum(raw.createdAt) ? raw.createdAt : s.lastTick;
  s.playerName = typeof raw.playerName === 'string' && raw.playerName ? raw.playerName : 'Gast';
  s.villageName = typeof raw.villageName === 'string' && raw.villageName ? raw.villageName : 'Wolkental';
  s.regions = arr<string>(raw.regions, [START_REGION]);
  s.villageXp = isNum(raw.villageXp) ? raw.villageXp : 0;
  const skills = obj<Record<string, number>>(raw.skillsXp, {});
  for (const id of SKILL_IDS) if (!isNum(skills[id])) skills[id] = 0;
  s.skillsXp = skills as GameState['skillsXp'];
  s.unlocks = arr<string>(raw.unlocks);
  const research = obj<Partial<GameState['research']>>(raw.research, {});
  s.research = { done: arr(research.done), active: arr(research.active) };
  s.orders = arr(raw.orders);
  s.orderRefill = arr(raw.orderRefill);
  const goals = obj<Partial<GameState['goals']>>(raw.goals, {});
  s.goals = {
    daily: isObject(goals.daily) ? goals.daily : { key: '', goals: [] },
    weekly: isObject(goals.weekly) ? goals.weekly : { key: '', goals: [] },
    giftDay: typeof goals.giftDay === 'string' ? goals.giftDay : '',
  };
  s.achievements = obj(raw.achievements, {});
  s.stats = obj(raw.stats, {});
  s.market = obj(raw.market, {});
  const story = obj<Partial<GameState['story']>>(raw.story, {});
  const chapter = story.chapter;
  s.story = {
    chapter: typeof chapter === 'string' ? chapter : chapter === null ? null : 'prolog',
    phase: story.phase && PHASES.includes(story.phase) ? story.phase : 'intro',
    delivered: arr(story.delivered),
    done: arr(story.done),
    seen: arr(story.seen),
  };
  s.codex = obj(raw.codex, {});
  s.chronicle = arr(raw.chronicle);
  s.flags = obj(raw.flags, {});
  s.arrivalTimer = isNum(raw.arrivalTimer) ? raw.arrivalTimer : 180;

  for (const v of s.villagers) {
    if (!isNum(v.wishTimer)) v.wishTimer = 300;
    if (v.wish === undefined) v.wish = null;
    if (!Array.isArray(v.lastFoods)) v.lastFoods = [];
    if (!isNum(v.friendship)) v.friendship = 10;
    if (!isNum(v.xp)) v.xp = 0;
  }

  // IDs dürfen nie doppelt vergeben werden
  let maxId = 0;
  for (const list of [s.buildings, s.villagers, s.trees, s.rocks, s.orders])
    for (const e of list) if (isNum(e.id) && e.id > maxId) maxId = e.id;
  s.nextId = Math.max(isNum(raw.nextId) ? raw.nextId : 1, maxId + 1);
  return s;
}

// ——— Aufholen nach einer Pause ———

/** Ab so langer Abwesenheit zeigt das Spiel „Während du weg warst …“ */
export const AWAY_SUMMARY_MS = 5 * 60_000;

export interface CatchUp {
  awayMs: number;
  summary: SimSummary;
  showSummary: boolean;
}

/**
 * Beim Laden und wenn ein Hintergrund-Tab wieder sichtbar wird: verpasste Zeit nachrechnen (wie offline,
 * höchstens 14 Tage). Wurde die Uhr zurückgestellt, läuft das Spiel ab jetzt weiter, statt einzufrieren.
 */
export function catchUp(game: Game, nowMs: number): CatchUp {
  const s = game.state;
  if (s.lastTick > nowMs) s.lastTick = nowMs;
  const awayMs = nowMs - s.lastTick;
  const summary = game.tick(nowMs);
  return { awayMs, summary, showSummary: awayMs >= AWAY_SUMMARY_MS };
}
