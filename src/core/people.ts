// Bewohner erzeugen (Story-Figuren und zufällige Neuankömmlinge).
import { CHARACTERS, FIRST_NAMES, PALETTES, RESOURCE_LIST, TRAITS } from '../data';
import type { Appearance, GameState, Villager } from './types';
import { pick } from './rng';

export const FOODS: readonly string[] = RESOURCE_LIST.filter((r) => r.food).map((r) => r.id);

export function randomAppearance(rand: () => number): Appearance {
  return {
    skin: pick(rand, PALETTES.skin),
    hair: pick(rand, PALETTES.hair),
    hairStyle: Math.floor(rand() * 8),
    eyes: pick(rand, PALETTES.eyes),
    outfit: Math.floor(rand() * 6),
    top: pick(rand, PALETTES.tops),
    bottom: pick(rand, PALETTES.bottoms),
    accessory: rand() < 0.45 ? 0 : 1 + Math.floor(rand() * 7),
    height: 0.86 + rand() * 0.22,
  };
}

export interface NewVillagerOptions {
  /** Story-Figur (z. B. 'tomas') */
  character?: string;
  now: number;
}

export function createVillager(state: GameState, rand: () => number, opts: NewVillagerOptions): Villager {
  const ch = opts.character ? CHARACTERS[opts.character] : undefined;
  let name = ch?.name;
  if (!name) {
    const used = new Set(state.villagers.map((v) => v.name));
    const free = FIRST_NAMES.filter((n) => !used.has(n));
    name = free.length ? pick(rand, free) : `${pick(rand, FIRST_NAMES)} ${state.villagers.length + 1}`;
  }
  let traits = ch?.traits ? [...ch.traits] : undefined;
  if (!traits) {
    const a = pick(rand, TRAITS).id;
    const rest = TRAITS.filter((t) => t.id !== a);
    traits = [a, pick(rand, rest).id];
  }
  const v: Villager = {
    id: state.nextId++,
    name,
    appearance: ch ? { ...ch.appearance } : randomAppearance(rand),
    traits,
    home: null,
    job: null,
    needs: { food: 80, energy: 85, fun: 70, social: 70 },
    mood: 70,
    xp: 0,
    friendship: ch ? 25 : 10,
    favoriteFood: ch?.favoriteFood ?? pick(rand, FOODS),
    wish: null,
    wishTimer: 300 + Math.floor(rand() * 600),
    arrivedAt: opts.now,
    lastFoods: [],
  };
  if (ch) v.character = ch.id;
  return v;
}
