// Die alte Brücke über den Fluss (Reihe map.bridge.j): Steinpfeiler und Widerlager, Bohlen auf zwei Längsbalken,
// Geländer. Vor der Reparatur (Kapitel „Die alte Brücke“, Flagge 'bridge') morsch: Lücke in der Mitte, fehlende
// und herabhängende Bretter, schiefe Pfosten, Moos. Danach frisch gezimmert mit vier Laternen an den Enden.
import { Color, Group, Mesh, type BufferGeometry, type ShaderMaterial } from 'three';
import { HALF, TILE, WATER_LEVEL, worldHeight, type WorldMap } from '../../core/worldgen';
import { clamp, lerp, mulberry32 } from '../../core/rng';
import { Kit, PAL, lantern, vary, type Lod, type Rand } from '../buildings/kit';
import { createToonMaterial, type EnvLike } from '../materials/toon';
import { createGlowMaterial } from '../buildings/BuildingLayer';
import type { QualitySettings } from '../quality';

export interface BridgeDeck {
  x0: number;
  x1: number;
  /** Mittellinie (z) */
  z: number;
  /** begehbare Breite */
  width: number;
  /** Oberkante der Bohlen bei x */
  y(x: number): number;
}

/** Form des Brückendecks: liegt an beiden Enden auf dem Ufer auf und wölbt sich über den Fluss */
export function bridgeDeck(map: WorldMap): BridgeDeck {
  const b = map.bridge;
  const x0 = (b.i - HALF) * TILE;
  const x1 = (b.i + b.len - HALF) * TILE;
  const z = (b.j - HALF) * TILE + TILE / 2;
  const end = (x: number): number => Math.max(worldHeight(x, z, map.seed), WATER_LEVEL + 0.25) + 0.12;
  const hA = end(x0 + 0.3);
  const hB = end(x1 - 0.3);
  const arch = 0.95;
  return {
    x0,
    x1,
    z,
    width: 2,
    y: (x: number) => {
      const t = clamp((x - x0) / (x1 - x0), 0, 1);
      return lerp(hA, hB, t) + arch * Math.sin(Math.PI * t);
    },
  };
}

/** Höhe der Bohlen bei (x, z) oder null außerhalb des Decks */
export function deckHeightAt(deck: BridgeDeck, x: number, z: number): number | null {
  if (x < deck.x0 || x > deck.x1 || Math.abs(z - deck.z) > deck.width / 2) return null;
  return deck.y(x);
}

export interface BridgeInfo {
  planks: number;
  /** Lücke in der Mitte (x von–bis) oder null */
  gap: [number, number] | null;
  lanterns: number;
}

const OLD_WOOD = 0x8a7a66;
const OLD_DARK = 0x5e5246;
const MOSS = new Color(PAL.moss).multiplyScalar(0.8);

