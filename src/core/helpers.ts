// Gemeinsame Zustands-Operationen: Ressourcen, Lager, XP, Belohnungen, Chronik.
import { BUILDINGS, RESOURCES, UNCAPPED } from '../data';
import { skillLevelReward, villageLevelReward } from '../data/skills';
import type { Game } from './game';
import type { Building, Cost, GameState, Reward, SkillId, Villager } from './types';
import { storageCapacity } from './formulas';
import { getModifiers } from './modifiers';
import { skillLevel, villageLevel } from './progression';
import { isComplete } from './buildingState';
import { footprint } from './placement';
import { clockAt } from './clock';

/** Anteil der Fähigkeits-XP, der auch aufs Dorflevel zählt */
export const VILLAGE_XP_SHARE = 1;
export const CHRONICLE_MAX = 1000;

export function res(state: GameState, id: string): number {
  return state.resources[id] ?? 0;
}

export function storageCap(state: GameState): number {
  let townhall = 0;
  const warehouses: number[] = [];
  for (const b of state.buildings) {
    if (!isComplete(b)) continue;
    if (b.type === 'townhall') townhall = Math.max(townhall, b.level);
    else if (b.type === 'warehouse') warehouses.push(b.level);
  }
  return storageCapacity(townhall, warehouses, getModifiers(state).storageBonus);
}

export function freeSpace(state: GameState, id: string): number {
  if (UNCAPPED.has(id)) return Infinity;
  return Math.max(0, storageCap(state) - res(state, id));
}

/** Erste fehlende Ressource oder null */
export function missingFor(state: GameState, cost: Cost): string | null {
  for (const [id, n] of Object.entries(cost)) if ((n ?? 0) > res(state, id)) return id;
  return null;
}

export function canAfford(state: GameState, cost: Cost): boolean {
  return missingFor(state, cost) === null;
}

export function notEnough(id: string): string {
  return `Nicht genug ${RESOURCES[id]?.name ?? id}.`;
}

export function pay(state: GameState, cost: Cost): void {
  for (const [id, n] of Object.entries(cost)) if (n) state.resources[id] = res(state, id) - n;
}

export function refund(game: Game, cost: Cost, factor: number): void {
  for (const [id, n] of Object.entries(cost)) {
    const back = Math.floor((n ?? 0) * factor);
    if (back > 0) addResource(game, id, back, { ignoreCap: true });
  }
}

export interface AddOptions {
  /** Kachel-Koordinaten für die schwebende Anzeige */
  at?: [number, number];
  /** Belohnungen dürfen das Lager überfüllen */
  ignoreCap?: boolean;
}

/** Fügt hinzu (bis zur Lagergrenze) und liefert die tatsächlich hinzugefügte Menge. */
export function addResource(game: Game, id: string, amount: number, opts: AddOptions = {}): number {
  const s = game.state;
  const space = opts.ignoreCap ? Infinity : freeSpace(s, id);
  const add = Math.min(amount, space);
  if (!(add > 0)) return 0;
  s.resources[id] = res(s, id) + add;
  if (opts.at) game.emit({ type: 'gain', resource: id, amount: add, i: opts.at[0], j: opts.at[1] });
  return add;
}

export function bump(state: GameState, stat: string, n = 1): void {
  state.stats[stat] = (state.stats[stat] ?? 0) + n;
}

export function gainXp(game: Game, skill: SkillId, amount: number): void {
  if (!(amount > 0)) return;
  const s = game.state;
  const before = skillLevel(s, skill);
  s.skillsXp[skill] = (s.skillsXp[skill] ?? 0) + amount;
  const after = skillLevel(s, skill);
  for (let level = before + 1; level <= after; level++) {
    const rewards = skillLevelReward(skill, level);
    grantReward(game, rewards);
    game.emit({ type: 'levelUp', track: skill, level, rewards });
  }
  gainVillageXp(game, amount * VILLAGE_XP_SHARE);
}

export function gainVillageXp(game: Game, amount: number): void {
  if (!(amount > 0)) return;
  const s = game.state;
  const before = villageLevel(s);
  s.villageXp += amount;
  const after = villageLevel(s);
  for (let level = before + 1; level <= after; level++) {
    const rewards = villageLevelReward(level);
    grantReward(game, rewards);
    game.emit({ type: 'levelUp', track: 'village', level, rewards });
  }
}

export function grantReward(game: Game, reward: Reward, at?: [number, number]): void {
  for (const [id, n] of Object.entries(reward.resources ?? {})) if (n) addResource(game, id, n, { ignoreCap: true, at });
  if (reward.xp) gainVillageXp(game, reward.xp);
  for (const [id, n] of Object.entries(reward.skillXp ?? {})) if (n) gainXp(game, id as SkillId, n);
  for (const u of reward.unlocks ?? []) if (!game.state.unlocks.includes(u)) game.state.unlocks.push(u);
  if (reward.title && !game.state.unlocks.includes(`title:${reward.title}`)) game.state.unlocks.push(`title:${reward.title}`);
}

export function addChronicle(game: Game, text: string, icon: string): void {
  const s = game.state;
  s.chronicle.push({ t: s.lastTick, day: clockAt(s.lastTick).day, text, icon });
  if (s.chronicle.length > CHRONICLE_MAX) s.chronicle.splice(0, s.chronicle.length - CHRONICLE_MAX);
}

export function newId(state: GameState): number {
  return state.nextId++;
}

export function buildingById(state: GameState, id: number): Building | undefined {
  return state.buildings.find((b) => b.id === id);
}

export function villagerById(state: GameState, id: number): Villager | undefined {
  return state.villagers.find((v) => v.id === id);
}

/** Mittelpunkt eines Gebäudes in Kachel-Koordinaten */
export function centerOf(b: Building): [number, number] {
  const [w, d] = footprint(BUILDINGS[b.type], b.rot);
  return [b.i + w / 2, b.j + d / 2];
}
