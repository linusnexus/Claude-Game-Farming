import { describe, expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import type { Appearance } from '../../src/core/types';
import {
  BONE_NAMES,
  CHARACTER_SCALE,
  buildCharacter,
  buildCharacterGeometry,
  expressionFor,
} from '../../src/world/characters/CharacterFactory';

const BASE: Appearance = {
  skin: 0xf6d0b0,
  hair: 0x7a4a2a,
  hairStyle: 0,
  eyes: 0x3b6fb0,
  outfit: 0,
  top: 0x9cc5a1,
  bottom: 0x3a3f5c,
  accessory: 0,
  height: 1,
};

const look = (o: Partial<Appearance>): Appearance => ({ ...BASE, ...o });

describe('Anime-Figuren', () => {
  it('jede Frisur, jede Kleidung und jedes Zubehör ergibt eine gültige Figur mit Skelett', () => {
    for (let hairStyle = 0; hairStyle < 8; hairStyle++)
      for (let outfit = 0; outfit < 6; outfit++) {
        const a = look({ hairStyle, outfit, accessory: (hairStyle + outfit) % 8 });
        const mesh = buildCharacter(a);
        const tag = `Frisur ${hairStyle}, Kleidung ${outfit}, Zubehör ${a.accessory}`;
        expect(mesh.isSkinnedMesh, tag).toBe(true);
        expect(mesh.skeleton.bones.map((b) => b.name), tag).toEqual([...BONE_NAMES]);
        const g = mesh.geometry;
        const n = g.getAttribute('position').count;
        for (const name of ['normal', 'color', 'skinIndex', 'skinWeight', 'aFlat']) expect(g.getAttribute(name)?.count, `${tag}: ${name}`).toBe(n);
        const idx = g.getAttribute('skinIndex');
        const w = g.getAttribute('skinWeight');
        for (let v = 0; v < n; v++) {
          expect(idx.getX(v)).toBeLessThan(BONE_NAMES.length);
          expect(w.getX(v) + w.getY(v) + w.getZ(v) + w.getW(v)).toBeCloseTo(1, 5);
        }
        const box = new Box3().setFromBufferAttribute(g.getAttribute('position') as never);
        expect(box.min.y, tag).toBeGreaterThanOrEqual(-0.02);
        expect(box.max.y, tag).toBeGreaterThan(1.3);
        expect(box.max.y, tag).toBeLessThan(1.8);
        expect(Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z), tag).toBeLessThan(0.62);
      }
  });

  it('die Körpergröße skaliert Figur und Skelett', () => {
    const small = buildCharacterGeometry(look({ height: 0.86 })).info.height;
    const tall = buildCharacterGeometry(look({ height: 1.08 })).info.height;
    expect(tall / small).toBeCloseTo(1.08 / 0.86, 2);
    const mesh = buildCharacter(look({ height: 1.08 }));
    mesh.updateMatrixWorld(true);
    const head = mesh.skeleton.bones[BONE_NAMES.indexOf('head')];
    expect(new Vector3().setFromMatrixPosition(head.matrixWorld).y).toBeCloseTo(0.97 * 1.08, 3);
  });

  it('Figuren werden in der Welt auf drei Viertel verkleinert (≈ 1,1 Einheiten)', () => {
    expect(CHARACTER_SCALE).toBe(0.75);
    const h = buildCharacterGeometry(BASE).info.height * CHARACTER_SCALE;
    expect(h).toBeGreaterThan(1.0);
    expect(h).toBeLessThan(1.2);
  });

  it('große Anime-Augen mit Glanzpunkten, Strähnen-Frisuren mit Glanzband', () => {
    for (let hairStyle = 0; hairStyle < 8; hairStyle++) {
      const { info } = buildCharacterGeometry(look({ hairStyle }));
      expect(info.eyeLayers, `Frisur ${hairStyle}`).toBeGreaterThanOrEqual(8);
      expect(info.highlights, `Frisur ${hairStyle}`).toBeGreaterThanOrEqual(4);
      expect(info.strands, `Frisur ${hairStyle}`).toBeGreaterThanOrEqual(8);
      expect(info.shine, `Frisur ${hairStyle}`).toBeGreaterThan(0);
    }
  });

  it('Kopf, Haare und Gesicht hängen am Kopf-Knochen, Beine an den Bein-Knochen', () => {
    const g = buildCharacterGeometry(look({ hairStyle: 2 })).geometry;
    const pos = g.getAttribute('position');
    const idx = g.getAttribute('skinIndex');
    const head = BONE_NAMES.indexOf('head');
    for (let v = 0; v < pos.count; v++) {
      if (pos.getY(v) > 1.02) expect(idx.getX(v)).toBe(head);
      if (pos.getY(v) < 0.25) expect([BONE_NAMES.indexOf('legL'), BONE_NAMES.indexOf('legR'), BONE_NAMES.indexOf('hips')]).toContain(idx.getX(v));
    }
  });

  it('Gesichtsausdruck folgt der Laune', () => {
    expect(expressionFor(90)).toBe('happy');
    expect(expressionFor(60)).toBe('content');
    expect(expressionFor(35)).toBe('neutral');
    expect(expressionFor(10)).toBe('sad');
    const happy = buildCharacterGeometry(look({}), { expression: 'happy' }).info;
    const sad = buildCharacterGeometry(look({}), { expression: 'sad' }).info;
    expect(happy.triangles).not.toBe(sad.triangles);
  });

  it('die sparsame Fassung hat deutlich weniger Dreiecke, bleibt aber eine Figur', () => {
    const full = buildCharacterGeometry(look({ hairStyle: 2, accessory: 1 })).info;
    const lite = buildCharacterGeometry(look({ hairStyle: 2, accessory: 1 }), { lod: 1 }).info;
    expect(full.triangles).toBeLessThan(4000);
    expect(lite.triangles).toBeLessThan(full.triangles * 0.6);
    expect(lite.highlights).toBeGreaterThanOrEqual(2);
  });
});
