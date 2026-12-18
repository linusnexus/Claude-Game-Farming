// Streaming der großen Welt in Blöcken zu 256 u: hält um die Figur alle Blöcke im Radius in der passenden Detailstufe,
// baut je Bild nur innerhalb eines Zeitbudgets (nächste Blöcke zuerst) und gibt Blöcke außerhalb des Radius frei.
// Ein Block wechselt die Detailstufe ohne Lücke: der alte bleibt sichtbar, bis der neue fertig ist.
import { CHUNK, CHUNKS_PER_SIDE, WORLD_HALF } from '../../core/worldmap/WorldGen';

export interface StreamChunk {
  readonly cx: number;
  readonly cz: number;
  readonly lod: number;
  readonly ready: boolean;
  /** Arbeitet bis zur Frist (gleiche Uhr wie `now`) und meldet, ob der Block fertig ist */
  build(deadline: number, now: () => number): boolean;
  dispose(): void;
}

export interface ChunkManagerOptions<C extends StreamChunk> {
  /** Radius in Blöcken (Abstand zur Blockmitte) */
  radius: number;
  /** Detailstufe nach Abstand in Blöcken (0 = am feinsten) */
  lodFor(dist: number): number;
  create(cx: number, cz: number, lod: number): C;
  /** Zeitbudget je update in ms */
  budgetMs: number;
  now?: () => number;
  /** ein Block wird sichtbar (er ersetzt dabei ggf. seinen Vorgänger, der danach onHide bekommt) */
  onShow?(chunk: C): void;
  onHide?(chunk: C): void;
}

/** Blöcke außerhalb von Radius + HYSTERESIS werden freigegeben (kein Flackern an der Grenze) */
const HYSTERESIS = 0.75;

/** Mittelpunkt eines Blocks in Weltkoordinaten */
export function chunkCenter(cx: number, cz: number): { x: number; z: number } {
  return { x: (cx + 0.5) * CHUNK - WORLD_HALF, z: (cz + 0.5) * CHUNK - WORLD_HALF };
}

interface Entry<C> {
  cx: number;
  cz: number;
  current: C | null;
  pending: C | null;
  dist: number;
}

export class ChunkManager<C extends StreamChunk> {
  private readonly entries = new Map<number, Entry<C>>();
  private readonly opts: ChunkManagerOptions<C>;
  private readonly now: () => number;
  private budget: number;

  constructor(opts: ChunkManagerOptions<C>) {
    this.opts = opts;
    this.now = opts.now ?? (() => performance.now());
    this.budget = opts.budgetMs;
  }

  /** sichtbare (fertige) Blöcke */
  get loaded(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.current) n++;
    return n;
  }

  /** Blöcke im Speicher (sichtbar oder im Bau) */
  get alive(): number {
    let n = 0;
    for (const e of this.entries.values()) n += (e.current ? 1 : 0) + (e.pending ? 1 : 0);
    return n;
  }

  /** noch zu bauende Blöcke */
  get pending(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.pending) n++;
    return n;
  }

  visible(): C[] {
    const out: C[] = [];
    for (const e of this.entries.values()) if (e.current) out.push(e.current);
    return out;
  }

  setBudget(ms: number): void {
    this.budget = ms;
  }

  /** `pos` in Weltkoordinaten */
  update(pos: { x: number; z: number }): void {
    const { radius } = this.opts;
    const pcx = (pos.x + WORLD_HALF) / CHUNK;
    const pcz = (pos.z + WORLD_HALF) / CHUNK;
    const reach = Math.ceil(radius + HYSTERESIS + 1);
    const c0x = Math.max(0, Math.floor(pcx) - reach);
    const c1x = Math.min(CHUNKS_PER_SIDE - 1, Math.floor(pcx) + reach);
    const c0z = Math.max(0, Math.floor(pcz) - reach);
    const c1z = Math.min(CHUNKS_PER_SIDE - 1, Math.floor(pcz) + reach);
    // Abstände auffrischen, Freigabe außerhalb
    for (const [key, e] of this.entries) {
      e.dist = Math.hypot(e.cx + 0.5 - pcx, e.cz + 0.5 - pcz);
      if (e.dist > radius + HYSTERESIS) {
        this.release(e);
        this.entries.delete(key);
      } else if (e.dist > radius && e.pending) {
        // knapp draußen: was steht, bleibt; neu gebaut wird hier nichts mehr
        e.pending.dispose();
        e.pending = null;
      }
    }
    // gewünschte Blöcke und Stufen
    for (let cz = c0z; cz <= c1z; cz++)
      for (let cx = c0x; cx <= c1x; cx++) {
        const dist = Math.hypot(cx + 0.5 - pcx, cz + 0.5 - pcz);
        if (dist > radius) continue;
        const key = cz * CHUNKS_PER_SIDE + cx;
        let e = this.entries.get(key);
        if (!e) {
          e = { cx, cz, current: null, pending: null, dist };
          this.entries.set(key, e);
        }
        const lod = this.opts.lodFor(dist);
        if (e.current?.lod === lod) {
          if (e.pending) {
            e.pending.dispose();
            e.pending = null;
          }
        } else if (e.pending?.lod !== lod) {
          e.pending?.dispose();
          e.pending = this.opts.create(cx, cz, lod);
        }
      }
    // bauen, nächste zuerst, bis das Budget verbraucht ist
    const deadline = this.now() + this.budget;
    const queue = [...this.entries.values()].filter((e) => e.pending).sort((a, b) => a.dist - b.dist);
    for (const e of queue) {
      if (this.now() >= deadline) break;
      const p = e.pending!;
      if (p.build(deadline, this.now)) {
        const old = e.current;
        e.current = p;
        e.pending = null;
        this.opts.onShow?.(p);
        if (old) {
          this.opts.onHide?.(old);
          old.dispose();
        }
      }
    }
  }

  dispose(): void {
    for (const e of this.entries.values()) this.release(e);
    this.entries.clear();
  }

  private release(e: Entry<C>): void {
    if (e.current) {
      this.opts.onHide?.(e.current);
      e.current.dispose();
      e.current = null;
    }
    if (e.pending) {
      e.pending.dispose();
      e.pending = null;
    }
  }
}
