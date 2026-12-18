import { describe, expect, it } from 'vitest';
import { newGame } from '../../src/core/newgame';
import { deserialize, migrate, serialize } from '../../src/core/save';
import { SAVE_VERSION } from '../../src/core/types';
import { BUILDINGS } from '../../src/data/buildings';
import { footprint } from '../../src/core/placement';
import { HALF, TILE, generateWorld } from '../../src/core/worldgen';
import { DEFAULT_APPEARANCE, startSpot } from '../../src/core/player';

const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);

function centerOf(b: { type: string; i: number; j: number; rot: number }): [number, number] {
  const [w, d] = footprint(BUILDINGS[b.type], b.rot);
  return [(b.i + w / 2 - HALF) * TILE, (b.j + d / 2 - HALF) * TILE];
}

/** kürzester Abstand des Punktes (x, z) von der Strecke a–b */
function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

describe('Spielfigur im Spielstand', () => {
  it('eine neue Partie beginnt auf dem Dorfplatz vor der Dorfhalle, draußen', () => {
    for (const seed of [42, 4711, 7]) {
      const s = newGame({ playerName: 'Lina', villageName: 'Sonnental', seed, now: T0 });
      const plaza = s.buildings.find((b) => b.type === 'plaza')!;
      const hall = s.buildings.find((b) => b.type === 'townhall')!;
      const [px, pz] = centerOf(plaza);
      const [hx, hz] = centerOf(hall);
      const p = s.player;
      // auf dem Pflaster (3 × 3 Kacheln = ±3 u), nicht auf der Rundbank um die Linde
      expect(Math.abs(p.x - px)).toBeLessThanOrEqual(2.9);
      expect(Math.abs(p.z - pz)).toBeLessThanOrEqual(2.9);
      expect(Math.hypot(p.x - px, p.z - pz)).toBeGreaterThan(1.5);
      // auf der Seite der Dorfhalle und mit Blick zu ihr
      expect(Math.hypot(p.x - hx, p.z - hz)).toBeLessThan(Math.hypot(px - hx, pz - hz));
      const toHall = Math.atan2(hx - p.x, hz - p.z);
      expect(Math.cos(p.heading - toHall)).toBeGreaterThan(0.9);
      // die Kamera steht 6,5 hinter der Figur: Linde und Rundbank dürfen nicht dazwischen stehen
      const cx = p.x - Math.sin(p.heading) * 6.5;
      const cz = p.z - Math.cos(p.heading) * 6.5;
      expect(segmentDistance(px, pz, cx, cz, p.x, p.z)).toBeGreaterThan(1.6);
      expect(p.place).toBeNull();
      expect(Object.keys(p.appearance).sort()).toEqual(Object.keys(DEFAULT_APPEARANCE).sort());
      expect(startSpot(s)).toEqual({ x: p.x, z: p.z, heading: p.heading });
    }
  });

  it('alte Stände (Version 2) bekommen die Figur auf dem Dorfplatz', () => {
    const s = newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 });
    const spot = startSpot(s);
    const old = JSON.parse(serialize(s));
    delete old.player;
    old.version = 2;
    const back = migrate(old);
    expect(back.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(3);
    expect(back.player.x).toBeCloseTo(spot.x, 6);
    expect(back.player.z).toBeCloseTo(spot.z, 6);
    expect(back.player.place).toBeNull();
  });

  it('Speichern und Laden erhalten Position, Blickrichtung, Ort und Aussehen', () => {
    const s = newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 });
    const hall = s.buildings.find((b) => b.type === 'townhall')!;
    s.player.x = 3.25;
    s.player.z = -7.5;
    s.player.heading = 1.2;
    s.player.place = { building: hall.id };
    s.player.appearance = { ...s.player.appearance, hair: 0x334455, hairStyle: 3 };
    const back = deserialize(serialize(s));
    expect(back.player).toEqual(s.player);
  });

  it('kaputte Figurendaten werden ersetzt statt das Spiel zu blockieren', () => {
    const s = newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 });
    const spot = startSpot(s);
    const raw = JSON.parse(serialize(s));
    raw.player = { x: 'weit weg', z: null, heading: 2, place: { building: 'Tür' } };
    const back = migrate(raw);
    expect(back.player.x).toBeCloseTo(spot.x, 6);
    expect(back.player.z).toBeCloseTo(spot.z, 6);
    expect(back.player.place).toBeNull();
    expect(back.player.appearance).toEqual(DEFAULT_APPEARANCE);
    // ein Innenraum, dessen Gebäude es nicht mehr gibt, zählt als draußen
    raw.player = { ...s.player, place: { building: 999_999 } };
    expect(migrate(raw).player.place).toBeNull();
    expect(generateWorld(42).start).toEqual({ i: 19, j: 29 });
  });
});
