// Baustellen: zwei Bautrupps (Forschung kann mehr freischalten), weitere Aufträge warten.
import { BUILDINGS } from '../../data';
import type { Game } from '../game';
import type { Building } from '../types';
import { getModifiers } from '../modifiers';
import { addChronicle, bump, gainXp } from '../helpers';

/** Architektur-XP je Sekunde Bauzeit */
export const BUILD_XP_PER_SECOND = 0.5;

/** Laufende Bauaufträge zuerst, danach wartende in Auftragsreihenfolge (ID). */
export function constructionQueue(buildings: readonly Building[]): Building[] {
  return buildings
    .filter((b) => b.construction)
    .sort((a, b) => {
      const sa = a.construction!.remaining < a.construction!.total ? 0 : 1;
      const sb = b.construction!.remaining < b.construction!.total ? 0 : 1;
      return sa - sb || a.id - b.id;
    });
}

export function completeConstruction(game: Game, b: Building): void {
  const c = b.construction;
  if (!c) return;
  const s = game.state;
  const def = BUILDINGS[b.type];
  b.construction = null;
  // „Gebäude bauen oder verbessern“ zählt Bauten und Ausbauten, Deko zählt extra
  if (def?.category === 'decoration') bump(s, 'decor_placed');
  else bump(s, 'constructions');
  if (c.kind === 'upgrade') {
    b.level++;
    bump(s, 'upgrades');
  } else {
    bump(s, `built:${b.type}`);
    if (s.stats[`built:${b.type}`] === 1 && def) addChronicle(game, `${def.name} wurde gebaut.`, 'hammer');
  }
  if (b.status === 'constructing') b.status = 'idle';
  game.touchLayout();
  gainXp(game, 'architecture', Math.ceil(c.total * BUILD_XP_PER_SECOND));
  game.emit({ type: 'buildingChanged', building: b });
  if (def)
    game.emit({
      type: 'toast',
      text: c.kind === 'upgrade' ? `${def.name} ist jetzt Stufe ${b.level}.` : `${def.name} ist fertig!`,
      kind: 'success',
    });
}

/** Rückt die Baustellen um dt Sekunden vor. Freie Bautrupps übernehmen erst im nächsten Schritt. */
export function stepConstruction(game: Game, dt: number): void {
  if (!(dt > 0)) return;
  const slots = getModifiers(game.state).buildSlots;
  for (const b of constructionQueue(game.state.buildings).slice(0, slots)) {
    const c = b.construction!;
    c.remaining = Math.max(0, c.remaining - dt);
    if (c.remaining <= 1e-9) completeConstruction(game, b);
  }
}
