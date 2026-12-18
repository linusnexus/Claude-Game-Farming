// Ferngelände um das Tal: Polar-Gitter vom Talrand über die ganze große Welt, nach außen gröber. Wo die Blöcke der
// großen Welt schon fein geladen sind, taucht es per Maske tief unter das feine Gelände ab.
// Gleiche Bodenfärbung wie das Tal (Schneegrenze, Felsbänder, Wälder); im Tal liegt der Ring etwas tiefer
// und wird per Polygon-Versatz hinter das feine Gelände geschoben.
import { BufferAttribute, BufferGeometry, Mesh, type ShaderMaterial } from 'three';
import { worldHeight } from '../../core/worldgen';
import { TERRAIN_HALF, createGroundMaterial, type ChunkMask } from './Terrain';
import type { EnvLike } from '../materials/toon';

export const MOUNTAIN_INNER = 64;
/** reicht über die ganze große Welt hinaus bis in den Abgrund unter dem Wolkenmeer */
export const MOUNTAIN_OUTER = 7200;
/** So weit liegt der Ring im Bereich des feinen Geländes tiefer */
const SINK = 0.35;

export function buildMountainGeometry(seed: number, segments: number): BufferGeometry {
  // radialer Abstand ≈ 2 × Winkelabstand
  const growth = 1 + (4 * Math.PI) / segments;
  const radii: number[] = [];
  for (let r = MOUNTAIN_INNER; r < MOUNTAIN_OUTER; r *= growth) radii.push(r);
  radii.push(MOUNTAIN_OUTER);
  const rings = radii.length;
  const pos = new Float32Array(rings * segments * 3);
  let v = 0;
  for (let k = 0; k < rings; k++) {
    const r = radii[k];
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const x = r * Math.cos(a);
      const z = r * Math.sin(a);
      const inside = Math.abs(x) < TERRAIN_HALF && Math.abs(z) < TERRAIN_HALF;
      pos[v++] = x;
      pos[v++] = worldHeight(x, z, seed) - (inside ? SINK : 0);
      pos[v++] = z;
    }
  }
  const idx = new Uint32Array((rings - 1) * segments * 6);
  let o = 0;
  for (let k = 0; k < rings - 1; k++)
    for (let s = 0; s < segments; s++) {
      const s2 = (s + 1) % segments;
      const a = k * segments + s;
      const b = k * segments + s2;
      const c = (k + 1) * segments + s;
      const d = (k + 1) * segments + s2;
      // Winkel wächst von +x nach +z (von oben gesehen im Uhrzeigersinn) → a, b, c ergibt eine Fläche nach oben
      idx[o++] = a;
      idx[o++] = b;
      idx[o++] = c;
      idx[o++] = b;
      idx[o++] = d;
      idx[o++] = c;
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export class Mountains {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;

  constructor(env: EnvLike, seed: number, segments: number, mask?: ChunkMask) {
    this.material = createGroundMaterial(env, null, seed, mask);
    this.material.polygonOffset = true;
    this.material.polygonOffsetFactor = 1;
    this.material.polygonOffsetUnits = 4;
    this.mesh = new Mesh(buildMountainGeometry(seed, segments), this.material);
    this.mesh.name = 'mountains';
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.updateMatrix();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
