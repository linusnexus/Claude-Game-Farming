// Seen, Flüsse und Meer der großen Welt je Block: eine Wasserfläche auf Höhe 0 über allen Zellen, deren Weltboden
// darunter liegt (das Gelände verdeckt den Rest). Nicht über dem Abgrund und nicht im Umkreis des eigenen Dorfs – dort
// hat das Tal sein eigenes Wasser und im Süden die Wolkenschlucht.
import { BufferAttribute, BufferGeometry, Mesh, type Material } from 'three';
import { VILLAGE_OUTER, valleyEdgeDistance } from '../../core/worldgen';
import { CHUNK, WORLD_HALF, WORLD_WATER_LEVEL, worldHeightAt } from '../../core/worldmap/WorldGen';
import type { StreamChunk } from './ChunkManager';

const CELL = 8;
const N = CHUNK / CELL;

/** Wasserfläche eines Blocks in Dorfkoordinaten, oder null, wenn dort kein Wasser ist */
export function buildWaterChunkGeometry(cx: number, cz: number, origin: { x: number; z: number }): BufferGeometry | null {
  const gx0 = cx * CHUNK - WORLD_HALF;
  const gz0 = cz * CHUNK - WORLD_HALF;
  const V = N + 1;
  const G = new Float32Array(V * V);
  let any = false;
  for (let r = 0; r < V; r++)
    for (let c = 0; c < V; c++) {
      const h = worldHeightAt(gx0 + c * CELL, gz0 + r * CELL);
      G[r * V + c] = h;
      if (h < WORLD_WATER_LEVEL + 0.25) any = true;
    }
  if (!any) return null;
  const idx: number[] = [];
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      const a = r * V + c;
      const hs = [G[a], G[a + 1], G[a + V], G[a + V + 1]];
      if (Math.min(...hs) > WORLD_WATER_LEVEL + 0.25) continue;
      if (Math.min(...hs) < -20) continue;
      const lx = gx0 + (c + 0.5) * CELL - origin.x;
      const lz = gz0 + (r + 0.5) * CELL - origin.z;
      if (valleyEdgeDistance(lx, lz) + 8 < VILLAGE_OUTER + 8) continue;
      idx.push(a, a + V, a + 1, a + 1, a + V, a + V + 1);
    }
  if (idx.length === 0) return null;
  const pos = new Float32Array(V * V * 3);
  const nor = new Float32Array(V * V * 3);
  const dep = new Float32Array(V * V);
  const flo = new Float32Array(V * V * 2);
  for (let r = 0; r < V; r++)
    for (let c = 0; c < V; c++) {
      const v = r * V + c;
      pos[v * 3] = gx0 + c * CELL - origin.x;
      pos[v * 3 + 1] = WORLD_WATER_LEVEL;
      pos[v * 3 + 2] = gz0 + r * CELL - origin.z;
      nor[v * 3 + 1] = 1;
      // mit Vorzeichen: an Land negativ – der Shader schneidet dort ab, die Uferlinie verläuft glatt statt in Zellstufen
      dep[v] = WORLD_WATER_LEVEL - G[v];
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('aDepth', new BufferAttribute(dep, 1));
  g.setAttribute('aFlow', new BufferAttribute(flo, 2));
  g.setIndex(new BufferAttribute(new Uint16Array(idx), 1));
  g.computeBoundingSphere();
  return g;
}

export class WaterChunk implements StreamChunk {
  mesh: Mesh | null = null;
  ready = false;

  constructor(
    readonly cx: number,
    readonly cz: number,
    readonly lod: number,
    private readonly origin: { x: number; z: number },
    private readonly material: Material | null,
  ) {}

  build(): boolean {
    if (this.ready) return true;
    const g = buildWaterChunkGeometry(this.cx, this.cz, this.origin);
    if (g && this.material) {
      this.mesh = new Mesh(g, this.material);
      this.mesh.name = `water-chunk-${this.cx}-${this.cz}`;
      this.mesh.receiveShadow = true;
      this.mesh.renderOrder = 1;
    } else g?.dispose();
    this.ready = true;
    return true;
  }

  dispose(): void {
    this.mesh?.geometry.dispose();
    this.mesh?.removeFromParent();
    this.mesh = null;
  }
}
