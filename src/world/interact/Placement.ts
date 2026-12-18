// Platzieren und Versetzen: ein Gebäude-Geist folgt Zeiger oder Finger, zeigt grün/rot, ob es hier geht (und warum
// nicht), lässt sich drehen und wird mit Bestätigen gebaut. Ohne three.js – die 3D-Darstellung liest nur den Zustand.
import type { Game } from '../../core/game';
import { canPlace, footprint, type ActionResult } from '../../core/actions';
import { canPlaceAt } from '../../core/placement';
import { buildingCost } from '../../core/formulas';
import { missingFor, notEnough, buildingById } from '../../core/helpers';
import { GRID } from '../../core/worldgen';
import { BUILDINGS } from '../../data';
import type { Cost } from '../../core/types';

type Rot = 0 | 1 | 2 | 3;

export interface PlacementState {
  mode: 'place' | 'move';
  type: string;
  /** beim Versetzen: das Gebäude */
  id?: number;
  i: number;
  j: number;
  rot: Rot;
  ok: boolean;
  reason: string | null;
  cost: Cost;
}

export class Placement {
  private s: PlacementState | null = null;
  private readonly listeners = new Set<(s: PlacementState | null) => void>();

  constructor(private readonly game: Game) {}

  get state(): PlacementState | null {
    return this.s;
  }

  onChange(fn: (s: PlacementState | null) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  begin(type: string, i: number, j: number, rot: Rot = 0): void {
    if (!BUILDINGS[type]) return;
    this.s = { mode: 'place', type, i, j, rot, ok: false, reason: null, cost: buildingCost(BUILDINGS[type], 1) };
    this.clampAndCheck();
  }

  beginMove(id: number): void {
    const b = buildingById(this.game.state, id);
    if (!b || !BUILDINGS[b.type]) return;
    this.s = { mode: 'move', type: b.type, id, i: b.i, j: b.j, rot: b.rot as Rot, ok: false, reason: null, cost: {} };
    this.clampAndCheck();
  }

  moveTo(i: number, j: number): void {
    if (!this.s || (this.s.i === i && this.s.j === j)) return;
    this.s.i = i;
    this.s.j = j;
    this.clampAndCheck();
  }

  /** Mitte des Grundrisses auf die Kachel legen (Zeiger zeigt auf die Mitte, nicht die Ecke) */
  centerOn(ti: number, tj: number): void {
    if (!this.s) return;
    const [w, d] = footprint(BUILDINGS[this.s.type], this.s.rot);
    this.moveTo(ti - Math.floor((w - 1) / 2), tj - Math.floor((d - 1) / 2));
  }

  rotate(): void {
    if (!this.s) return;
    const [w0, d0] = footprint(BUILDINGS[this.s.type], this.s.rot);
    const ci = this.s.i + Math.floor((w0 - 1) / 2);
    const cj = this.s.j + Math.floor((d0 - 1) / 2);
    this.s.rot = ((this.s.rot + 1) % 4) as Rot;
    const [w, d] = footprint(BUILDINGS[this.s.type], this.s.rot);
    this.s.i = ci - Math.floor((w - 1) / 2);
    this.s.j = cj - Math.floor((d - 1) / 2);
    this.clampAndCheck();
  }

  /** Bauen bzw. Versetzen ausführen. Bei Erfolg endet das Platzieren (Wege und Zäune: es geht gleich weiter). */
  confirm(): ActionResult {
    const s = this.s;
    if (!s) return { ok: false, reason: 'Nichts ausgewählt.' };
    this.check();
    if (!s.ok) return { ok: false, reason: s.reason ?? 'Hier geht das nicht.' };
    const r =
      s.mode === 'move'
        ? this.game.dispatch({ type: 'moveBuilding', id: s.id!, i: s.i, j: s.j, rot: s.rot })
        : this.game.dispatch({ type: 'placeBuilding', building: s.type, i: s.i, j: s.j, rot: s.rot });
    if (!r.ok) {
      s.reason = r.reason;
      s.ok = false;
      this.notify();
      return r;
    }
    if (s.mode === 'place' && BUILDINGS[s.type].paint) this.clampAndCheck();
    else this.end();
    return r;
  }

  cancel(): void {
    if (this.s) this.end();
  }

  /** Nach Änderungen am Spiel (Rohstoffe, andere Gebäude) neu prüfen */
  refresh(): void {
    const s = this.s;
    if (!s) return;
    const was = `${s.ok}|${s.reason}`;
    this.check();
    if (`${s.ok}|${s.reason}` !== was) this.notify();
  }

  private end(): void {
    this.s = null;
    this.notify();
  }

  private clampAndCheck(): void {
    const s = this.s!;
    const [w, d] = footprint(BUILDINGS[s.type], s.rot);
    s.i = Math.max(0, Math.min(GRID - w, s.i));
    s.j = Math.max(0, Math.min(GRID - d, s.j));
    this.check();
    this.notify();
  }

  private check(): void {
    const s = this.s!;
    const g = this.game;
    const where =
      s.mode === 'move'
        ? canPlaceAt(g.state, g.map, g.occupancy(), s.type, s.i, s.j, s.rot, { ignoreId: s.id, skipUnlock: true })
        : canPlace(g, s.type, s.i, s.j, s.rot);
    if (!where.ok) {
      s.ok = false;
      s.reason = where.reason ?? 'Hier geht das nicht.';
      return;
    }
    const lack = s.mode === 'place' ? missingFor(g.state, s.cost) : null;
    s.ok = lack === null;
    s.reason = lack === null ? null : notEnough(lack);
  }

  private notify(): void {
    const snap = this.s ? { ...this.s, cost: { ...this.s.cost } } : null;
    for (const fn of [...this.listeners]) fn(snap);
  }
}
