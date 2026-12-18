import { describe, expect, it } from 'vitest';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { canPlace, footprint } from '../../src/core/actions';
import { BUILDINGS } from '../../src/data';
import { GRID } from '../../src/core/worldgen';
import { Placement } from '../../src/world/interact/Placement';

const T0 = Date.UTC(2026, 11, 17, 12);
const make = () => {
  const g = new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 }));
  g.state.resources.wood = 999;
  g.state.resources.stone = 999;
  g.state.resources.coins = 9999;
  return g;
};

function freeSpot(g: Game, type: string): [number, number] {
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) if (canPlace(g, type, i, j, 0).ok) return [i, j];
  throw new Error('kein Platz');
}

describe('Platzieren', () => {
  it('beginnt mit dem Gebäude an der Stelle und prüft sie', () => {
    const g = make();
    const p = new Placement(g);
    const [i, j] = freeSpot(g, 'house');
    p.begin('house', i, j);
    expect(p.state).toMatchObject({ mode: 'place', type: 'house', i, j, rot: 0, ok: true, reason: null });
  });

  it('meldet einen ungültigen Platz mit Grund', () => {
    const g = make();
    const p = new Placement(g);
    const hall = g.state.buildings.find((b) => b.type === 'townhall')!;
    p.begin('house', hall.i, hall.j);
    expect(p.state!.ok).toBe(false);
    expect(p.state!.reason).toMatch(/\S/);
  });

  it('meldet fehlende Rohstoffe als Grund', () => {
    const g = make();
    for (const k of Object.keys(g.state.resources)) g.state.resources[k] = 0;
    const p = new Placement(g);
    const [i, j] = freeSpot(g, 'house');
    p.begin('house', i, j);
    expect(p.state!.ok).toBe(false);
    expect(p.state!.reason).toMatch(/fehl|genug/i);
  });

  it('Drehen geht reihum 0→1→2→3→0', () => {
    const p = new Placement(make());
    p.begin('house', 10, 10);
    const rots = [1, 2, 3, 0].map(() => (p.rotate(), p.state!.rot));
    expect(rots).toEqual([1, 2, 3, 0]);
  });

  it('centerOn legt die Mitte des Grundrisses auf die Kachel und bleibt im Tal', () => {
    const p = new Placement(make());
    p.begin('house', 0, 0);
    const [w, d] = footprint(BUILDINGS.house, 0);
    p.centerOn(20, 20);
    expect(p.state!.i).toBe(20 - Math.floor((w - 1) / 2));
    expect(p.state!.j).toBe(20 - Math.floor((d - 1) / 2));
    p.centerOn(GRID + 5, -3);
    expect(p.state!.i + w).toBeLessThanOrEqual(GRID);
    expect(p.state!.j).toBeGreaterThanOrEqual(0);
  });

  it('Bestätigen baut, zahlt und beendet das Platzieren', () => {
    const g = make();
    const p = new Placement(g);
    const [i, j] = freeSpot(g, 'house');
    const before = g.state.buildings.length;
    const wood = g.state.resources.wood;
    p.begin('house', i, j);
    const r = p.confirm();
    expect(r.ok).toBe(true);
    expect(g.state.buildings.length).toBe(before + 1);
    expect(g.state.buildings.at(-1)).toMatchObject({ type: 'house', i, j });
    expect(g.state.resources.wood).toBe(wood - (BUILDINGS.house.cost.wood ?? 0));
    expect(p.state).toBeNull();
  });

  it('Bestätigen an ungültiger Stelle baut nichts und bleibt offen', () => {
    const g = make();
    const p = new Placement(g);
    const hall = g.state.buildings.find((b) => b.type === 'townhall')!;
    const before = g.state.buildings.length;
    p.begin('house', hall.i, hall.j);
    const r = p.confirm();
    expect(r.ok).toBe(false);
    expect(g.state.buildings.length).toBe(before);
    expect(p.state).not.toBeNull();
  });

  it('Versetzen bewegt ein bestehendes Gebäude; der eigene Platz zählt als frei', () => {
    const g = make();
    const p = new Placement(g);
    const [i, j] = freeSpot(g, 'house');
    p.begin('house', i, j);
    p.confirm();
    const b = g.state.buildings.at(-1)!;
    p.beginMove(b.id);
    expect(p.state).toMatchObject({ mode: 'move', id: b.id, i, j, ok: true });
    p.rotate();
    p.rotate();
    expect(p.state!.ok).toBe(true);
    expect(p.confirm().ok).toBe(true);
    expect(b.rot).toBe(2);
    expect(p.state).toBeNull();
  });

  it('Abbrechen beendet ohne Änderung; Beobachter werden benachrichtigt', () => {
    const g = make();
    const p = new Placement(g);
    const seen: (string | null)[] = [];
    p.onChange((s) => seen.push(s ? s.type : null));
    p.begin('house', 10, 10);
    p.cancel();
    expect(p.state).toBeNull();
    expect(seen).toEqual(['house', null]);
  });

  it('refresh meldet nur, wenn sich das Ergebnis ändert (z. B. Holz reicht wieder)', () => {
    const g = make();
    const p = new Placement(g);
    const [i, j] = freeSpot(g, 'house');
    p.begin('house', i, j);
    let n = 0;
    p.onChange(() => n++);
    p.refresh();
    expect(n).toBe(0);
    g.state.resources.wood = 0;
    p.refresh();
    expect(n).toBe(1);
    expect(p.state!.ok).toBe(false);
  });

  it('Wege (Malen) bleiben nach dem Bauen zum nächsten Stück offen', () => {
    const g = make();
    const paint = Object.values(BUILDINGS).find((d) => d.paint && !d.tree)!;
    g.state.unlocks.push(`building:${paint.id}`);
    const p = new Placement(g);
    const [i, j] = freeSpot(g, paint.id);
    p.begin(paint.id, i, j);
    expect(p.confirm().ok).toBe(true);
    expect(p.state).not.toBeNull();
    expect(p.state!.ok).toBe(false); // gleiche Stelle ist jetzt belegt
  });
});
