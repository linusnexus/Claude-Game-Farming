import { describe, expect, it } from 'vitest';
import { InputSource } from '../../src/world/input/InputState';

describe('Eingabe', () => {
  it('WASD und Pfeiltasten ergeben eine Bewegung, Umschalt rennt', () => {
    const src = new InputSource();
    src.keyDown('KeyW');
    src.keyDown('KeyD');
    let s = src.poll();
    expect(s.move.y).toBeCloseTo(Math.SQRT1_2, 5);
    expect(s.move.x).toBeCloseTo(Math.SQRT1_2, 5);
    expect(s.run).toBe(false);
    src.keyUp('KeyW');
    src.keyUp('KeyD');
    src.keyDown('ArrowDown');
    src.keyDown('ShiftLeft');
    s = src.poll();
    expect(s.move).toEqual({ x: 0, y: -1 });
    expect(s.run).toBe(true);
  });

  it('Springen, Handeln und Bau-Modus zählen nur im Bild des Drückens', () => {
    const src = new InputSource();
    src.keyDown('Space');
    src.keyDown('KeyE');
    src.keyDown('KeyB');
    let s = src.poll();
    expect([s.jump, s.action, s.build]).toEqual([true, true, true]);
    s = src.poll();
    expect([s.jump, s.action, s.build]).toEqual([false, false, false]);
  });

  it('Blick und Zoom sammeln sich bis zum nächsten Bild, der Stick bewegt die Figur', () => {
    const src = new InputSource();
    src.addLook(10, -4);
    src.addLook(5, 2);
    src.addZoom(120);
    let s = src.poll();
    expect(s.look).toEqual({ x: 15, y: -2 });
    expect(s.zoom).toBe(120);
    s = src.poll();
    expect(s.look).toEqual({ x: 0, y: 0 });
    expect(s.zoom).toBe(0);
    src.setStick(0, 0.5);
    s = src.poll();
    expect(s.move).toEqual({ x: 0, y: 0.5 });
    expect(s.run).toBe(false);
    src.setStick(0.95, 0);
    expect(src.poll().run).toBe(true);
  });

  it('losgelassen wird alles, wenn das Fenster den Fokus verliert', () => {
    const src = new InputSource();
    src.keyDown('KeyW');
    src.releaseAll();
    expect(src.poll().move).toEqual({ x: 0, y: 0 });
  });
});
