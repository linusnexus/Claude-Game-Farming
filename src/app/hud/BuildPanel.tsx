// Bau-Oberfläche: unten das Baumenü (Reiter je Art, Karten mit Kosten), beim Platzieren eine Leiste mit Drehen,
// Bauen und Abbrechen, bei einem angetippten Gebäude eine Karte mit Ausbauen, Versetzen und Abreißen.
import { useEffect, useMemo, useState } from 'react';
import type { Game } from '../../core/game';
import type { Cost } from '../../core/types';
import { BUILDINGS, RESOURCES, type BuildingCategory } from '../../data';
import { buildMenu, CATEGORY_ORDER, type BuildMenuEntry } from '../../core/buildMenu';
import { buildingCost } from '../../core/formulas';
import { buildingById, res } from '../../core/helpers';
import type { BuildMode } from '../../world/interact/BuildMode';
import type { PlacementState } from '../../world/interact/Placement';
import { ResourceIcon } from './ResourceIcon';
import { useBuildState, useGameVersion } from './useGame';
import { T } from '../i18n';

function CostList({ game, cost }: { game: Game; cost: Cost }) {
  const parts = Object.entries(cost).filter(([, n]) => (n ?? 0) > 0);
  if (parts.length === 0) return <span className="cost-free">{T.build.free}</span>;
  return (
    <ul className="cost-list">
      {parts.map(([id, n]) => (
        <li key={id} className={res(game.state, id) < (n ?? 0) ? 'is-short' : undefined} title={RESOURCES[id]?.name ?? id}>
          <ResourceIcon id={id} size={16} />
          {n}
        </li>
      ))}
    </ul>
  );
}

/** Grundriss als kleines Kachelraster: zeigt auf einen Blick, wie viel Platz ein Gebäude braucht */
function Footprint({ size }: { size: [number, number] }) {
  const [w, d] = size;
  const cell = Math.min(10, 34 / Math.max(w, d));
  return (
    <svg className="footprint" width={34} height={34} viewBox="0 0 34 34" aria-hidden="true">
      {Array.from({ length: w * d }, (_, k) => (
        <rect
          key={k}
          x={(34 - w * cell) / 2 + (k % w) * cell + 0.75}
          y={(34 - d * cell) / 2 + Math.floor(k / w) * cell + 0.75}
          width={cell - 1.5}
          height={cell - 1.5}
          rx={1.5}
        />
      ))}
    </svg>
  );
}

function MenuCard({ game, e, onPick }: { game: Game; e: BuildMenuEntry; onPick: (id: string) => void }) {
  return (
    <li>
      <button
        type="button"
        className={`build-card${e.unlocked ? '' : ' is-locked'}${e.unlocked && !e.affordable ? ' is-short' : ''}`}
        disabled={!e.unlocked}
        onClick={() => onPick(e.id)}
        title={e.description}
      >
        <span className="build-card-head">
          <Footprint size={e.size} />
          <span className="build-card-name">{e.name}</span>
        </span>
        {e.unlocked ? <CostList game={game} cost={e.cost} /> : <span className="build-card-lock">{e.hint}</span>}
      </button>
    </li>
  );
}

function BuildMenuSheet({ game, build, touch }: { game: Game; build: BuildMode; touch: boolean }) {
  const version = useGameVersion(game);
  const entries = useMemo(() => buildMenu(game), [game, version]);
  const cats = CATEGORY_ORDER.filter((c) => entries.some((e) => e.category === c && e.unlocked));
  const [picked, setCat] = useState<BuildingCategory>(cats[0] ?? 'housing');
  const cat = cats.includes(picked) ? picked : (cats[0] ?? 'housing');
  const shown = entries.filter((e) => e.category === cat);
  return (
    <section className="build-sheet" aria-label={T.build.menu}>
      <div className="build-sheet-top">
        <div className="build-tabs" role="tablist">
          {cats.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={c === cat} className="build-tab" onClick={() => setCat(c)}>
              {T.build.categories[c]}
            </button>
          ))}
        </div>
        <p className="build-sheet-hint">{touch ? T.build.hintTouch : T.build.hintMouse}</p>
      </div>
      <ul className="build-cards">
        {shown.map((e) => (
          <MenuCard key={e.id} game={game} e={e} onPick={(id) => build.begin(id)} />
        ))}
      </ul>
    </section>
  );
}

