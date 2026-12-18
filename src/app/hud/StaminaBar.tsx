// Ausdauer-Balken über der Aktionsanzeige: erscheint beim Sprinten und solange er sich wieder füllt.
import { useEffect, useRef, useState } from 'react';
import { STAMINA_MAX, type PlayerController } from '../../world/player/PlayerController';
import { T } from '../i18n';

export function StaminaBar({ player }: { player: PlayerController }) {
  const [shown, setShown] = useState(false);
  const fill = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    let wasShown = false;
    const tick = () => {
      const f = player.stamina / STAMINA_MAX;
      const show = f < 0.999 || player.sprinting;
      if (show !== wasShown) {
        wasShown = show;
        setShown(show);
      }
      if (fill.current) fill.current.style.transform = `scaleX(${f.toFixed(3)})`;
      if (box.current) box.current.classList.toggle('is-tired', player.exhausted);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [player]);

  return (
    <div ref={box} className={`stamina${shown ? ' is-on' : ''}`} role="meter" aria-label={T.controls.stamina}>
      <div ref={fill} className="stamina-fill" />
    </div>
  );
}
