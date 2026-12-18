import { describe, expect, it } from 'vitest';
import { Color, Vector3, type BufferGeometry, type Mesh } from 'three';
import { EPOCH, clockAt } from '../../src/core/clock';
import { generateWorld, naturalHeight, tileCenter, worldHeight } from '../../src/core/worldgen';
import { Environment } from '../../src/world/env/Environment';
import { QUALITY } from '../../src/world/quality';
import { CASTLE_BLEND, CASTLE_FLAT, CASTLE_HEIGHT, CASTLE_RADIUS } from '../../src/core/castlePlace';
import { Castle, MODEL_HEIGHT, buildCastleGeometry, castleCovers, castleSite, type CastleSite } from '../../src/world/scenery/Castle';

/** Punkt im Schloss-Raum (Hof = y 0, Tor = +z) in Weltkoordinaten */
function toWorld(site: CastleSite, p: Vector3): Vector3 {
  const c = Math.cos(site.rot);
  const s = Math.sin(site.rot);
  return new Vector3(site.x + p.x * c + p.z * s, site.y + p.y, site.z - p.x * s + p.z * c);
}

function triangles(g: BufferGeometry): number {
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3;
}

describe('Schloss-Modell', () => {
  const near = buildCastleGeometry(4711, 0);

  it('gigantisch: der Hauptturm ragt über 140 u, das Schloss steht auf seiner Unterkante', () => {
    expect(near.height).toBeGreaterThanOrEqual(140);
    expect(near.height).toBeCloseTo(CASTLE_HEIGHT, 1);
    // der Weltgenerator plant mit derselben Höhe wie das Modell
    expect(MODEL_HEIGHT).toBeCloseTo(CASTLE_HEIGHT, 6);
    near.main.computeBoundingBox();
    const box = near.main.boundingBox!;
    expect(box.max.y).toBeCloseTo(near.height, 2);
    expect(box.min.y).toBeGreaterThanOrEqual(-2);
    expect(box.min.y).toBeLessThanOrEqual(0.01);
    for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) expect(Math.abs(v)).toBeLessThanOrEqual(CASTLE_RADIUS);
  });

  it('reich an Details, mit Budget je Fernstufe', () => {
    expect(near.details).toBeGreaterThanOrEqual(400);
    const t0 = triangles(near.main) + triangles(near.glow);
    expect(t0).toBeLessThanOrEqual(350_000);
    const mid = buildCastleGeometry(4711, 1);
    const far = buildCastleGeometry(4711, 2);
    const t1 = triangles(mid.main) + triangles(mid.glow);
    const t2 = triangles(far.main) + triangles(far.glow);
    expect(t1).toBeLessThan(t0);
    expect(t2).toBeLessThan(t1);
    expect(t2).toBeLessThanOrEqual(20_000);
    // alle Stufen gleich hoch: kein Springen beim Wechsel
    expect(mid.height).toBeCloseTo(near.height, 1);
    expect(far.height).toBeCloseTo(near.height, 1);
  });

  it('farbig: helle Mauern, blaue Dächer und Gold', () => {
    const col = near.main.getAttribute('color');
    let wall = 0;
    let blue = 0;
    let gold = 0;
    const c = new Color();
    const hsl = { h: 0, s: 0, l: 0 };
    for (let k = 0; k < col.count; k++) {
      c.setRGB(col.getX(k), col.getY(k), col.getZ(k));
      c.getHSL(hsl);
      // helles, fast unbuntes Weiß (bei hellen Farben ist die HSL-Sättigung kein gutes Maß, daher die Buntheit)
      if (hsl.l > 0.72 && Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 0.2) wall++;
      if (hsl.h > 0.55 && hsl.h < 0.7 && hsl.s > 0.35) blue++;
      if (hsl.h > 0.09 && hsl.h < 0.16 && hsl.s > 0.5 && hsl.l > 0.4) gold++;
    }
    expect(wall / col.count, 'Mauern').toBeGreaterThan(0.2);
    expect(blue / col.count, 'Dächer').toBeGreaterThan(0.1);
    expect(gold, 'Gold').toBeGreaterThan(50);
  });

  it('Fenster leuchten nachts, nicht alle', () => {
    const g = near.glow.getAttribute('aGlow');
    let lit = 0;
    let dark = 0;
    for (let k = 0; k < g.count; k++) {
      const v = g.getX(k);
      if (v < 0.999 && v >= 0.25) lit++;
      else if (v < 0.25) dark++;
    }
    // je Fenster vier Ecken auf der Glasfläche
    expect(lit / 4).toBeGreaterThan(150);
    expect(dark).toBeGreaterThan(0);
  });

  it('gleicher Seed baut dasselbe Schloss', () => {
    const again = buildCastleGeometry(4711, 0);
    expect(Array.from(again.main.getAttribute('position').array)).toEqual(Array.from(near.main.getAttribute('position').array));
    const other = buildCastleGeometry(42, 0);
    expect(Array.from(other.main.getAttribute('color').array)).not.toEqual(Array.from(near.main.getAttribute('color').array));
  });
});

