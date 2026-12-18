// Texte der kurzen Rückmeldungen: Gewinne („+8 Stein“), Stufenaufstiege, neue Gegenden und Ergebnisse beim Bauen.
import type { ActionResult } from '../../core/actions';
import type { GameEvent, ToastKind } from '../../core/events';
import { BUILDINGS, REGIONS, RESOURCES, SKILLS } from '../../data';

export type ToastTone = ToastKind | 'gain';

export interface ToastText {
  text: string;
  kind: ToastTone;
  resource?: string;
}

export function gainText(resource: string, amount: number): string {
  return `+${Math.round(amount)} ${RESOURCES[resource]?.name ?? resource}`;
}

/** Text zu einem Spiel-Ereignis, null, wenn es keine Meldung braucht */
export function eventText(e: GameEvent): ToastText | null {
  switch (e.type) {
    case 'gain':
      return { text: gainText(e.resource, e.amount), kind: 'gain', resource: e.resource };
    case 'toast':
      return { text: e.text, kind: e.kind };
    case 'levelUp':
      return e.track === 'village'
        ? { text: `Dorflevel ${e.level} erreicht!`, kind: 'reward' }
        : { text: `${SKILLS[e.track]?.name ?? e.track}: Stufe ${e.level}`, kind: 'reward' };
    case 'region':
      return { text: `Neue Gegend erschlossen: ${REGIONS[e.id]?.name ?? e.id}`, kind: 'reward' };
    default:
      return null;
  }
}

export function resultText(r: ActionResult, kind: 'place' | 'move' | 'upgrade' | 'demolish', type: string): ToastText {
  if (!r.ok) return { text: r.reason, kind: 'warn' };
  const def = BUILDINGS[type];
  const name = def?.name ?? type;
  switch (kind) {
    case 'place':
      if (def?.tree) return { text: `${name.replace(/ pflanzen$/, '')} gepflanzt`, kind: 'success' };
      return { text: def && def.buildTime > 0 ? `${name}: Baustelle eingerichtet` : `${name} gebaut`, kind: 'success' };
    case 'move':
      return { text: `${name} versetzt`, kind: 'success' };
    case 'upgrade':
      return { text: `${name}: Ausbau begonnen`, kind: 'success' };
    case 'demolish':
      return { text: `${name} abgerissen – ein Teil der Kosten kommt zurück`, kind: 'info' };
  }
}

/** sammelt gleiche Gewinne kurz hintereinander zu einer Meldung („+7 Holz“ statt „+3“, „+4“) */
export class GainBatcher {
  private readonly pending = new Map<string, { amount: number; last: number }>();

  constructor(
    private readonly windowMs: number,
    private readonly emit: (text: string, resource: string) => void,
  ) {}

  add(resource: string, amount: number, now: number): void {
    const p = this.pending.get(resource);
    if (p) {
      p.amount += amount;
      p.last = now;
    } else this.pending.set(resource, { amount, last: now });
  }

  flushDue(now: number): void {
    for (const [resource, p] of this.pending)
      if (now - p.last >= this.windowMs) {
        this.pending.delete(resource);
        this.emit(gainText(resource, p.amount), resource);
      }
  }

  get size(): number {
    return this.pending.size;
  }
}