/** Geometrie der Brücke in Weltkoordinaten (main: Anime-Material, glow: Laternen) */
export function buildBridgeGeometry(map: WorldMap, repaired: boolean, lod: Lod): { main: BufferGeometry; glow?: BufferGeometry; info: BridgeInfo } {
  const deck = bridgeDeck(map);
  const rand = mulberry32(map.seed * 31 + (repaired ? 7 : 3));
  const k = new Kit();
  const { x0, x1, z } = deck;
  const mid = (x0 + x1) / 2;
  const gap: [number, number] | null = repaired ? null : [mid - 0.85, mid + 0.7];
  const inGap = (x: number): boolean => !!gap && x > gap[0] && x < gap[1];
  const slope = (x: number): number => Math.atan2(deck.y(x + 0.05) - deck.y(x - 0.05), 0.1);
  const wood = (base: number, amount = 0.1): Color => {
    const c = vary(repaired ? base : base === PAL.woodLight ? OLD_WOOD : OLD_DARK, rand, repaired ? amount : amount * 1.5);
    if (!repaired && rand() < 0.35) c.lerp(MOSS, 0.25 + rand() * 0.2);
    return c;
  };
  const stone = (): Color => {
    const c = vary(PAL.stone[Math.floor(rand() * PAL.stone.length)], rand, 0.1);
    if (!repaired || rand() < 0.3) c.lerp(MOSS, repaired ? 0.12 : 0.18 + rand() * 0.22);
    return c;
  };

  // Widerlager an beiden Ufern (Stein in Lagen)
  for (const e of [0, 1]) {
    const s = e ? -1 : 1;
    const xe = e ? x1 : x0;
    const top = deck.y(xe + s * 0.6) - 0.24;
    const bottom = worldHeight(xe + s * 0.6, z, map.seed) - 0.7;
    if (lod === 1) k.box(xe + s * 0.55, (top + bottom) / 2, z, 1.3, top - bottom, 2.5, stone());
    else
      for (let y = bottom, row = 0; y < top - 0.05; y += 0.3, row++) {
        const h = Math.min(0.3, top - y);
        for (let zz = -1.25 + (row % 2) * 0.25; zz < 1.25; ) {
          const len = Math.min(0.45 + rand() * 0.3, 1.25 - zz);
          k.box(xe + s * 0.55, y + h / 2, z + zz + len / 2, 1.3 + rand() * 0.06, h - 0.02, len - 0.04, stone());
          zz += len;
        }
      }
  }

  // Pfeiler im Fluss mit Wellenbrechern
  const piers = x1 - x0 >= 8 ? [0.36, 0.64] : [0.5];
  piers.forEach((t, n) => {
    const xp = lerp(x0, x1, t);
    const bed = Math.min(worldHeight(xp, z, map.seed), WATER_LEVEL - 0.6) - 0.3;
    // morsch: ein Pfeiler ist oben ausgebrochen
    const crumble = !repaired && n === 0 ? 0.45 : 0;
    const top = deck.y(xp) - 0.24 - crumble;
    const h = top - bed;
    if (lod === 1) k.box(xp, bed + h / 2, z, 0.7, h, 2.1, stone());
    else
      for (let y = bed, row = 0; y < top - 0.05; y += 0.34, row++) {
        const hh = Math.min(0.34, top - y);
        const split = row % 2 ? 0.35 : -0.25;
        k.box(xp, y + hh / 2, z + (-1.05 + split) / 2, 0.72, hh - 0.02, 1.05 + split - 0.03, stone());
        k.box(xp, y + hh / 2, z + (split + 1.05) / 2, 0.72, hh - 0.02, 1.05 - split - 0.03, stone());
      }
    for (const sz of [-1, 1]) k.box(xp, bed + (h - 0.25) / 2, z + sz * 1.05, 0.5, h - 0.25, 0.5, stone(), { rotY: Math.PI / 4 });
    if (repaired) k.box(xp, top + 0.06, z, 0.82, 0.12, 2.3, vary(PAL.stoneLight, rand, 0.06));
  });

  // Längsbalken (folgen dem Bogen); morsch: einer reißt in der Lücke ab, der andere hängt durch
  const step = lod === 1 ? 2 : 1;
  for (const sz of [-1, 1]) {
    for (let xa = x0; xa < x1 - 1e-3; xa += step) {
      const xb = Math.min(x1, xa + step);
      const xm = (xa + xb) / 2;
      if (gap && sz < 0 && xm > gap[0] && xm < gap[1]) continue;
      const sag = gap && sz > 0 && xm > gap[0] - 0.5 && xm < gap[1] + 0.5 ? 0.18 : 0;
      const ya = deck.y(xa) - 0.16 - sag;
      const yb = deck.y(xb) - 0.16 - sag;
      const len = Math.hypot(xb - xa, yb - ya);
      k.box(xm, (ya + yb) / 2, z + sz * 0.72, len + 0.04, 0.17, 0.2, wood(PAL.woodDark, 0.06), { rotZ: Math.atan2(yb - ya, xb - xa) });
    }
  }

  // Bohlen quer zur Laufrichtung
  let planks = 0;
  if (lod === 1) {
    for (let xa = x0; xa < x1 - 1e-3; xa += 1) {
      const xc = xa + 0.5;
      if (inGap(xc)) continue;
      k.box(xc, deck.y(xc) - 0.04, z, 1.02, 0.08, 1.95, wood(PAL.woodLight, 0.05), { rotZ: slope(xc) });
      planks++;
    }
  } else {
    for (let xc = x0 + 0.16; xc < x1 - 0.1; xc += 0.3) {
      if (inGap(xc)) continue;
      if (!repaired && rand() < 0.16) continue;
      const short = !repaired && rand() < 0.2 ? 0.4 + rand() * 0.5 : 0;
      const len = 1.92 + (rand() - 0.5) * 0.06 - short;
      const off = (rand() - 0.5) * 0.06 + (short ? (rand() < 0.5 ? -1 : 1) * short * 0.5 : 0);
      const tilt = repaired ? 0 : (rand() - 0.5) * 0.08;
      k.box(xc, deck.y(xc) - 0.035, z + off, 0.27, 0.07, len, wood(PAL.woodLight), { rotZ: slope(xc), rotX: tilt });
      planks++;
    }
    // herabhängende Bretter an den Rändern der Lücke
    if (gap)
      for (const [xg, dir] of [
        [gap[0], 1],
        [gap[1], -1],
      ] as const) {
        const y = deck.y(xg);
        k.box(xg + dir * 0.18, y - 0.28, z + (rand() - 0.5) * 0.6, 0.26, 0.07, 1.2, wood(PAL.woodLight), { rotZ: dir * 1.05 });
      }
  }

  // Geländer
  const posts: number[] = [];
  const pstep = lod === 1 ? 2.5 : 1.25;
  for (let x = x0 + 0.2; x <= x1 - 0.2 + 1e-3; x += pstep) posts.push(Math.min(x, x1 - 0.2));
  if (posts[posts.length - 1] < x1 - 0.5) posts.push(x1 - 0.2);
  for (const sz of [-1, 1]) {
    const zr = z + sz * 0.95;
    const alive: number[] = [];
    for (const xp of posts) {
      const edge = xp < x0 + 0.5 || xp > x1 - 0.5;
      if (!repaired && !edge && (inGap(xp) || rand() < 0.25)) continue;
      const lean = repaired ? 0 : (rand() - 0.5) * 0.5;
      k.box(xp, deck.y(xp) + 0.42, zr, 0.11, 0.86, 0.11, wood(PAL.wood, 0.08), { rotX: lean * sz });
      if (Math.abs(lean) < 0.15) alive.push(xp);
    }
    for (let n = 0; n + 1 < alive.length; n++) {
      const xa = alive[n];
      const xb = alive[n + 1];
      if (!repaired && (inGap((xa + xb) / 2) || xb - xa > pstep * 1.6)) continue;
      for (const hgt of lod === 1 ? [0.82] : [0.82, 0.45]) {
        const ya = deck.y(xa) + hgt;
        const yb = deck.y(xb) + hgt;
        k.box((xa + xb) / 2, (ya + yb) / 2, zr, Math.hypot(xb - xa, yb - ya) + 0.08, hgt > 0.8 ? 0.09 : 0.06, 0.08, wood(PAL.wood, 0.08), {
          rotZ: Math.atan2(yb - ya, xb - xa),
        });
      }
    }
  }
  // morsch: ein Stück Handlauf hängt schräg ins Wasser
  if (gap && lod === 0) k.box(gap[1] + 0.35, deck.y(gap[1]) - 0.1, z - 1.0, 1.4, 0.08, 0.08, wood(PAL.wood), { rotZ: 0.75, rotY: 0.15 });

  // Laternen an beiden Enden (nur repariert)
  let lanterns = 0;
  if (repaired)
    for (const e of [0, 1]) {
      const xe = e ? x1 - 0.35 : x0 + 0.35;
      for (const sz of [-1, 1]) {
        k.push(xe, deck.y(xe) - 0.06, z + sz * 1.22, sz > 0 ? Math.PI / 2 : -Math.PI / 2);
        lantern(k, 0, 1.45, 0, rand as Rand, { post: true, lod });
        k.pop();
        lanterns++;
      }
    }

  return { main: k.geometry(), glow: k.glowGeometry(), info: { planks, gap, lanterns } };
}

