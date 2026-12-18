// Ort des Schlosses auf dem Bergkamm nördlich des Tals. Er gehört zur Weltgestalt: Der Berg unter dem Schloss trägt
// eine flache Burgwiese, die weich in den natürlichen Hang übergeht (Spitzen werden abgetragen, Mulden aufgefüllt).
// Diese Datei kennt die Höhenfunktion nicht selbst, worldgen reicht sie herein.

/** Höhe des Schlosses vom Hof bis zur Spitze der Wetterfahne (die Modellmaße in world/scenery/Castle.ts; ein Test hält beide gleich) */
export const CASTLE_HEIGHT = 159.9;
/** größte waagrechte Ausdehnung des Schlossmodells um seinen Mittelpunkt */
export const CASTLE_RADIUS = 80;
/** Radius der Grundplatte */
export const CASTLE_PLINTH = 70;
/** Bis hierhin ist der Berg flach: die Burgwiese rund um die Grundplatte */
export const CASTLE_FLAT = 86;
/** Breite des Übergangs von der Burgwiese in den natürlichen Hang (je Richtung 80–120 % davon) */
export const CASTLE_BLEND = 110;
/** Die Burgwiese liegt so weit unter dem Hof */
export const MEADOW_DROP = 0.5;
/** bis hierhin reicht der Einfluss des Burgbergs auf das Gelände */
export const CASTLE_REACH = CASTLE_FLAT + CASTLE_BLEND * 1.2;

export interface CastlePlace {
  x: number;
  /** Hofhöhe */
  y: number;
  z: number;
  /** Drehung um y: das Tor (+z) zeigt zum Tal */
  rot: number;
}

export type HeightFn = (x: number, z: number) => number;

/** Wie weit der Übergang in Richtung (dx, dz) reicht, als Anteil von CASTLE_BLEND (0.8–1.2, je Richtung fest) */
function blendScale(place: CastlePlace, dx: number, dz: number): number {
  const a = Math.atan2(dx, dz);
  return 1 + 0.12 * Math.sin(3 * a + place.x * 0.013) + 0.08 * Math.sin(5 * a + place.z * 0.017);
}

/** Geländehöhe mit Burgberg: innen flach (Burgwiese), dann weich in die natürliche Höhe `h` */
export function castlePlateau(place: CastlePlace, x: number, z: number, h: number): number {
  const dx = x - place.x;
  const dz = z - place.z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= CASTLE_REACH * CASTLE_REACH) return h;
  const flat = place.y - MEADOW_DROP;
  const d = Math.sqrt(d2);
  if (d <= CASTLE_FLAT) return flat;
  const t = Math.min(1, (d - CASTLE_FLAT) / (CASTLE_BLEND * blendScale(place, dx, dz)));
  const k = 1 - t * t * (3 - 2 * t);
  return h + (flat - h) * k;
}

interface Eye {
  x: number;
  y: number;
  z: number;
}

/** Hofhöhe: etwas über der Mitte des Naturbodens unter der Burgwiese (60 %-Wert), dazu der Abstand der Wiese */
function meadowLevel(natural: HeightFn, x: number, z: number, rings: number, angles: number): { y: number; works: number } {
  const hs: number[] = [];
  for (let ring = 0; ring <= rings; ring++) {
    const r = (ring / rings) * CASTLE_FLAT;
    const n = ring === 0 ? 1 : angles;
    for (let s = 0; s < n; s++) {
      const a = (s / n) * Math.PI * 2;
      hs.push(natural(x + Math.sin(a) * r, z + Math.cos(a) * r));
    }
  }
  hs.sort((p, q) => p - q);
  const y = hs[Math.floor(hs.length * 0.6)] + MEADOW_DROP;
  let works = 0;
  for (const h of hs) works += Math.abs(h - (y - MEADOW_DROP));
  return { y, works: works / hs.length };
}

/** Lässt sich der Übergang bauen, ohne dass der Hang steiler als ein Bergrücken wird? */
function feasible(natural: HeightFn, place: CastlePlace, dirs: number): boolean {
  const flat = place.y - MEADOW_DROP;
  for (let s = 0; s < dirs; s++) {
    const a = (s / dirs) * Math.PI * 2;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const w = CASTLE_BLEND * blendScale(place, dx, dz);
    for (const f of [0.15, 0.35, 0.5, 0.65, 0.85]) {
      const r = CASTLE_FLAT + w * f;
      if (Math.abs(natural(place.x + dx * r, place.z + dz * r) - flat) * 1.5 > 3.1 * w) return false;
    }
  }
  return true;
}

