// Die laufende Partie: Zustand, Karte, Ereignisse, Aktionen und Zeit.
import type { GameState } from './types';
import { EventBus, type GameEvent } from './events';
import { generateWorld, type WorldMap } from './worldgen';
import { buildOccupancy } from './placement';
import { applyAction, type Action, type ActionResult } from './actions';
import { stepConstruction } from './sim/construction';

export interface GameOptions {
  /** Besuchsmodus: keine Aktionen, nur Zuschauen */
  readOnly?: boolean;
}

export const VISIT_REASON = 'Du bist nur zu Besuch.';

export class Game {
  readonly state: GameState;
  readonly map: WorldMap;
  readonly events = new EventBus<GameEvent>();
  readonly readOnly: boolean;
  /** Steigt bei jeder Änderung (für Oberflächen-Abos) */
  version = 0;
  /** Steigt, wenn sich die Belegung der Kacheln ändert */
  layoutVersion = 0;
  private occ: Int32Array | null = null;
  private listeners = new Set<() => void>();

  constructor(state: GameState, opts: GameOptions = {}) {
    this.state = state;
    this.map = generateWorld(state.seed);
    this.readOnly = opts.readOnly === true;
  }

  dispatch(action: Action): ActionResult {
    if (this.readOnly) return { ok: false, reason: VISIT_REASON };
    const r = applyAction(this, action);
    if (r.ok) this.changed();
    return r;
  }

  /** Spielzeit bis `nowMs` vorrücken */
  tick(nowMs: number): void {
    const dt = (nowMs - this.state.lastTick) / 1000;
    if (!(dt > 0)) return;
    stepConstruction(this, dt);
    this.state.lastTick = nowMs;
    this.changed();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  changed(): void {
    this.version++;
    for (const fn of [...this.listeners]) fn();
  }

  /** Nach Änderungen an Gebäuden, Bäumen, Felsen oder Regionen aufrufen */
  touchLayout(): void {
    this.layoutVersion++;
    this.occ = null;
  }

  /** Belegung je Kachel: Gebäude-ID (>0), Baum (-1), Felsen (-2), frei (0) */
  occupancy(): Int32Array {
    if (!this.occ) this.occ = buildOccupancy(this.state);
    return this.occ;
  }

  emit(e: GameEvent): void {
    this.events.emit(e);
  }
}
