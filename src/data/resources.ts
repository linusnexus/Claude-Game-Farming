import type { SkillId } from '../core/types';

export type ResourceCategory = 'currency' | 'raw' | 'crop' | 'animal' | 'processed' | 'food' | 'goods';

export interface ResourceDef {
  id: string;
  name: string;
  tier: number;
  category: ResourceCategory;
  /** Grundpreis in Talern beim Verkauf */
  basePrice: number;
  /** XP pro hergestellter Einheit */
  xp: number;
  skill: SkillId;
  color: number;
  /** Schlüssel für das 3D-Icon */
  icon: string;
  food?: { nutrition: number; joy: number };
}

const list: ResourceDef[] = [
  // Währungen
  { id: 'coins', name: 'Taler', tier: 0, category: 'currency', basePrice: 1, xp: 0, skill: 'trade', color: 0xf5c542, icon: 'coins' },
  { id: 'knowledge', name: 'Wissen', tier: 0, category: 'currency', basePrice: 0, xp: 0, skill: 'research', color: 0x7aa6ff, icon: 'book' },
  { id: 'starshards', name: 'Sternsplitter', tier: 0, category: 'currency', basePrice: 0, xp: 0, skill: 'adventure', color: 0xc9a6ff, icon: 'star' },

  // Rohstoffe
  { id: 'wood', name: 'Holz', tier: 1, category: 'raw', basePrice: 2, xp: 1, skill: 'woodcutting', color: 0x9a6a3c, icon: 'log' },
  { id: 'stone', name: 'Stein', tier: 1, category: 'raw', basePrice: 3, xp: 1, skill: 'mining', color: 0x9aa1a8, icon: 'stone' },
  { id: 'clay', name: 'Lehm', tier: 1, category: 'raw', basePrice: 3, xp: 1, skill: 'mining', color: 0xc07a4f, icon: 'clay' },
  { id: 'ore', name: 'Erz', tier: 2, category: 'raw', basePrice: 7, xp: 2, skill: 'mining', color: 0x6b6f85, icon: 'ore' },
  { id: 'berries', name: 'Waldbeeren', tier: 1, category: 'raw', basePrice: 4, xp: 1, skill: 'nature', color: 0x6a3fb5, icon: 'berries', food: { nutrition: 14, joy: 4 } },
  { id: 'fish', name: 'Fisch', tier: 2, category: 'raw', basePrice: 8, xp: 2, skill: 'nature', color: 0x6fb6d8, icon: 'fish', food: { nutrition: 30, joy: 4 } },

  // Feldfrüchte
  { id: 'wheat', name: 'Weizen', tier: 1, category: 'crop', basePrice: 2, xp: 1, skill: 'farming', color: 0xe8c25a, icon: 'wheat' },
  { id: 'carrot', name: 'Karotten', tier: 1, category: 'crop', basePrice: 3, xp: 1, skill: 'farming', color: 0xf08a2c, icon: 'carrot', food: { nutrition: 12, joy: 2 } },
  { id: 'potato', name: 'Kartoffeln', tier: 1, category: 'crop', basePrice: 3, xp: 1, skill: 'farming', color: 0xc9a46a, icon: 'potato', food: { nutrition: 14, joy: 1 } },
  { id: 'strawberry', name: 'Erdbeeren', tier: 2, category: 'crop', basePrice: 6, xp: 2, skill: 'farming', color: 0xe8354a, icon: 'strawberry', food: { nutrition: 10, joy: 6 } },
  { id: 'sunflower', name: 'Sonnenblumen', tier: 2, category: 'crop', basePrice: 5, xp: 2, skill: 'farming', color: 0xffc928, icon: 'sunflower' },
  { id: 'pumpkin', name: 'Kürbisse', tier: 2, category: 'crop', basePrice: 12, xp: 4, skill: 'farming', color: 0xf07f1d, icon: 'pumpkin', food: { nutrition: 22, joy: 4 } },
  { id: 'flax', name: 'Flachs', tier: 2, category: 'crop', basePrice: 5, xp: 2, skill: 'farming', color: 0x8fb0e8, icon: 'flax' },
  { id: 'tealeaf', name: 'Teeblätter', tier: 2, category: 'crop', basePrice: 6, xp: 2, skill: 'farming', color: 0x5fa84a, icon: 'tealeaf' },
  { id: 'kale', name: 'Grünkohl', tier: 2, category: 'crop', basePrice: 5, xp: 2, skill: 'farming', color: 0x3f8a46, icon: 'kale', food: { nutrition: 16, joy: 2 } },
  { id: 'herbs', name: 'Kräuter', tier: 2, category: 'crop', basePrice: 7, xp: 2, skill: 'farming', color: 0x8bc34a, icon: 'herbs' },
  { id: 'moonflower', name: 'Mondblumen', tier: 4, category: 'crop', basePrice: 45, xp: 9, skill: 'farming', color: 0xbfd4ff, icon: 'moonflower' },

  // Tierprodukte
  { id: 'egg', name: 'Eier', tier: 2, category: 'animal', basePrice: 5, xp: 2, skill: 'husbandry', color: 0xf6efe0, icon: 'egg', food: { nutrition: 12, joy: 2 } },
  { id: 'milk', name: 'Milch', tier: 2, category: 'animal', basePrice: 7, xp: 2, skill: 'husbandry', color: 0xfdfdf7, icon: 'milk', food: { nutrition: 10, joy: 3 } },
  { id: 'wool', name: 'Wolle', tier: 2, category: 'animal', basePrice: 8, xp: 2, skill: 'husbandry', color: 0xf3ead8, icon: 'wool' },
  { id: 'honey', name: 'Honig', tier: 3, category: 'animal', basePrice: 14, xp: 3, skill: 'husbandry', color: 0xf2a81d, icon: 'honey', food: { nutrition: 8, joy: 8 } },

  // Verarbeitet
  { id: 'planks', name: 'Bretter', tier: 2, category: 'processed', basePrice: 7, xp: 2, skill: 'crafting', color: 0xd9a066, icon: 'planks' },
  { id: 'bricks', name: 'Ziegel', tier: 2, category: 'processed', basePrice: 9, xp: 2, skill: 'crafting', color: 0xb5533c, icon: 'bricks' },
  { id: 'flour', name: 'Mehl', tier: 2, category: 'processed', basePrice: 6, xp: 2, skill: 'cooking', color: 0xf4ecd6, icon: 'flour' },
  { id: 'iron', name: 'Eisen', tier: 3, category: 'processed', basePrice: 22, xp: 4, skill: 'crafting', color: 0x8d99ae, icon: 'iron' },
  { id: 'cloth', name: 'Stoff', tier: 3, category: 'processed', basePrice: 24, xp: 4, skill: 'crafting', color: 0x7fb8a8, icon: 'cloth' },
  { id: 'oil', name: 'Sonnenblumenöl', tier: 3, category: 'processed', basePrice: 18, xp: 3, skill: 'cooking', color: 0xf2c94c, icon: 'oil' },

  // Speisen und Getränke
  { id: 'bread', name: 'Brot', tier: 3, category: 'food', basePrice: 15, xp: 3, skill: 'cooking', color: 0xd08a3c, icon: 'bread', food: { nutrition: 40, joy: 4 } },
  { id: 'soup', name: 'Gemüsesuppe', tier: 3, category: 'food', basePrice: 18, xp: 3, skill: 'cooking', color: 0xe07a3a, icon: 'soup', food: { nutrition: 50, joy: 6 } },
  { id: 'juice', name: 'Beerensaft', tier: 3, category: 'food', basePrice: 16, xp: 3, skill: 'cooking', color: 0x9b3fb5, icon: 'juice', food: { nutrition: 12, joy: 10 } },
  { id: 'tea', name: 'Tee', tier: 3, category: 'food', basePrice: 20, xp: 3, skill: 'cooking', color: 0x93c47d, icon: 'tea', food: { nutrition: 8, joy: 14 } },
  { id: 'cheese', name: 'Käse', tier: 3, category: 'food', basePrice: 26, xp: 4, skill: 'cooking', color: 0xf7d154, icon: 'cheese', food: { nutrition: 35, joy: 8 } },
  { id: 'honeybread', name: 'Honigbrot', tier: 4, category: 'food', basePrice: 42, xp: 6, skill: 'cooking', color: 0xe9a23b, icon: 'honeybread', food: { nutrition: 45, joy: 14 } },
  { id: 'cake', name: 'Erdbeerkuchen', tier: 4, category: 'food', basePrice: 62, xp: 8, skill: 'cooking', color: 0xf29bb1, icon: 'cake', food: { nutrition: 45, joy: 25 } },
  { id: 'pumpkinpie', name: 'Kürbiskuchen', tier: 4, category: 'food', basePrice: 70, xp: 9, skill: 'cooking', color: 0xe08a2c, icon: 'pie', food: { nutrition: 50, joy: 25 } },

  // Waren
  { id: 'tools', name: 'Werkzeug', tier: 4, category: 'goods', basePrice: 58, xp: 7, skill: 'crafting', color: 0x8a7f72, icon: 'tools' },
  { id: 'furniture', name: 'Möbel', tier: 4, category: 'goods', basePrice: 80, xp: 8, skill: 'crafting', color: 0xa86b3c, icon: 'furniture' },
  { id: 'lantern', name: 'Laternen', tier: 4, category: 'goods', basePrice: 55, xp: 6, skill: 'crafting', color: 0xffc86b, icon: 'lantern' },
];

export const RESOURCE_LIST: readonly ResourceDef[] = list;
export const RESOURCES: Record<string, ResourceDef> = Object.fromEntries(list.map((r) => [r.id, r]));

/** Ressourcen, die keiner Lagergrenze unterliegen. */
export const UNCAPPED = new Set(['coins', 'knowledge', 'starshards']);

export function isFood(id: string): boolean {
  return !!RESOURCES[id]?.food;
}
