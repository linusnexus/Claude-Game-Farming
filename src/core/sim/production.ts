// Produktion: Rezepte laufen mit Tempo aus Stufe, Arbeitern, Fähigkeit, Forschung, Jahreszeit und Harmonie.
import { BUILDINGS, RECIPES, RESOURCES, TRAITS, UNCAPPED, type BuildingDef, type RecipeDef } from '../../data';
import type { Building, Cost, Villager } from '../types';
import { buildingSpeed } from '../formulas';
import { skillLevel, skillMultiplier } from '../progression';
import { isComplete } from '../buildingState';
import { bump, canAfford, centerOf, gainXp, pay, res } from '../helpers';
import { isBridgeTile, regionUnlockedAt } from '../placement';
import { GRID, TileKind, regionIdAt } from '../worldgen';
import { clamp, hash2 } from '../rng';
import { harmonyBonus, type SimContext } from './context';

/** Weitere Arbeiter tragen je die Hälfte ihres Tempos bei */
export const EXTRA_WORKER_SHARE = 0.5;
/** Förster pflanzt nur, solange weniger Bäume im Umkreis stehen */
export const FORESTER_MAX_TREES = 10;

/** Laune → Arbeitstempo 0,6–1,4 */
export function workerEfficiency(mood: number): number {
  return 0.6 + (0.8 * clamp(mood, 0, 100)) / 100;
}

/** Holzfäller: Bäume im Umkreis / 6, begrenzt auf 0,2–1,5 */
export function treeFactor(trees: number): number {
  return clamp(trees / 6, 0.2, 1.5);
}

/** Persönliche Berufsstufe 1–100 aus den Arbeits-XP */
export function personalLevel(xp: number): number {
  return Math.min(100, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 25)));
}

const TRAIT = new Map(TRAITS.map((t) => [t.id, t]));

function traitBonus(v: Villager, def: BuildingDef): number {
  let f = 1;
  for (const id of v.traits) {
    const t = TRAIT.get(id);
    if (!t) continue;
    f += t.work ?? 0;
    if (t.craft && (def.skill === 'crafting' || def.skill === 'cooking')) f += t.craft;
    if (t.animals && def.skill === 'husbandry') f += t.animals;
    if (t.knowledge && def.id === 'library') f += t.knowledge;
  }
  return f;
}

export function villagerWorkSpeed(v: Villager, def: BuildingDef): number {
  return workerEfficiency(v.mood) * traitBonus(v, def) * (1 + 0.005 * (personalLevel(v.xp) - 1));
}

/** Erster Arbeiter zählt voll, jeder weitere halb; Gebäude ohne Arbeitsplätze laufen von selbst */
export function workerFactor(ctx: SimContext, b: Building, def: BuildingDef): number {
  if (def.workers <= 0) return 1;
  const speeds: number[] = [];
  for (const id of b.workers) {
    const v = ctx.villagers.get(id);
    if (v) speeds.push(villagerWorkSpeed(v, def));
  }
  speeds.sort((a, z) => z - a);
  let f = 0;
  speeds.forEach((sp, k) => (f += k === 0 ? sp : sp * EXTRA_WORKER_SHARE));
  return f;
}

/** Jahreszeit-Faktoren [Frühling, Sommer, Herbst, Winter] */
const SEASON_FACTORS: Record<string, [number, number, number, number]> = {
  beehive: [1.1, 1.2, 0.9, 0.3],
  fisher: [1, 1.1, 1, 0.7],
  forester: [1.1, 1, 1.2, 0.6],
};

/** Rezept-Sekunden je Echtsekunde */
export function productionRate(ctx: SimContext, b: Building, def: BuildingDef): number {
  let rate =
    buildingSpeed(b.level) *
    workerFactor(ctx, b, def) *
    skillMultiplier(skillLevel(ctx.state, def.skill)) *
    ctx.mods.speed(b.type) *
    harmonyBonus(ctx.harmony);
  const sf = SEASON_FACTORS[b.type];
  if (sf) rate *= sf[ctx.clock.season];
  if (b.type === 'lumberjack') rate *= treeFactor(ctx.layout.treesNear.get(b.id) ?? 0);
  if (b.type === 'beehive') rate *= clamp(0.6 + 0.1 * (ctx.layout.flowersNear.get(b.id) ?? 0), 0.6, 2);
  return rate;
}

function space(ctx: SimContext, id: string): number {
  return UNCAPPED.has(id) ? Infinity : ctx.cap - res(ctx.state, id);
}

function outputsFit(ctx: SimContext, outputs: Cost): boolean {
  for (const [id, n] of Object.entries(outputs)) if ((n ?? 0) > space(ctx, id)) return false;
  return true;
}

/** Läuft gerade ein Durchgang (Zutaten schon verbraucht)? */
export function isRunning(b: Building): boolean {
  return b.progress > 0 || b.status === 'working';
}

