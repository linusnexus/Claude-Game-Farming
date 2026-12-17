export type WishKind = 'food' | 'decoration' | 'tree' | 'job' | 'home' | 'building' | 'resource';

export interface WishTemplate {
  id: string;
  kind: WishKind;
  /** Text mit {item} und {n} */
  text: string;
  /** Ziel-ID: Gebäude-/Deko-Typ oder Ressource; bei 'food'/'resource' aus der Liste gewählt */
  target?: string;
  options?: string[];
  amount?: number;
  radius?: number;
  minLevel: number;
  weight: number;
}

export const WISH_TEMPLATES: WishTemplate[] = [
  { id: 'eat', kind: 'food', text: 'Ich hätte so gern {item}!', options: ['bread', 'soup', 'juice', 'cheese', 'cake', 'tea', 'honeybread', 'pumpkinpie', 'fish', 'strawberry'], amount: 1, minLevel: 1, weight: 4 },
  { id: 'bench', kind: 'decoration', text: 'Eine Bank in der Nähe meines Hauses wäre wunderschön.', target: 'bench', radius: 5, minLevel: 3, weight: 2 },
  { id: 'flowers', kind: 'decoration', text: 'Ich wünsche mir Blumen vor meinem Haus.', target: 'flowerbed', radius: 5, minLevel: 2, weight: 3 },
  { id: 'lantern', kind: 'decoration', text: 'Abends ist es so dunkel – eine Laterne in der Nähe wäre schön.', target: 'lantern_post', radius: 5, minLevel: 5, weight: 2 },
  { id: 'tree', kind: 'tree', text: 'Ein Baum neben meinem Haus würde mir Schatten spenden.', radius: 4, minLevel: 1, weight: 2 },
  { id: 'birdhouse', kind: 'decoration', text: 'Ich würde so gern morgens Vögel singen hören.', target: 'birdhouse', radius: 6, minLevel: 6, weight: 1 },
  { id: 'pond', kind: 'decoration', text: 'Am Wasser sitzen und den Fischen zusehen … das wäre schön.', target: 'pond', radius: 8, minLevel: 9, weight: 1 },
  { id: 'job', kind: 'job', text: 'Ich würde gern mit anpacken. Hast du eine Aufgabe für mich?', minLevel: 1, weight: 3 },
  { id: 'home', kind: 'home', text: 'Ich hätte so gern ein eigenes Zuhause.', minLevel: 1, weight: 5 },
  { id: 'teahouse', kind: 'building', text: 'Ein Teehaus … das wäre ein Traum!', target: 'tea_house', minLevel: 11, weight: 1 },
  { id: 'craft', kind: 'resource', text: 'Könntest du mir {n} {item} besorgen? Ich möchte etwas basteln.', options: ['planks', 'cloth', 'wool', 'flax', 'honey', 'sunflower'], amount: 3, minLevel: 4, weight: 2 },
];

/** Belohnung für einen erfüllten Wunsch */
export const WISH_REWARD = { friendship: 40, mood: 15, coinsPerLevel: 8, xpPerLevel: 6 };
