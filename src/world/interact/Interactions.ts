/**
 * Was die Figur gerade mit der Aktionstaste tun kann: das nächste passende Ziel vor ihr in Reichweite.
 */
import { Vector3 } from 'three';
import { T } from '../../app/i18n';
import type { Game } from '../../core/game';
import type { ActionResult } from '../../core/actions';
import { footprint, regionUnlockedAt } from '../../core/placement';
import { BUILDINGS } from '../../data/buildings';
import { TREE_SPECIES } from '../../data/trees';
import { CROPS } from '../../data/crops';
import { TILE } from '../../core/worldgen';
import { treePlacement } from '../vegetation/Forest';
import { rockPlacement } from '../terrain/Boulders';
import { buildingPlacement } from '../buildings/BuildingLayer';

export type InteractionKind = 'door' | 'villager' | 'tree' | 'rock' | 'field' | 'water' | 'species' | 'seat' | 'bed' | 'object';

export interface Interaction {
  kind: InteractionKind;
  id: number | string;
  label: string;
  pos: Vector3;
  /** bis zu diesem Abstand (Welteinheiten, Boden) erreichbar */
  reach: number;
  /** liegt in einer noch nicht erschlossenen Gegend: die Aktion erklärt nur, warum es nicht geht */
  locked?: boolean;
}

/** so weit seitlich darf ein Ziel liegen (Kosinus des halben Blickwinkels, ≈ 70°) */
const FRONT_COS = 0.35;
/** so nah zählt ein Ziel in jeder Richtung */
const CLOSE = 0.7;

export function interactionLabel(kind: InteractionKind, name: string): string {
  return `${T.interact[kind]} · ${name}`;
}

export function findInteraction(candidates: readonly Interaction[], player: { x: number; z: number; heading: number }): Interaction | null {
  const fx = Math.sin(player.heading);
  const fz = Math.cos(player.heading);
  let best: Interaction | null = null;
  let bestD = Infinity;
  for (const c of candidates) {
    const dx = c.pos.x - player.x;
    const dz = c.pos.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d > c.reach || d >= bestD) continue;
    if (d >= CLOSE && (dx * fx + dz * fz) / d < FRONT_COS) continue;
    best = c;
    bestD = d;
  }
  return best;
}

function lockedLabel(label: string, locked: boolean): string {
  return locked ? `${label} (gesperrt)` : label;
}

/** nur Ziele in diesem Umkreis um die Figur werden überhaupt betrachtet */
const SCAN = 6;

/**
 * Ziele rund um die Figur aus dem Spielstand: ausgewachsene Bäume (Fällen), Felsen (Abbauen), reife Felder (Ernten).
 * Türen, Bewohner, Tiere, Wasser und Sitzplätze kommen mit Innenräumen, Gesprächen und den weiteren Mechaniken dazu.
 */
export function nearbyInteractions(game: Game, x: number, z: number): Interaction[] {
  const { state, map } = game;
  const out: Interaction[] = [];
  const near = (px: number, pz: number, extra = 0) => Math.abs(px - x) < SCAN + extra && Math.abs(pz - z) < SCAN + extra;
  for (const t of state.trees) {
    if (t.growth < 1) continue;
    const p = treePlacement(t, state.seed);
    if (!near(p.x, p.z)) continue;
    const name = TREE_SPECIES[t.species]?.name ?? TREE_SPECIES.oak.name;
    const locked = !regionUnlockedAt(state, map, t.i, t.j);
    out.push({ kind: 'tree', id: t.id, label: lockedLabel(interactionLabel('tree', name), locked), pos: new Vector3(p.x, p.y, p.z), reach: 1.6, locked });
  }
  for (const r of state.rocks) {
    const p = rockPlacement(r, state.seed);
    if (!near(p.x, p.z)) continue;
    const locked = !regionUnlockedAt(state, map, r.i, r.j);
    out.push({ kind: 'rock', id: r.id, label: lockedLabel(interactionLabel('rock', T.rockName), locked), pos: new Vector3(p.x, p.y, p.z), reach: 0.85 * r.size + 1.1, locked });
  }
  for (const b of state.buildings) {
    if (b.type !== 'field' || !b.crop || b.crop.growth < 1) continue;
    const def = BUILDINGS[b.type];
    const [w, d] = footprint(def, b.rot);
    const half = (Math.max(w, d) * TILE) / 2;
    const p = buildingPlacement(b, state.seed);
    if (!near(p.x, p.z, half)) continue;
    const name = CROPS[b.crop.id]?.name ?? def.name;
    out.push({ kind: 'field', id: b.id, label: interactionLabel('field', name), pos: new Vector3(p.x, p.y, p.z), reach: half * Math.SQRT2 + 1.2 });
  }
  return out;
}

/** führt die Aktion eines Ziels aus; null, wenn diese Art (noch) nichts auslöst */
export function performInteraction(game: Game, it: Interaction): ActionResult | null {
  const id = Number(it.id);
  switch (it.kind) {
    case 'tree':
      return game.dispatch({ type: 'fellTree', treeId: id });
    case 'rock':
      return game.dispatch({ type: 'mineRock', rockId: id });
    case 'field':
      return game.dispatch({ type: 'harvestField', buildingId: id });
    default:
      return null;
  }
}
