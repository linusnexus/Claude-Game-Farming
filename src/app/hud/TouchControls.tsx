// Touch-Steuerung fürs Handy: Joystick links unten, rechts Aktions-Siegel, Springen und Bauen.
// Schreibt direkt in die Eingabe der Welt; die Leinwand behält Ziehen (umsehen) und Zwei-Finger-Zoom.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { InputSource } from '../../world/input/InputState';
import { T } from '../i18n';

const RADIUS = 48;

export function TouchControls({ input, verb, building }: { input: InputSource; verb: string | null; building: boolean }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const active = useRef<number | null>(null);

  useEffect(() => () => input.setStick(0, 0), [input]);

  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (active.current !== e.pointerId || !base.current) return;
    const r = base.current.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > RADIUS) {
      dx = (dx / len) * RADIUS;
      dy = (dy / len) * RADIUS;
    }
    setKnob({ x: dx, y: dy });
    input.setStick(dx / RADIUS, -dy / RADIUS);
  };
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    active.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    move(e);
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (active.current !== e.pointerId) return;
    active.current = null;
    setKnob({ x: 0, y: 0 });
    input.setStick(0, 0);
  };

  return (
    <div className="touch-controls">
      <div
        ref={base}
        className="stick"
        role="slider"
        aria-label={T.controls.joystick}
        aria-valuenow={0}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <div className="stick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
      </div>
      <div className="touch-buttons">
        <button type="button" className={`touch-build${building ? ' is-on' : ''}`} onPointerDown={() => input.pressBuild()}>
          {building ? T.controls.buildDone : T.controls.build}
        </button>
        <button type="button" className="touch-jump" aria-label={T.controls.jump} onPointerDown={() => input.pressJump()}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4l7 8h-4.5v8h-5v-8H5z" />
          </svg>
        </button>
        <button
          type="button"
          className={`touch-action${verb ? ' is-ready' : ''}`}
          aria-label={verb ?? T.controls.action}
          disabled={!verb}
          onPointerDown={() => input.pressAction()}
        >
          {verb ?? ''}
        </button>
      </div>
    </div>
  );
}
