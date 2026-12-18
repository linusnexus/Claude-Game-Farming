// Ein Gelände-Block der großen Welt (256 u). Die Höhen werden zeilenweise innerhalb eines Zeitbudgets berechnet, dann
// entsteht ein Gitter mit Normalen aus zentralen Differenzen (über den Rand hinaus abgetastet, damit Nachbarblöcke
// dieselben Randnormalen haben) und eine Randschürze, die Spalten zu Nachbarn anderer Detailstufe verdeckt.
// Unter dem fein aufgelösten Dorfgelände bleibt der Block offen.
import { BufferAttribute, BufferGeometry, Mesh, type Material } from 'three';
import { CHUNK, WORLD_HALF } from '../../core/worldmap/WorldGen';
import { TERRAIN_HALF } from '../terrain/Terrain';
import type { StreamChunk } from './ChunkManager';

/** Rasterweite je Detailstufe: 2, 4, 8, 16 u */
export function chunkStep(lod: number): number {
  return 2 << Math.max(0, Math.min(3, lod));
}

export interface TerrainChunkContext {
  /** Weltkoordinaten des Dorf-Ursprungs (Szene = Welt − origin) */
  origin: { x: number; z: number };
  /** Geländehöhe in Dorfkoordinaten (Szene) */
  height(x: number, z: number): number;
  /** null in Tests ohne Szene */
  material: Material | null;
}

/** So weit liegt der Block im Bereich des feinen Dorfgeländes tiefer (dazu Polygon-Versatz im Material) */
const SINK = 0.35;

export class TerrainChunk implements StreamChunk {
  readonly step: number;
  /** Anzahl der Gitterpunkte (ohne Schürze); die Schürze folgt dahinter */
  readonly gridCount: number;
  /** Tiefe der Randschürze */
  readonly skirt: number;
  geometry: BufferGeometry | null = null;
  mesh: Mesh | null = null;
  ready = false;
  private readonly n: number;
  private readonly ext: number;
  private readonly x0: number;
  private readonly z0: number;
  private readonly heights: Float32Array;
  private row = 0;
  private disposed = false;

  constructor(
    readonly cx: number,
    readonly cz: number,
    readonly lod: number,
    private readonly ctx: TerrainChunkContext,
  ) {
    this.step = chunkStep(lod);
    this.n = CHUNK / this.step + 1;
    this.ext = this.n + 2;
    this.gridCount = this.n * this.n;
    this.skirt = 3 + this.step * 1.5;
    // linke obere Ecke in Dorfkoordinaten
    this.x0 = cx * CHUNK - WORLD_HALF - ctx.origin.x;
    this.z0 = cz * CHUNK - WORLD_HALF - ctx.origin.z;
    this.heights = new Float32Array(this.ext * this.ext);
  }

  build(deadline: number, now: () => number): boolean {
    if (this.ready || this.disposed) return this.ready;
    const { ext, step, x0, z0 } = this;
    while (this.row < ext) {
      const r = this.row;
      const z = z0 + (r - 1) * step;
      for (let c = 0; c < ext; c++) this.heights[r * ext + c] = this.ctx.height(x0 + (c - 1) * step, z);
      this.row++;
      if (this.row < ext && now() >= deadline) return false;
    }
    this.finish();
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.geometry?.dispose();
    this.geometry = null;
    this.mesh?.removeFromParent();
    this.mesh = null;
  }

  private finish(): void {
    const { n, ext, step, x0, z0, heights: H } = this;
    const ring: number[] = [];
    for (let c = 0; c < n - 1; c++) ring.push(c);
    for (let r = 0; r < n - 1; r++) ring.push(r * n + (n - 1));
    for (let c = n - 1; c > 0; c--) ring.push((n - 1) * n + c);
    for (let r = n - 1; r > 0; r--) ring.push(r * n);
    const count = n * n + ring.length * 2;
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    const hole = TERRAIN_HALF;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        const v = r * n + c;
        const e = (r + 1) * ext + (c + 1);
        const x = x0 + c * step;
        const z = z0 + r * step;
        const inside = Math.abs(x) < hole && Math.abs(z) < hole;
        pos[v * 3] = x;
        pos[v * 3 + 1] = H[e] - (inside ? SINK : 0);
        pos[v * 3 + 2] = z;
        let nx = H[e - 1] - H[e + 1];
        let ny = 2 * step;
        let nz = H[e - ext] - H[e + ext];
        const l = Math.hypot(nx, ny, nz);
        nx /= l;
        ny /= l;
        nz /= l;
        nor[v * 3] = nx;
        nor[v * 3 + 1] = ny;
        nor[v * 3 + 2] = nz;
      }
    const idx: number[] = [];
    const covered = (v: number) => Math.abs(pos[v * 3]) <= hole - 8 && Math.abs(pos[v * 3 + 2]) <= hole - 8;
    for (let r = 0; r < n - 1; r++)
      for (let c = 0; c < n - 1; c++) {
        const a = r * n + c;
        const b = a + 1;
        const d = a + n;
        const e = d + 1;
        // ganz unter dem feinen Dorfgelände: kein Dreieck
        if (covered(a) && covered(b) && covered(d) && covered(e)) continue;
        if ((r + c) % 2 === 0) idx.push(a, d, b, b, d, e);
        else idx.push(a, d, e, a, e, b);
      }
    let v = n * n;
    const top0 = v;
    for (const src of ring) {
      for (let k = 0; k < 3; k++) {
        pos[v * 3 + k] = pos[src * 3 + k];
        nor[v * 3 + k] = nor[src * 3 + k];
      }
      v++;
    }
    const bot0 = v;
    for (const src of ring) {
      pos[v * 3] = pos[src * 3];
      pos[v * 3 + 1] = pos[src * 3 + 1] - this.skirt;
      pos[v * 3 + 2] = pos[src * 3 + 2];
      for (let k = 0; k < 3; k++) nor[v * 3 + k] = nor[src * 3 + k];
      v++;
    }
    for (let k = 0; k < ring.length; k++) {
      const k2 = (k + 1) % ring.length;
      if (covered(ring[k]) && covered(ring[k2])) continue;
      idx.push(top0 + k, top0 + k2, bot0 + k, bot0 + k, top0 + k2, bot0 + k2);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    this.geometry = g;
    if (this.ctx.material) {
      const mesh = new Mesh(g, this.ctx.material);
      mesh.name = `terrain-chunk-${this.cx}-${this.cz}-${this.lod}`;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.mesh = mesh;
    } else this.mesh = new Mesh(g);
    this.ready = true;
  }
}
