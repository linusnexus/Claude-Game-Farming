import { describe, expect, it } from 'vitest';
import { MAP_TILE } from '../../src/core/worldmap/mapColor';
import { WORLD_SIZE } from '../../src/core/worldmap/WorldGen';
import { MAP_SCALES, clampMapScale, headingAngle, tileScaleFor, visibleTiles } from '../../src/core/worldmap/mapView';

describe('Kartenansicht', () => {
  it('wählt die gröbste Kachelstufe, die noch mindestens so fein ist wie die Ansicht', () => {
    expect(tileScaleFor(8)).toBe(8);
    expect(tileScaleFor(9)).toBe(8);
    expect(tileScaleFor(15)).toBe(8);
    expect(tileScaleFor(16)).toBe(16);
    expect(tileScaleFor(0.5)).toBe(MAP_SCALES[0]);
    expect(tileScaleFor(1e9)).toBe(MAP_SCALES[MAP_SCALES.length - 1]);
  });

  it('der Zoom bleibt zwischen Nahansicht und ganzer Welt (ganz weit weg füllt die Welt etwa den Bildschirm)', () => {
    expect(clampMapScale(0.1)).toBe(2);
    expect(clampMapScale(1e7)).toBe(2048);
    expect(WORLD_SIZE / 2048).toBeGreaterThan(300);
    expect(WORLD_SIZE / 2048).toBeLessThan(500);
    expect(clampMapScale(100)).toBe(100);
  });

  it('die sichtbaren Kacheln decken den ganzen Ausschnitt ab', () => {
    const cx = 1234.5;
    const cz = -876;
    const mpp = 8;
    const w = 300;
    const h = 200;
    const tiles = visibleTiles(cx, cz, mpp, w, h, 8);
    const span = MAP_TILE * 8;
    for (const [x, z] of [[cx - (w / 2) * mpp, cz - (h / 2) * mpp], [cx + (w / 2) * mpp - 0.01, cz + (h / 2) * mpp - 0.01], [cx, cz]]) {
      const tx = Math.floor(x / span);
      const tz = Math.floor(z / span);
      expect(tiles.some((t) => t.tx === tx && t.tz === tz)).toBe(true);
    }
    expect(tiles.length).toBeLessThanOrEqual(5 * 4);
  });

  it('der Pfeil zeigt in Laufrichtung: Norden ist oben (−z), Osten rechts (+x)', () => {
    // Blickrichtung (sin h, cos h): h = 0 läuft nach Süden (+z) = auf dem Bildschirm nach unten
    const down = headingAngle(0);
    expect(Math.cos(down)).toBeCloseTo(0, 5);
    expect(Math.sin(down)).toBeCloseTo(1, 5);
    const east = headingAngle(Math.PI / 2);
    expect(Math.cos(east)).toBeCloseTo(1, 5);
    expect(Math.sin(east)).toBeCloseTo(0, 5);
  });
});
