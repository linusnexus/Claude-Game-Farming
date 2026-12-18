// Vorläufiger Einstieg: lädt den lokalen Spielstand (oder beginnt neu) und zeigt die 3D-Welt.
// Menüs, Intro und Speichern folgen mit dem Oberflächen-Gerüst.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Game } from '../core/game';
import { newGame } from '../core/newgame';
import { catchUp, deserialize } from '../core/save';
import { LOCAL_SAVE_KEY, LocalSaveStore, browserStorage, deviceId } from '../services/saveStores';
import { Autosave } from '../services/autosave';
import { WorldView } from '../world/WorldView';
import { TouchControls } from './hud/TouchControls';
import { ActionPrompt } from './hud/ActionPrompt';
import { StaminaBar } from './hud/StaminaBar';
import { WorldMap } from './hud/WorldMap';
import { ResourceBar } from './hud/ResourceBar';
import { Toasts } from './hud/Toasts';
import { BuildPanel } from './hud/BuildPanel';
import { detectQuality } from '../world/quality';
import { readDevParams } from './devParams';
import { buildShowcase } from './devShowcase';
import { T } from './i18n';

declare global {
  interface Window {
    __wolkental?: { readonly ready: boolean; game: Game; view: WorldView; info: () => unknown };
  }
}

function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/** so oft wird gespeichert, wenn sich etwas geändert hat (zusätzlich beim Verlassen der Seite) */
const AUTOSAVE_MS = 15_000;

async function loadGame(store: LocalSaveStore): Promise<{ game: Game; canSave: boolean }> {
  let state = null;
  let canSave = true;
  try {
    const rec = await store.load();
    state = rec ? deserialize(rec.data) : null;
  } catch {
    // Stand aus einer neueren Version oder unlesbar: dieses Mal neu beginnen, nichts überschreiben
    state = null;
    canSave = false;
  }
  const game = new Game(state ?? newGame({ playerName: T.defaultPlayer, villageName: T.defaultVillage }));
  catchUp(game, Date.now());
  return { game, canSave };
}

/** speichert im Takt und beim Verlassen der Seite; liefert das Abmelden */
function startAutosave(game: Game, store: LocalSaveStore): () => void {
  const saver = new Autosave(game, store, { intervalMs: AUTOSAVE_MS, device: deviceId() });
  const timer = window.setInterval(() => void saver.tick(), 2000);
  const flush = () => void saver.flush();
  const hidden = () => {
    if (document.visibilityState === 'hidden') flush();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', hidden);
  return () => {
    flush();
    window.clearInterval(timer);
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', hidden);
  };
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [world, setWorld] = useState<WorldView | null>(null);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  // die große Karte verdeckt die Welt ganz: solange sie offen ist, steht die 3D-Welt still
  const pauseWorld = useCallback(
    (on: boolean) => {
      if (on) world?.stop();
      else world?.start();
    },
    [world],
  );
  const travelTo = useCallback((gx: number, gz: number, face?: { x: number; z: number }) => world?.travelTo(gx, gz, face) ?? false, [world]);
  const [touch] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true);

  // nach einem Klick mit Maus/Finger den Knopf nicht fokussiert lassen: sonst löst die Leertaste (Springen) ihn erneut aus
  useEffect(() => {
    const blur = (e: MouseEvent) => {
      const b = (e.target as HTMLElement | null)?.closest?.('button');
      if (b && e.detail > 0) b.blur();
    };
    document.addEventListener('click', blur);
    return () => document.removeEventListener('click', blur);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!hasWebGL2()) {
      setError(T.noWebGL);
      return;
    }
    const params = readDevParams(window.location.search);
    let view: WorldView | null = null;
    let stopSaving: (() => void) | null = null;
    let cancelled = false;
    const store = new LocalSaveStore(LOCAL_SAVE_KEY, browserStorage());
    // ?dev=buildings: Gebäude-Schau statt Spielstand (schreibgeschützt, nichts wird gespeichert)
    const start =
      params.scene === 'buildings' ? Promise.resolve({ game: new Game(buildShowcase(), { readOnly: true }), canSave: false }) : loadGame(store);
    start
      .then(({ game, canSave }) => {
        if (cancelled) return;
        if (canSave && !game.readOnly) stopSaving = startAutosave(game, store);
        view = new WorldView(canvas, game, {
          quality: params.quality ?? detectQuality(),
          dev: { hour: params.hour, season: params.season, weather: params.weather, fixedResolution: params.dev },
          control: params.control,
        });
        const v = view;
        v.onReady(() => setReady(true));
        v.onPrompt((it) => setPrompt(it?.label ?? null));
        v.onCameraMode((m) => setBuilding(m === 'build'));
        v.start();
        setWorld(v);
        if (params.dev) {
          window.__wolkental = {
            get ready() {
              return v.ready;
            },
            game,
            view: v,
            info: () => v.info(),
          };
        }
      })
      .catch((e: unknown) => {
        console.error(e);
        setError(T.startFailed);
      });
    return () => {
      cancelled = true;
      stopSaving?.();
      view?.dispose();
    };
  }, []);

  return (
    <>
      <canvas ref={canvasRef} className="world-canvas" />
      {ready && world && world.control === 'player' && !world.game.readOnly && (
        <>
          <ResourceBar game={world.game} />
          {!building && <WorldMap player={world.player} pause={pauseWorld} travel={travelTo} />}
          <Toasts game={world.game} view={world} />
          {(building || !touch) && (
            <button type="button" className={`mode-toggle${building ? ' is-on' : ''}`} onClick={() => world.setBuildMode(!building)}>
              {!touch && <kbd>B</kbd>}
              {building ? T.build.leave : T.build.enter}
            </button>
          )}
          {building ? (
            <BuildPanel game={world.game} build={world.build} touch={touch} />
          ) : (
            <>
              <ActionPrompt label={prompt} touch={touch}>
                <StaminaBar player={world.player} />
              </ActionPrompt>
              {touch && <TouchControls input={world.input} verb={prompt ? prompt.split(' · ')[0] : null} building={false} />}
            </>
          )}
        </>
      )}
      {!ready && !error && (
        <div className="boot-screen">
          <h1>{T.appName}</h1>
          <p>{T.booting}</p>
        </div>
      )}
      {error && (
        <div className="boot-screen boot-error">
          <h1>{T.appName}</h1>
          <p>{error}</p>
          <button type="button" onClick={() => window.location.reload()}>
            {T.reload}
          </button>
        </div>
      )}
    </>
  );
}
