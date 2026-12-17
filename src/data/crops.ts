import type { Cost, Season, Unlock } from '../core/types';

export interface CropDef {
  id: string;
  name: string;
  resource: string;
  /** Jahreszeiten mit vollem Wachstum; sonst 25 % */
  seasons: Season[];
  /** Wachstumszeit in Sekunden bei Tempo 1 */
  growTime: number;
  yield: number;
  seedCost: Cost;
  unlock?: Unlock;
  color: number;
  /** Modell-Stil für die 3D-Darstellung */
  look: 'grain' | 'leafy' | 'root' | 'bush' | 'flower' | 'vine' | 'tall';
}

const list: CropDef[] = [
  { id: 'wheat', name: 'Weizen', resource: 'wheat', seasons: [0, 1, 2], growTime: 120, yield: 4, seedCost: { coins: 2 }, unlock: { villageLevel: 1 }, color: 0xe8c25a, look: 'grain' },
  { id: 'carrot', name: 'Karotten', resource: 'carrot', seasons: [0, 2], growTime: 240, yield: 4, seedCost: { coins: 4 }, unlock: { villageLevel: 3 }, color: 0xf08a2c, look: 'root' },
  { id: 'potato', name: 'Kartoffeln', resource: 'potato', seasons: [0, 1, 2], growTime: 300, yield: 4, seedCost: { coins: 4 }, unlock: { villageLevel: 4 }, color: 0xc9a46a, look: 'leafy' },
  { id: 'kale', name: 'Grünkohl', resource: 'kale', seasons: [2, 3], growTime: 480, yield: 4, seedCost: { coins: 6 }, unlock: { villageLevel: 5 }, color: 0x3f8a46, look: 'leafy' },
  { id: 'strawberry', name: 'Erdbeeren', resource: 'strawberry', seasons: [0, 1], growTime: 420, yield: 5, seedCost: { coins: 8 }, unlock: { villageLevel: 6 }, color: 0xe8354a, look: 'bush' },
  { id: 'sunflower', name: 'Sonnenblumen', resource: 'sunflower', seasons: [1, 2], growTime: 480, yield: 4, seedCost: { coins: 6 }, unlock: { villageLevel: 7 }, color: 0xffc928, look: 'tall' },
  { id: 'herbs', name: 'Kräuter', resource: 'herbs', seasons: [0, 1, 2], growTime: 360, yield: 3, seedCost: { coins: 6 }, unlock: { villageLevel: 8 }, color: 0x8bc34a, look: 'bush' },
  { id: 'flax', name: 'Flachs', resource: 'flax', seasons: [0, 1], growTime: 600, yield: 5, seedCost: { coins: 8 }, unlock: { villageLevel: 9 }, color: 0x8fb0e8, look: 'flower' },
  { id: 'pumpkin', name: 'Kürbisse', resource: 'pumpkin', seasons: [1, 2], growTime: 900, yield: 3, seedCost: { coins: 12 }, unlock: { villageLevel: 9 }, color: 0xf07f1d, look: 'vine' },
  { id: 'tealeaf', name: 'Teestrauch', resource: 'tealeaf', seasons: [0, 1, 2], growTime: 720, yield: 4, seedCost: { coins: 10 }, unlock: { villageLevel: 11 }, color: 0x5fa84a, look: 'bush' },
  { id: 'moonflower', name: 'Mondblumen', resource: 'moonflower', seasons: [0, 1, 2, 3], growTime: 1800, yield: 2, seedCost: { coins: 40 }, unlock: { villageLevel: 20 }, color: 0xbfd4ff, look: 'flower' },
];

export const CROP_LIST: readonly CropDef[] = list;
export const CROPS: Record<string, CropDef> = Object.fromEntries(list.map((c) => [c.id, c]));
