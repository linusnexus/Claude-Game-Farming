import { describe, expect, it } from 'vitest';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { migrate, serialize } from '../../src/core/save';
import { buildOccupancy, canPlaceAt, footprint } from '../../src/core/placement';
import { GRID, generateWorld, inGrid, TileKind } from '../../src/core/worldgen';
import { BUILDINGS } from '../../src/data';
import { doorTile, ensurePlaza, plazaCenter, trailTiles } from '../../src/core/village';
import { buildCostGrid } from '../../src/world/characters/routine';
import type { Building, GameState } from '../../src/core/types';

const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);
const SEEDS = [42, 4711, 7, 123, 99_001];

function fresh(seed: number): GameState {
  return newGame({ playerName: 'Lina', villageName: 'Sonnental', seed, now: T0 });
}

function center(b: Building): [number, number] {
  const [w, d] = footprint(BUILDINGS[b.type], b.rot);
  return [b.i + w / 2, b.j + d / 2];
}

/** Blickrichtung der Tür in Kachel-Achsen: rot 0 → +z, 1 → −x, 2 → −z, 3 → +x */
function forward(rot: number): [number, number] {
  return [[0, 1], [-1, 0], [0, -1], [1, 0]][rot] as [number, number];
}

function plazaTiles(state: GameState): Set<number> {
  const p = state.buildings.find((b) => b.type === 'plaza');
  const out = new Set<number>();
  if (!p) return out;
  const [w, d] = footprint(BUILDINGS.plaza, p.rot);
  for (let j = p.j; j < p.j + d; j++) for (let i = p.i; i < p.i + w; i++) out.add(j * GRID + i);
  return out;
}

describe('Dorfplatz als natürliches Zentrum', () => {
  it.each(SEEDS)('neue Partie (Seed %i): genau ein Platz, Dorfhalle und Häuser stehen am Platz mit Tür zum Platz', (seed) => {
    const s = fresh(seed);
    expect(s.buildings.filter((b) => b.type === 'plaza')).toHaveLength(1);
    const c = plazaCenter(s);
    expect(c).not.toBeNull();
    for (const b of s.buildings.filter((x) => x.type === 'townhall' || x.type === 'house')) {
      const [bx, bz] = center(b);
      const dx = c!.i + 0.5 - bx;
      const dz = c!.j + 0.5 - bz;
      expect(Math.hypot(dx, dz), `${b.type} zu weit vom Platz`).toBeLessThanOrEqual(7);
      const [fx, fz] = forward(b.rot);
      expect(fx * dx + fz * dz, `${b.type} (rot ${b.rot}) schaut nicht zum Platz`).toBeGreaterThan(0);
    }
  });

  it('der Platz ist einzigartig und bleibt stehen', () => {
    const g = new Game(fresh(42));
    const map = generateWorld(42);
    const occ = buildOccupancy(g.state);
    const r = canPlaceAt(g.state, map, occ, 'plaza', 2, 2, 0, { skipUnlock: true });
    expect(r.ok).toBe(false);
    const plaza = g.state.buildings.find((b) => b.type === 'plaza')!;
    const res = g.dispatch({ type: 'demolishBuilding', id: plaza.id });
    expect(res.ok).toBe(false);
    expect(g.state.buildings.some((b) => b.id === plaza.id)).toBe(true);
  });

  it('Platz und Trampelpfade sind begehbar und billig', () => {
    const s = fresh(4711);
    const map = generateWorld(4711);
    const cost = buildCostGrid(map, s);
    const c = plazaCenter(s)!;
    for (const k of plazaTiles(s)) {
      // die Mitte (Linde mit Rundbank) ist erreichbar, aber teurer – man geht außen herum
      if (k === c.j * GRID + c.i) expect(Number.isFinite(cost[k])).toBe(true);
      else expect(cost[k]).toBeLessThanOrEqual(0.4);
    }
    const trails = trailTiles(s, map);
    expect(trails.size).toBeGreaterThan(0);
    for (const k of trails) {
      expect(cost[k]).toBeLessThan(1);
      expect(map.tiles[k]).not.toBe(TileKind.Water);
    }
  });

  it.each(SEEDS)('Trampelpfade verbinden jede Tür mit dem Platz (Seed %i)', (seed) => {
    const s = fresh(seed);
    const map = generateWorld(seed);
    const trails = trailTiles(s, map);
    const plaza = plazaTiles(s);
    const occ = buildOccupancy(s);
    for (const k of trails) expect(occ[k] <= 0 || s.buildings.find((b) => b.id === occ[k])?.type.startsWith('path')).toBe(true);
    // Fläche aus Platz + Pfaden, 8er-Nachbarschaft
    const walk = new Set([...plaza, ...trails]);
    const seen = new Set<number>();
    const queue = [...plaza];
    for (const k of queue) seen.add(k);
    while (queue.length) {
      const k = queue.pop()!;
      const i = k % GRID;
      const j = (k - i) / GRID;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const n = (j + dj) * GRID + (i + di);
          if (!inGrid(i + di, j + dj) || seen.has(n) || !walk.has(n)) continue;
          seen.add(n);
          queue.push(n);
        }
    }
    for (const b of s.buildings.filter((x) => x.type === 'townhall' || x.type === 'house')) {
      const d = doorTile(b);
      const k = d.j * GRID + d.i;
      const touches = [-1, 0, 1].some((dj) => [-1, 0, 1].some((di) => seen.has((d.j + dj) * GRID + d.i + di)));
      expect(seen.has(k) || touches, `${b.type} ${b.id}: Tür ${d.i},${d.j} ohne Pfad zum Platz`).toBe(true);
    }
  });

  it('deterministisch', () => {
    const a = fresh(7);
    const b = fresh(7);
    expect(a.buildings.map((x) => [x.type, x.i, x.j, x.rot])).toEqual(b.buildings.map((x) => [x.type, x.i, x.j, x.rot]));
    expect([...trailTiles(a, generateWorld(7))]).toEqual([...trailTiles(b, generateWorld(7))]);
  });

  it('Migration: alte Spielstände bekommen den Platz vor der Dorfhalle', () => {
    const s = fresh(42);
    const old = JSON.parse(serialize(s)) as Record<string, unknown> & { buildings: Building[] };
    old.version = 1;
    old.buildings = old.buildings.filter((b) => b.type !== 'plaza');
    const m = migrate(old);
    const plazas = m.buildings.filter((b) => b.type === 'plaza');
    expect(plazas).toHaveLength(1);
    const th = m.buildings.find((b) => b.type === 'townhall')!;
    const [tx, tz] = center(th);
    const [px, pz] = center(plazas[0]);
    expect(Math.hypot(px - tx, pz - tz)).toBeLessThanOrEqual(10);
    // keine Überlappung mit anderem
    const occ = buildOccupancy({ ...m, buildings: m.buildings.filter((b) => b.type !== 'plaza') });
    const [w, d] = footprint(BUILDINGS.plaza, plazas[0].rot);
    for (let j = plazas[0].j; j < plazas[0].j + d; j++) for (let i = plazas[0].i; i < plazas[0].i + w; i++) expect(occ[j * GRID + i]).toBe(0);
  });

  it('ensurePlaza legt keinen zweiten Platz an', () => {
    const s = fresh(42);
    expect(ensurePlaza(s, generateWorld(42))).toBe(false);
    expect(s.buildings.filter((b) => b.type === 'plaza')).toHaveLength(1);
  });
});
