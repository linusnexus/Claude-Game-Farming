// Forschung: starten (Aktion), Fortschritt (Simulation) und Wirkungen (Modifikatoren).
import { researchById, type ResearchDef } from '../../data/research';
import type { Game } from '../game';
import type { Effect, GameState } from '../types';
import { registerAction, no, OK } from '../actions';
import { registerEffectSource, getModifiers } from '../modifiers';
import { skillLevel, skillMultiplier, villageLevel } from '../progression';
import { addChronicle, bump, gainXp, missingFor, notEnough, pay } from '../helpers';
import { registerSimStep } from './tick';
import type { SimContext } from './context';

/** Wirkungen aller abgeschlossenen Forschungen */
export function researchEffects(state: GameState): Effect[] {
  const out: Effect[] = [];
  for (const id of state.research.done) {
    const def = researchById(id);
    if (def) out.push(...def.effects);
  }
  return out;
}

registerEffectSource(researchEffects);

function fullCost(def: ResearchDef) {
  return { knowledge: def.cost.knowledge, ...(def.cost.resources ?? {}) };
}

/** Grund, warum eine Forschung (noch) nicht startet, sonst null */
export function researchBlocker(state: GameState, id: string): string | null {
  const def = researchById(id);
  if (!def) return 'Diese Forschung gibt es nicht.';
  if (state.research.done.includes(id)) return 'Das ist schon erforscht.';
  if (state.research.active.some((a) => a.id === id)) return 'Diese Forschung läuft schon.';
  const missingReq = def.requires.find((q) => !state.research.done.includes(q));
  if (missingReq) return `Erst erforschen: ${researchById(missingReq)?.name ?? missingReq}.`;
  if (villageLevel(state) < def.villageLevel) return `Noch nicht möglich (Dorflevel ${def.villageLevel}).`;
  if (state.research.active.length >= getModifiers(state).researchSlots) return 'Kein freier Forschungsplatz.';
  const missing = missingFor(state, fullCost(def));
  if (missing) return notEnough(missing);
  return null;
}

registerAction('startResearch', (game, a) => {
  const s = game.state;
  const blocked = researchBlocker(s, a.id);
  if (blocked) return no(blocked);
  pay(s, fullCost(researchById(a.id)!));
  s.research.active.push({ id: a.id, progress: 0 });
  return OK;
});

/** Forschungs-Sekunden je Echtsekunde */
export function researchRate(state: GameState): number {
  return skillMultiplier(skillLevel(state, 'research')) * getModifiers(state).speed('research');
}

function complete(game: Game, def: ResearchDef): void {
  const s = game.state;
  s.research.done.push(def.id);
  bump(s, 'research_done');
  gainXp(game, 'research', Math.max(5, Math.round(def.cost.knowledge / 4)));
  if (def.tier === undefined) addChronicle(game, `Forschung abgeschlossen: ${def.name}.`, 'book');
  game.touchLayout();
  game.emit({ type: 'research', id: def.id });
  game.emit({ type: 'toast', text: `Erforscht: ${def.name}`, kind: 'success' });
}

export function stepResearch(ctx: SimContext): void {
  const s = ctx.state;
  if (!s.research.active.length) return;
  const rate = researchRate(s);
  for (const a of [...s.research.active]) {
    const def = researchById(a.id);
    if (!def) {
      s.research.active = s.research.active.filter((x) => x !== a);
      continue;
    }
    a.progress += ctx.dt * rate;
    if (a.progress + 1e-9 >= def.time) {
      s.research.active = s.research.active.filter((x) => x !== a);
      complete(ctx.game, def);
    }
  }
}

registerSimStep('research', 25, stepResearch);
