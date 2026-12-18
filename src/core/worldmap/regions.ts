// 144 Regionen der gemeinsamen Welt: je Landschaft (Sektor) 12 Gebiete in 4 Bändern vom Herzland bis zum Weltrand.
// Lage, Namen und Freischalt-Reihenfolge folgen dem Welt-Seed; innen öffnen sich die Bänder zuerst.
import { hash2 } from '../rng';
import { BIOMES, CORE_HALF, HEART_RADIUS, WORLD_SEED, coreMetric, heartEdge, rimRadius, sectorPos, sectorWarp, type OuterBiome } from './WorldGen';

/** Werkzeuge und Hilfen, die manche Regionen brauchen (Spec 15.7) */
export type ToolId = 'bridge' | 'pass' | 'ferry' | 'glider' | 'hook' | 'lantern';

export interface WorldRegion {
  id: string;
  name: string;
  biome: OuterBiome;
  /** Mittelpunkt (Weltkoordinaten) */
  center: { x: number; z: number };
  /** 0 = am Herzland … 3 = am Weltrand */
  band: number;
  slot: number;
  /** Platz in der Freischalt-Reihenfolge (0 = zuerst) */
  order: number;
  unlock: { level: number; rank: number; tool?: ToolId };
}

const BANDS = 4;
const SLOTS = 3;
const SECTOR = (Math.PI * 2) / BIOMES.length;

/** Freundliche Landschaften zuerst */
const EASE: readonly OuterBiome[] = ['meadow', 'forest', 'cherry', 'rivers', 'lakes', 'ruins', 'coast', 'moor', 'caves', 'snow', 'cloud', 'glacier'];

const TOOL: Partial<Record<OuterBiome, { tool: ToolId; fromBand: number }>> = {
  rivers: { tool: 'bridge', fromBand: 1 },
  coast: { tool: 'ferry', fromBand: 1 },
  snow: { tool: 'pass', fromBand: 0 },
  glacier: { tool: 'hook', fromBand: 0 },
  cloud: { tool: 'glider', fromBand: 0 },
  caves: { tool: 'lantern', fromBand: 0 },
};

const NAMES: Record<OuterBiome, { prefix: string[]; suffix: string[] }> = {
  meadow: {
    prefix: ['Mohn', 'Klee', 'Lerchen', 'Sonnen', 'Glocken', 'Honig', 'Falter', 'Margeriten', 'Kamillen', 'Lavendel', 'Tau', 'Hummel'],
    suffix: ['wiese', 'anger', 'flur', 'matten'],
  },
  forest: {
    prefix: ['Eichen', 'Buchen', 'Farn', 'Moos', 'Hirsch', 'Dachs', 'Eulen', 'Specht', 'Ahorn', 'Pilz', 'Dämmer', 'Wichtel'],
    suffix: ['wald', 'hain', 'grund', 'forst'],
  },
  cherry: {
    prefix: ['Blüten', 'Kirsch', 'Rosen', 'Morgen', 'Pfirsich', 'Laternen', 'Tempel', 'Sakura', 'Mond', 'Seiden', 'Fächer', 'Kranich'],
    suffix: ['hügel', 'hang', 'höhe', 'kuppe'],
  },
  rivers: {
    prefix: ['Erlen', 'Weiden', 'Kiesel', 'Forellen', 'Mühl', 'Biber', 'Fähr', 'Silber', 'Otter', 'Schilf', 'Brücken', 'Lachs'],
    suffix: ['tal', 'furt', 'aue', 'bach'],
  },
  lakes: {
    prefix: ['Spiegel', 'Seerosen', 'Libellen', 'Nebel', 'Kranich', 'Insel', 'Schwanen', 'Perlen', 'Blau', 'Tannen', 'Mond', 'Ufer'],
    suffix: ['see', 'weiher', 'teich', 'seen'],
  },
  coast: {
    prefix: ['Muschel', 'Möwen', 'Bernstein', 'Leuchtturm', 'Dünen', 'Salz', 'Korallen', 'Gezeiten', 'Strandhafer', 'Perlmutt', 'Robben', 'Brandungs'],
    suffix: ['bucht', 'strand', 'küste', 'klippe'],
  },
  cloud: {
    prefix: ['Himmels', 'Wolken', 'Wind', 'Sternen', 'Feder', 'Regenbogen', 'Luft', 'Nebel', 'Gipfel', 'Morgenrot', 'Silber', 'Sonnen'],
    suffix: ['insel', 'riff', 'fels', 'kranz'],
  },
  ruins: {
    prefix: ['Säulen', 'Wächter', 'Königs', 'Runen', 'Turm', 'Efeu', 'Mosaik', 'Tor', 'Bogen', 'Glocken', 'Sternwarten', 'Orakel'],
    suffix: ['ruinen', 'feld', 'hof', 'stätte'],
  },
  moor: {
    prefix: ['Torf', 'Wollgras', 'Irrlicht', 'Birken', 'Heide', 'Unken', 'Moos', 'Sonnentau', 'Krähen', 'Nebel', 'Binsen', 'Grau'],
    suffix: ['moor', 'fenn', 'bruch', 'ried'],
  },
  caves: {
    prefix: ['Kristall', 'Tropfstein', 'Echo', 'Fledermaus', 'Glimmer', 'Quarz', 'Schatten', 'Erz', 'Grotten', 'Höhlen', 'Lampen', 'Zwergen'],
    suffix: ['grotte', 'klamm', 'schlund', 'gewölbe'],
  },
  snow: {
    prefix: ['Adler', 'Gämsen', 'Firn', 'Eis', 'Lawinen', 'Steinbock', 'Hirten', 'Schnee', 'Murmeltier', 'Edelweiß', 'Wolken', 'Sturm'],
    suffix: ['spitze', 'grat', 'pass', 'horn'],
  },
  glacier: {
    prefix: ['Kristall', 'Blau', 'Frost', 'Polar', 'Nordlicht', 'Silberfuchs', 'Eisbären', 'Schweige', 'Weiß', 'Raureif', 'Mitternachts', 'Sternen'],
    suffix: ['gletscher', 'eisfeld', 'zunge', 'firn'],
  },
};

