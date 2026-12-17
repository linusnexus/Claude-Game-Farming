import type { Cost, Unlock } from '../core/types';

export interface RecipeDef {
  id: string;
  building: string;
  name: string;
  inputs: Cost;
  outputs: Cost;
  /** Dauer eines Durchgangs in Sekunden bei Tempo 1 */
  time: number;
  unlock?: Unlock;
}

const list: RecipeDef[] = [
  { id: 'townhall_coins', building: 'townhall', name: 'Dorfkasse', inputs: {}, outputs: { coins: 2 }, time: 20 },
  { id: 'wood', building: 'lumberjack', name: 'Holz schlagen', inputs: {}, outputs: { wood: 2 }, time: 20 },
  { id: 'stone', building: 'quarry', name: 'Stein brechen', inputs: {}, outputs: { stone: 2 }, time: 25 },
  { id: 'clay', building: 'quarry', name: 'Lehm stechen', inputs: {}, outputs: { clay: 2 }, time: 30, unlock: { villageLevel: 8 } },
  { id: 'flour', building: 'windmill', name: 'Mehl mahlen', inputs: { wheat: 3 }, outputs: { flour: 2 }, time: 30 },
  { id: 'oil', building: 'windmill', name: 'Öl pressen', inputs: { sunflower: 4 }, outputs: { oil: 1 }, time: 60, unlock: { villageLevel: 9 } },
  { id: 'bread', building: 'bakery', name: 'Brot backen', inputs: { flour: 2 }, outputs: { bread: 1 }, time: 45 },
  { id: 'cake', building: 'bakery', name: 'Erdbeerkuchen backen', inputs: { flour: 2, egg: 2, milk: 1, strawberry: 3 }, outputs: { cake: 1 }, time: 120, unlock: { villageLevel: 8 } },
  { id: 'pumpkinpie', building: 'bakery', name: 'Kürbiskuchen backen', inputs: { flour: 2, egg: 1, pumpkin: 1 }, outputs: { pumpkinpie: 1 }, time: 120, unlock: { villageLevel: 9 } },
  { id: 'honeybread', building: 'bakery', name: 'Honigbrot backen', inputs: { flour: 2, honey: 1 }, outputs: { honeybread: 1 }, time: 90, unlock: { villageLevel: 11 } },
  { id: 'planks', building: 'sawmill', name: 'Bretter sägen', inputs: { wood: 3 }, outputs: { planks: 2 }, time: 30 },
  { id: 'egg', building: 'chicken_coop', name: 'Eier sammeln', inputs: { wheat: 2 }, outputs: { egg: 2 }, time: 60 },
  { id: 'berries', building: 'forester', name: 'Beeren sammeln', inputs: {}, outputs: { berries: 2 }, time: 40 },
  { id: 'soup', building: 'kitchen', name: 'Gemüsesuppe kochen', inputs: { carrot: 2, potato: 2 }, outputs: { soup: 1 }, time: 60 },
  { id: 'juice', building: 'kitchen', name: 'Beerensaft pressen', inputs: { berries: 4 }, outputs: { juice: 1 }, time: 45 },
  { id: 'cheese', building: 'kitchen', name: 'Käse reifen lassen', inputs: { milk: 4 }, outputs: { cheese: 1 }, time: 120, unlock: { villageLevel: 8 } },
  { id: 'milk', building: 'cow_barn', name: 'Melken', inputs: { wheat: 3 }, outputs: { milk: 2 }, time: 80 },
  { id: 'fish', building: 'fisher', name: 'Angeln', inputs: {}, outputs: { fish: 1 }, time: 45 },
  { id: 'knowledge', building: 'library', name: 'Studieren', inputs: {}, outputs: { knowledge: 2 }, time: 30 },
  { id: 'study_tea', building: 'library', name: 'Studieren bei Tee', inputs: { tea: 1 }, outputs: { knowledge: 12 }, time: 60, unlock: { villageLevel: 11 } },
  { id: 'wool', building: 'sheep_pen', name: 'Schafe scheren', inputs: { wheat: 3 }, outputs: { wool: 1 }, time: 90 },
  { id: 'honey', building: 'beehive', name: 'Honig ernten', inputs: {}, outputs: { honey: 1 }, time: 120 },
  { id: 'cloth_wool', building: 'weaver', name: 'Wollstoff weben', inputs: { wool: 2 }, outputs: { cloth: 1 }, time: 90 },
  { id: 'cloth_flax', building: 'weaver', name: 'Leinen weben', inputs: { flax: 4 }, outputs: { cloth: 1 }, time: 90 },
  { id: 'tea', building: 'tea_house', name: 'Tee aufbrühen', inputs: { tealeaf: 3 }, outputs: { tea: 1 }, time: 60 },
  { id: 'bricks', building: 'brickworks', name: 'Ziegel brennen', inputs: { clay: 3, wood: 1 }, outputs: { bricks: 2 }, time: 40 },
  { id: 'ore', building: 'mine', name: 'Erz abbauen', inputs: {}, outputs: { ore: 1 }, time: 40 },
  { id: 'stone_mine', building: 'mine', name: 'Gestein fördern', inputs: {}, outputs: { stone: 3 }, time: 30 },
  { id: 'iron', building: 'smithy', name: 'Eisen schmelzen', inputs: { ore: 2, wood: 2 }, outputs: { iron: 1 }, time: 60 },
  { id: 'tools', building: 'smithy', name: 'Werkzeug schmieden', inputs: { iron: 1, planks: 2 }, outputs: { tools: 1 }, time: 120 },
  { id: 'furniture', building: 'carpenter', name: 'Möbel bauen', inputs: { planks: 4, cloth: 1 }, outputs: { furniture: 1 }, time: 150 },
  { id: 'lantern', building: 'carpenter', name: 'Laternen bauen', inputs: { iron: 1, planks: 1, oil: 1 }, outputs: { lantern: 1 }, time: 120 },
];

export const RECIPE_LIST: readonly RecipeDef[] = list;
export const RECIPES: Record<string, RecipeDef> = Object.fromEntries(list.map((r) => [r.id, r]));
