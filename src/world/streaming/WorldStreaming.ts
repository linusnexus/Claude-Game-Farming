// Die große Welt um die Figur: je Block Gelände (Detailstufe nach Abstand), nahe Blöcke mit Wald, mittlere mit Wasser.
// Führt die Maske, unter der das grobe Ferngelände bei fein geladenen Blöcken abtaucht.
import { DataTexture, Group, NearestFilter, RedFormat, UnsignedByteType, Vector2, type Material, type ShaderMaterial } from 'three';
import { CHUNK, WORLD_HALF } from '../../core/worldmap/WorldGen';
import type { QualitySettings } from '../quality';
import { createGroundMaterial } from '../terrain/Terrain';
import type { EnvLike } from '../materials/toon';
import { ChunkManager, type StreamChunk } from './ChunkManager';
import { TerrainChunk } from './TerrainChunk';
import { VegetationChunk, type TreeKit } from './VegetationChunk';
import { WaterChunk } from './WaterChunk';
import { createWaterMaterial } from '../water/Water';

export interface WorldStreamingOptions {
  env: EnvLike;
  quality: QualitySettings;
  seed: number;
  /** Weltkoordinaten des Dorf-Ursprungs */
  origin: { x: number; z: number };
  /** Geländehöhe in Dorfkoordinaten */
  height(x: number, z: number): number;
  /** hier wachsen keine Bäume der großen Welt (Dorf, Hangwald, Burgwiese) – Dorfkoordinaten */
  skipTrees(x: number, z: number): boolean;
  trees: TreeKit | null;
  /** Seen und Flüsse der großen Welt zeigen (in Tests ohne Szene aus) */
  water: boolean;
  now?: () => number;
}

/** Kantenlänge (Blöcke) des Masken-Fensters um die Figur */
export const MASK_CHUNKS = 64;

/** Ab diesem Abstand (Blöcke) kein Wasser mehr in den Blöcken: dort zeigt das Ferngelände die Seen als Senken */
const WATER_RADIUS = 3.6;

/** Ein Block mit allem, was darauf liegt */
export class WorldChunk implements StreamChunk {
  readonly group = new Group();
  ready = false;

  constructor(
    readonly cx: number,
    readonly cz: number,
    readonly lod: number,
    readonly terrain: TerrainChunk,
    readonly trees: VegetationChunk | null,
    readonly water: WaterChunk | null,
  ) {
    this.group.name = `world-chunk-${cx}-${cz}`;
  }

  build(deadline: number, now: () => number): boolean {
    if (this.ready) return true;
    if (!this.terrain.build(deadline, now)) return false;
    if (this.trees && !this.trees.build(deadline, now)) return false;
    if (this.water && !this.water.build()) return false;
    if (this.terrain.mesh) this.group.add(this.terrain.mesh);
    if (this.trees) this.group.add(this.trees.group);
    if (this.water?.mesh) this.group.add(this.water.mesh);
    this.ready = true;
    return true;
  }

  dispose(): void {
    this.terrain.dispose();
    this.trees?.dispose();
    this.water?.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }
}

export class WorldStreaming {
  readonly group = new Group();
  /** 255 = Block fein geladen (das Ferngelände taucht dort ab); Fenster aus MASK_CHUNKS² Blöcken */
  readonly mask: DataTexture;
  /** Weltkoordinaten (x, z) der Ecke des Masken-Fensters */
  readonly maskCorner = new Vector2();
  readonly material: ShaderMaterial;
  private readonly waterMaterial: Material | null;
  private readonly manager: ChunkManager<WorldChunk>;
  private readonly maskData = new Uint8Array(MASK_CHUNKS * MASK_CHUNKS);
  private maskDirty = false;
  private readonly origin: { x: number; z: number };

