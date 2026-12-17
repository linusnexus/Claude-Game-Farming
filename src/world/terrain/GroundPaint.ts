// Bodenbemalung über dem 64×64-Raster: Wege/Sand (R), Ackerboden (G), Steinpflaster/Kies (B), Wiesenblumen (A).
// Weich gemalt (keine sichtbaren Kachelkanten), als Textur vom Gelände-Shader gelesen.
import { DataTexture, LinearFilter, NoColorSpace, RGBAFormat, UnsignedByteType } from 'three';
import { BUILDINGS } from '../../data';
import type { GameState } from '../../core/types';
import { footprint } from '../../core/placement';
import { GRID, HALF, TILE, TileKind, type WorldMap } from '../../core/worldgen';
import { createNoise2D, smoothstep } from '../../core/rng';

export type PaintKind = 'path' | 'soil' | 'stone' | 'flowers';

/** Pixel je Kachel */
export const PAINT_RES = 8;

const CHANNEL: Record<PaintKind, number> = { path: 0, soil: 1, stone: 2, flowers: 3 };

export class GroundPaint {
  readonly size = GRID * PAINT_RES;
  readonly data: Uint8Array;
  readonly texture: DataTexture;

  constructor() {
    this.data = new Uint8Array(this.size * this.size * 4);
    this.texture = new DataTexture(this.data, this.size, this.size, RGBAFormat, UnsignedByteType);
    this.texture.magFilter = LinearFilter;
    this.texture.minFilter = LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = NoColorSpace;
    this.texture.needsUpdate = true;
  }

  clear(kind?: PaintKind): void {
    if (!kind) this.data.fill(0);
    else for (let o = CHANNEL[kind]; o < this.data.length; o += 4) this.data[o] = 0;
  }

  /**
   * Weiche Fläche über die Kacheln i…i+w-1, j…j+d-1 (Ränder laufen über `feather` Kacheln aus).
   * Malen nimmt das Maximum, mehrfaches Malen ändert also nichts.
   */
  paintRect(kind: PaintKind, i: number, j: number, w: number, d: number, strength = 1, feather = 0.35): void {
    const ch = CHANNEL[kind];
    const R = PAINT_RES;
    const x0 = Math.max(0, Math.floor((i - feather) * R));
    const x1 = Math.min(this.size - 1, Math.ceil((i + w + feather) * R));
    const y0 = Math.max(0, Math.floor((j - feather) * R));
    const y1 = Math.min(this.size - 1, Math.ceil((j + d + feather) * R));
    for (let py = y0; py <= y1; py++) {
      const ty = (py + 0.5) / R;
      const dy = Math.max(j - ty, ty - (j + d), 0);
      for (let px = x0; px <= x1; px++) {
        const tx = (px + 0.5) / R;
        const dx = Math.max(i - tx, tx - (i + w), 0);
        const dist = Math.hypot(dx, dy);
        const v = feather > 0 ? strength * (1 - smoothstep(0, feather, dist)) : dist > 0 ? 0 : strength;
        this.put(px, py, ch, v);
      }
    }
  }