function deliver(ctx: SimContext, b: Building, recipe: RecipeDef): boolean {
  if (!outputsFit(ctx, recipe.outputs)) return false;
  const s = ctx.state;
  const at = centerOf(b);
  for (const [id, n] of Object.entries(recipe.outputs)) {
    if (!n) continue;
    s.resources[id] = res(s, id) + n;
    ctx.summary.produced[id] = (ctx.summary.produced[id] ?? 0) + n;
    bump(s, `produced:${id}`, n);
    const def = RESOURCES[id];
    // „Waren herstellen“ zählt keine Währungen (Taler, Wissen)
    if (def && def.category !== 'currency') bump(s, 'produced', n);
    ctx.game.emit({ type: 'gain', resource: id, amount: n, i: at[0], j: at[1] });
    const xp = (def?.xp ?? 0) * n;
    if (xp > 0 && def) {
      gainXp(ctx.game, def.skill, xp);
      for (const w of b.workers) {
        const v = ctx.villagers.get(w);
        if (v) v.xp += xp;
      }
    }
  }
  if (b.type === 'forester') plantNearby(ctx, b);
  return true;
}

function runBuilding(ctx: SimContext, b: Building, def: BuildingDef): void {
  const recipe = b.recipe ? RECIPES[b.recipe] : undefined;
  if (!recipe || recipe.building !== b.type) {
    b.status = 'idle';
    return;
  }
  if (def.workers > 0 && b.workers.length === 0) {
    b.status = 'no_worker';
    return;
  }
  const rate = productionRate(ctx, b, def);
  if (!(rate > 0)) return;
  let budget = ctx.dt;
  for (let guard = 0; guard < 10_000 && budget > 1e-9; guard++) {
    if (!isRunning(b)) {
      if (!b.auto) {
        b.status = 'idle';
        return;
      }
      if (!outputsFit(ctx, recipe.outputs)) {
        b.status = 'storage_full';
        return;
      }
      if (!canAfford(ctx.state, recipe.inputs)) {
        b.status = 'missing_input';
        return;
      }
      pay(ctx.state, recipe.inputs);
      b.status = 'working';
    }
    if (b.progress >= recipe.time) {
      if (!deliver(ctx, b, recipe)) {
        b.status = 'storage_full';
        return;
      }
      b.progress = 0;
      b.status = 'idle';
      continue;
    }
    b.status = 'working';
    const need = (recipe.time - b.progress) / rate;
    if (budget >= need) {
      b.progress = recipe.time;
      budget -= need;
    } else {
      b.progress += budget * rate;
      budget = 0;
    }
  }
}

export function stepProduction(ctx: SimContext): void {
  for (const b of ctx.state.buildings) {
    if (b.type === 'field' || !isComplete(b)) continue;
    const def = BUILDINGS[b.type];
    if (!def || def.recipes.length === 0) continue;
    runBuilding(ctx, b, def);
  }
}

/** Förster: setzt einen jungen Baum auf eine freie Wiesen-Kachel im Umkreis */
function plantNearby(ctx: SimContext, b: Building): void {
  const s = ctx.state;
  const game = ctx.game;
  const near = ctx.layout.treesNear.get(b.id) ?? 0;
  if (near >= FORESTER_MAX_TREES) return;
  const r = BUILDINGS[b.type].radius ?? 6;
  const [cx, cz] = centerOf(b);
  const occ = game.occupancy();
  const spots: [number, number][] = [];
  for (let j = Math.floor(cz - r); j <= Math.ceil(cz + r); j++)
    for (let i = Math.floor(cx - r); i <= Math.ceil(cx + r); i++) {
      if (i < 0 || j < 0 || i >= GRID || j >= GRID) continue;
      if (Math.hypot(i + 0.5 - cx, j + 0.5 - cz) > r) continue;
      const k = j * GRID + i;
      if (occ[k] !== 0 || game.map.tiles[k] !== TileKind.Grass) continue;
      if (!regionUnlockedAt(s, game.map, i, j) || isBridgeTile(game.map, i, j)) continue;
      spots.push([i, j]);
    }
  if (!spots.length) return;
  const planted = s.stats.forested ?? 0;
  const [i, j] = spots[Math.floor(hash2(b.id, planted, s.seed) * spots.length)];
  const region = regionIdAt(game.map, i, j);
  const species = region === 'nordwald' || region === 'bergfuss' ? 'pine' : hash2(i, j, s.seed + 5) < 0.5 ? 'oak' : 'birch';
  const tree = { id: s.nextId++, i, j, species, growth: 0.1, scale: 0.85 + hash2(i, j, s.seed + 7) * 0.4 };
  s.trees.push(tree);
  bump(s, 'forested');
  ctx.layout.treesNear.set(b.id, near + 1);
  ctx.layout.growing.push(tree);
  game.touchLayout();
  game.emit({ type: 'treeAdded', tree });
}
