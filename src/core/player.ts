// Die eigene Spielfigur im Spielstand: Position, Blickrichtung, Ort (draußen oder in einem Gebäude) und Aussehen.
// Blickrichtung `heading`: vorwärts ist (sin heading, cos heading) in x/z.
import { BUILDINGS } from '../data/buildings';
import { footprint } from './placement';
import type { Appearance, GameState, PlayerState } from './types';
import { HALF, TILE, tileCenter } from './worldgen';
import { plazaOf } from './village';

/** Aussehen der Figur, bis es bei einer neuen Partie oder im Kleiderschrank gewählt wird */
export const DEFAULT_APPEARANCE: Appearance = {
  skin: 0xf6d5bd,
  hair: 0x5a3a2a,
  hairStyle: 1,
  eyes: 0x3f7fd0,
  outfit: 5,
  top: 0x3f8f6a,
  bottom: 0x4a5a7a,
  accessory: 0,
  height: 1,
};

/**
 * Startplatz relativ zur Platzmitte: ein Stück zur Dorfhalle hin und seitlich neben die Linde, damit die Kamera hinter
 * der Figur an Stamm und Rundbank vorbeischaut (Rundbank ≈ 1,3, Pflasterrand 3).
 */
const START_TOWARD = 0.6;
const START_SIDE = 1.9;

function centerOf(b: { type: string; i: number; j: number; rot: number }): [number, number] {
  const def = BUILDINGS[b.type];
  const [w, d] = def ? footprint(def, b.rot) : [1, 1];
  return [(b.i + w / 2 - HALF) * TILE, (b.j + d / 2 - HALF) * TILE];
}

/** Startplatz: auf dem Dorfplatz an der Seite der Dorfhalle, mit Blick zu ihr (ohne Platz: Startkachel) */
export function startSpot(state: GameState): { x: number; z: number; heading: number } {
  const plaza = plazaOf(state);
  const hall = state.buildings.find((b) => b.type === 'townhall');
  if (!plaza) {
    const [x, z] = tileCenter(19, 29);
    return { x, z, heading: Math.PI };
  }
  const [px, pz] = centerOf(plaza);
  const [hx, hz] = hall ? centerOf(hall) : [px, pz - 10];
  const fx = Math.sin(Math.atan2(hx - px, hz - pz));
  const fz = Math.cos(Math.atan2(hx - px, hz - pz));
  // rechts neben der Linde (vorwärts (fx, fz), rechts (−fz, fx))
  const x = px + fx * START_TOWARD - fz * START_SIDE;
  const z = pz + fz * START_TOWARD + fx * START_SIDE;
  return { x, z, heading: Math.atan2(hx - x, hz - z) };
}

export function createPlayer(state: GameState): PlayerState {
  return { ...startSpot(state), place: null, appearance: { ...DEFAULT_APPEARANCE } };
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Figurendaten prüfen: Unbrauchbares wird durch den Startplatz bzw. das Standard-Aussehen ersetzt */
export function normalizePlayer(state: GameState, raw: unknown): PlayerState {
  const p = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<PlayerState>;
  const spot = startSpot(state);
  const okPos = num(p.x) && num(p.z) && Math.abs(p.x) < 1e5 && Math.abs(p.z) < 1e5;
  const a = (typeof p.appearance === 'object' && p.appearance !== null ? p.appearance : {}) as Partial<Appearance>;
  const appearance = { ...DEFAULT_APPEARANCE };
  for (const k of Object.keys(DEFAULT_APPEARANCE) as (keyof Appearance)[]) if (num(a[k])) appearance[k] = a[k];
  const building = p.place && num(p.place.building) ? p.place.building : null;
  const inside = building !== null && state.buildings.some((b) => b.id === building);
  return {
    x: okPos ? p.x! : spot.x,
    z: okPos ? p.z! : spot.z,
    heading: okPos && num(p.heading) ? p.heading : spot.heading,
    place: inside ? { building: building! } : null,
    appearance,
  };
}