  /** Weicher Kreis um die Weltposition (x, z) mit Radius in Welteinheiten */
  paintCircle(kind: PaintKind, x: number, z: number, radius: number, strength = 1): void {
    const ch = CHANNEL[kind];
    const R = PAINT_RES / TILE;
    const cx = (x / TILE + HALF) * PAINT_RES;
    const cy = (z / TILE + HALF) * PAINT_RES;
    const r = radius * R;
    for (let py = Math.max(0, Math.floor(cy - r)); py <= Math.min(this.size - 1, Math.ceil(cy + r)); py++)
      for (let px = Math.max(0, Math.floor(cx - r)); px <= Math.min(this.size - 1, Math.ceil(cx + r)); px++) {
        const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy) / r;
        if (d < 1) this.put(px, py, ch, strength * (1 - smoothstep(0.55, 1, d)));
      }
  }

  /** Wert 0..1 an einer Weltposition */
  sample(kind: PaintKind, x: number, z: number): number {
    const px = Math.floor((x / TILE + HALF) * PAINT_RES);
    const py = Math.floor((z / TILE + HALF) * PAINT_RES);
    if (px < 0 || py < 0 || px >= this.size || py >= this.size) return 0;
    return this.data[(py * this.size + px) * 4 + CHANNEL[kind]] / 255;
  }

  /** Grundbemalung aus Karte und Spielstand: Sand am Wasser, Felsboden, Wiesenblumen, Gebäudeplätze, Felder */
  fromWorld(map: WorldMap, state: GameState): void {
    this.clear();
    const n = createNoise2D(map.seed + 41);
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        const kind = map.tiles[j * GRID + i];
        if (kind === TileKind.Sand) this.paintRect('path', i, j, 1, 1, 1, 0.6);
        else if (kind === TileKind.Rock) this.paintRect('stone', i, j, 1, 1, 0.4, 0.7);
      }
    // weiche Ränder statt Kachel-Treppen
    this.blur('path', 5);
    this.blur('stone', 6);
    // Wiesenblumen in Flecken
    for (let py = 0; py < this.size; py++)
      for (let px = 0; px < this.size; px++) {
        const x = px / PAINT_RES;
        const y = py / PAINT_RES;
        const v = smoothstep(0.25, 0.7, n(x * 0.11, y * 0.11) * 0.75 + n(x * 0.43, y * 0.43) * 0.35);
        if (v > 0) this.put(px, py, 3, v);
      }
    this.paintBuildings(state);
    this.commit();
  }

  /** Gebäudeplätze (festgetretene Erde) und Felder (Ackerboden) */
  paintBuildings(state: GameState): void {
    for (const b of state.buildings) {
      const def = BUILDINGS[b.type];
      if (!def) continue;
      const [w, d] = footprint(def, b.rot);
      if (b.type === 'field') {
        this.paintRect('soil', b.i, b.j, w, d, 1, 0.25);
      } else if (b.type === 'path_dirt') {
        this.paintRect('path', b.i, b.j, 1, 1, 1, 0.3);
      } else if (b.type === 'path_stone') {
        this.paintRect('path', b.i, b.j, 1, 1, 0.7, 0.3);
        this.paintRect('stone', b.i, b.j, 1, 1, 1, 0.3);
      } else if (def.category !== 'decoration') {
        this.paintRect('path', b.i - 0.35, b.j - 0.35, w + 0.7, d + 0.7, 0.8, 0.6);
        this.paintRect('stone', b.i, b.j, w, d, 0.35, 0.3);
      }
    }
  }

  /** Kanal weichzeichnen (zweimal Kastenfilter, Radius in Pixeln) */
  blur(kind: PaintKind, radius: number): void {
    const ch = CHANNEL[kind];
    const N = this.size;
    const buf = new Float32Array(N * N);
    const tmp = new Float32Array(N * N);
    for (let k = 0; k < N * N; k++) buf[k] = this.data[k * 4 + ch];
    const pass = (src: Float32Array, dst: Float32Array, horizontal: boolean) => {
      const w = 2 * radius + 1;
      for (let line = 0; line < N; line++) {
        let sum = 0;
        const at = (k: number) => {
          const c = Math.min(N - 1, Math.max(0, k));
          return horizontal ? src[line * N + c] : src[c * N + line];
        };
        for (let k = -radius; k <= radius; k++) sum += at(k);
        for (let k = 0; k < N; k++) {
          if (horizontal) dst[line * N + k] = sum / w;
          else dst[k * N + line] = sum / w;
          sum += at(k + radius + 1) - at(k - radius);
        }
      }
    };
    for (let it = 0; it < 2; it++) {
      pass(buf, tmp, true);
      pass(tmp, buf, false);
    }
    for (let k = 0; k < N * N; k++) this.data[k * 4 + ch] = Math.round(buf[k]);
  }

  commit(): void {
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }

  private put(px: number, py: number, ch: number, v: number): void {
    const o = (py * this.size + px) * 4 + ch;
    const b = Math.round(Math.max(0, Math.min(1, v)) * 255);
    if (b > this.data[o]) this.data[o] = b;
  }
}
