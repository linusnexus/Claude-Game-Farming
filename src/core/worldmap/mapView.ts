// Rechnen für die Kartenansicht: Kachelstufen, sichtbare Kacheln, Richtung des Spielerpfeils. Karte genordet:
// Bildschirm-x = Welt-x (Osten rechts), Bildschirm-y = Welt-z (Süden unten).
import { MAP_TILE } from './mapColor';

/** Kachelstufen in Metern je Pixel, von der Nahansicht bis zur ganzen Welt (819 km = 400 px bei 2048) */
export const MAP_SCALES = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048] as const;

/** Kachelstufe für eine Ansicht mit `mpp` Metern je Bildschirmpixel: die gröbste, die nicht gröber ist */
export function tileScaleFor(mpp: number): number {
  let best: number = MAP_SCALES[0];
  for (const s of MAP_SCALES) if (s <= mpp) best = s;
  return best;
}

export function clampMapScale(mpp: number): number {
  return Math.min(MAP_SCALES[MAP_SCALES.length - 1], Math.max(MAP_SCALES[0], mpp));
}

/** Kacheln der Stufe `scale`, die einen w × h Pixel großen Ausschnitt um (cx, cz) bei `mpp` abdecken */
export function visibleTiles(cx: number, cz: number, mpp: number, w: number, h: number, scale: number): { tx: number; tz: number }[] {
  const span = MAP_TILE * scale;
  const tx0 = Math.floor((cx - (w / 2) * mpp) / span);
  const tx1 = Math.floor((cx + (w / 2) * mpp) / span);
  const tz0 = Math.floor((cz - (h / 2) * mpp) / span);
  const tz1 = Math.floor((cz + (h / 2) * mpp) / span);
  const out: { tx: number; tz: number }[] = [];
  for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) out.push({ tx, tz });
  return out;
}

/** Winkel des Spielerpfeils auf der Karte (Canvas: 0 = rechts, π/2 = unten) für die Blickrichtung `heading` */
export function headingAngle(heading: number): number {
  return Math.atan2(Math.cos(heading), Math.sin(heading));
}