/** Sichtlinie vom Auge zum Punkt über der Höhenfunktion `h` (`margin` Abstand, `step` Schrittweite 0…1) */
function lineOfSight(h: HeightFn, eye: Eye, px: number, py: number, pz: number, step: number, margin: number): boolean {
  for (let t = 0.02; t < 0.97; t += step) {
    const x = eye.x + (px - eye.x) * t;
    const z = eye.z + (pz - eye.z) * t;
    if (h(x, z) + margin >= eye.y + (py - eye.y) * t) return false;
  }
  return true;
}

/**
 * Wo das Schloss steht: auf dem Bergkamm nördlich des Tals, so gewählt, dass man vom Auge im Dorf aus die obere
 * Hälfte des Hauptturms über dem fertigen Gelände sieht, die Spitze möglichst vor dem Himmel steht und der Burgberg
 * wenig Gelände bewegen muss. Der Burgberg bleibt dem Tal (`valleyHalf`) und den Kreisen in `keepOut` fern.
 */
export function findCastlePlace(
  natural: HeightFn,
  eye: Eye,
  valleyHalf: number,
  keepOut: readonly { x: number; z: number; r: number }[],
): CastlePlace {
  const place = (x: number, y: number, z: number): CastlePlace => ({ x, y, z, rot: Math.atan2(eye.x - x, eye.z - z) });
  const shaped = (p: CastlePlace): HeightFn => (x, z) => castlePlateau(p, x, z, natural(x, z));
  const cands: { p: CastlePlace; score: number }[] = [];
  for (let deg = -36; deg <= 36; deg += 6)
    for (let d = 280; d <= 1100; d += 40) {
      const a = (deg * Math.PI) / 180;
      const x = eye.x + Math.sin(a) * d;
      const z = eye.z - Math.cos(a) * d;
      // Abstand zum Talrechteck und zu den Nachbar-Terrassen
      const bx = Math.max(0, Math.abs(x) - valleyHalf);
      const bz = Math.max(0, Math.abs(z) - valleyHalf);
      if (Math.hypot(bx, bz) < CASTLE_REACH + 8) continue;
      if (keepOut.some((k) => Math.hypot(x - k.x, z - k.z) < CASTLE_REACH + k.r)) continue;
      const { y, works } = meadowLevel(natural, x, z, 3, 8);
      const p = place(x, y, z);
      if (!feasible(natural, p, 12)) continue;
      if (!lineOfSight(shaped(p), eye, x, y + CASTLE_HEIGHT * 0.5, z, 0.03, 2)) continue;
      // Spitze vor dem Himmel: Höhenwinkel der Spitze gegen den höchsten Hang dahinter
      const topEl = Math.atan2(y + CASTLE_HEIGHT - eye.y, d);
      let behind = -Infinity;
      for (let e = d + CASTLE_REACH; e < d + 3000; e *= 1.35)
        behind = Math.max(behind, Math.atan2(natural(eye.x + Math.sin(a) * e, eye.z - Math.cos(a) * e) - eye.y, e));
      const sky = Math.max(-10, Math.min(10, ((topEl - behind) * 180) / Math.PI));
      cands.push({ p, score: sky - 0.03 * works - 0.05 * Math.abs(deg) - 0.004 * Math.abs(d - 520) });
    }
  cands.sort((p, q) => q.score - p.score);
  for (const c of cands) {
    const { y } = meadowLevel(natural, c.p.x, c.p.z, 8, 32);
    const p = place(c.p.x, y, c.p.z);
    if (!feasible(natural, p, 36)) continue;
    if (!lineOfSight(shaped(p), eye, p.x, y + CASTLE_HEIGHT * 0.5, p.z, 0.005, 0.5)) continue;
    return p;
  }
  // Notfall: genau nördlich, weit genug draußen
  const x = eye.x;
  const z = eye.z - 700;
  return place(x, meadowLevel(natural, x, z, 8, 32).y, z);
}
