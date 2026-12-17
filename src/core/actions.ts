// Spieler-Aktionen: jede Aktion prüft, ändert den Zustand und meldet Ereignisse.
import { BUILDINGS, CROPS, REGIONS, RESOURCES, TREE_SPECIES } from '../data';
import type { Game } from './game';
import type { Building } from './types';
import { buildingCost, constructionTime, workerSlots } from './formulas';
import { canPlaceAt, footprint, regionUnlockedAt, type PlaceCheck } from './placement';
import { lockReason, unlockHint, unlockMet, isUnlocked } from './conditions';
import { createBuilding, isComplete } from './buildingState';
import { getModifiers } from './modifiers';
import { skillLevel, skillMultiplier } from './progression';
import { BUYABLE, buyUnitPrice, canSell, sellQuote } from './market';
import { hash2 } from './rng';
import {
  addChronicle,
  addResource,
  buildingById,
  bump,
  centerOf,
  freeSpace,
  gainXp,
  missingFor,
  newId,
  notEnough,
  pay,
  refund,
  res,
  villagerById,
} from './helpers';
import { completeConstruction } from './sim/construction';

export { footprint };

type Rot = 0 | 1 | 2 | 3;

export type Action =
  | { type: 'placeBuilding'; building: string; i: number; j: number; rot: Rot }
  | { type: 'upgradeBuilding'; id: number }
  | { type: 'moveBuilding'; id: number; i: number; j: number; rot: Rot }
  | { type: 'demolishBuilding'; id: number }
  | { type: 'assignWorker'; buildingId: number; villagerId: number }
  | { type: 'unassignWorker'; villagerId: number }
  | { type: 'setRecipe'; buildingId: number; recipe: string }
  | { type: 'setAuto'; buildingId: number; auto: boolean }
  | { type: 'plantCrop'; buildingId: number; crop: string }
  | { type: 'harvestField'; buildingId: number }
  | { type: 'fellTree'; treeId: number }
  | { type: 'mineRock'; rockId: number }
  | { type: 'sell'; resource: string; amount: number }
  | { type: 'buy'; resource: string; amount: number }
  | { type: 'startResearch'; id: string }
  | { type: 'deliverOrder'; orderId: number }
  | { type: 'discardOrder'; orderId: number }
  | { type: 'claimGoal'; scope: 'daily' | 'weekly'; index: number }
  | { type: 'claimAchievement'; id: string }
  | { type: 'claimGift' }
  | { type: 'fulfillWish'; villagerId: number }
  | { type: 'observeSpecies'; speciesId: string }
  | { type: 'unlockRegion'; regionId: string }
  | { type: 'storySceneDone'; sceneId: string }
  | { type: 'claimChapter'; chapterId: string }
  | { type: 'deliverObjective'; chapterId: string; objectiveId: string }
  | { type: 'rename'; playerName?: string; villageName?: string };

export type ActionType = Action['type'];
export type ActionOf<T extends ActionType> = Extract<Action, { type: T }>;
export type ActionResult = { ok: true } | { ok: false; reason: string };
export type ActionHandler<T extends ActionType> = (game: Game, action: ActionOf<T>) => ActionResult;

export const OK: ActionResult = { ok: true };
export function no(reason: string): ActionResult {
  return { ok: false, reason };
}

export const NAME_MAX = 24;
/** Wachstum eines frisch gepflanzten Setzlings */
export const SAPLING_GROWTH = 0.15;

const handlers = new Map<ActionType, ActionHandler<ActionType>>();

/** Handler für eine Aktion anmelden (spätere Module: Forschung, Story, Aufträge …). */
export function registerAction<T extends ActionType>(type: T, fn: ActionHandler<T>): void {
  handlers.set(type, fn as unknown as ActionHandler<ActionType>);
}

export function applyAction(game: Game, action: Action): ActionResult {
  const fn = handlers.get(action.type);
  if (!fn) return no('Diese Funktion folgt bald.');
  return fn(game, action as ActionOf<ActionType>);
}

export function canPlace(game: Game, type: string, i: number, j: number, rot: number): PlaceCheck {
  return canPlaceAt(game.state, game.map, game.occupancy(), type, i, j, rot);
}

function validAmount(n: number): boolean {
  return Number.isInteger(n) && n > 0 && n <= 1_000_000;
}

function storageFull(): ActionResult {
  return no('Das Lager ist voll.');
}

function firstRecipe(game: Game, type: string): string | null {
  const def = BUILDINGS[type];
  return def.recipes.find((r) => isUnlocked(game.state, 'recipe', r)) ?? def.recipes[0] ?? null;
}

/** Ertrag einer reifen Pflanze (Forschung und Landwirtschafts-Level wirken mit) */
export function harvestYield(game: Game, cropId: string): number {
  const crop = CROPS[cropId];
  if (!crop) return 0;
  const mult = getModifiers(game.state).yield(cropId) * skillMultiplier(skillLevel(game.state, 'farming'));
  return Math.max(1, Math.round(crop.yield * mult));
}

