import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { FollowCamera, LOOK_HEIGHT, type CameraInput } from '../../src/world/camera/FollowCamera';

const idle = (): CameraInput => ({ look: { x: 0, y: 0 }, zoom: 0, move: { x: 0, y: 0 } });
const free = () => Infinity;

function run(cam: FollowCamera, seconds: number, target: Vector3, input = idle, solid: (from: Vector3, to: Vector3) => number = free, subject?: { heading: number; moving: boolean }) {
  for (let t = 0; t < seconds; t += 0.05) cam.update(0.05, target, input(), solid, subject);
}

describe('Third-Person-Kamera', () => {
  it('rückt vor eine Wand zwischen Figur und Wunschposition', () => {
    const cam = new FollowCamera(new PerspectiveCamera(50, 1, 0.1, 1000), { groundHeight: () => 0, yaw: 0, pitch: 0.2, distance: 8 });
    const target = new Vector3(0, 0, 0);
    // eine Mauer 3 Einheiten südlich vom Blickpunkt (die Kamera steht bei Gier 0 im Süden)
    const wall = (from: Vector3, to: Vector3): number => {
      const dz = to.z - from.z;
      if (dz <= 0) return Infinity;
      const t = 3 / dz;
      return t > 0 && t < 1 ? t * from.distanceTo(to) : Infinity;
    };
    run(cam, 0.2, target, idle, wall);
    const pivot = new Vector3(0, LOOK_HEIGHT, 0);
    expect(cam.camera.position.z).toBeLessThan(3);
    expect(cam.camera.position.distanceTo(pivot)).toBeLessThan(3.2);
    expect(cam.camera.position.distanceTo(pivot)).toBeGreaterThan(0.3);
    // ohne Mauer gleitet sie wieder auf den Wunschabstand zurück
    run(cam, 3, target);
    expect(cam.camera.position.distanceTo(pivot)).toBeCloseTo(8, 0);
  });

  it('geht nie unter das Gelände, auch nicht beim Blick nach oben', () => {
    // Hang, der hinter der Figur (Süden) steil ansteigt
    const ground = (_x: number, z: number) => Math.max(0, z - 1) * 1.5;
    const cam = new FollowCamera(new PerspectiveCamera(50, 1, 0.1, 1000), { groundHeight: ground, yaw: 0, pitch: 0.3, distance: 10 });
    const target = new Vector3(0, 0, 0);
    run(cam, 1, target, () => ({ ...idle(), look: { x: 0, y: -400 } }));
    expect(cam.pitch).toBeCloseTo((-5 * Math.PI) / 180, 5);
    const p = cam.camera.position;
    expect(p.y).toBeGreaterThanOrEqual(ground(p.x, p.z) + 0.3);
  });

  it('hält Neigung und Abstand in ihren Grenzen', () => {
    const cam = new FollowCamera(new PerspectiveCamera(50, 1, 0.1, 1000), { groundHeight: () => 0 });
    const target = new Vector3();
    run(cam, 0.5, target, () => ({ ...idle(), look: { x: 0, y: 5000 }, zoom: 50000 }));
    expect(cam.pitch).toBeCloseTo((70 * Math.PI) / 180, 5);
    expect(cam.distance).toBe(18);
    run(cam, 0.5, target, () => ({ ...idle(), zoom: -50000 }));
    expect(cam.distance).toBe(2.5);
  });

  it('dreht sich nach zwei Sekunden ohne Eingabe hinter die laufende Figur', () => {
    const cam = new FollowCamera(new PerspectiveCamera(50, 1, 0.1, 1000), { groundHeight: () => 0, yaw: 0, pitch: 0.3, distance: 6 });
    const target = new Vector3();
    // Figur läuft nach Osten (+x): hinter ihr ist Westen
    const east = { heading: Math.PI / 2, moving: true };
    cam.update(0.05, target, { ...idle(), look: { x: 3, y: 0 } }, free, east);
    const yaw0 = cam.yaw;
    run(cam, 1.5, target, idle, free, east);
    expect(cam.yaw).toBeCloseTo(yaw0, 5);
    run(cam, 4, target, idle, free, east);
    expect(cam.camera.position.x).toBeLessThan(-4);
  });

  it('der Bau-Modus hebt die Kamera in die Übersicht und kehrt zurück', () => {
    const cam = new FollowCamera(new PerspectiveCamera(50, 1, 0.1, 1000), { groundHeight: () => 0, yaw: 0, pitch: 0.3, distance: 6 });
    const target = new Vector3(4, 0, 4);
    run(cam, 1, target);
    const before = cam.camera.position.clone();
    cam.setMode('build');
    run(cam, 2, target);
    expect(cam.mode).toBe('build');
    expect(cam.camera.position.y).toBeGreaterThan(25);
    // im Bau-Modus verschiebt die Bewegungs-Eingabe den Blickpunkt, nicht die Figur
    const pivot = cam.pivot.clone();
    run(cam, 1, target, () => ({ ...idle(), move: { x: 0, y: 1 } }));
    expect(cam.pivot.z).toBeLessThan(pivot.z - 5);
    cam.setMode('follow');
    run(cam, 2, target);
    expect(cam.camera.position.distanceTo(before)).toBeLessThan(0.2);
  });

  it('Ziehen im Bau-Modus verschiebt die Übersicht wie eine Karte (mit dem Abstand skaliert)', () => {
    const make = (dist: number) => {
      const cam = new FollowCamera(new PerspectiveCamera(50, 1, 0.1, 1000), { groundHeight: () => 0, yaw: 0, pitch: 0.3, distance: 6 });
      cam.buildDistance = dist;
      cam.setMode('build');
      run(cam, 1, new Vector3());
      return cam;
    };
    const cam = make(40);
    const p0 = cam.pivot.clone();
    // Kamera steht im Süden und blickt nach Norden (−z): nach rechts ziehen schiebt die Welt nach rechts,
    // der Blickpunkt wandert also nach links (−x); nach unten ziehen bringt den Norden heran (−z)
    cam.update(0.016, new Vector3(), { ...idle(), pan: { x: 100, y: 0 } }, free);
    expect(cam.pivot.x).toBeLessThan(p0.x - 1);
    expect(Math.abs(cam.pivot.z - p0.z)).toBeLessThan(0.01);
    const p1 = cam.pivot.clone();
    cam.update(0.016, new Vector3(), { ...idle(), pan: { x: 0, y: 100 } }, free);
    expect(cam.pivot.z).toBeLessThan(p1.z - 1);
    // doppelter Abstand: doppelter Weg
    const far = make(80);
    const f0 = far.pivot.clone();
    far.update(0.016, new Vector3(), { ...idle(), pan: { x: 100, y: 0 } }, free);
    expect(f0.x - far.pivot.x).toBeCloseTo(2 * (p0.x - p1.x), 1);
  });

  it('Ziehen außerhalb des Bau-Modus verschiebt nichts', () => {
    const cam = new FollowCamera(new PerspectiveCamera(50, 1, 0.1, 1000), { groundHeight: () => 0, yaw: 0, pitch: 0.3, distance: 6 });
    run(cam, 0.5, new Vector3());
    const p = cam.pivot.clone();
    cam.update(0.016, new Vector3(), { ...idle(), pan: { x: 200, y: 200 } }, free);
    expect(cam.pivot.distanceTo(p)).toBeLessThan(0.01);
  });

  it('nahe Schnittebene folgt dem Abstand (0,1 ganz nah)', () => {
    const camera = new PerspectiveCamera(50, 1, 0.5, 1000);
    const cam = new FollowCamera(camera, { groundHeight: () => 0, distance: 2.5 });
    run(cam, 0.5, new Vector3());
    expect(camera.near).toBeCloseTo(0.1, 5);
    cam.setMode('build');
    run(cam, 2, new Vector3());
    expect(camera.near).toBeGreaterThan(0.4);
  });
});
