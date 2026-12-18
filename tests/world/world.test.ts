import { describe, expect, it } from 'vitest';
import { DataTexture, PerspectiveCamera, Vector2, Vector3 } from 'three';
import { clockAt, EPOCH } from '../../src/core/clock';
import { castlePlace, generateWorld, tileCenter, worldHeight } from '../../src/core/worldgen';
import { CASTLE_FLAT } from '../../src/core/castlePlace';
import { newGame } from '../../src/core/newgame';
import { QUALITY, detectQuality, parseQuality } from '../../src/world/quality';
import { Environment } from '../../src/world/env/Environment';
import { CameraController } from '../../src/world/camera/CameraController';
import { GroundPaint } from '../../src/world/terrain/GroundPaint';
import { TERRAIN_HALF, Terrain, buildTerrainGeometry } from '../../src/world/terrain/Terrain';
import { MOUNTAIN_INNER, MOUNTAIN_OUTER, Mountains, buildMountainGeometry } from '../../src/world/terrain/Mountains';

const DEG = Math.PI / 180;

/** Uhr an Spieltag `day` zur Stunde `hour` */
function at(day: number, hour: number) {
  return clockAt(EPOCH + (day * 1440 + hour * 60) * 1000);
}

describe('Qualitätsstufen', () => {
  it('liest gültige Stufen und lehnt andere ab', () => {
    expect(parseQuality('ultra')).toBe('ultra');
    expect(parseQuality('low')).toBe('low');
    expect(parseQuality('mega')).toBeNull();
    expect(parseQuality(null)).toBeNull();
  });

  it('staffelt Schatten von aus bis 4096', () => {
    expect(QUALITY.low.shadows).toBe(0);
    expect(QUALITY.medium.shadows).toBe(1024);
    expect(QUALITY.high.shadows).toBe(2048);
    expect(QUALITY.ultra.shadows).toBe(4096);
    expect(QUALITY.ultra.grass).toBeGreaterThan(QUALITY.low.grass);
  });

  it('wählt für Software-Grafik niedrig, für Handys mittel und für starke Grafikkarten hoch', () => {
    expect(detectQuality({ renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))', webgl2: true })).toBe('low');
    expect(detectQuality({ webgl2: false })).toBe('low');
    expect(detectQuality({ renderer: 'Apple GPU', mobile: true, memory: 6, cores: 6, webgl2: true })).toBe('medium');
    expect(detectQuality({ renderer: 'Mali-400', mobile: true, memory: 2, cores: 4, webgl2: true })).toBe('low');
    expect(detectQuality({ renderer: 'ANGLE (NVIDIA GeForce RTX 3070)', memory: 16, cores: 12, webgl2: true })).toBe('high');
    expect(detectQuality({})).toBe('medium');
  });
});

describe('Umgebung (Licht, Himmel, Jahreszeiten)', () => {
  it('Mittags im Sommer steht die Sonne hoch im Süden, es ist hell', () => {
    const env = new Environment();
    env.update(at(9, 13), 0.016, {});
    const d = env.uniforms.uSunDir.value;
    expect(d.y).toBeGreaterThan(0.7);
    expect(d.z).toBeGreaterThan(0.2);
    expect(env.uniforms.uNight.value).toBeLessThan(0.05);
    expect(env.sunElevation).toBeGreaterThan(45 * DEG);
  });

  it('Um Mitternacht ist Nacht, das Licht kommt vom Mond und ist schwach', () => {
    const env = new Environment();
    env.update(at(9, 0), 0.016, {});
    expect(env.uniforms.uNight.value).toBeGreaterThan(0.9);
    expect(env.sunElevation).toBeLessThan(0);
    expect(env.uniforms.uSunDir.value.y).toBeGreaterThan(0.2);
    const c = env.uniforms.uSunColor.value;
    expect(Math.max(c.r, c.g, c.b)).toBeLessThan(0.8);
    expect(c.b).toBeGreaterThan(c.r);
  });

  it('Die Sonne geht im Osten (+x) auf und im Westen unter', () => {
    const env = new Environment();
    env.update(at(9, 7), 0.016, {});
    expect(env.sunDirection.x).toBeGreaterThan(0.5);
    env.update(at(9, 19.5), 0.016, {});
    expect(env.sunDirection.x).toBeLessThan(-0.5);
  });

  it('Im späten Winter liegt Schnee, im Sommer nicht; im Herbst färbt sich das Laub', () => {
    const env = new Environment();
    env.update(at(25, 12), 0.016, {});
    expect(env.uniforms.uSnow.value).toBeGreaterThan(0.8);
    env.update(at(10, 12), 0.016, {});
    expect(env.uniforms.uSnow.value).toBe(0);
    expect(env.uniforms.uAutumn.value).toBe(0);
    env.update(at(18, 12), 0.016, {});
    expect(env.uniforms.uAutumn.value).toBeGreaterThan(0.5);
  });

  it('Eine festgelegte Jahreszeit überschreibt die Uhr', () => {
    const env = new Environment();
    env.update(at(10, 12), 0.016, { lockSeason: 3 });
    expect(env.uniforms.uSnow.value).toBeGreaterThan(0.8);
    expect(env.season).toBe(3);
  });

  it('Beim Sonnenuntergang klettert der Schatten die Berge hinauf (Alpenglühen), tagsüber liegt das Tal im Licht', () => {
    const env = new Environment();
    env.update(at(9, 13), 0.016, {});
    expect(env.uniforms.uShadeLine.value).toBeLessThan(-10);
    env.update(at(9, 20.5), 0.016, {});
    const evening = env.uniforms.uShadeLine.value;
    env.update(at(9, 20.9), 0.016, {});
    const late = env.uniforms.uShadeLine.value;
    expect(late).toBeGreaterThan(evening);
    expect(late).toBeGreaterThan(150);
    // nachts leuchtet der Mond überall
    env.update(at(9, 0), 0.016, {});
    expect(env.uniforms.uShadeLine.value).toBeLessThan(-10);
  });

  it('Die Zeit-Uniform läuft mit', () => {
    const env = new Environment();
    env.update(at(10, 12), 0.5, {});
    env.update(at(10, 12), 0.25, {});
    expect(env.uniforms.uTime.value).toBeCloseTo(0.75, 5);
  });
});

describe('Kamera', () => {
  function cam() {
    return new CameraController(new PerspectiveCamera(50, 1.6, 0.5, 9000), { target: new Vector3(0, 2, 0), distance: 60 });
  }
  function settle(c: CameraController, seconds = 4) {
    for (let t = 0; t < seconds; t += 0.1) c.update(0.1);
  }

  it('hält Abstand und Neigung in den Grenzen', () => {
    const c = cam();
    c.zoomBy(100);
    settle(c);
    expect(c.distance).toBeCloseTo(170, 3);
    c.zoomBy(0.001);
    settle(c);
    expect(c.distance).toBeCloseTo(10, 3);
    c.rotateBy(0, 5);
    settle(c);
    expect(c.pitch).toBeCloseTo(72 * DEG, 3);
    c.rotateBy(0, -5);
    settle(c);
    expect(c.pitch).toBeCloseTo(25 * DEG, 3);
  });

  it('fliegt zu einem Ziel und steht danach im richtigen Abstand', () => {
    const c = cam();
    c.flyTo(new Vector3(12, 3, -8), 40, 0.5, 40 * DEG, 1);
    settle(c, 3);
    expect(c.target.distanceTo(new Vector3(12, 3, -8))).toBeLessThan(1e-3);
    expect(c.distance).toBeCloseTo(40, 3);
    expect(c.yaw).toBeCloseTo(0.5, 3);
    expect(c.camera.position.distanceTo(c.target)).toBeCloseTo(40, 2);
    expect(c.camera.position.y).toBeGreaterThan(c.target.y);
  });

  it('ganz herausgezoomt blickt die Kamera als Bergpanorama zum Horizont', () => {
    const c = cam();
    const dir = new Vector3();
    settle(c);
    c.camera.getWorldDirection(dir);
    expect(dir.y).toBeLessThan(-0.4);
    c.zoomBy(100);
    settle(c);
    c.camera.getWorldDirection(dir);
    expect(dir.y).toBeGreaterThan(0.05);
    expect(c.panorama).toBeCloseTo(1, 5);
    expect(c.camera.position.y - c.target.y).toBeLessThan(40);
  });

  it('im Panorama schwebt die Kamera über den Baumkronen der Hügel statt im Wald zu stecken', () => {
    const hill = 30;
    const c = new CameraController(new PerspectiveCamera(50, 1.6, 0.5, 9000), {
      target: new Vector3(0, 2, 0),
      distance: 60,
      groundHeight: () => hill,
    });
    settle(c);
    // nah herangezoomt reicht ein kleiner Abstand zum Boden
    c.zoomBy(0.001);
    settle(c);
    expect(c.camera.position.y).toBeGreaterThanOrEqual(hill + 2 - 1e-6);
    c.zoomBy(100);
    settle(c);
    expect(c.panorama).toBeCloseTo(1, 5);
    expect(c.camera.position.y).toBeGreaterThanOrEqual(hill + 22 - 1e-6);
  });

  it('verschiebt das Ziel nicht über den Talrand hinaus', () => {
    const c = cam();
    c.panBy(10000, -10000);
    settle(c);
    expect(c.target.x).toBeLessThanOrEqual(c.bounds.maxX + 1e-6);
    expect(c.target.z).toBeGreaterThanOrEqual(c.bounds.minZ - 1e-6);
  });
});

describe('Bodenbemalung', () => {
  it('malt Flächen weich in den passenden Kanal', () => {
    const gp = new GroundPaint();
    gp.paintRect('soil', 10, 10, 2, 2);
    const [x, z] = tileCenter(10, 10);
    expect(gp.sample('soil', x + 1, z + 1)).toBeGreaterThan(0.9);
    expect(gp.sample('path', x + 1, z + 1)).toBe(0);
    const [fx, fz] = tileCenter(30, 30);
    expect(gp.sample('soil', fx, fz)).toBe(0);
  });

  it('übernimmt Sand am Wasser und Felder aus dem Spielstand', () => {
    const state = newGame({ playerName: 'Test', villageName: 'Tal', seed: 7, now: EPOCH });
    const map = generateWorld(state.seed);
    const gp = new GroundPaint();
    gp.fromWorld(map, state);
    const field = state.buildings.find((b) => b.type === 'field')!;
    const [x, z] = tileCenter(field.i, field.j);
    expect(gp.sample('soil', x + 0.5, z + 0.5)).toBeGreaterThan(0.8);
    let sandy = 0;
    for (let j = 0; j < 64; j++)
      for (let i = 0; i < 64; i++)
        if (map.tiles[j * 64 + i] === 2) {
          const [sx, sz] = tileCenter(i, j);
          if (gp.sample('path', sx, sz) > 0.5) sandy++;
        }
    expect(sandy).toBeGreaterThan(10);
  });
});

describe('Gelände und Gebirge', () => {
  it('das Tal-Gelände folgt der Höhenfunktion', () => {
    const g = buildTerrainGeometry(7, 2);
    const pos = g.getAttribute('position');
    const n = (2 * TERRAIN_HALF) / 2 + 1;
    expect(pos.count).toBeGreaterThanOrEqual(n * n);
    const k = 5 * n + 9;
    expect(pos.getY(k)).toBeCloseTo(worldHeight(pos.getX(k), pos.getZ(k), 7), 4);
    expect(pos.getX(0)).toBeCloseTo(-TERRAIN_HALF, 6);
    expect(g.getAttribute('normal')).toBeTruthy();
  });

  it('der Gebirgsring zeigt nach oben (sichtbar von oben, Normalen nach oben)', () => {
    const g = buildMountainGeometry(7, 64);
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const idx = g.getIndex()!;
    let up = 0;
    for (let v = 0; v < nor.count; v++) if (nor.getY(v) > 0) up++;
    expect(up / nor.count).toBeGreaterThan(0.95);
    // Dreiecke gegen den Uhrzeigersinn von oben gesehen → Flächennormale nach oben
    let faceUp = 0;
    const tris = idx.count / 3;
    for (let t = 0; t < tris; t++) {
      const [a, b, c] = [idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2)];
      const abx = pos.getX(b) - pos.getX(a);
      const abz = pos.getZ(b) - pos.getZ(a);
      const acx = pos.getX(c) - pos.getX(a);
      const acz = pos.getZ(c) - pos.getZ(a);
      // y-Komponente von (b-a) × (c-a)
      if (abz * acx - abx * acz > 0) faceUp++;
    }
    expect(faceUp).toBe(tris);
  });

  it('Tal und Gebirge kennen die Burgwiese: dort grünt es statt Almfarbe und Schnee', () => {
    const env = new Environment();
    const place = castlePlace(7);
    const paint = new GroundPaint();
    for (const mat of [new Mountains(env, 7, 64).material, new Terrain(env, 7, paint.texture, 8).material]) {
      const u = mat.uniforms.uCastle.value;
      expect([u.x, u.y]).toEqual([place.x, place.z]);
      expect(u.z).toBeGreaterThanOrEqual(CASTLE_FLAT);
      expect(u.w).toBeGreaterThan(10);
      expect(mat.fragmentShader).toContain('uCastle');
    }
  });

  it('Ferngelände sinkt unter fein geladenen Blöcken tief ab statt dort Löcher zu lassen', () => {
    // an der Grenze zu den geladenen Blöcken entsteht so eine geschlossene Übergangswand, kein Spalt zum Wolkenmeer
    const mask = { texture: new DataTexture(new Uint8Array(4), 1, 1), origin: { x: 0, z: 950 }, corner: new Vector2(-8192, -8192), span: 16384 };
    const mat = new Mountains(new Environment(), 7, 64, mask).material;
    expect(mat.defines.CHUNK_MASK).toBeDefined();
    expect(mat.uniforms.uChunkMask.value).toBe(mask.texture);
    expect(mat.vertexShader).toMatch(/texture2D\(uChunkMask/);
    expect(mat.vertexShader).toMatch(/MASK_SINK/);
    expect(mat.fragmentShader).not.toMatch(/discard/);
  });

  it('das Ferngelände wandert mit: neu um einen fernen Punkt aufgebaut, folgt es dort der Welt', () => {
    const m = new Mountains(new Environment(), 7, 64);
    expect(m.centre).toEqual({ x: 0, z: 0 });
    m.recentre(120_000, -40_000);
    expect(m.centre).toEqual({ x: 120_000, z: -40_000 });
    const pos = m.mesh.geometry.getAttribute('position');
    let far = 0;
    for (let v = 0; v < pos.count; v += 29) {
      const x = pos.getX(v);
      const z = pos.getZ(v);
      expect(Math.hypot(x - 120_000, z + 40_000)).toBeLessThan(MOUNTAIN_OUTER + 1);
      // Float32-Koordinaten so weit draußen: auf ein paar Zentimeter genau
      expect(Math.abs(pos.getY(v) - worldHeight(x, z, 7))).toBeLessThan(0.1);
      far++;
    }
    expect(far).toBeGreaterThan(50);
    expect(m.needsRecentre(120_000 + 500, -40_000)).toBe(false);
    expect(m.needsRecentre(120_000 + 3000, -40_000)).toBe(true);
  });

  it('der Gebirgsring beginnt am Talrand und liegt unter dem Tal-Gelände', () => {
    const g = buildMountainGeometry(7, 64);
    const pos = g.getAttribute('position');
    let inside = 0;
    let far = 0;
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v);
      const z = pos.getZ(v);
      expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(MOUNTAIN_INNER - 1e-3);
      if (Math.abs(x) < TERRAIN_HALF - 2 && Math.abs(z) < TERRAIN_HALF - 2) {
        expect(pos.getY(v)).toBeLessThan(worldHeight(x, z, 7) - 0.2);
        inside++;
      } else if (Math.hypot(x, z) > 400 && far < 20) {
        expect(pos.getY(v)).toBeCloseTo(worldHeight(x, z, 7), 3);
        far++;
      }
    }
    expect(inside).toBeGreaterThan(0);
    expect(far).toBe(20);
  });
});