/** Mischt die Liste fest je Seed (Fisher-Yates mit hash2) */
function shuffled<T>(list: readonly T[], salt: number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(hash2(i, salt, WORLD_SEED) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function placeCenter(sector: number, band: number, slot: number): { x: number; z: number } {
  const ja = (hash2(sector * 16 + band * 4 + slot, 1, WORLD_SEED) - 0.5) * 0.3;
  const jr = (hash2(sector * 16 + band * 4 + slot, 2, WORLD_SEED) - 0.5) * 0.24;
  // Ziel-Winkel nach der Verbiegung der Sektorgrenzen; der echte Winkel gleicht die Verbiegung am Ort aus (Bisektion)
  const target = (sector + (slot + 0.5 + ja) / SLOTS) * SECTOR;
  const at = (a: number) => {
    const inner = HEART_RADIUS + 200;
    const outer = rimRadius(a, 260);
    const r = inner + (outer - inner) * ((band + 0.5 + jr) / BANDS);
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
  };
  let lo = target - 0.35;
  let hi = target + 0.35;
  for (let it = 0; it < 40; it++) {
    const mid = (lo + hi) / 2;
    const p = at(mid);
    if (mid + sectorWarp(p.x, p.z) < target) lo = mid;
    else hi = mid;
  }
  return at((lo + hi) / 2);
}

function build(): WorldRegion[] {
  const list: WorldRegion[] = [];
  BIOMES.forEach((biome, sector) => {
    const names = NAMES[biome];
    const prefixes = shuffled(names.prefix, sector + 100);
    let k = 0;
    for (let band = 0; band < BANDS; band++)
      for (let slot = 0; slot < SLOTS; slot++) {
        const order = band * BIOMES.length * SLOTS + slot * BIOMES.length + EASE.indexOf(biome);
        const tool = TOOL[biome];
        list.push({
          id: `${biome}-${band + 1}-${slot + 1}`,
          name: prefixes[k] + names.suffix[k % names.suffix.length],
          biome,
          center: placeCenter(sector, band, slot),
          band,
          slot,
          order,
          unlock: { level: 2 + Math.floor(order * 1.5), rank: order, ...(tool && band >= tool.fromBand ? { tool: tool.tool } : {}) },
        });
        k++;
      }
  });
  return list.sort((a, b) => a.order - b.order);
}

/** Alle Regionen in Freischalt-Reihenfolge */
export const REGIONS: readonly WorldRegion[] = build();

const BY_SECTOR: WorldRegion[][] = BIOMES.map((b) => REGIONS.filter((r) => r.biome === b));

/** Region an (x, z) in Weltkoordinaten; null im Herzland und hinter dem Weltrand */
export function regionAt(x: number, z: number): WorldRegion | null {
  if (Math.hypot(x, z) < heartEdge(x, z)) return null;
  // Regionen gibt es nur im Kernland; dahinter liegt freie Wildnis
  if (coreMetric(x, z) > CORE_HALF - 60) return null;
  const list = BY_SECTOR[Math.floor(sectorPos(x, z))];
  let best = list[0];
  let bd = Infinity;
  for (const r of list) {
    const d = (r.center.x - x) ** 2 + (r.center.z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = r;
    }
  }
  return best;
}
