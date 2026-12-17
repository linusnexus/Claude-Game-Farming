// Felsen des Spielstands: kantige, bemooste Brocken aus mehreren abgeflachten Ikosaedern (abbaubar,
// lassen sich antippen). Facetten mit klaren Flächen wie gemalt, Moos auf den Oberseiten, Flechten-Tupfer.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Object3D,
  Sphere,
  Vector3,
  type Ray,
  type ShaderMaterial,
} from 'three';
import type { Game } from '../../core/game';
import type { RockEntity } from '../../core/types';
import { hash2, mulberry32 } from '../../core/rng';
import { tileCenter, worldHeight } from '../../core/worldgen';
import type { QualitySettings } from '../quality';
import { createToonMaterial, type EnvLike } from '../materials/toon';

/** Form-Varianten der Felsen */
export const ROCK_VARIANTS = 4;

export interface RockPlacement {
  x: number;
  y: number;
  z: number;
  rot: number;
  scale: number;
  variant: number;
}

/** Stelle, Drehung, Größe und Form eines Felsens (fest je Kachel) */
export function rockPlacement(r: RockEntity, seed: number): RockPlacement {
  const [cx, cz] = tileCenter(r.i, r.j);
  const x = cx + (hash2(r.i, r.j, seed + 711) - 0.5) * 0.5;
  const z = cz + (hash2(r.i, r.j, seed + 712) - 0.5) * 0.5;
  return {
    x,
    y: worldHeight(x, z, seed) - 0.12 * r.size,
    z,
    rot: hash2(r.i, r.j, seed + 713) * Math.PI * 2,
    scale: r.size,
    variant: Math.min(ROCK_VARIANTS - 1, Math.floor(hash2(r.i, r.j, seed + 714) * ROCK_VARIANTS)),
  };
}

// warme Grautöne: im kühlen Schatten bleiben sie Stein (statt lila zu leuchten)
const STONE = [new Color(0x948c80), new Color(0xa29684), new Color(0x8a867c)];
const MOSS = new Color(0x6c9a46);
const LICHEN = new Color(0xd8c86a);

/** Brocken aus 1–3 Teilen mit flachen Facetten (nicht indiziert, Flächen-Normalen, Farben je Fläche) */
function buildRock(variant: number, detail: 0 | 1): BufferGeometry {
  const rand = mulberry32(variant * 977 + 13);
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const ico = new IcosahedronGeometry(1, detail);
  const src = ico.getAttribute('position');
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const n = new Vector3();
  const e1 = new Vector3();
  const e2 = new Vector3();
  const tmp = new Color();
  const parts = variant === 0 ? 1 : variant === 3 ? 3 : 2;
  for (let part = 0; part < parts; part++) {
    const ang = rand() * Math.PI * 2;
    const off = part === 0 ? 0 : 0.55 + rand() * 0.2;
    const center = new Vector3(Math.cos(ang) * off, 0, Math.sin(ang) * off);
    const R = part === 0 ? 0.82 + rand() * 0.12 : 0.38 + rand() * 0.14;
    const sx = 1 + (rand() - 0.5) * 0.35;
    const sy = 0.62 + rand() * 0.22;
    const sz = 1 + (rand() - 0.5) * 0.35;
    const key = rand() * 100;
    const base = STONE[Math.floor(rand() * STONE.length)];
    const warp = (p: Vector3): Vector3 => {
      // gleiche Ecke, gleiche Verschiebung: der Brocken bleibt geschlossen
      const j = 0.8 + 0.34 * Math.abs(Math.sin(p.x * 12.9898 + p.y * 78.233 + p.z * 37.719 + key));
      return p.set(p.x * R * sx * j, Math.max(-0.35, p.y) * R * sy * j + R * sy * 0.3, p.z * R * sz * j).add(center);
    };
    for (let k = 0; k < src.count; k += 3) {
      warp(a.fromBufferAttribute(src, k));
      warp(b.fromBufferAttribute(src, k + 1));
      warp(c.fromBufferAttribute(src, k + 2));
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
      // Moos oben, Flechten-Tupfer an den Seiten, Unterseite dunkler
      const cx = (a.x + b.x + c.x) / 3;
      const cz = (a.z + b.z + c.z) / 3;
      const spot = Math.abs(Math.sin(cx * 9.1 + cz * 7.3 + key));
      tmp.copy(base).multiplyScalar(0.92 + 0.16 * spot);
      if (n.y > 0.55 && spot > 0.35) tmp.lerp(MOSS, Math.min(1, (n.y - 0.55) * 2.6) * 0.85);
      else if (n.y > -0.2 && spot > 0.93) tmp.lerp(LICHEN, 0.55);
      if (n.y < -0.3) tmp.multiplyScalar(0.7);
      for (const p of [a, b, c]) {
        pos.push(p.x, p.y, p.z);
        nor.push(n.x, n.y, n.z);
        col.push(tmp.r, tmp.g, tmp.b);
      }
    }
  }
  ico.dispose();
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeBoundingSphere();
  return g;
}

