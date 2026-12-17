import type { Cost, Unlock } from '../core/types';

export interface RegionDef {
  id: string;
  name: string;
  description: string;
  /** Kachel-Rechteck [i0, j0, i1, j1] inklusive */
  rect: [number, number, number, number];
  /** Bedingungen; `start` = von Anfang an frei. Kapitel-Regionen werden durch die Story freigeschaltet. */
  unlock: Unlock & { cost?: Cost; start?: boolean; storyOnly?: boolean };
  /** Kennzahl für das Gelände (Index im Regionen-Raster) */
  index: number;
}

const list: RegionDef[] = [
  {
    id: 'talgrund',
    name: 'Talgrund',
    description: 'Die sonnige Wiese, auf der Opa Tomas’ Hof steht.',
    rect: [8, 12, 35, 44],
    unlock: { start: true },
    index: 1,
  },
  {
    id: 'nordwald',
    name: 'Nordwald',
    description: 'Ein dichter, alter Wald am Fuß der nördlichen Gipfel.',
    rect: [8, 2, 36, 11],
    unlock: { villageLevel: 5, cost: { coins: 200 } },
    index: 2,
  },
  {
    id: 'ostwiese',
    name: 'Ostwiese',
    description: 'Weite Blumenwiesen jenseits des Flusses – erreichbar über die alte Brücke.',
    rect: [37, 12, 58, 44],
    unlock: { chapter: 'k4', storyOnly: true },
    index: 3,
  },
  {
    id: 'seeufer',
    name: 'Seeufer',
    description: 'Das stille Ufer des Bergsees mit Schilf und Seerosen.',
    rect: [8, 45, 37, 61],
    unlock: { villageLevel: 8, cost: { coins: 500, planks: 50 } },
    index: 4,
  },
  {
    id: 'bergfuss',
    name: 'Bergfuß',
    description: 'Felsiges Land im Westen. Hier schlummern Erz und Gestein.',
    rect: [0, 2, 7, 61],
    unlock: { villageLevel: 11, cost: { coins: 800, planks: 80 } },
    index: 5,
  },
  {
    id: 'wasserfallhain',
    name: 'Wasserfallhain',
    description: 'Ein moosiger Hain am großen Wasserfall. Man erzählt sich von einem alten Schrein.',
    rect: [37, 0, 62, 11],
    unlock: { villageLevel: 12, cost: { coins: 1200, stone: 150 } },
    index: 6,
  },
  {
    id: 'passstrasse',
    name: 'Passstraße',
    description: 'Die alte Straße zum Bergpass – verschüttet seit dem großen Winter.',
    rect: [59, 12, 63, 46],
    unlock: { chapter: 'k8', storyOnly: true },
    index: 7,
  },
];

export const REGION_LIST: readonly RegionDef[] = list;
export const REGIONS: Record<string, RegionDef> = Object.fromEntries(list.map((r) => [r.id, r]));
export const START_REGION = 'talgrund';

/** Region einer Kachel oder null (wildes Land). */
export function regionAt(i: number, j: number): RegionDef | null {
  for (const r of list) {
    const [i0, j0, i1, j1] = r.rect;
    if (i >= i0 && i <= i1 && j >= j0 && j <= j1) return r;
  }
  return null;
}
