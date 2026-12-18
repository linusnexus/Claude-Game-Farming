// Farben der Weltkarte, direkt aus dem Weltgenerator: Meer und Lagune, Strand, Landschaften, Fels und Schnee, mit
// Schummerung aus dem Gelände. Gebacken wird in Kacheln fester Größe je Maßstab, zeilenweise im Zeitbudget, damit
// das Spiel beim Öffnen der Karte nicht ruckelt.
import { WORLD_CLOUD_LEVEL, biomeAt, worldHeightAt, type BiomeId } from './WorldGen';

/** Kantenlänge einer Kartenkachel in Pixeln */
export const MAP_TILE = 64;

type RGB = [number, number, number];

const LAND: Record<BiomeId, RGB> = {
  heart: [112, 182, 82],
  meadow: [150, 204, 92],
  forest: [58, 132, 72],
  cherry: [238, 168, 200],
  rivers: [98, 176, 98],
  lakes: [88, 170, 112],
  coast: [196, 206, 132],
  cloud: [200, 196, 236],
  ruins: [178, 162, 112],
  moor: [150, 112, 132],
  caves: [142, 130, 112],
  snow: [232, 238, 250],
  glacier: [200, 226, 246],
  jungle: [38, 128, 62],
};

const SAND: RGB = [240, 218, 164];
const LAGOON: RGB = [52, 212, 204];
const SEA: RGB = [26, 84, 158];
const DEEP: RGB = [16, 52, 120];
const CLOUD_SEA: RGB = [240, 240, 252];
const ROCK: RGB = [150, 144, 170];
const SNOW: RGB = [246, 248, 255];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function mix(out: RGB, c: RGB, t: number): void {
  out[0] += (c[0] - out[0]) * t;
  out[1] += (c[1] - out[1]) * t;
  out[2] += (c[2] - out[2]) * t;
}

/** Kartenfarbe an (x, z) in Weltkoordinaten; `step` = Meter je Pixel (für die Schummerung) */
export function mapColorAt(x: number, z: number, step: number, out: RGB): void {
  const h = worldHeightAt(x, z);
  if (h < WORLD_CLOUD_LEVEL) {
    out[0] = CLOUD_SEA[0];
    out[1] = CLOUD_SEA[1];
    out[2] = CLOUD_SEA[2];
  } else if (h < 0) {
    out[0] = LAGOON[0];
    out[1] = LAGOON[1];
    out[2] = LAGOON[2];
    mix(out, SEA, smooth(0.5, 4, -h));
    mix(out, DEEP, smooth(8, 14, -h));
  } else {
    const b = biomeAt(x, z);
    const c = LAND[b];
    out[0] = c[0];
    out[1] = c[1];
    out[2] = c[2];
    if (b !== 'heart') mix(out, SAND, 1 - smooth(0.5, 1.1, h));
    if (b !== 'snow' && b !== 'glacier') mix(out, ROCK, smooth(130, 220, h) * 0.8);
    mix(out, SNOW, smooth(260, 340, h));
    // Schummerung: Licht von Nordwesten
    const s = Math.max(2, step);
    const nw = worldHeightAt(x - s, z - s);
    const shade = Math.max(0.62, Math.min(1.28, 1 + ((h - nw) / s) * 0.8));
    out[0] *= shade;
    out[1] *= shade;
    out[2] *= shade;
  }
  out[0] = Math.max(0, Math.min(255, Math.round(out[0])));
  out[1] = Math.max(0, Math.min(255, Math.round(out[1])));
  out[2] = Math.max(0, Math.min(255, Math.round(out[2])));
}

export function tileKey(scale: number, tx: number, tz: number): string {
  return `${scale}:${tx}:${tz}`;
}

export interface MapTile {
  readonly key: string;
  /** Meter je Pixel */
  readonly scale: number;
  readonly tx: number;
  readonly tz: number;
  /** RGBA, MAP_TILE × MAP_TILE */
  readonly pixels: Uint8ClampedArray;
  /** nächste zu backende Zeile */
  row: number;
  done: boolean;
  /** wann zuletzt angefragt (für Reihenfolge und Verdrängung) */
  used: number;
}

/** Ablage der Kartenkacheln: backt die zuletzt angefragten zuerst, verdrängt die am längsten nicht gebrauchten */
export class MapTileBaker {
  private readonly tiles = new Map<string, MapTile>();
  private tick = 0;
  private readonly rgb: RGB = [0, 0, 0];
  /** nach jeder gebackenen Zeile (für Tests) */
  onRow: (() => void) | null = null;

  constructor(
    private readonly now: () => number,
    private readonly capacity = 600,
  ) {}

  get size(): number {
    return this.tiles.size;
  }

  peek(key: string): MapTile | undefined {
    return this.tiles.get(key);
  }

  request(scale: number, tx: number, tz: number): MapTile {
    const key = tileKey(scale, tx, tz);
    let t = this.tiles.get(key);
    if (!t) {
      t = { key, scale, tx, tz, pixels: new Uint8ClampedArray(MAP_TILE * MAP_TILE * 4), row: 0, done: false, used: ++this.tick };
      this.tiles.set(key, t);
      if (this.tiles.size > this.capacity) this.evict();
    } else t.used = ++this.tick;
    return t;
  }

  /** backt Zeilen, bis `budgetMs` verbraucht ist; true, wenn noch Arbeit wartet */
  bake(budgetMs: number): boolean {
    const t0 = this.now();
    for (;;) {
      const t = this.next();
      if (!t) return false;
      this.bakeRow(t);
      this.onRow?.();
      if (this.now() - t0 >= budgetMs) return this.next() !== null;
    }
  }

  private next(): MapTile | null {
    let best: MapTile | null = null;
    for (const t of this.tiles.values()) if (!t.done && (!best || t.used > best.used)) best = t;
    return best;
  }

  private bakeRow(t: MapTile): void {
    const span = MAP_TILE * t.scale;
    const z = t.tz * span + (t.row + 0.5) * t.scale;
    const x0 = t.tx * span;
    const c = this.rgb;
    let o = t.row * MAP_TILE * 4;
    for (let i = 0; i < MAP_TILE; i++) {
      mapColorAt(x0 + (i + 0.5) * t.scale, z, t.scale, c);
      t.pixels[o] = c[0];
      t.pixels[o + 1] = c[1];
      t.pixels[o + 2] = c[2];
      t.pixels[o + 3] = 255;
      o += 4;
    }
    t.row++;
    if (t.row >= MAP_TILE) t.done = true;
  }

  private evict(): void {
    let old: MapTile | null = null;
    for (const t of this.tiles.values()) if (!old || t.used < old.used) old = t;
    if (old) this.tiles.delete(old.key);
  }
}
