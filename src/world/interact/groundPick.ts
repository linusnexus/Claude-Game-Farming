// Wo trifft ein Strahl (vom Zeiger durch die Kamera) den Boden? Schrittweise entlang des Strahls, dann genau
// eingegabelt – die Schrittweite ist so klein, dass auch schmale Kuppen nicht übersprungen werden.
import { Vector3 } from 'three';
import { HALF, TILE } from '../../core/worldgen';

const STEP = 0.5;

export function groundHit(origin: Vector3, dir: Vector3, height: (x: number, z: number) => number, maxDist = 600): Vector3 | null {
  const above = (t: number) => origin.y + dir.y * t - height(origin.x + dir.x * t, origin.z + dir.z * t);
  if (above(0) <= 0) return origin.clone();
  let prev = 0;
  for (let t = STEP; t <= maxDist + STEP; t += STEP) {
    const tt = Math.min(t, maxDist);
    if (above(tt) <= 0) {
      let lo = prev;
      let hi = tt;
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        if (above(mid) > 0) lo = mid;
        else hi = mid;
      }
      return origin.clone().addScaledVector(dir, hi);
    }
    prev = tt;
    if (tt >= maxDist) break;
  }
  return null;
}

/** Kachel (i, j) unter einem Weltpunkt */
export function tileAt(x: number, z: number): [number, number] {
  return [Math.floor(x / TILE + HALF), Math.floor(z / TILE + HALF)];
}
