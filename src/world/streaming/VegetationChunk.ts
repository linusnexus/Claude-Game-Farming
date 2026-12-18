// Wälder der großen Welt je Block: Bäume auf einem verwackelten Raster, dicht dort, wo der Boden-Shader Waldflecken
// malt, dazu je Landschaft eigene Dichte und Baumarten (Kirschblütenhügel rosa, Hochmoor Birken, Gebirge Fichten).
// Gezeichnet mit den Fernformen und Materialien des Dorfwalds (Jahreszeiten inklusive).
import { Color, Group, InstancedBufferAttribute, InstancedMesh, Object3D } from 'three';
import { hash2 } from '../../core/rng';
import { CHUNK, WORLD_HALF, WORLD_SEED, biomeAt, type BiomeId } from '../../core/worldmap/WorldGen';
import { nearestPlot } from '../../core/worldmap/plots';
import { CLOUD_LEVEL } from '../../core/worldgen';
import { noiseSampler } from '../materials/noiseTexture';
import { forestMask } from '../vegetation/Forest';
import type { TreeMaterials, TreeModel, TreeSpecies } from '../vegetation/TreeFactory';
import type { StreamChunk } from './ChunkManager';

export interface TreeSpot {
  x: number;
  y: number;
  z: number;
  species: TreeSpecies;
  scale: number;
  rot: number;
  variant: number;
}

export interface VegetationContext {
  origin: { x: number; z: number };
  seed: number;
  /** Geländehöhe in Dorfkoordinaten */
  height(x: number, z: number): number;
  /** Dichte-Faktor der Qualitätsstufe (0–1) */
  density: number;
  /** hier keine Bäume (Dorf, Hangwald des Dorfs, Burgwiese) – Dorfkoordinaten */
  skip(x: number, z: number): boolean;
}

/** Fernformen und Materialien der Baumarten (vom Dorfwald geliehen) */
export interface TreeKit {
  farModel(sp: TreeSpecies, variant: number): TreeModel;
  materialsOf(sp: TreeSpecies): TreeMaterials;
}

const CELLS = 28;
const SPACING = CHUNK / CELLS;
const VARIANTS = 2;

interface BiomeTrees {
  /** Grunddichte außerhalb der Waldflecken */
  open: number;
  /** Anteil der Waldflecken */
  patches: number;
  species: [TreeSpecies, number][];
}

const TREES: Record<BiomeId, BiomeTrees> = {
  heart: { open: 0.04, patches: 0.8, species: [['oak', 3], ['birch', 2], ['maple', 2], ['pine', 2], ['willow', 1]] },
  meadow: { open: 0.025, patches: 0.35, species: [['oak', 4], ['birch', 3], ['cherry', 1], ['maple', 2]] },
  forest: { open: 0.3, patches: 1, species: [['oak', 3], ['birch', 2], ['maple', 2.5], ['pine', 2.5]] },
  cherry: { open: 0.12, patches: 0.8, species: [['cherry', 7.5], ['maple', 1.5], ['birch', 1]] },
  rivers: { open: 0.08, patches: 0.8, species: [['willow', 3.5], ['birch', 2.5], ['oak', 2.5], ['pine', 1.5]] },
  lakes: { open: 0.06, patches: 0.7, species: [['willow', 3], ['birch', 4], ['pine', 3]] },
  coast: { open: 0.05, patches: 0.5, species: [['palm', 1]] },
  jungle: { open: 0.55, patches: 1, species: [['jungle', 6], ['palm', 1.5]] },
  cloud: { open: 0.08, patches: 0.6, species: [['cherry', 4], ['pine', 6]] },
  ruins: { open: 0.06, patches: 0.6, species: [['oak', 5], ['maple', 3], ['birch', 2]] },
  moor: { open: 0.03, patches: 0.4, species: [['birch', 7], ['pine', 3]] },
  caves: { open: 0.08, patches: 0.7, species: [['pine', 6], ['oak', 2], ['birch', 2]] },
  snow: { open: 0.12, patches: 0.9, species: [['pine', 1]] },
  glacier: { open: 0.02, patches: 0.3, species: [['pine', 1]] },
};

function pickSpecies(list: [TreeSpecies, number][], r: number): TreeSpecies {
  let total = 0;
  for (const [, w] of list) total += w;
  let a = r * total;
  for (const [sp, w] of list) {
    a -= w;
    if (a <= 0) return sp;
  }
  return list[list.length - 1][0];
}

