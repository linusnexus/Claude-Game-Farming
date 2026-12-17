import type { BuildingDef } from '../data/buildings';
import type { Cost } from './types';

/**
 * Kosten, um ein Gebäude auf `level` zu bringen.
 * Stufe 1 = Grundkosten; Ausbau auf Stufe L = base · L^1.8 · 1.004^L (gerundet).
 */
export function buildingCost(def: BuildingDef, level: number): Cost {
  if (level <= 1) return { ...def.cost };
  const f = Math.pow(level, 1.8) * Math.pow(1.004, level);
  const out: Cost = {};
  for (const [id, base] of Object.entries(def.cost)) out[id] = Math.round((base ?? 0) * f);
  return out;
}

/** Produktionstempo je Stufe: L^0.6 */
export function buildingSpeed(level: number): number {
  return Math.pow(Math.max(1, level), 0.6);
}

/** Bauzeit in Sekunden: buildTime · L^0.85 */
export function constructionTime(def: BuildingDef, level: number): number {
  if (def.buildTime <= 0) return 0;
  return def.buildTime * Math.pow(Math.max(1, level), 0.85);
}

/** Arbeitsplätze: +1 je 10 Stufen, höchstens das Dreifache */
export function workerSlots(def: BuildingDef, level: number): number {
  if (def.workers <= 0) return 0;
  return Math.min(def.workers * 3, def.workers + Math.floor((level - 1) / 10));
}

/** Wohnraum: +1 je 5 Stufen */
export function housingAt(def: BuildingDef, level: number): number {
  if (!def.housing) return 0;
  return def.housing + Math.floor((level - 1) / 5);
}

/** Lagerkapazität je Ressource */
export function storageCapacity(townhallLevel: number, warehouseLevels: number[], bonus: number): number {
  let cap = 150 + 50 * townhallLevel + bonus;
  for (const l of warehouseLevels) cap += Math.round(200 * Math.pow(l, 0.85));
  return cap;
}
