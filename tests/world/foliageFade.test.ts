import { describe, expect, it } from 'vitest';
import { Vector4 } from 'three';
import { Environment } from '../../src/world/env/Environment';
import { createTreeMaterials } from '../../src/world/vegetation/TreeFactory';

describe('Laub vor der Kamera', () => {
  it('die Umgebung trägt einen Blickpunkt, anfangs aus', () => {
    const env = new Environment();
    expect(env.uniforms.uFocus.value).toBeInstanceOf(Vector4);
    expect(env.uniforms.uFocus.value.w).toBe(0);
  });

  it('Baum-Material blendet über den Blickpunkt aus (gerastert, ohne Transparenz-Sortierung)', () => {
    const env = new Environment();
    const { material, depth } = createTreeMaterials(env, 'oak');
    expect(material.uniforms.uFocus).toBe(env.uniforms.uFocus);
    expect(material.fragmentShader).toMatch(/focusFade\(/);
    expect(material.fragmentShader).toMatch(/discard/);
    expect(material.transparent).toBe(false);
    // Schatten bleiben vollständig
    expect(depth.fragmentShader).not.toMatch(/focusFade\(/);
  });
});
