// Kurze Meldungen oben in der Mitte: Gewinne („+8 Stein“), Bau-Ergebnisse, Hinweise, Stufenaufstiege.
import { useEffect, useState } from 'react';
import type { Game } from '../../core/game';
import type { WorldView } from '../../world/WorldView';
import { GainBatcher, eventText, resultText, type ToastText } from './toastText';
import { ResourceIcon } from './ResourceIcon';

interface Item extends ToastText {
  id: number;
}

const MAX = 4;

export function Toasts({ game, view }: { game: Game; view: WorldView }) {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    let alive = true;
    let n = 0;
    const timers = new Set<number>();
    const push = (t: ToastText) => {
      if (!alive) return;
      const id = ++n;
      setItems((xs) => [...xs.slice(-(MAX - 1)), { ...t, id }]);
      const timer = window.setTimeout(
        () => {
          timers.delete(timer);
          if (alive) setItems((xs) => xs.filter((x) => x.id !== id));
        },
        t.kind === 'warn' ? 3400 : 2600,
      );
      timers.add(timer);
    };
    const batch = new GainBatcher(450, (text, resource) => push({ text, kind: 'gain', resource }));
    const flush = window.setInterval(() => batch.flushDue(performance.now()), 120);
    const offEvents = game.events.on((e) => {
      if (e.type === 'gain') batch.add(e.resource, e.amount, performance.now());
      else {
        const t = eventText(e);
        if (t) push(t);
      }
    });
    const offFeedback = view.onFeedback((text) => push({ text, kind: 'warn' }));
    const offBuild = view.build.onResult((r, kind, type) => push(resultText(r, kind, type)));
    return () => {
      alive = false;
      window.clearInterval(flush);
      for (const t of timers) window.clearTimeout(t);
      offEvents();
      offFeedback();
      offBuild();
    };
  }, [game, view]);

  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          {t.resource && <ResourceIcon id={t.resource} size={20} />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
