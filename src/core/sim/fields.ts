// Felder und Bäume: Wachstum nach Jahreszeit, Regen, Brunnen und Harmonie; Bauern ernten und pflanzen nach.
import { CROPS, RESOURCES, TREE_SPECIES } from '../../data';
import type { Game } from '../game';
import type { Building } from '../types';
import { isWet, type Clock } from '../clock';
import { getModifiers } from '../modifiers';
import { skillLevel, skillMultiplier } from '../progression';
import { isComplete } from '../buildingState';
import { lockReason } from '../conditions';
import { addResource, bump, centerOf, freeSpace, gainXp, missingFor, notEnough, pay } from '../helpers';
import { harmonyBonus, layoutCache, type SimContext } from './context';

export const RAIN_BONUS = 1.5;
export const WELL_BONUS = 1.25;
/** Bäume wachsen im Winter langsamer */
export const WINTER_TREE_FACTOR = 0.25;

/** Wachstum je Sekunde (1 = reif) */
export function fieldGrowthRate(game: Game, b: Building, clock: Clock): number {
  const crop = b.crop ? CROPS[b.crop.id] : undefined;
  if (!crop) return 0;
  const mods = getModifiers(game.state);
  const cache = layoutCache(game, clock.ms);
  let rate = 1 / crop.growTime;
  if (!crop.seasons.includes(clock.season)) rate *= mods.offSeason;
  if (isWet(clock.weather)) rate *= RAIN_BONUS;
  if (cache.wellFields.has(b.id)) rate *= WELL_BONUS;
  return rate * mods.speed('field') * harmonyBonus(cache.harmony);
}

/**
 * Erntet ein reifes Feld. Bruchteile des Ertrags (Forschung, Fähigkeit) werden im Feld gesammelt.
 * Liefert die geerntete Menge oder null, wenn das Lager voll ist.
 */
export function harvestNow(game: Game, b: Building): number | null {
  const s = game.state;
  const crop = b.crop ? CROPS[b.crop.id] : undefined;
  if (!crop) return 0;
  if (freeSpace(s, crop.resource) <= 0) return null;
  const exact = crop.yield * getModifiers(s).yield(crop.id) * skillMultiplier(skillLevel(s, 'farming')) + b.progress;
  const n = Math.floor(exact + 1e-9);
  b.progress = Math.max(0, exact - n);
  const got = addResource(game, crop.resource, n, { at: centerOf(b) });
  b.crop = null;
  bump(s, 'harvest', got);
  bump(s, `harvest:${crop.id}`, got);
  const xp = Math.max(1, Math.round((RESOURCES[crop.resource]?.xp ?? 1) * got));
  gainXp(game, 'farming', xp);
  for (const w of b.workers) {
    const v = s.villagers.find((x) => x.id === w);
    if (v) v.xp += xp;
  }
  return got;
}

/** Pflanzt auf einem leeren Feld; liefert einen Grund, wenn es nicht geht */
export function plantNow(game: Game, b: Building, cropId: string): string | null {
  const s = game.state;
  const crop = CROPS[cropId];
  if (!crop) return 'Diese Pflanze kennen wir nicht.';
  const locked = lockReason(s, 'crop', cropId);
  if (locked) return locked;
  const missing = missingFor(s, crop.seedCost);
  if (missing) return notEnough(missing);
  pay(s, crop.seedCost);
  b.crop = { id: crop.id, growth: 0 };
  b.recipe = crop.id;
  bump(s, 'sown');
  return null;
}

function stepField(ctx: SimContext, b: Building): void {
  const game = ctx.game;
  const farmer = b.workers.length > 0 && b.auto;
  let budget = ctx.dt;
  for (let guard = 0; guard < 100 && budget > 1e-9; guard++) {
    if (b.crop && b.crop.growth >= 1) {
      if (!farmer) {
        b.status = 'idle';
        return;
      }
      const resource = CROPS[b.crop.id]?.resource;
      const got = harvestNow(game, b);
      if (got === null) {
        b.status = 'storage_full';
        return;
      }
      ctx.summary.harvested += got;
      if (resource) ctx.summary.produced[resource] = (ctx.summary.produced[resource] ?? 0) + got;
      game.emit({ type: 'buildingChanged', building: b });
    }
    if (!b.crop) {
      if (!farmer || !b.recipe) {
        b.status = 'idle';
        return;
      }
      if (plantNow(game, b, b.recipe)) {
        b.status = 'missing_input';
        return;
      }
      game.emit({ type: 'buildingChanged', building: b });
    }
    const crop = b.crop!;
    const rate = fieldGrowthRate(game, b, ctx.clock);
    if (!(rate > 0)) return;
    b.status = 'working';
    const need = (1 - crop.growth) / rate;
    if (budget >= need) {
      crop.growth = 1;
      budget -= need;
    } else {
      crop.growth += budget * rate;
      budget = 0;
    }
  }
}

export function stepFields(ctx: SimContext): void {
  for (const b of ctx.state.buildings) if (b.type === 'field' && isComplete(b)) stepField(ctx, b);
}

/** Junge Bäume wachsen; beim Erreichen einer neuen Größenstufe gibt es ein Ereignis */
export function stepTrees(ctx: SimContext): void {
  const season = ctx.clock.season;
  const hb = harmonyBonus(ctx.harmony);
  for (const t of ctx.layout.growing) {
    if (t.growth >= 1) continue;
    const sp = TREE_SPECIES[t.species];
    const rate = (1 / (sp?.growTime ?? 600)) * (season === 3 ? WINTER_TREE_FACTOR : 1) * hb;
    const before = Math.floor(t.growth * 3);
    t.growth = Math.min(1, t.growth + ctx.dt * rate);
    if (Math.floor(t.growth * 3) !== before) ctx.game.emit({ type: 'treeChanged', tree: t });
  }
}
