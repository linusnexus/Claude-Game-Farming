// Vorräte oben links: Taler, Holz, Stein immer, dazu was sonst im Lager liegt; daneben das Dorflevel.
import type { Game } from '../../core/game';
import { RESOURCES, UNCAPPED } from '../../data';
import { storageCap } from '../../core/helpers';
import { villageLevel } from '../../core/progression';
import { ResourceIcon } from './ResourceIcon';
import { useGameVersion } from './useGame';

const ALWAYS = ['coins', 'wood', 'stone'];
const MORE = 6;

export function ResourceBar({ game }: { game: Game }) {
  useGameVersion(game);
  const s = game.state;
  const cap = storageCap(s);
  const others = Object.entries(s.resources)
    .filter(([id, n]) => !ALWAYS.includes(id) && (n ?? 0) >= 1 && RESOURCES[id])
    .sort(([a], [b]) => RESOURCES[a].tier - RESOURCES[b].tier || RESOURCES[a].name.localeCompare(RESOURCES[b].name))
    .slice(0, MORE)
    .map(([id]) => id);
  return (
    <div className="resource-bar">
      <div className="village-level" title="Dorflevel">
        <span className="village-level-num">{villageLevel(s)}</span>
      </div>
      <ul aria-label="Vorräte">
        {[...ALWAYS, ...others].map((id) => {
          const n = Math.floor(s.resources[id] ?? 0);
          const full = !UNCAPPED.has(id) && n >= cap;
          const name = RESOURCES[id]?.name ?? id;
          return (
            <li key={id} className={full ? 'is-full' : undefined} title={UNCAPPED.has(id) ? name : `${name} (Lager ${n} / ${cap})`}>
              <ResourceIcon id={id} />
              <span className="res-amount">{n.toLocaleString('de-DE')}</span>
              <span className="sr-only">{name}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
