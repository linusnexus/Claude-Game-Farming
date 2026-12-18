import { describe, expect, it } from 'vitest';
import { GainBatcher, eventText, resultText } from '../../src/app/hud/toastText';

describe('Rückmeldungen', () => {
  it('Gewinne werden kurz und mit Namen gemeldet', () => {
    expect(eventText({ type: 'gain', resource: 'stone', amount: 8, i: 0, j: 0 })).toEqual({ text: '+8 Stein', kind: 'gain', resource: 'stone' });
    expect(eventText({ type: 'region', id: 'talgrund' })!.text).toMatch(/Talgrund|Gegend/);
    expect(eventText({ type: 'levelUp', track: 'village', level: 3, rewards: {} })!.text).toMatch(/Dorf.*3/);
    expect(eventText({ type: 'buildingRemoved', id: 3 })).toBeNull();
  });

  it('Bau-Ergebnisse: Erfolg nennt das Gebäude, Misserfolg den Grund', () => {
    expect(resultText({ ok: true }, 'place', 'house').text).toMatch(/Wohnhaus/);
    expect(resultText({ ok: true }, 'demolish', 'house').text).toMatch(/abgerissen/);
    expect(resultText({ ok: true }, 'upgrade', 'house').text).toMatch(/Ausbau/);
    expect(resultText({ ok: false, reason: 'Hier ist Wasser.' }, 'place', 'house')).toEqual({ text: 'Hier ist Wasser.', kind: 'warn' });
  });

  it('kurz hintereinander gesammelte gleiche Rohstoffe werden zusammengezählt', () => {
    const out: string[] = [];
    const b = new GainBatcher(700, (text) => out.push(text));
    b.add('wood', 3, 0);
    b.add('wood', 4, 300);
    b.add('stone', 2, 400);
    b.flushDue(900);
    expect(out).toEqual([]);
    b.flushDue(1000);
    expect(out).toEqual(['+7 Holz']);
    b.flushDue(1100);
    expect(out).toEqual(['+7 Holz', '+2 Stein']);
  });
});