function skillXpFor(resource: string, amount: number): number {
  return Math.max(1, Math.round((RESOURCES[resource]?.xp ?? 1) * amount));
}

// ——— Bauen ———

registerAction('placeBuilding', (game, a) => {
  const s = game.state;
  const def = BUILDINGS[a.building];
  if (!def) return no('Unbekanntes Gebäude.');
  const check = canPlace(game, a.building, a.i, a.j, a.rot);
  if (!check.ok) return no(check.reason ?? 'Hier geht das nicht.');
  const cost = buildingCost(def, 1);
  const missing = missingFor(s, cost);
  if (missing) return no(notEnough(missing));
  pay(s, cost);

  if (def.tree) {
    const tree = {
      id: newId(s),
      i: a.i,
      j: a.j,
      species: def.tree,
      growth: SAPLING_GROWTH,
      scale: 0.85 + hash2(a.i, a.j, s.seed + 7) * 0.4,
    };
    s.trees.push(tree);
    bump(s, 'planted');
    game.touchLayout();
    game.emit({ type: 'treeAdded', tree });
    gainXp(game, def.skill, 2);
    return OK;
  }

  const time = constructionTime(def, 1);
  const b = createBuilding(
    newId(s),
    a.building,
    a.i,
    a.j,
    a.rot,
    time > 0 ? { kind: 'build', remaining: time, total: time } : null,
    firstRecipe(game, a.building),
  );
  s.buildings.push(b);
  game.touchLayout();
  game.emit({ type: 'buildingPlaced', building: b });
  if (!b.construction) {
    bump(s, `built:${b.type}`);
    if (def.category === 'decoration') bump(s, 'decorations');
    gainXp(game, def.skill, 1);
  }
  return OK;
});

registerAction('upgradeBuilding', (game, a) => {
  const s = game.state;
  const b = buildingById(s, a.id);
  if (!b) return no('Dieses Gebäude gibt es nicht mehr.');
  const def = BUILDINGS[b.type];
  if (b.construction) return no('Hier wird gerade gebaut.');
  if (b.level >= def.maxLevel) return no('Höchste Stufe erreicht.');
  const cost = buildingCost(def, b.level + 1);
  const missing = missingFor(s, cost);
  if (missing) return no(notEnough(missing));
  pay(s, cost);
  const total = constructionTime(def, b.level + 1);
  b.construction = { kind: 'upgrade', remaining: total, total };
  if (total <= 0) completeConstruction(game, b);
  else game.emit({ type: 'buildingChanged', building: b });
  return OK;
});

registerAction('moveBuilding', (game, a) => {
  const s = game.state;
  const b = buildingById(s, a.id);
  if (!b) return no('Dieses Gebäude gibt es nicht mehr.');
  const check = canPlaceAt(s, game.map, game.occupancy(), b.type, a.i, a.j, a.rot, { ignoreId: b.id, skipUnlock: true });
  if (!check.ok) return no(check.reason ?? 'Hier geht das nicht.');
  b.i = a.i;
  b.j = a.j;
  b.rot = a.rot;
  game.touchLayout();
  game.emit({ type: 'buildingChanged', building: b });
  return OK;
});

registerAction('demolishBuilding', (game, a) => {
  const s = game.state;
  const b = buildingById(s, a.id);
  if (!b) return no('Dieses Gebäude gibt es nicht mehr.');
  if (b.type === 'townhall') return no('Die Dorfhalle bleibt stehen.');
  const def = BUILDINGS[b.type];
  if (b.construction?.kind === 'build') refund(game, buildingCost(def, 1), 1);
  else {
    refund(game, buildingCost(def, 1), 0.5);
    if (b.construction?.kind === 'upgrade') refund(game, buildingCost(def, b.level + 1), 1);
  }
  for (const v of s.villagers) {
    let changed = false;
    if (v.job === b.id) {
      v.job = null;
      changed = true;
    }
    if (v.home === b.id) {
      v.home = null;
      changed = true;
    }
    if (changed) game.emit({ type: 'villagerChanged', villager: v });
  }
  s.buildings = s.buildings.filter((x) => x.id !== b.id);
  bump(s, 'demolished');
  game.touchLayout();
  game.emit({ type: 'buildingRemoved', id: b.id });
  return OK;
});

// ——— Arbeit ———

function removeFromJob(game: Game, villagerId: number): void {
  const v = villagerById(game.state, villagerId);
  if (!v || v.job === null) return;
  const old = buildingById(game.state, v.job);
  if (old) {
    old.workers = old.workers.filter((id) => id !== villagerId);
    game.emit({ type: 'buildingChanged', building: old });
  }
  v.job = null;
}

