import { describe, expect, it } from 'vitest';
import { Matrix4, Quaternion, Vector3, type InstancedMesh, type ShaderMaterial, type Vector4 } from 'three';
import { Environment } from '../../src/world/env/Environment';
import { QUALITY } from '../../src/world/quality';
import { Clouds } from '../../src/world/sky/Clouds';
import { castlePlace, worldHeight } from '../../src/core/worldgen';

const SEED = 7;

interface PuffPos {
  x: number;
  y: number;
  z: number;
  sy: number;
}

function puffs(mesh: InstancedMesh): PuffPos[] {
  const m = new Matrix4();
  const p = new Vector3();
  const q = new Quaternion();
  const s = new Vector3();
  const out: PuffPos[] = [];
  for (let k = 0; k < mesh.count; k++) {
    mesh.getMatrixAt(k, m);
    m.decompose(p, q, s);
    out.push({ x: p.x, y: p.y, z: p.z, sy: s.y });
  }
  return out;
}

describe('Wolken über der großen Welt', () => {
  const clouds = new Clouds(new Environment(), SEED, QUALITY.high);
  const byName = (name: string) => clouds.group.getObjectByName(name) as InstancedMesh;
  const wrapOf = (name: string) => (byName(name).material as ShaderMaterial).uniforms.uWrap.value as Vector4;

  it('kein Wolkenbausch am Himmel oder an den Felswänden steckt im Gelände', () => {
    for (const name of ['sky-clouds', 'peak-clouds'])
      for (const p of puffs(byName(name))) expect(p.y - p.sy, `${name} bei ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`).toBeGreaterThan(worldHeight(p.x, p.z, SEED));
  });

  it('Wolkenbänder hängen vor der Felswand des Schlossbergs', () => {
    const c = castlePlace(SEED);
    const band = puffs(byName('peak-clouds'));
    expect(band.length).toBeGreaterThan(20);
    for (const p of band) {
      const r = Math.hypot(p.x - c.x, p.z - c.z);
      expect(r).toBeGreaterThan(200);
      expect(r).toBeLessThan(440);
      expect(p.y).toBeGreaterThan(40);
      expect(p.y).toBeLessThan(c.y);
    }
  });

  it('Himmelswolken ziehen mit der Kamera mit, die Felswand-Bänder bleiben am Berg', () => {
    clouds.update(3000, -2000);
    const w = wrapOf('sky-clouds');
    expect(w.x + w.z / 2).toBeCloseTo(3000);
    expect(w.y + w.w / 2).toBeCloseTo(-2000);
    expect(wrapOf('peak-clouds').z).toBeGreaterThan(20000);
    // die Wolkendecke unter der Welt liegt unter der Kamera
    const deck = clouds.group.getObjectByName('cloud-sea')!;
    expect(deck.position.x).toBeCloseTo(3000);
    expect(deck.position.z).toBeCloseTo(-2000);
  });
});
