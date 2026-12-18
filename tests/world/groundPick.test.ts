import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { groundHit, tileAt } from '../../src/world/interact/groundPick';

describe('Boden unter dem Zeiger', () => {
  it('trifft flachen Boden senkrecht unter dem Ursprung', () => {
    const h = groundHit(new Vector3(3, 10, -4), new Vector3(0, -1, 0), () => 0);
    expect(h).not.toBeNull();
    expect(h!.x).toBeCloseTo(3, 3);
    expect(h!.y).toBeCloseTo(0, 2);
    expect(h!.z).toBeCloseTo(-4, 3);
  });

  it('trifft einen Hang genau (Fehler unter 5 cm)', () => {
    const height = (x: number) => x * 0.5;
    const dir = new Vector3(1, -1, 0).normalize();
    const h = groundHit(new Vector3(0, 20, 0), dir, height)!;
    // Strahl y = 20 - x trifft y = x/2 bei x = 40/3
    expect(h.x).toBeCloseTo(40 / 3, 1);
    expect(Math.abs(h.y - height(h.x))).toBeLessThan(0.05);
  });

  it('nach oben gerichtet oder zu weit: kein Treffer', () => {
    expect(groundHit(new Vector3(0, 5, 0), new Vector3(0, 1, 0), () => 0)).toBeNull();
    expect(groundHit(new Vector3(0, 5, 0), new Vector3(1, -0.001, 0).normalize(), () => 0, 100)).toBeNull();
  });

  it('übersieht keinen schmalen Hügel vor dem Ziel', () => {
    // Wand bei x in [10, 10.6] mit Höhe 8, dahinter flach
    const height = (x: number) => (x >= 10 && x <= 10.6 ? 8 : 0);
    const dir = new Vector3(1, -0.2, 0).normalize();
    const h = groundHit(new Vector3(0, 6, 0), dir, height)!;
    expect(h.x).toBeGreaterThanOrEqual(9.9);
    expect(h.x).toBeLessThan(10.7);
  });

  it('Kachel aus Weltkoordinaten (Kachel 2 m, Mitte bei 0)', () => {
    expect(tileAt(-64, -64)).toEqual([0, 0]);
    expect(tileAt(0.1, 0.1)).toEqual([32, 32]);
    expect(tileAt(-0.1, 1.9)).toEqual([31, 32]);
  });
});