  constructor(opts: WorldStreamingOptions) {
    const q = opts.quality;
    this.origin = { ...opts.origin };
    this.group.name = 'world-streaming';
    this.mask = new DataTexture(this.maskData, MASK_CHUNKS, MASK_CHUNKS, RedFormat, UnsignedByteType);
    this.mask.magFilter = NearestFilter;
    this.mask.minFilter = NearestFilter;
    this.mask.needsUpdate = true;
    this.material = createGroundMaterial(opts.env, null, opts.seed);
    this.material.polygonOffset = true;
    this.material.polygonOffsetFactor = 1;
    this.material.polygonOffsetUnits = 2;
    this.waterMaterial = opts.water ? createWaterMaterial(opts.env) : null;
    const base = q.streamLod;
    this.manager = new ChunkManager<WorldChunk>({
      radius: q.streamRadius,
      budgetMs: q.streamBudget,
      now: opts.now,
      lodFor: (d) => Math.min(3, base + (d < 1.25 ? 0 : d < 2.3 ? 1 : d < 3.7 ? 2 : 3)),
      create: (cx, cz, lod) => {
        const d = this.distOf(cx, cz);
        const terrain = new TerrainChunk(cx, cz, lod, { origin: this.origin, height: opts.height, material: this.material });
        const trees =
          d <= q.worldTreeRadius && q.worldTrees > 0
            ? new VegetationChunk(
                cx,
                cz,
                lod,
                { origin: this.origin, seed: opts.seed, height: opts.height, density: q.worldTrees, skip: opts.skipTrees },
                opts.trees,
              )
            : null;
        const water = d <= WATER_RADIUS && this.waterMaterial ? new WaterChunk(cx, cz, lod, this.origin, this.waterMaterial) : null;
        return new WorldChunk(cx, cz, lod, terrain, trees, water);
      },
      onShow: (c) => {
        this.group.add(c.group);
        this.maskDirty = true;
      },
      onHide: () => {
        this.maskDirty = true;
      },
    });
  }

  private lastPos = { x: 0, z: 0 };
  private maskCi = NaN;
  private maskCj = NaN;

  /** Abstand eines Blocks zur letzten Position (in Blöcken) */
  private distOf(cx: number, cz: number): number {
    const px = (this.lastPos.x + WORLD_HALF) / CHUNK;
    const pz = (this.lastPos.z + WORLD_HALF) / CHUNK;
    return Math.hypot(cx + 0.5 - px, cz + 0.5 - pz);
  }

  get loaded(): number {
    return this.manager.loaded;
  }

  get pending(): number {
    return this.manager.pending;
  }

  /** `x`, `z` in Dorfkoordinaten (Szene) */
  update(x: number, z: number): void {
    this.lastPos = { x: x + this.origin.x, z: z + this.origin.z };
    this.manager.update(this.lastPos);
    // Fenster um die Figur, in Schritten eines Viertels verschoben
    const step = MASK_CHUNKS / 4;
    const ci = Math.round((this.lastPos.x + WORLD_HALF) / CHUNK / step) * step - MASK_CHUNKS / 2;
    const cj = Math.round((this.lastPos.z + WORLD_HALF) / CHUNK / step) * step - MASK_CHUNKS / 2;
    if (ci !== this.maskCi || cj !== this.maskCj) {
      this.maskCi = ci;
      this.maskCj = cj;
      this.maskCorner.set(ci * CHUNK - WORLD_HALF, cj * CHUNK - WORLD_HALF);
      this.maskDirty = true;
    }
    if (this.maskDirty) {
      this.maskDirty = false;
      this.maskData.fill(0);
      for (const c of this.manager.visible()) {
        const i = c.cx - ci;
        const j = c.cz - cj;
        if (i >= 0 && j >= 0 && i < MASK_CHUNKS && j < MASK_CHUNKS) this.maskData[j * MASK_CHUNKS + i] = 255;
      }
      this.mask.needsUpdate = true;
    }
  }

  dispose(): void {
    this.manager.dispose();
    this.group.clear();
    this.material.dispose();
    this.waterMaterial?.dispose();
    this.mask.dispose();
  }
}