export class Boulders {
  readonly group = new Group();
  private readonly game: Game;
  private readonly material: ShaderMaterial;
  private readonly geometries: BufferGeometry[] = [];
  private readonly meshes: (InstancedMesh | undefined)[] = [];
  private picks: { id: number; sphere: Sphere }[] = [];

  constructor(env: EnvLike, game: Game, quality: QualitySettings) {
    this.game = game;
    this.group.name = 'boulders';
    this.material = createToonMaterial(env, { vertexColors: true, snow: true, rim: 0.8 });
    const detail: 0 | 1 = quality.treeLod === 0 ? 1 : 0;
    for (let v = 0; v < ROCK_VARIANTS; v++) this.geometries.push(buildRock(v, detail));
    this.sync();
  }

  /** Anzahl der gezeigten Felsen */
  get rockCount(): number {
    let n = 0;
    for (const m of this.meshes) n += m?.count ?? 0;
    return n;
  }

  /** Nach dem Abbauen: Instanzen aus dem Spielstand neu setzen */
  sync(): void {
    const seed = this.game.state.seed;
    const groups: { r: RockEntity; p: RockPlacement }[][] = Array.from({ length: ROCK_VARIANTS }, () => []);
    for (const r of this.game.state.rocks) {
      const p = rockPlacement(r, seed);
      groups[p.variant].push({ r, p });
    }
    this.picks = [];
    const o = new Object3D();
    const c = new Color();
    groups.forEach((items, v) => {
      let mesh = this.meshes[v];
      if (!mesh || mesh.instanceMatrix.count < items.length) {
        if (mesh) {
          this.group.remove(mesh);
          mesh.dispose();
        }
        const capacity = Math.max(4, Math.ceil(items.length * 1.2) + 2);
        mesh = new InstancedMesh(this.geometries[v], this.material, capacity);
        mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.name = `boulders-${v}`;
        this.group.add(mesh);
        this.meshes[v] = mesh;
      }
      items.forEach(({ r, p }, k) => {
        o.position.set(p.x, p.y, p.z);
        o.rotation.set(0, p.rot, 0);
        o.scale.setScalar(p.scale);
        o.updateMatrix();
        mesh.setMatrixAt(k, o.matrix);
        const t = hash2(r.i, r.j, seed + 715);
        mesh.setColorAt(k, c.setRGB(0.92 + 0.14 * t, 0.92 + 0.12 * t, 0.94 + 0.1 * (1 - t)));
        this.picks.push({ id: r.id, sphere: new Sphere(new Vector3(p.x, p.y + 0.42 * p.scale, p.z), 0.95 * p.scale) });
      });
      mesh.count = items.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
  }

  /** Felsen unter dem Strahl (nächster Treffer), sonst null */
  pick(ray: Ray): number | null {
    let best = Infinity;
    let id: number | null = null;
    const hit = new Vector3();
    for (const v of this.picks) {
      if (!ray.intersectSphere(v.sphere, hit)) continue;
      const d = hit.distanceTo(ray.origin);
      if (d < best) {
        best = d;
        id = v.id;
      }
    }
    return id;
  }

  dispose(): void {
    for (const m of this.meshes) {
      if (!m) continue;
      this.group.remove(m);
      m.dispose();
    }
    this.meshes.length = 0;
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    this.material.dispose();
    this.picks = [];
  }
}
