// Was die Aktionstaste gerade tut („Fällen · Eiche“) und auf dem Desktop einmal die Tasten.
import { useEffect, useState, type ReactNode } from 'react';
import { T } from '../i18n';

const HINT_KEYS: [string, string][] = [
  ['W A S D', 'laufen'],
  ['Maus ziehen', 'umsehen'],
  ['Umschalt', 'sprinten'],
  ['Leertaste', 'springen'],
  ['E', 'handeln'],
  ['B', 'bauen'],
];

export function ActionPrompt({ label, touch, children }: { label: string | null; touch: boolean; children?: ReactNode }) {
  const [hint, setHint] = useState(!touch);

  useEffect(() => {
    if (touch) return;
    const t = window.setTimeout(() => setHint(false), 14000);
    return () => window.clearTimeout(t);
  }, [touch]);

  return (
    <>
      <div className="hud-center" aria-live="polite">
        {children}
        {label && (
          <div className="action-prompt">
            {!touch && <kbd>E</kbd>}
            <span>{label}</span>
          </div>
        )}
      </div>
      {hint && (
        <ul className="controls-hint" aria-label={T.controls.hintDesktop}>
          {HINT_KEYS.map(([k, v]) => (
            <li key={k}>
              <kbd>{k}</kbd>
              {v}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
