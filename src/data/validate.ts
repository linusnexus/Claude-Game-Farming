import { ACHIEVEMENTS } from './achievements';
import { BUILDINGS, BUILDING_LIST } from './buildings';
import { CHARACTERS, TRAITS } from './characters';
import { CROPS, CROP_LIST } from './crops';
import { GOAL_TEMPLATES, isKnownStat } from './goals';
import { ORDER_POOL } from './orders';
import { RECIPES, RECIPE_LIST } from './recipes';
import { REGION_LIST } from './regions';
import { RESOURCES, RESOURCE_LIST } from './resources';
import { SKILLS, SKILL_IDS } from './skills';
import { SPECIES_LIST } from './species';
import { TREE_SPECIES } from './trees';
import { WISH_TEMPLATES } from './wishes';

type Extra = () => string[];
const extraValidators: Extra[] = [];

/** Weitere Inhaltsbereiche (Forschung, Story) registrieren ihre Prüfungen hier. */
export function registerValidator(fn: Extra): void {
  extraValidators.push(fn);
}

function dupes(ids: string[], label: string, errors: string[]): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) errors.push(`${label}: doppelte ID ${id}`);
    seen.add(id);
  }
}

function checkCost(cost: Record<string, number | undefined>, where: string, errors: string[]): void {
  for (const [id, n] of Object.entries(cost)) {
    if (!RESOURCES[id]) errors.push(`${where}: unbekannte Ressource ${id}`);
    if (typeof n !== 'number' || !(n >= 0)) errors.push(`${where}: ungültige Menge für ${id}`);
  }
}

/** Prüft eine Statistik-ID (für Ziele, Erfolge und Story-Ziele); null = in Ordnung. */
export function statError(stat: string): string | null {
  if (!isKnownStat(stat)) return `unbekannte Statistik ${stat}`;
  const colon = stat.indexOf(':');
  if (colon < 0) return null;
  const prefix = stat.slice(0, colon);
  const id = stat.slice(colon + 1);
  const known = prefix === 'harvest' ? !!CROPS[id] : prefix === 'built' ? !!BUILDINGS[id] : !!RESOURCES[id];
  return known ? null : `unbekannte ID in Statistik ${stat}`;
}

/** Prüft alle Querverweise der Inhalts-Datenbank. Leeres Ergebnis = alles in Ordnung. */
export function validateContent(): string[] {
  const errors: string[] = [];
  dupes(RESOURCE_LIST.map((r) => r.id), 'Ressourcen', errors);
  dupes(BUILDING_LIST.map((b) => b.id), 'Gebäude', errors);
  dupes(RECIPE_LIST.map((r) => r.id), 'Rezepte', errors);
  dupes(CROP_LIST.map((c) => c.id), 'Pflanzen', errors);
  dupes(SPECIES_LIST.map((s) => s.id), 'Arten', errors);
  dupes(GOAL_TEMPLATES.map((g) => g.id), 'Ziele', errors);
  dupes(ACHIEVEMENTS.map((a) => a.id), 'Erfolge', errors);
  dupes(WISH_TEMPLATES.map((w) => w.id), 'Wünsche', errors);

  for (const r of RECIPE_LIST) {
    const b = BUILDINGS[r.building];
    if (!b) errors.push(`Rezept ${r.id}: unbekanntes Gebäude ${r.building}`);
    else if (!b.recipes.includes(r.id)) errors.push(`Rezept ${r.id}: fehlt in ${b.id}.recipes`);
    if (!(r.time > 0)) errors.push(`Rezept ${r.id}: Zeit muss > 0 sein`);
    if (Object.keys(r.outputs).length === 0) errors.push(`Rezept ${r.id}: keine Ausgabe`);
    checkCost(r.inputs, `Rezept ${r.id} (Eingabe)`, errors);
    checkCost(r.outputs, `Rezept ${r.id} (Ausgabe)`, errors);
  }

  for (const b of BUILDING_LIST) {
    for (const rid of b.recipes) if (!RECIPES[rid]) errors.push(`Gebäude ${b.id}: unbekanntes Rezept ${rid}`);
    if (!(b.size[0] >= 1 && b.size[1] >= 1)) errors.push(`Gebäude ${b.id}: ungültige Größe`);
    if (b.tree && !TREE_SPECIES[b.tree]) errors.push(`Gebäude ${b.id}: unbekannte Baumart ${b.tree}`);
    if (!SKILLS[b.skill]) errors.push(`Gebäude ${b.id}: unbekannte Fähigkeit ${b.skill}`);
    checkCost(b.cost, `Gebäude ${b.id}`, errors);
  }

  for (const c of CROP_LIST) {
    if (!RESOURCES[c.resource]) errors.push(`Pflanze ${c.id}: unbekannte Ressource ${c.resource}`);
    if (!(c.growTime > 0)) errors.push(`Pflanze ${c.id}: Wachstumszeit muss > 0 sein`);
    if (c.seasons.length === 0) errors.push(`Pflanze ${c.id}: keine Jahreszeit`);
    checkCost(c.seedCost, `Pflanze ${c.id}`, errors);
  }

  if (SKILL_IDS.length !== 14) errors.push('Es müssen 14 Fähigkeiten sein');
  for (const id of SKILL_IDS) if (!SKILLS[id]) errors.push(`Fähigkeit ${id} fehlt`);

  for (const r of REGION_LIST) {
    const [i0, j0, i1, j1] = r.rect;
    if (i0 < 0 || j0 < 0 || i1 > 63 || j1 > 63 || i0 > i1 || j0 > j1) errors.push(`Region ${r.id}: ungültiges Rechteck`);
    if (r.unlock.cost) checkCost(r.unlock.cost, `Region ${r.id}`, errors);
  }

  for (const s of SPECIES_LIST) {
    if (s.hours[0] < 0 || s.hours[1] > 24) errors.push(`Art ${s.id}: ungültige Uhrzeit`);
    if (s.seasons.length === 0) errors.push(`Art ${s.id}: keine Jahreszeit`);
  }

  const traitIds = new Set(TRAITS.map((t) => t.id));
  for (const c of Object.values(CHARACTERS)) {
    for (const t of c.traits ?? []) if (!traitIds.has(t)) errors.push(`Figur ${c.id}: unbekannte Eigenschaft ${t}`);
    if (c.favoriteFood && !RESOURCES[c.favoriteFood]?.food) errors.push(`Figur ${c.id}: Lieblingsessen ist kein Essen`);
  }

  for (const o of ORDER_POOL) if (!RESOURCES[o.resource]) errors.push(`Auftrag: unbekannte Ressource ${o.resource}`);
  for (const w of WISH_TEMPLATES) {
    for (const o of w.options ?? []) if (!RESOURCES[o]) errors.push(`Wunsch ${w.id}: unbekannte Ressource ${o}`);
    if (w.target && !BUILDINGS[w.target]) errors.push(`Wunsch ${w.id}: unbekanntes Ziel ${w.target}`);
  }
  for (const c of Object.values(CROPS)) if (!c.look) errors.push(`Pflanze ${c.id}: Darstellung fehlt`);

  for (const t of GOAL_TEMPLATES) {
    const e = statError(t.stat);
    if (e) errors.push(`Ziel ${t.id}: ${e}`);
  }
  for (const a of ACHIEVEMENTS) {
    const e = statError(a.stat);
    if (e) errors.push(`Erfolg ${a.id}: ${e}`);
  }

  for (const fn of extraValidators) errors.push(...fn());
  return errors;
}
