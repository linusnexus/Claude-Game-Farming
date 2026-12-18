// Vorläufiger Einstieg: lädt den lokalen Spielstand (oder beginnt neu) und zeigt die 3D-Welt.
// Menüs, Intro und Speichern folgen mit dem Oberflächen-Gerüst.
import { useEffect, useRef, useState } from 'react';
import { Game } from '../core/game';
import { newGame } from '../core/newgame';
import { catchUp, deserialize } from '../core/save';
import { LOCAL_SAVE_KEY, LocalSaveStore, browserStorage } from '../services/saveStores';
import { WorldView } from '../world/WorldView';
import { TouchControls } from './hud/TouchControls';
import { ActionPrompt } from './hud/ActionPrompt';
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

async function loadGame(): Promise<Game> {
  const store = new LocalSaveStore(LOCAL_SAVE_KEY, browserStorage());
  let state = null;
  try {
    const rec = await store.load();
    state = rec ? deserialize(rec.data) : null;
  } catch {
    // Stand aus einer neueren Version oder unlesbar: dieses Mal neu beginnen, nichts überschreiben
    state = null;
  }
  const game = new Game(state ?? newGame({ playerName: T.defaultPlayer, villageName: T.defaultVillage }));
  catchUp(game, Date.now());
  return game;
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [world, setWorld] = useState<WorldView | null>(null);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; n: number } | null>(null);
  const [building, setBuilding] = useState(false);
  const [touch] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!hasWebGL2()) {
      setError(T.noWebGL);
      return;
    }
    const params = readDevParams(window.location.search);
    let view: WorldView | null = null;
    let cancelled = false;
    // ?dev=buildings: Gebäude-Schau statt Spielstand (schreibgeschützt, nichts wird gespeichert)
    const start = params.scene === 'buildings' ? Promise.resolve(new Game(buildShowcase(), { readOnly: true })) : loadGame();
    start
      .then((game) => {
        if (cancelled) return;
        view = new WorldView(canvas, game, {
          quality: params.quality ?? detectQuality(),
          dev: { hour: params.hour, season: params.season, weather: params.weather, fixedResolution: params.dev },
          control: params.control,
        });
        const v = view;
        v.onReady(() => setReady(true));
        v.onPrompt((it) => setPrompt(it?.label ?? null));
        let n = 0;
        v.onFeedback((text) => setFeedback({ text, n: ++n }));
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
      view?.dispose();
    };
  }, []);

  return (
    <>
      <canvas ref={canvasRef} className="world-canvas" />
      {ready && world && world.control === 'player' && !world.game.readOnly && (
        <>
          <ActionPrompt label={building ? null : prompt} feedback={feedback} touch={touch} />
          {touch && <TouchControls input={world.input} verb={building || !prompt ? null : prompt.split(' · ')[0]} building={building} />}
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
