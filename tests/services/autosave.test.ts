import { describe, expect, it } from 'vitest';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { deserialize } from '../../src/core/save';
import { Autosave } from '../../src/services/autosave';
import type { SaveRecord } from '../../src/services/saveStores';

const T0 = Date.UTC(2026, 11, 17, 12);
const make = () => new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 }));

function store() {
  const saved: SaveRecord[] = [];
  return { saved, save: async (r: SaveRecord) => void saved.push(r) };
}

describe('Automatisch speichern', () => {
  it('speichert nach dem Takt, aber nur, wenn sich etwas geändert hat', async () => {
    const g = make();
    const s = store();
    const a = new Autosave(g, s, { intervalMs: 20_000, device: 'd1' });
    await a.tick(T0);
    expect(s.saved.length).toBe(0); // unverändert
    g.changed();
    await a.tick(T0 + 5_000);
    expect(s.saved.length).toBe(0); // zu früh
    await a.tick(T0 + 20_000);
    expect(s.saved.length).toBe(1);
    await a.tick(T0 + 60_000);
    expect(s.saved.length).toBe(1); // seitdem unverändert
  });

  it('flush speichert sofort, wenn sich etwas geändert hat', async () => {
    const g = make();
    const s = store();
    const a = new Autosave(g, s, { intervalMs: 20_000, device: 'd1' });
    await a.flush(T0);
    expect(s.saved.length).toBe(0);
    g.state.resources.wood = 77;
    g.changed();
    await a.flush(T0 + 1);
    expect(s.saved.length).toBe(1);
    expect(s.saved[0].device).toBe('d1');
    expect(s.saved[0].updatedAt).toBe(T0 + 1);
    expect(deserialize(s.saved[0].data).resources.wood).toBe(77);
  });

  it('ein Fehler beim Speichern bricht nichts ab und wird beim nächsten Mal wiederholt', async () => {
    const g = make();
    let fail = true;
    const saved: SaveRecord[] = [];
    const a = new Autosave(g, { save: async (r) => { if (fail) throw new Error('voll'); saved.push(r); } }, { intervalMs: 1000, device: 'd' });
    g.changed();
    await a.flush(T0);
    expect(saved.length).toBe(0);
    fail = false;
    await a.flush(T0 + 10);
    expect(saved.length).toBe(1);
  });

  it('schreibgeschützte Partien (Besuch, Schau) speichern nie', async () => {
    const g = new Game(newGame({ playerName: 'A', villageName: 'B', seed: 1, now: T0 }), { readOnly: true });
    const s = store();
    const a = new Autosave(g, s, { intervalMs: 1, device: 'd' });
    g.changed();
    await a.flush(T0 + 100);
    expect(s.saved.length).toBe(0);
  });
});
