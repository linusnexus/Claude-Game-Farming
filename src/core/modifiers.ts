// Sammelt alle dauerhaften Wirkungen (Forschung u. a.) zu Modifikatoren.
import type { Effect, GameState } from './types';

export interface Modifiers {
  /** Tempo-Faktor für ein Gebäude (Ziel = Gebäude-ID oder 'all') */
  speed(target: string): number;
  /** Ertrags-Faktor für eine Pflanze (Ziel = Pflanzen-ID oder 'all') */
  yield(cropId: string): number;
  /** Zusätzlicher Lagerplatz je Ressource */
  storageBonus: number;
  /** Verkaufsbonus (0.1 = +10 %) */
  sellBonus: number;
  /** Zusätzlicher Brunnen-Radius in Kacheln */
  wellRadius: number;
  /** Wachstum außerhalb der Saison (Anteil) */
  offSeason: number;
  /** Zusätzliche Laune */
  moodBonus: number;
  /** Zusätzliche Harmonie-Punkte */
  harmonyBonus: number;
  /** Gleichzeitige Forschungen */
  researchSlots: number;
  /** Gleichzeitige Bauaufträge */
  buildSlots: number;
  /** Lauftempo der Bewohner */
  moveSpeed: number;
  /** Freischaltungen aus Wirkungen ('building:x', 'crop:y', 'recipe:z') */
  unlocks: ReadonlySet<string>;
}

type EffectSource = (state: GameState) => Effect[];
const sources: EffectSource[] = [];

/** Weitere Wirkungs-Quellen anmelden (z. B. die Forschung). */
export function registerEffectSource(fn: EffectSource): void {
  if (!sources.includes(fn)) sources.push(fn);
}

export function collectEffects(state: GameState): Effect[] {
  const out: Effect[] = [];
  for (const fn of sources) out.push(...fn(state));
  return out;
}

export function buildModifiers(effects: readonly Effect[]): Modifiers {
  const speed = new Map<string, number>();
  const yields = new Map<string, number>();
  const unlocks = new Set<string>();
  const m = {
    storageBonus: 0,
    sellBonus: 0,
    wellRadius: 0,
    offSeason: 0.25,
    moodBonus: 0,
    harmonyBonus: 0,
    researchSlots: 1,
    buildSlots: 2,
    moveSpeed: 1,
  };
  for (const e of effects) {
    switch (e.kind) {
      case 'speed':
        speed.set(e.target, (speed.get(e.target) ?? 0) + e.amount);
        break;
      case 'yield':
        yields.set(e.target, (yields.get(e.target) ?? 0) + e.amount);
        break;
      case 'unlock':
        unlocks.add(e.id);
        break;
      case 'storage':
        m.storageBonus += e.amount;
        break;
      case 'sellPrice':
        m.sellBonus += e.amount;
        break;
      case 'wellRadius':
        m.wellRadius += e.amount;
        break;
      case 'offSeason':
        m.offSeason += e.amount;
        break;
      case 'mood':
        m.moodBonus += e.amount;
        break;
      case 'harmony':
        m.harmonyBonus += e.amount;
        break;
      case 'researchSlots':
        m.researchSlots += e.amount;
        break;
      case 'buildSlots':
        m.buildSlots += e.amount;
        break;
      case 'moveSpeed':
        m.moveSpeed += e.amount;
        break;
    }
  }
  return {
    ...m,
    unlocks,
    speed: (target: string) => 1 + (speed.get(target) ?? 0) + (target === 'all' ? 0 : speed.get('all') ?? 0),
    yield: (cropId: string) => 1 + (yields.get(cropId) ?? 0) + (cropId === 'all' ? 0 : yields.get('all') ?? 0),
  };
}

const cache = new WeakMap<GameState, { key: string; mods: Modifiers }>();

/** Modifikatoren eines Spielstands (zwischengespeichert, solange sich die Forschung nicht ändert). */
export function getModifiers(state: GameState): Modifiers {
  const key = `${state.research.done.length}|${sources.length}`;
  const hit = cache.get(state);
  if (hit && hit.key === key) return hit.mods;
  const mods = buildModifiers(collectEffects(state));
  cache.set(state, { key, mods });
  return mods;
}
