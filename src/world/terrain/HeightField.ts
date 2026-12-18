/**
 * Geländehöhe im Tal als 1-Einheiten-Raster mit bilinearer Abfrage: schneller als `worldHeight` für alles, was
 * sich jedes Bild über den Boden bewegt (Einwohner, Spielfigur). Außerhalb des Tals fragt es das Gelände direkt.
 */
import { GRID, HALF, TILE, worldHeight } from '../../core/worldgen';

export class HeightField {
  private readonly n = GRID * TILE + 1;
  private readonly min = -HALF * TILE;
  private readonly h: Float32Array;
  private readonly seed: number;

  constructor(seed: number) {
    this.seed = seed;
    const n = this.n;
    this.h = new Float32Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) this.h[r * n + c] = worldHeight(this.min + c, this.min + r, seed);
  }

  at(x: number, z: number): number {
    const n = this.n;
    const fx = x - this.min;
    const fz = z - this.min;
    if (!(fx >= 0 && fz >= 0 && fx < n - 1 && fz < n - 1)) return worldHeight(x, z, this.seed);
    const c = Math.floor(fx);
    const r = Math.floor(fz);
    const tx = fx - c;
    const tz = fz - r;
    const k = r * n + c;
    const h = this.h;
    return (h[k] * (1 - tx) + h[k + 1] * tx) * (1 - tz) + (h[k + n] * (1 - tx) + h[k + n + 1] * tx) * tz;
  }
}