registerAction('assignWorker', (game, a) => {
  const s = game.state;
  const b = buildingById(s, a.buildingId);
  const v = villagerById(s, a.villagerId);
  if (!b || !v) return no('Das geht gerade nicht.');
  const def = BUILDINGS[b.type];
  const slots = workerSlots(def, b.level);
  if (slots === 0) return no('Hier gibt es keine Arbeitsplätze.');
  if (!isComplete(b)) return no('Das Gebäude ist noch im Bau.');
  if (b.workers.includes(v.id)) return OK;
  if (b.workers.length >= slots) return no('Alle Arbeitsplätze sind belegt.');
  removeFromJob(game, v.id);
  b.workers.push(v.id);
  v.job = b.id;
  game.emit({ type: 'buildingChanged', building: b });
  game.emit({ type: 'villagerChanged', villager: v });
  return OK;
});

registerAction('unassignWorker', (game, a) => {
  const v = villagerById(game.state, a.villagerId);
  if (!v) return no('Diesen Bewohner gibt es nicht.');
  if (v.job === null) return no('Hat gerade keine Arbeit.');
  removeFromJob(game, v.id);
  game.emit({ type: 'villagerChanged', villager: v });
  return OK;
});

registerAction('setRecipe', (game, a) => {
  const b = buildingById(game.state, a.buildingId);
  if (!b) return no('Dieses Gebäude gibt es nicht mehr.');
  if (!BUILDINGS[b.type].recipes.includes(a.recipe)) return no('Das stellt dieses Gebäude nicht her.');
  const locked = lockReason(game.state, 'recipe', a.recipe);
  if (locked) return no(locked);
  if (b.recipe !== a.recipe) {
    b.recipe = a.recipe;
    b.progress = 0;
  }
  game.emit({ type: 'buildingChanged', building: b });
  return OK;
});

registerAction('setAuto', (game, a) => {
  const b = buildingById(game.state, a.buildingId);
  if (!b) return no('Dieses Gebäude gibt es nicht mehr.');
  b.auto = a.auto;
  game.emit({ type: 'buildingChanged', building: b });
  return OK;
});

// ——— Felder ———

function fieldOf(game: Game, id: number): Building | string {
  const b = buildingById(game.state, id);
  if (!b) return 'Dieses Feld gibt es nicht mehr.';
  if (b.type !== 'field') return 'Hier kann man nichts pflanzen.';
  if (!isComplete(b)) return 'Das Feld wird noch angelegt.';
  return b;
}

registerAction('plantCrop', (game, a) => {
  const s = game.state;
  const b = fieldOf(game, a.buildingId);
  if (typeof b === 'string') return no(b);
  if (b.crop) return no('Hier wächst schon etwas.');
  const crop = CROPS[a.crop];
  if (!crop) return no('Diese Pflanze kennen wir nicht.');
  const locked = lockReason(s, 'crop', a.crop);
  if (locked) return no(locked);
  const missing = missingFor(s, crop.seedCost);
  if (missing) return no(notEnough(missing));
  pay(s, crop.seedCost);
  b.crop = { id: crop.id, growth: 0 };
  bump(s, 'sown');
  game.emit({ type: 'buildingChanged', building: b });
  return OK;
});

registerAction('harvestField', (game, a) => {
  const s = game.state;
  const b = fieldOf(game, a.buildingId);
  if (typeof b === 'string') return no(b);
  if (!b.crop) return no('Hier wächst gerade nichts.');
  if (b.crop.growth < 1) return no('Das ist noch nicht reif.');
  const crop = CROPS[b.crop.id];
  if (!crop) return no('Diese Pflanze kennen wir nicht.');
  if (freeSpace(s, crop.resource) <= 0) return storageFull();
  const got = addResource(game, crop.resource, harvestYield(game, crop.id), { at: centerOf(b) });
  b.crop = null;
  bump(s, 'harvest', got);
  bump(s, `harvest:${crop.id}`, got);
  gainXp(game, 'farming', skillXpFor(crop.resource, got));
  game.emit({ type: 'buildingChanged', building: b });
  return OK;
});

// ——— Natur ———

registerAction('fellTree', (game, a) => {
  const s = game.state;
  const t = s.trees.find((x) => x.id === a.treeId);
  if (!t) return no('Dieser Baum ist schon gefällt.');
  if (!regionUnlockedAt(s, game.map, t.i, t.j)) return no('Diese Gegend ist noch nicht erschlossen.');
  if (t.growth < 1) return no('Der Baum ist noch zu jung.');
  if (freeSpace(s, 'wood') <= 0) return storageFull();
  const wood = Math.round((TREE_SPECIES[t.species]?.wood ?? 4) * skillMultiplier(skillLevel(s, 'woodcutting')));
  s.trees = s.trees.filter((x) => x.id !== t.id);
  game.touchLayout();
  game.emit({ type: 'treeRemoved', id: t.id });
  const got = addResource(game, 'wood', wood, { at: [t.i + 0.5, t.j + 0.5] });
  bump(s, 'felled');
  gainXp(game, 'woodcutting', skillXpFor('wood', got) + 1);
  return OK;
});

