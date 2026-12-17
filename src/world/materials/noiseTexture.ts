// Kachelbare Rausch-Textur für alle Shader (Gras-Variation, Fels, Wolken, Wind, Wasser).
// R: weiches fbm (grob), G: fbm (fein), B: Zellmuster (Kiesel/Flecken), A: sehr feines Korn.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, RepeatWrapping, UnsignedByteType } from 'three';
import { mulberry32 } from '../../core/rng';

function lattice(seed: number, period: number): Float32Array {
  const r = mulberry32(seed);
  const v = new Float32Array(period * period);
  for (let k = 0; k < v.length; k++) v[k] = r();
  return v;
}

/** Periodisches Wert-Rauschen (Periode = Gitterweite) mit weicher Interpolation, Ergebnis 0..1 */
function valueNoise(grid: Float32Array, period: number, x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const tx = x - xi;
  const ty = y - yi;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = grid[y0 * period + x0];
  const b = grid[y0 * period + x1];
  const c = grid[y1 * period + x0];
  const d = grid[y1 * period + x1];
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(grids: Float32Array[], periods: number[], u: number, v: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const p = periods[o];
    sum += amp * valueNoise(grids[o], p, u * p, v * p);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

/** Periodisches Zellmuster (Abstand zum nächsten Punkt), 0..1 */
function cells(points: Float32Array, period: number, u: number, v: number): number {
  const x = u * period;
  const y = v * period;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let best = 9;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const cx = xi + dx;
      const cy = yi + dy;
      const k = ((((cy % period) + period) % period) * period + (((cx % period) + period) % period)) * 2;
      const px = cx + points[k];
      const py = cy + points[k + 1];
      const d = Math.hypot(px - x, py - y);
      if (d < best) best = d;
    }
  return Math.min(1, best);
}

export function createNoiseTexture(size = 256, seed = 4711): DataTexture {
  const periodsA = [4, 8, 16, 32, 64];
  const periodsB = [16, 32, 64, 128];
  const gridsA = periodsA.map((p, k) => lattice(seed + k * 31, p));
  const gridsB = periodsB.map((p, k) => lattice(seed + 500 + k * 17, p));
  const cellPeriod = 24;
  const r = mulberry32(seed + 999);
  const pts = new Float32Array(cellPeriod * cellPeriod * 2);
  for (let k = 0; k < pts.length; k++) pts[k] = r();
  const grain = lattice(seed + 1234, size);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const o = (y * size + x) * 4;
      data[o] = Math.round(255 * fbm(gridsA, periodsA, u, v, 5));
      data[o + 1] = Math.round(255 * fbm(gridsB, periodsB, u, v, 4));
      data[o + 2] = Math.round(255 * cells(pts, cellPeriod, u, v));
      data[o + 3] = Math.round(255 * grain[y * size + x]);
    }
  const tex = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Liest die Rausch-Textur auf der CPU: (u, v) wie im Shader (wiederholend, bilinear), Kanal 0–3 → 0..1 */
export type NoiseSampler = (u: number, v: number, channel: number) => number;

const samplerCache = new Map<string, NoiseSampler>();

/** Dieselben Werte wie `texture2D(uNoise, …)` in den Shadern – damit z. B. Bäume genau in den gemalten Waldflecken stehen. */
export function noiseSampler(size = 256, seed = 4711): NoiseSampler {
  const key = `${size}:${seed}`;
  const cached = samplerCache.get(key);
  if (cached) return cached;
  const tex = createNoiseTexture(size, seed);
  const data = tex.image.data as Uint8Array;
  tex.dispose();
  const at = (x: number, y: number, ch: number) => {
    const xi = ((x % size) + size) % size;
    const yi = ((y % size) + size) % size;
    return data[(yi * size + xi) * 4 + ch];
  };
  const sampler: NoiseSampler = (u, v, ch) => {
    const x = u * size - 0.5;
    const y = v * size - 0.5;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = x - x0;
    const ty = y - y0;
    const a = at(x0, y0, ch);
    const b = at(x0 + 1, y0, ch);
    const c = at(x0, y0 + 1, ch);
    const d = at(x0 + 1, y0 + 1, ch);
    return (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty) / 255;
  };
  samplerCache.set(key, sampler);
  return sampler;
}