/** Brücke als Szenen-Teil; `sync(repaired)` baut bei Bedarf neu */
export class Bridge {
  readonly group = new Group();
  private readonly map: WorldMap;
  private readonly lod: Lod;
  private readonly shadows: boolean;
  private readonly material: ShaderMaterial;
  private readonly glowMaterial: ShaderMaterial;
  private meshes: Mesh[] = [];
  private state: boolean | null = null;

  constructor(env: EnvLike, map: WorldMap, quality: QualitySettings) {
    this.map = map;
    this.lod = quality.treeLod;
    this.shadows = quality.shadows > 0;
    this.material = createToonMaterial(env, { vertexColors: true, rim: 0.6 });
    this.glowMaterial = createGlowMaterial(env);
    this.group.name = 'bridge';
  }

  get repaired(): boolean {
    return this.state === true;
  }

  sync(repaired: boolean): void {
    if (this.state === repaired) return;
    this.state = repaired;
    this.clear();
    const { main, glow } = buildBridgeGeometry(this.map, repaired, this.lod);
    const m = new Mesh(main, this.material);
    m.castShadow = m.receiveShadow = this.shadows;
    this.meshes.push(m);
    if (glow) this.meshes.push(new Mesh(glow, this.glowMaterial));
    for (const mesh of this.meshes) {
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.group.add(mesh);
    }
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
    this.glowMaterial.dispose();
  }

  private clear(): void {
    for (const m of this.meshes) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.meshes = [];
  }
}
