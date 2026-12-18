// Was die Aktionstaste gerade tut („Fällen · Eiche“), kurze Rückmeldungen und auf dem Desktop einmal die Tasten.
import { useEffect, useState } from 'react';
import { T } from '../i18n';

const HINT_KEYS: [string, string][] = [
  ['W A S D', 'laufen'],
  ['Maus ziehen', 'umsehen'],
  ['Umschalt', 'rennen'],
  ['Leertaste', 'springen'],
  ['E', 'handeln'],
  ['B', 'bauen'],
];

export function ActionPrompt({ label, feedback, touch }: { label: string | null; feedback: { text: string; n: number } | null; touch: boolean }) {
  const [toast, setToast] = useState<string | null>(null);
  const [hint, setHint] = useState(!touch);

  useEffect(() => {
    if (!feedback) return;
    setToast(feedback.text);
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [feedback]);

  useEffect(() => {
    if (touch) return;
    const t = window.setTimeout(() => setHint(false), 14000);
    return () => window.clearTimeout(t);
  }, [touch]);

  return (
    <>
      <div className="hud-center" aria-live="polite">
        {toast && <div className="hud-toast">{toast}</div>}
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