describe('Burgberg', () => {
  for (const seed of [4711, 42, 7, 99001]) {
    it(`Seed ${seed}: flache Burgwiese, weicher Übergang in den Hang, Tal unberührt`, () => {
      const map = generateWorld(seed);
      const site = castleSite(map);
      const at = (r: number, a: number) => toWorld(site, new Vector3(Math.sin(a) * r, 0, Math.cos(a) * r));
      // Burgwiese: flach knapp unter dem Hof, bis über die Grundplatte hinaus
      let lo = Infinity;
      let hi = -Infinity;
      for (let r = 0; r <= CASTLE_FLAT; r += 8.6)
        for (let k = 0; k < 24; k++) {
          const p = at(r, (k / 24) * Math.PI * 2);
          expect(Math.abs(worldHeight(p.x, p.z, seed) - (site.y - 0.5)), `r ${r} k ${k}`).toBeLessThan(0.2);
          const nat = naturalHeight(p.x, p.z, seed);
          lo = Math.min(lo, nat);
          hi = Math.max(hi, nat);
        }
      // kein Sockel in der Luft und nicht vergraben: der Hof liegt zwischen tiefstem und höchstem Naturboden
      expect(site.y).toBeLessThanOrEqual(hi + 1);
      expect(site.y).toBeGreaterThanOrEqual(lo);
      // weicher Übergang: nirgends steiler als der Naturhang plus ein steiler Bergrücken
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        for (let r = CASTLE_FLAT; r < CASTLE_FLAT + CASTLE_BLEND * 1.25; r += 1) {
          const p = at(r, a);
          const q = at(r + 1, a);
          const dh = Math.abs(worldHeight(q.x, q.z, seed) - worldHeight(p.x, p.z, seed));
          const dn = Math.abs(naturalHeight(q.x, q.z, seed) - naturalHeight(p.x, p.z, seed));
          expect(dh, `k ${k} r ${r}`).toBeLessThan(dn + 3.5);
        }
        // draußen wieder der natürliche Berg
        const far = at(CASTLE_FLAT + CASTLE_BLEND * 1.25 + 1, a);
        expect(worldHeight(far.x, far.z, seed)).toBe(naturalHeight(far.x, far.z, seed));
      }
      // das Tal und seine Ränder bleiben, wie sie waren
      for (let x = -80; x <= 80; x += 8)
        for (let z = -80; z <= 80; z += 8) expect(worldHeight(x, z, seed)).toBe(naturalHeight(x, z, seed));
    });
  }

  it('castleCovers: Hof und Burgwiese sind besetzt, das Umland nicht', () => {
    const site = castleSite(generateWorld(4711));
    expect(castleCovers(site, site.x, site.z)).toBe(true);
    const edge = toWorld(site, new Vector3(0, 0, CASTLE_FLAT - 1));
    expect(castleCovers(site, edge.x, edge.z)).toBe(true);
    const far = toWorld(site, new Vector3(0, 0, CASTLE_FLAT + 30));
    expect(castleCovers(site, far.x, far.z)).toBe(false);
  });
});

describe('Schloss in der Welt', () => {
  for (const seed of [4711, 42, 7, 99001]) {
    it(`Seed ${seed}: auf dem Bergkamm im Norden, vom Dorfplatz aus sichtbar`, () => {
      const map = generateWorld(seed);
      const site = castleSite(map);
      const [sx, sz] = tileCenter(map.start.i, map.start.j);
      // im Norden, über dem Tal
      expect(site.z).toBeLessThan(sz - 200);
      const dist = Math.hypot(site.x - sx, site.z - sz);
      expect(dist).toBeGreaterThan(250);
      expect(dist).toBeLessThan(1200);
      // nichts ragt durch den Burghof
      for (let r = 0; r <= CASTLE_RADIUS * 0.75; r += CASTLE_RADIUS / 4)
        for (let a = 0; a < 16; a++) {
          const h = worldHeight(site.x + Math.cos((a / 16) * Math.PI * 2) * r, site.z + Math.sin((a / 16) * Math.PI * 2) * r, seed);
          expect(h).toBeLessThanOrEqual(site.y + 0.5);
        }
      // Sichtlinie vom Auge auf dem Platz zur oberen Hälfte des Hauptturms
      const eye = new Vector3(sx, worldHeight(sx, sz, seed) + 1.6, sz);
      const top = new Vector3(site.x, site.y + CASTLE_HEIGHT * 0.5, site.z);
      for (let t = 0.02; t < 0.97; t += 0.01) {
        const p = eye.clone().lerp(top, t);
        expect(worldHeight(p.x, p.z, seed), `t ${t.toFixed(2)}`).toBeLessThan(p.y);
      }
      // das Tor zeigt zum Tal
      const toValley = new Vector3(sx - site.x, 0, sz - site.z).normalize();
      expect(Math.sin(site.rot) * toValley.x + Math.cos(site.rot) * toValley.z).toBeGreaterThan(0.95);
      // fest je Welt
      expect(castleSite(generateWorld(seed))).toEqual(site);
    });
  }

  it('steht als Gruppe am Ort; update und dispose laufen', () => {
    const map = generateWorld(4711);
    const castle = new Castle(new Environment(), QUALITY.high, map);
    const site = castleSite(map);
    expect(castle.group.position.x).toBeCloseTo(site.x, 5);
    expect(castle.group.position.y).toBeCloseTo(site.y, 5);
    expect(castle.group.position.z).toBeCloseTo(site.z, 5);
    expect(castle.group.rotation.y).toBeCloseTo(site.rot, 5);
    const meshes = castle.group.children as Mesh[];
    expect(meshes.map((m) => m.name)).toEqual(['castle', 'castle-windows', 'castle-flags']);
    castle.update(0.016, clockAt(EPOCH));
    castle.dispose();
    expect(castle.group.children).toHaveLength(0);
  });
});
