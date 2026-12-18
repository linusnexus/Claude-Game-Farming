// Grundstücke der gemeinsamen Welt: Ringe um die Schlossstadt in der Weltmitte. Jedes Grundstück ist ein Dorftal
// (das 64×64-Raster des Spiels), umgeben von sanften Hügeln. Reine Geometrie, ohne Höhenfunktion.

export interface PlotRing {
  radius: number;
  count: number;
  /** Winkel des ersten Grundstücks (0 = Osten, π/2 = Süden) */
  phase: number;
}

export const PLOT_RINGS: readonly PlotRing[] = [
  { radius: 950, count: 12, phase: Math.PI / 2 },
  { radius: 1450, count: 18, phase: Math.PI / 2 + Math.PI / 18 },
  { radius: 1950, count: 24, phase: Math.PI / 2 },
];

export const PLOT_COUNT = PLOT_RINGS.reduce((s, r) => s + r.count, 0);

/** Das eigene Dorf liegt hier, bis der Mehrspieler-Dienst Grundstücke vergibt: im ersten Ring südlich der Mitte. */
export const HOME_PLOT = 0;

/** Bis hierhin (Abstand vom Talrand + 8) ist das Grundstück Tal mit Hügelfuß, danach Übergang ins Umland */
export const PLOT_INNER = 90;
export const PLOT_OUTER = 230;

interface Origin {
  x: number;
  z: number;
}

const ORIGINS: Origin[] = [];
const RING_START: number[] = [];
for (const ring of PLOT_RINGS) {
  RING_START.push(ORIGINS.length);
  for (let k = 0; k < ring.count; k++) {
    const a = ring.phase + (k / ring.count) * Math.PI * 2;
    ORIGINS.push({ x: Math.round(Math.cos(a) * ring.radius), z: Math.round(Math.sin(a) * ring.radius) });
  }
}

/** Mittelpunkt des Grundstücks (Mitte seines Dorfrasters) in Weltkoordinaten */
export function plotOrigin(index: number): { x: number; z: number } {
  const o = ORIGINS[index];
  if (!o) throw new Error(`Grundstück ${index} gibt es nicht`);
  return { x: o.x, z: o.z };
}

/** Positiver Abstand außerhalb des Talbeckens (abgerundetes Rechteck um die Rastermitte), negativ innen */
export function plotEdgeDistance(dx: number, dz: number): number {
  const hx = 62;
  const hz = 62;
  const rr = 24;
  const qx = Math.abs(dx) - (hx - rr);
  const qz = Math.abs(dz) - (hz - rr);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - rr;
}

/**
 * Die Grundstücke, die einen Punkt beeinflussen können: je Ring die zwei Nachbarn im Winkel.
 * `visit(index, dx, dz)` bekommt den Versatz vom Grundstücksmittelpunkt.
 */
export function forNearbyPlots(x: number, z: number, maxDist: number, visit: (index: number, dx: number, dz: number) => void): void {
  const r = Math.hypot(x, z);
  const a = Math.atan2(z, x);
  for (let k = 0; k < PLOT_RINGS.length; k++) {
    const ring = PLOT_RINGS[k];
    if (Math.abs(r - ring.radius) > maxDist) continue;
    const f = ((a - ring.phase) / (Math.PI * 2)) * ring.count;
    const j0 = Math.floor(f);
    for (const j of [j0, j0 + 1]) {
      const idx = RING_START[k] + (((j % ring.count) + ring.count) % ring.count);
      const o = ORIGINS[idx];
      const dx = x - o.x;
      const dz = z - o.z;
      if (Math.abs(dx) <= maxDist && Math.abs(dz) <= maxDist) visit(idx, dx, dz);
    }
  }
}

/** Nächstes Grundstück (im Umkreis von 1000 u) mit dem Versatz dorthin, sonst null */
export function nearestPlot(x: number, z: number): { index: number; dx: number; dz: number } | null {
  let best: { index: number; dx: number; dz: number } | null = null;
  let bd = Infinity;
  forNearbyPlots(x, z, 1000, (index, dx, dz) => {
    const d = dx * dx + dz * dz;
    if (d < bd) {
      bd = d;
      best = { index, dx, dz };
    }
  });
  return best;
}
