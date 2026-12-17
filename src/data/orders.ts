/** Waren, die auf der Auftragstafel verlangt werden können. */
export interface OrderPoolEntry {
  resource: string;
  minLevel: number;
  /** Grundmenge auf Dorflevel 1 */
  amount: number;
  weight: number;
}

export const ORDER_POOL: OrderPoolEntry[] = [
  { resource: 'wood', minLevel: 1, amount: 10, weight: 3 },
  { resource: 'wheat', minLevel: 1, amount: 10, weight: 3 },
  { resource: 'stone', minLevel: 2, amount: 8, weight: 2 },
  { resource: 'flour', minLevel: 3, amount: 6, weight: 2 },
  { resource: 'carrot', minLevel: 3, amount: 8, weight: 2 },
  { resource: 'bread', minLevel: 4, amount: 4, weight: 3 },
  { resource: 'planks', minLevel: 4, amount: 6, weight: 2 },
  { resource: 'potato', minLevel: 4, amount: 8, weight: 2 },
  { resource: 'egg', minLevel: 5, amount: 6, weight: 2 },
  { resource: 'berries', minLevel: 5, amount: 8, weight: 2 },
  { resource: 'kale', minLevel: 5, amount: 6, weight: 1 },
  { resource: 'soup', minLevel: 6, amount: 3, weight: 2 },
  { resource: 'juice', minLevel: 6, amount: 3, weight: 2 },
  { resource: 'strawberry', minLevel: 6, amount: 8, weight: 2 },
  { resource: 'milk', minLevel: 7, amount: 5, weight: 2 },
  { resource: 'fish', minLevel: 7, amount: 4, weight: 2 },
  { resource: 'sunflower', minLevel: 7, amount: 6, weight: 1 },
  { resource: 'cheese', minLevel: 8, amount: 2, weight: 2 },
  { resource: 'cake', minLevel: 8, amount: 1, weight: 2 },
  { resource: 'herbs', minLevel: 8, amount: 5, weight: 1 },
  { resource: 'clay', minLevel: 8, amount: 8, weight: 1 },
  { resource: 'wool', minLevel: 9, amount: 3, weight: 2 },
  { resource: 'pumpkinpie', minLevel: 9, amount: 1, weight: 1 },
  { resource: 'oil', minLevel: 9, amount: 2, weight: 1 },
  { resource: 'honey', minLevel: 10, amount: 3, weight: 2 },
  { resource: 'cloth', minLevel: 10, amount: 2, weight: 2 },
  { resource: 'tea', minLevel: 11, amount: 3, weight: 2 },
  { resource: 'honeybread', minLevel: 11, amount: 2, weight: 1 },
  { resource: 'bricks', minLevel: 12, amount: 6, weight: 2 },
  { resource: 'ore', minLevel: 12, amount: 4, weight: 1 },
  { resource: 'iron', minLevel: 14, amount: 2, weight: 2 },
  { resource: 'tools', minLevel: 14, amount: 1, weight: 2 },
  { resource: 'furniture', minLevel: 16, amount: 1, weight: 2 },
  { resource: 'lantern', minLevel: 16, amount: 1, weight: 1 },
];

/** Wer gibt Aufträge? (rein erzählerisch) */
export const ORDER_CLIENTS = [
  'Die Nachbarn aus dem Nebental',
  'Die Bergsteiger am Pass',
  'Die Schule im Unterland',
  'Ein reisender Maler',
  'Das Kloster am Gletscher',
  'Die Fischer vom Silbersee',
  'Ein Hochzeitspaar',
  'Die Hirten der Hochalm',
  'Der Bürgermeister von Lindenau',
  'Eine Gruppe Wanderer',
];