registerAction('mineRock', (game, a) => {
  const s = game.state;
  const r = s.rocks.find((x) => x.id === a.rockId);
  if (!r) return no('Dieser Felsen ist schon abgebaut.');
  if (!regionUnlockedAt(s, game.map, r.i, r.j)) return no('Diese Gegend ist noch nicht erschlossen.');
  if (freeSpace(s, 'stone') <= 0) return storageFull();
  const stone = Math.round((3 + 4 * r.size) * skillMultiplier(skillLevel(s, 'mining')));
  s.rocks = s.rocks.filter((x) => x.id !== r.id);
  game.touchLayout();
  game.emit({ type: 'rockRemoved', id: r.id });
  const got = addResource(game, 'stone', stone, { at: [r.i + 0.5, r.j + 0.5] });
  bump(s, 'mined');
  gainXp(game, 'mining', skillXpFor('stone', got) + 1);
  return OK;
});

// ——— Markt ———

registerAction('sell', (game, a) => {
  const s = game.state;
  if (!validAmount(a.amount)) return no('Ungültige Menge.');
  if (!canSell(a.resource)) return no('Das kann man nicht verkaufen.');
  const have = Math.floor(res(s, a.resource));
  const name = RESOURCES[a.resource]?.name ?? a.resource;
  if (a.amount > have) return no(`Du hast nur ${have} ${name}.`);
  const q = sellQuote(s, a.resource, a.amount, s.lastTick);
  s.resources[a.resource] = res(s, a.resource) - a.amount;
  s.market[a.resource] = q.factorAfter;
  addResource(game, 'coins', q.coins, { ignoreCap: true });
  bump(s, 'sold', a.amount);
  bump(s, `sold:${a.resource}`, a.amount);
  bump(s, 'coinsEarned', q.coins);
  gainXp(game, 'trade', Math.max(1, Math.round(q.value / 5)));
  return OK;
});

registerAction('buy', (game, a) => {
  const s = game.state;
  if (!validAmount(a.amount)) return no('Ungültige Menge.');
  if (!BUYABLE.includes(a.resource)) return no('Das gibt es hier nicht zu kaufen.');
  if (a.amount > freeSpace(s, a.resource)) return no('Dafür ist im Lager kein Platz.');
  const price = buyUnitPrice(s, a.resource) * a.amount;
  if (res(s, 'coins') < price) return no(notEnough('coins'));
  pay(s, { coins: price });
  addResource(game, a.resource, a.amount, { ignoreCap: true });
  bump(s, 'bought', a.amount);
  return OK;
});

// ——— Regionen und Namen ———

registerAction('unlockRegion', (game, a) => {
  const s = game.state;
  const def = REGIONS[a.regionId];
  if (!def) return no('Diese Gegend kennen wir nicht.');
  if (s.regions.includes(def.id)) return no('Diese Gegend ist schon erschlossen.');
  if (def.unlock.storyOnly) return no('Diese Gegend öffnet sich im Laufe der Geschichte.');
  if (!unlockMet(s, def.unlock)) return no(`Noch nicht möglich (${unlockHint(def.unlock)}).`);
  const cost = def.unlock.cost ?? {};
  const missing = missingFor(s, cost);
  if (missing) return no(notEnough(missing));
  pay(s, cost);
  unlockRegionNow(game, def.id);
  return OK;
});

/** Region freischalten (auch durch die Geschichte). */
export function unlockRegionNow(game: Game, id: string): void {
  const s = game.state;
  if (s.regions.includes(id)) return;
  s.regions.push(id);
  bump(s, 'regions');
  addChronicle(game, `Neue Gegend erschlossen: ${REGIONS[id]?.name ?? id}.`, 'map');
  game.touchLayout();
  game.emit({ type: 'region', id });
}

function cleanName(raw: string | undefined): string | null | undefined {
  if (raw === undefined) return undefined;
  const t = raw.replace(/\s+/g, ' ').trim();
  if (!t || t.length > NAME_MAX) return null;
  return t;
}

registerAction('rename', (game, a) => {
  const p = cleanName(a.playerName);
  const v = cleanName(a.villageName);
  if (p === null || v === null) return no(`Der Name muss 1 bis ${NAME_MAX} Zeichen lang sein.`);
  if (p === undefined && v === undefined) return no('Kein neuer Name angegeben.');
  if (p !== undefined) game.state.playerName = p;
  if (v !== undefined) game.state.villageName = v;
  return OK;
});
