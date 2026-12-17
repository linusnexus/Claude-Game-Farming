// Wegsuche auf dem Kachel-Raster (A*, acht Richtungen). Die Kostenfunktion sagt, was ein Feld kostet:
// Wege billig (< 1), Wiese 1, Unterholz teurer; nicht endlich oder ≤ 0 heißt gesperrt (Wasser, Gebäude, Fels).
// Schräg geht es nur, wenn beide angrenzenden Felder frei sind – niemand schneidet Ecken über Wasser.
import { GRID } from '../../core/worldgen';

export type Tile = [number, number];
export type CostFn = (i: number, j: number) => number;

export interface PathOptions {
  /** Rastergröße (Standard 64) */
  size?: number;
  /** kleinste vorkommende Feldkosten: hält die Schätzung zulässig (Standard 0.25) */
  minCost?: number;
  /** höchstens so viele Felder untersuchen (Standard: alle) */
  maxNodes?: number;
}

const SQRT2 = Math.SQRT2;
const DIRS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

function open(cost: CostFn, i: number, j: number, n: number): boolean {
  if (i < 0 || j < 0 || i >= n || j >= n) return false;
  const c = cost(i, j);
  return Number.isFinite(c) && c > 0;
}

/** Binärer Min-Heap über Feld-Indizes mit Prioritäten (veraltete Einträge werden beim Herausnehmen übersprungen) */
class Heap {
  private idx: number[] = [];
  private pri: number[] = [];
  get size(): number {
    return this.idx.length;
  }
  push(i: number, p: number): void {
    const a = this.idx;
    const q = this.pri;
    a.push(i);
    q.push(p);
    let c = a.length - 1;
    while (c > 0) {
      const parent = (c - 1) >> 1;
      if (q[parent] <= q[c]) break;
      [a[parent], a[c]] = [a[c], a[parent]];
      [q[parent], q[c]] = [q[c], q[parent]];
      c = parent;
    }
  }
  pop(): number {
    const a = this.idx;
    const q = this.pri;
    const top = a[0];
    const li = a.pop()!;
    const lp = q.pop()!;
    if (a.length > 0) {
      a[0] = li;
      q[0] = lp;
      let c = 0;
      for (;;) {
        const l = 2 * c + 1;
        const r = l + 1;
        let m = c;
        if (l < a.length && q[l] < q[m]) m = l;
        if (r < a.length && q[r] < q[m]) m = r;
        if (m === c) break;
        [a[m], a[c]] = [a[c], a[m]];
        [q[m], q[c]] = [q[c], q[m]];
        c = m;
      }
    }
    return top;
  }
}

/**
 * Billigster Weg von `from` nach `to` als Feldfolge (beide eingeschlossen); [] wenn es keinen gibt
 * (Ziel unerreichbar, Start oder Ziel gesperrt oder außerhalb des Rasters).
 */
export function findPath(cost: CostFn, from: Tile, to: Tile, opts: PathOptions = {}): Tile[] {
  const n = opts.size ?? GRID;
  const [si, sj] = from;
  const [ti, tj] = to;
  if (!open(cost, si, sj, n) || !open(cost, ti, tj, n)) return [];
  if (si === ti && sj === tj) return [[si, sj]];
  const minCost = opts.minCost ?? 0.25;
  const maxNodes = opts.maxNodes ?? n * n;
  const g = new Float64Array(n * n).fill(Infinity);
  const came = new Int32Array(n * n).fill(-1);
  const closed = new Uint8Array(n * n);
  const h = (i: number, j: number) => {
    const dx = Math.abs(i - ti);
    const dy = Math.abs(j - tj);
    return (Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy)) * minCost;
  };
  const start = sj * n + si;
  const goal = tj * n + ti;
  g[start] = 0;
  const heap = new Heap();
  heap.push(start, h(si, sj));
  let seen = 0;
  while (heap.size > 0) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goal) break;
    if (++seen > maxNodes) return [];
    const ci = cur % n;
    const cj = (cur - ci) / n;
    for (const [di, dj] of DIRS) {
      const ni = ci + di;
      const nj = cj + dj;
      if (!open(cost, ni, nj, n)) continue;
      const diag = di !== 0 && dj !== 0;
      if (diag && (!open(cost, ci + di, cj, n) || !open(cost, ci, cj + dj, n))) continue;
      const k = nj * n + ni;
      if (closed[k]) continue;
      const step = (diag ? SQRT2 : 1) * (cost(ni, nj) + cost(ci, cj)) * 0.5;
      const ng = g[cur] + step;
      if (ng < g[k]) {
        g[k] = ng;
        came[k] = cur;
        heap.push(k, ng + h(ni, nj));
      }
    }
  }
  if (!closed[goal]) return [];
  const out: Tile[] = [];
  for (let k = goal; k !== -1; k = came[k]) out.push([k % n, Math.floor(k / n)]);
  return out.reverse();
}

/** Nächstes begehbare Feld (ringförmig gesucht, höchstens `radius` Felder entfernt), sonst null */
export function nearestPassable(cost: CostFn, at: Tile, radius = 12, size = GRID): Tile | null {
  const [ai, aj] = at;
  for (let r = 0; r <= radius; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        if (open(cost, ai + di, aj + dj, size)) return [ai + di, aj + dj];
      }
  return null;
}
