// Schärfe: alle Qualitätsstufen rendern auf hochauflösenden Bildschirmen scharf; die dynamische Auflösung senkt das
// Pixelverhältnis nur, wenn die Bildrate wirklich einbricht, und hebt es wieder an, sobald Luft ist.
import { describe, expect, it } from 'vitest';
import { QUALITY, QUALITY_LEVELS } from '../../src/world/quality';
import { ResolutionScaler } from '../../src/world/fx/ResolutionScaler';

function run(s: ResolutionScaler, seconds: number, fps: number): void {
  const dt = 1 / fps;
  for (let t = 0; t < seconds; t += dt) s.sample(dt);
}

describe('Pixelverhältnis je Qualitätsstufe', () => {
  it('auch die kleinste Stufe rendert mindestens doppelt so fein (Handy-Bildschirme), höhere Stufen nicht weniger', () => {
    expect(QUALITY.low.dpr).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < QUALITY_LEVELS.length; i++) expect(QUALITY[QUALITY_LEVELS[i]].dpr).toBeGreaterThanOrEqual(QUALITY[QUALITY_LEVELS[i - 1]].dpr);
  });

  it('die kleinste Stufe glättet Kanten nachträglich (FXAA), wenn MSAA aus ist', () => {
    for (const q of QUALITY_LEVELS) if (QUALITY[q].msaa === 0) expect(QUALITY[q].fxaa).toBe(true);
  });
});

describe('ResolutionScaler', () => {
  it('beginnt beim Höchstwert', () => {
    expect(new ResolutionScaler({ max: 2, min: 1, target: 50 }).ratio).toBe(2);
  });

  it('senkt bei dauerhaft niedriger Bildrate schrittweise, aber nie unter das Minimum', () => {
    const s = new ResolutionScaler({ max: 2, min: 1, target: 50 });
    run(s, 2.5, 20);
    expect(s.ratio).toBeLessThan(2);
    run(s, 30, 20);
    expect(s.ratio).toBe(1);
  });

  it('ein einzelner Ruckler ändert nichts', () => {
    const s = new ResolutionScaler({ max: 2, min: 1, target: 50 });
    run(s, 3, 60);
    s.sample(0.09);
    run(s, 3, 60);
    expect(s.ratio).toBe(2);
  });

  it('hebt bei viel Luft wieder bis zum Höchstwert an, nicht darüber', () => {
    const s = new ResolutionScaler({ max: 2, min: 1, target: 50 });
    run(s, 20, 20);
    expect(s.ratio).toBe(1);
    run(s, 120, 120);
    expect(s.ratio).toBe(2);
  });

  it('ignoriert lange Pausen (Tab im Hintergrund)', () => {
    const s = new ResolutionScaler({ max: 2, min: 1, target: 50 });
    for (let i = 0; i < 5; i++) s.sample(4);
    expect(s.ratio).toBe(2);
  });

  it('meldet eine Änderung genau dann, wenn sich das Verhältnis ändert', () => {
    const s = new ResolutionScaler({ max: 2, min: 1, target: 50 });
    let changes = 0;
    let last = s.ratio;
    for (let t = 0; t < 30; t += 1 / 20) {
      if (s.sample(1 / 20)) {
        changes++;
        expect(s.ratio).not.toBe(last);
        last = s.ratio;
      }
    }
    expect(changes).toBeGreaterThanOrEqual(1);
  });
});
