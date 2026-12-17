// Gebäude-Schau für ?dev=buildings: ein Tal ohne Bäume und Felsen, in dem jedes Gebäude in mehreren Optik-Stufen
// steht (Deko einmal), dazu eine Baustelle, ein Ausbau und Felder mit Pflanzen in allen Wachstumsstufen.
// Nur zum Anschauen und für Bildschirmfotos: das Spiel dazu läuft schreibgeschützt und speichert nichts.
import { EPOCH } from '../core/clock';
import { createBuilding } from '../core/buildingState';
import { newGame } from '../core/newgame';
import { buildOccupancy, canPlaceAt, footprint } from '../core/placement';
import type { Building, GameState } from '../core/types';
import { GRID, generateWorld, type WorldMap } from '../core/worldgen';
import { BUILDINGS, BUILDING_LIST } from '../data/buildings';
import { CROP_LIST } from '../data/crops';
import { REGION_LIST } from '../data/regions';

/** Stufen, in denen jedes Gebäude (außer Deko) gezeigt wird: Optik-Stufen 0, 2, 4 und 8 */
export const SHOWCASE_LEVELS = [1, 10, 50, 1000];

/** Wie weit die Suche nach einem freien Platz vom Dorfplatz aus geht (Kacheln) */
const SEARCH = 40;

/** Ist der Ring um den Grundriss frei von Gebäuden? (damit die Modelle einzeln zu sehen sind) */
function ringFree(occ: Int32Array, i: number, j: number, w: number, d: number): boolean {
  for (let y = j - 1; y <= j + d; y++)
    for (let x = i - 1; x <= i + w; x++) {
      if (x < 0 || y < 0 || x >= GRID || y >= GRID) continue;
      if (occ[y * GRID + x] > 0) return false;
    }
  return true;
}

/** Nächsten freien Platz zum Dorfplatz suchen, ringförmig nach außen */
function findSpot(s: GameState, map: WorldMap, occ: Int32Array, type: string): [number, number] | null {
  const def = BUILDINGS[type];
  const [w, d] = footprint(def, 0);
  // Einzigartige Gebäude (Rathaus) dürfen hier mehrfach stehen: nur Gelände und Belegung zählen
  const alone = { ...s, buildings: [] };
  for (let r = 0; r <= SEARCH; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = map.start.i + di - Math.floor(w / 2);
        const j = map.start.j + dj - Math.floor(d / 2);
        if (!ringFree(occ, i, j, w, d)) continue;
        if (canPlaceAt(alone, map, occ, type, i, j, 0, { skipUnlock: true }).ok) return [i, j];
      }
  return null;
}

/** Gebäude-Schau mit festem Seed (gleiche Schau bei jedem Aufruf) */
export function buildShowcase(seed = 4711): GameState {
  const s = newGame({ playerName: 'Schau', villageName: 'Gebäude-Schau', seed, now: EPOCH });
  const map = generateWorld(seed);
  s.trees = [];
  s.rocks = [];
  s.buildings = [];
  s.regions = REGION_LIST.map((r) => r.id);
  const occ = buildOccupancy(s);
  const add = (type: string, level: number, construction: Building['construction'] = null): Building | null => {
    const spot = findSpot(s, map, occ, type);
    if (!spot) return null;
    const b = createBuilding(s.nextId++, type, spot[0], spot[1], 0, construction, null);
    b.level = level;
    if (construction) b.status = 'constructing';
    s.buildings.push(b);
    const [w, d] = footprint(BUILDINGS[type], 0);
    for (let y = b.j; y < b.j + d; y++) for (let x = b.i; x < b.i + w; x++) occ[y * GRID + x] = b.id;
    return b;
  };
  // Große Gebäude zuerst (nah am Dorfplatz), dann die kleinen, Deko zuletzt
  const types = BUILDING_LIST.filter((d) => !d.tree);
  const area = (id: string) => BUILDINGS[id].size[0] * BUILDINGS[id].size[1];
  const main = types.filter((d) => d.category !== 'decoration').sort((a, b) => area(b.id) - area(a.id));
  let field = 0;
  for (const def of main)
    for (const level of SHOWCASE_LEVELS) {
      const b = add(def.id, Math.min(level, def.maxLevel));
      if (b && def.id === 'field') {
        // Felder: reihum Sorten in allen vier Wachstumsstufen
        const crop = CROP_LIST[field % CROP_LIST.length];
        b.crop = { id: crop.id, growth: [0.1, 0.4, 0.65, 1][field % 4] };
        field++;
      }
    }
  for (let n = 0; n < CROP_LIST.length; n++) {
    const b = add('field', 1);
    if (!b) break;
    b.crop = { id: CROP_LIST[(field + n) % CROP_LIST.length].id, growth: [1, 0.65, 0.4, 0.1][n % 4] };
  }
  add('bakery', 1, { kind: 'build', remaining: 600, total: 1200 });
  add('house', 10, { kind: 'upgrade', remaining: 600, total: 1200 });
  for (const def of types) if (def.category === 'decoration') add(def.id, 1);
  return s;
}
