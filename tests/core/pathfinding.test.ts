import { describe, expect, it } from 'vitest';
import { findPath, nearestPassable, type Tile } from '../../src/world/characters/pathfinding';

const N = 64;

/** Kostenfeld aus einer Karte: '#' Wasser (gesperrt), '=' Weg (billig), sonst Wiese */
function grid(rows: string[]): (i: number, j: number) => number {
  return (i, j) => {
    const ch = rows[j]?.[i] ?? '.';
    if (ch === '#') return Infinity;
    if (ch === '=') return 0.3;
    return 1;
  };
}

/** Jeder Schritt geht zu einem Nachbarfeld (auch schräg), nie durch gesperrte Felder */
function expectValid(path: Tile[], cost: (i: number, j: number) => number, from: Tile, to: Tile) {
  expect(path[0]).toEqual(from);
  expect(path[path.length - 1]).toEqual(to);
  for (let k = 0; k < path.length; k++) {
    const [i, j] = path[k];
    expect(Number.isFinite(cost(i, j)), `Feld ${i},${j} ist gesperrt`).toBe(true);
    if (k === 0) continue;
    const [pi, pj] = path[k - 1];
    expect(Math.max(Math.abs(i - pi), Math.abs(j - pj))).toBe(1);
    // schräg nur, wenn beide Ecken frei sind (keine Abkürzung über Wasser-Ecken)
    if (i !== pi && j !== pj) {
      expect(Number.isFinite(cost(i, pj)) && Number.isFinite(cost(pi, j))).toBe(true);
    }
  }
}

describe('Wegsuche (A*)', () => {
  it('findet einen Weg um einen Fluss herum (nur an einer Furt passierbar)', () => {
    // Fluss bei i = 10 über die ganze Höhe, nur bei j = 50 eine Furt
    const cost = (i: number, j: number) => (i === 10 && j !== 50 ? Infinity : 1);
    const from: Tile = [5, 20];
    const to: Tile = [15, 20];
    const path = findPath(cost, from, to);
    expect(path.length).toBeGreaterThan(0);
    expectValid(path, cost, from, to);
    expect(path.some(([i, j]) => i === 10 && j === 50)).toBe(true);
  });

  it('bevorzugt Wege, auch wenn sie länger sind', () => {
    // gerade Strecke über Wiese (Kosten 20) gegen Umweg über einen Weg in Zeile 8 (deutlich billiger)
    const rows: string[] = [];
    for (let j = 0; j < N; j++) rows.push(j === 8 ? '='.repeat(N) : '.'.repeat(N));
    const cost = grid(rows);
    const from: Tile = [5, 5];
    const to: Tile = [25, 5];
    const path = findPath(cost, from, to);
    expectValid(path, cost, from, to);
    const onRoad = path.filter(([, j]) => j === 8).length;
    expect(onRoad).toBeGreaterThanOrEqual(12);
  });

  it('gibt [] zurück, wenn das Ziel unerreichbar ist', () => {
    // Ziel auf einer Insel, ringsum Wasser
    const cost = (i: number, j: number) => (Math.max(Math.abs(i - 30), Math.abs(j - 30)) === 2 ? Infinity : 1);
    expect(findPath(cost, [5, 5], [30, 30])).toEqual([]);
    // gesperrtes Start- oder Zielfeld
    const wall = (i: number) => (i === 7 ? Infinity : 1);
    expect(findPath(wall, [7, 3], [20, 3])).toEqual([]);
    expect(findPath(wall, [3, 3], [7, 3])).toEqual([]);
    // außerhalb des Rasters
    expect(findPath(() => 1, [3, 3], [70, 3])).toEqual([]);
  });

  it('Start gleich Ziel: ein Feld', () => {
    expect(findPath(() => 1, [4, 4], [4, 4])).toEqual([[4, 4]]);
  });

  it('nearestPassable findet das nächste freie Feld (oder null)', () => {
    const cost = (i: number, j: number) => (i >= 10 && i <= 12 && j >= 10 && j <= 12 ? Infinity : 1);
    const t = nearestPassable(cost, [11, 11]);
    expect(t).not.toBeNull();
    expect(Number.isFinite(cost(t![0], t![1]))).toBe(true);
    expect(Math.max(Math.abs(t![0] - 11), Math.abs(t![1] - 11))).toBe(2);
    expect(nearestPassable(cost, [3, 3])).toEqual([3, 3]);
    expect(nearestPassable(() => Infinity, [3, 3], 4)).toBeNull();
  });
});