/** Bäume eines Blocks in Dorfkoordinaten (fest je Welt-Seed und Block) */
export function placeChunkTrees(cx: number, cz: number, ctx: VegetationContext, rows?: { from: number; to: number }): TreeSpot[] {
  const noise = noiseSampler();
  const out: TreeSpot[] = [];
  const gx0 = cx * CHUNK - WORLD_HALF;
  const gz0 = cz * CHUNK - WORLD_HALF;
  const j0 = rows?.from ?? 0;
  const j1 = rows?.to ?? CELLS;
  for (let j = j0; j < j1; j++)
    for (let i = 0; i < CELLS; i++) {
      const gi = cx * CELLS + i;
      const gj = cz * CELLS + j;
      const wx = gx0 + (i + 0.15 + 0.7 * hash2(gi, gj, WORLD_SEED + 71)) * SPACING;
      const wz = gz0 + (j + 0.15 + 0.7 * hash2(gi, gj, WORLD_SEED + 72)) * SPACING;
      const x = wx - ctx.origin.x;
      const z = wz - ctx.origin.z;
      if (ctx.skip(x, z)) continue;
      const biome = biomeAt(wx, wz);
      const bt = TREES[biome];
      if (biome === 'heart') {
        const p = nearestPlot(wx, wz);
        if (p && Math.abs(p.dx) < 76 && Math.abs(p.dz) < 76) continue;
      }
      const h = ctx.height(x, z);
      // Palmen stehen auch im Sand dicht am Wasser
      if (h < (biome === 'coast' ? 0.2 : 0.6) || h < CLOUD_LEVEL + 8) continue;
      const hx = ctx.height(x + 1.5, z) - h;
      const hz = ctx.height(x, z + 1.5) - h;
      const ny = 1.5 / Math.sqrt(hx * hx + hz * hz + 2.25);
      if (ny < 0.72) continue;
      const m = forestMask(x, z, h, ny, noise);
      const treeLine = h > 165 ? 0 : 1;
      const p = (bt.open * treeLine + bt.patches * m) * ctx.density;
      if (hash2(gi, gj, WORLD_SEED + 73) >= p) continue;
      let species = pickSpecies(bt.species, hash2(gi, gj, WORLD_SEED + 74));
      if (h > 95 && species !== 'cherry' && species !== 'palm' && species !== 'jungle') species = 'pine';
      out.push({
        x,
        y: h - 0.12,
        z,
        species,
        scale: 0.85 + 0.55 * hash2(gi, gj, WORLD_SEED + 75),
        rot: hash2(gi, gj, WORLD_SEED + 76) * Math.PI * 2,
        variant: Math.min(VARIANTS - 1, Math.floor(hash2(gi, gj, WORLD_SEED + 77) * VARIANTS)),
      });
    }
  return out;
}

/** Wald eines Blocks: Platzierung zeilenweise im Zeitbudget, dann ein InstancedMesh je Baumart und Form */
export class VegetationChunk implements StreamChunk {
  readonly group = new Group();
  ready = false;
  private readonly spots: TreeSpot[] = [];
  private row = 0;
  private readonly meshes: InstancedMesh[] = [];

  constructor(
    readonly cx: number,
    readonly cz: number,
    readonly lod: number,
    private readonly ctx: VegetationContext,
    private readonly kit: TreeKit | null,
  ) {
    this.group.name = `trees-chunk-${cx}-${cz}`;
  }

  get count(): number {
    return this.spots.length;
  }

  build(deadline: number, now: () => number): boolean {
    if (this.ready) return true;
    while (this.row < CELLS) {
      this.spots.push(...placeChunkTrees(this.cx, this.cz, this.ctx, { from: this.row, to: this.row + 1 }));
      this.row++;
      if (this.row < CELLS && now() >= deadline) return false;
    }
    this.finish();
    return true;
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.meshes.length = 0;
    this.group.removeFromParent();
    this.group.clear();
  }

  private finish(): void {
    this.ready = true;
    if (!this.kit) return;
    const groups = new Map<string, TreeSpot[]>();
    for (const t of this.spots) {
      const key = `${t.species}:${t.variant}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(t);
    }
    const o = new Object3D();
    const color = new Color();
    for (const list of groups.values()) {
      const { species, variant } = list[0];
      const model = this.kit.farModel(species, variant);
      const mats = this.kit.materialsOf(species);
      const mesh = new InstancedMesh(model.geometry, mats.material, list.length);
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
      mesh.customDepthMaterial = mats.depth;
      mesh.receiveShadow = true;
      mesh.name = `world-trees-${species}-${variant}`;
      list.forEach((t, k) => {
        o.position.set(t.x, t.y, t.z);
        o.rotation.set(0, t.rot, 0);
        o.scale.setScalar(t.scale);
        o.updateMatrix();
        mesh.setMatrixAt(k, o.matrix);
        const r = hash2(Math.round(t.x * 7), Math.round(t.z * 7), 91);
        mesh.setColorAt(k, color.setRGB(0.86 + 0.2 * r, 0.9 + 0.14 * (1 - r), 0.88 + 0.14 * r));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }
}
