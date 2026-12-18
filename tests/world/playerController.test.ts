import { describe, expect, it } from 'vitest';
import { PlayerController, RUN_SPEED, STAMINA_MAX, WALK_SPEED, type PlayerGround } from '../../src/world/player/PlayerController';
import { PLAYER_RADIUS } from '../../src/world/player/collision';

const open: PlayerGround = { heightAt: () => 1, blocked: () => false, onPath: () => false };
const still = { move: { x: 0, y: 0 }, run: false, jump: false };

function walk(p: PlayerController, seconds: number, input: Partial<typeof still>, yaw = 0) {
  for (let t = 0; t < seconds - 1e-9; t += 0.02) p.update(0.02, { ...still, ...input }, yaw);
}

describe('Spielfigur-Steuerung', () => {
  it('W läuft von der Kamera weg (Gier 0: nach Norden) mit Gehtempo', () => {
    const p = new PlayerController(open, { x: 0, z: 0, heading: 0 });
    walk(p, 1, { move: { x: 0, y: 1 } });
    expect(p.position.z).toBeLessThan(-WALK_SPEED * 0.85);
    expect(p.position.z).toBeGreaterThan(-WALK_SPEED * 1.01);
    expect(Math.abs(p.position.x)).toBeLessThan(1e-6);
    expect(p.position.y).toBe(1);
    // die Figur schaut in Laufrichtung (Norden = heading π)
    expect(Math.abs(Math.cos(p.heading) + 1)).toBeLessThan(0.01);
  });

  it('läuft relativ zur Kamera: bei Gier π/2 führt W nach Westen', () => {
    const p = new PlayerController(open, { x: 0, z: 0, heading: 0 });
    walk(p, 1, { move: { x: 0, y: 1 } }, Math.PI / 2);
    expect(p.position.x).toBeLessThan(-2);
    expect(Math.abs(p.position.z)).toBeLessThan(1e-6);
  });

  it('Rennen ist schneller, auf Wegen geht es 15 % flotter', () => {
    const a = new PlayerController(open, { x: 0, z: 0, heading: 0 });
    walk(a, 2, { move: { x: 1, y: 0 }, run: true });
    expect(a.position.x).toBeGreaterThan(RUN_SPEED * 2 * 0.9);
    const grass = new PlayerController(open, { x: 0, z: 0, heading: 0 });
    const path = new PlayerController({ ...open, onPath: () => true }, { x: 0, z: 0, heading: 0 });
    walk(grass, 2, { move: { x: 1, y: 0 } });
    walk(path, 2, { move: { x: 1, y: 0 } });
    expect(path.position.x / grass.position.x).toBeCloseTo(1.15, 1);
  });

  it('springt ab und landet wieder auf dem Boden', () => {
    const p = new PlayerController(open, { x: 0, z: 0, heading: 0 });
    p.update(0.02, { ...still, jump: true }, 0);
    walk(p, 0.2, {});
    expect(p.position.y).toBeGreaterThan(1.4);
    expect(p.grounded).toBe(false);
    walk(p, 1.2, {});
    expect(p.position.y).toBe(1);
    expect(p.grounded).toBe(true);
  });

  it('bleibt an Hindernissen stehen und wird aus ihnen herausgeschoben', () => {
    const wall: PlayerGround = { ...open, blocked: (x, _z, r) => x + r > 3 };
    const p = new PlayerController(wall, { x: 0, z: 0, heading: 0 });
    walk(p, 3, { move: { x: 1, y: 0 } });
    expect(p.position.x).toBeLessThanOrEqual(3 - PLAYER_RADIUS);
    expect(p.position.x).toBeGreaterThan(2.4);
    expect(p.speed).toBeLessThan(0.5);
    p.moveTo(5, 0);
    expect(wall.blocked(p.position.x, p.position.z, PLAYER_RADIUS)).toBe(false);
  });
});

describe('Sprint mit Ausdauer', () => {
  it('Sprinten kostet Ausdauer; ist sie leer, geht die Figur nur noch', () => {
    const p = new PlayerController(open, { x: 0, z: 0, heading: 0 });
    expect(p.stamina).toBe(STAMINA_MAX);
    walk(p, 1, { move: { x: 1, y: 0 }, run: true });
    expect(p.stamina).toBeLessThan(STAMINA_MAX);
    expect(p.sprinting).toBe(true);
    let t = 1;
    while (!p.exhausted && t < 30) {
      walk(p, 0.02, { move: { x: 1, y: 0 }, run: true });
      t += 0.02;
    }
    // ein voller Balken reicht für gut 8 Sekunden Sprint
    expect(t).toBeGreaterThan(7.5);
    expect(t).toBeLessThan(10);
    expect(p.stamina).toBeLessThan(1);
    expect(p.sprinting).toBe(false);
    const x0 = p.position.x;
    walk(p, 1, { move: { x: 1, y: 0 }, run: true });
    expect(p.position.x - x0).toBeLessThan(WALK_SPEED * 1.2);
  });

  it('beim Gehen und Stehen füllt sich die Ausdauer wieder, erst dann geht der Sprint wieder', () => {
    const p = new PlayerController(open, { x: 0, z: 0, heading: 0 });
    walk(p, 30, { move: { x: 1, y: 0 }, run: true });
    expect(p.exhausted).toBe(true);
    walk(p, 2, {});
    expect(p.stamina).toBeGreaterThan(5);
    walk(p, 10, {});
    expect(p.stamina).toBe(STAMINA_MAX);
    expect(p.exhausted).toBe(false);
    const x0 = p.position.x;
    walk(p, 1, { move: { x: 1, y: 0 }, run: true });
    expect(p.position.x - x0).toBeGreaterThan(RUN_SPEED * 0.8);
  });

  it('Stehen mit gedrückter Sprinttaste kostet keine Ausdauer', () => {
    const p = new PlayerController(open, { x: 0, z: 0, heading: 0 });
    walk(p, 3, { run: true });
    expect(p.stamina).toBe(STAMINA_MAX);
  });
});