function PlacementBar({ game, build, p, touch }: { game: Game; build: BuildMode; p: PlacementState; touch: boolean }) {
  useGameVersion(game);
  const name = BUILDINGS[p.type]?.name ?? p.type;
  return (
    <section className={`placement-bar${p.ok ? ' is-ok' : ' is-bad'}`} aria-label={name}>
      <div className="placement-info">
        <strong>{p.mode === 'move' ? `${name} ${T.build.moving}` : name}</strong>
        <span className="placement-status">{p.ok ? (touch ? T.build.fitsTouch : T.build.fitsMouse) : p.reason}</span>
        {p.mode === 'place' && <CostList game={game} cost={p.cost} />}
      </div>
      <div className="placement-actions">
        <button type="button" className="hud-btn" onClick={() => build.rotate()}>
          {!touch && <kbd>R</kbd>}
          {T.build.rotate}
        </button>
        <button type="button" className="hud-btn" onClick={() => build.cancel()}>
          {!touch && <kbd>Esc</kbd>}
          {T.build.cancel}
        </button>
        <button type="button" className="hud-btn hud-btn-go" disabled={!p.ok} onClick={() => build.confirm()}>
          {!touch && <kbd>Enter</kbd>}
          {p.mode === 'move' ? T.build.moveHere : T.build.buildHere}
        </button>
      </div>
    </section>
  );
}

function SelectionCard({ game, build, id }: { game: Game; build: BuildMode; id: number }) {
  useGameVersion(game);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => setConfirming(false), [id]);
  const b = buildingById(game.state, id);
  if (!b) return null;
  const def = BUILDINGS[b.type];
  if (!def) return null;
  const c = b.construction;
  const progress = c ? Math.round((1 - c.remaining / Math.max(1, c.total)) * 100) : null;
  const atMax = b.level >= def.maxLevel;
  const fixed = b.type === 'townhall' || def.permanent === true;
  const nextCost = atMax ? {} : buildingCost(def, b.level + 1);
  return (
    <section className="select-card" aria-label={def.name}>
      <header>
        <div>
          <h2>{def.name}</h2>
          <p>
            {def.maxLevel > 1 ? `${T.build.level} ${b.level} / ${def.maxLevel}` : def.description}
            {progress !== null && ` · ${c?.kind === 'build' ? T.build.underConstruction : T.build.upgrading} ${progress} %`}
          </p>
        </div>
        <button type="button" className="hud-close" aria-label={T.build.close} onClick={() => build.select(null)}>
          ×
        </button>
      </header>
      {confirming ? (
        <div className="select-confirm">
          <p>{T.build.demolishQuestion}</p>
          <div className="select-actions">
            <button type="button" className="hud-btn" onClick={() => setConfirming(false)}>
              {T.build.keep}
            </button>
            <button type="button" className="hud-btn hud-btn-danger" onClick={() => build.demolish(id)}>
              {T.build.demolishYes}
            </button>
          </div>
        </div>
      ) : (
        <div className="select-actions">
          {def.maxLevel > 1 && (
            <button type="button" className="hud-btn hud-btn-go" disabled={atMax || !!c} onClick={() => build.upgrade(id)}>
              <span>{atMax ? T.build.maxLevel : T.build.upgrade}</span>
              {!atMax && <CostList game={game} cost={nextCost} />}
            </button>
          )}
          <button type="button" className="hud-btn" onClick={() => build.beginMove(id)}>
            {T.build.move}
          </button>
          <button type="button" className="hud-btn hud-btn-danger" disabled={fixed} title={fixed ? T.build.fixed : undefined} onClick={() => setConfirming(true)}>
            {T.build.demolish}
          </button>
        </div>
      )}
    </section>
  );
}

export function BuildPanel({ game, build, touch }: { game: Game; build: BuildMode; touch: boolean }) {
  const st = useBuildState(build);
  if (st.placement) return <PlacementBar game={game} build={build} p={st.placement} touch={touch} />;
  if (st.selected !== null) return <SelectionCard game={game} build={build} id={st.selected} />;
  return <BuildMenuSheet game={game} build={build} touch={touch} />;
}
