// Kleine Brücken zwischen Spiel/Welt und React: neu zeichnen, wenn sich der Spielstand oder der Bau-Modus ändert.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Game } from '../../core/game';
import type { BuildMode, BuildViewState } from '../../world/interact/BuildMode';

export function useGameVersion(game: Game): number {
  return useSyncExternalStore(
    (fn) => game.subscribe(fn),
    () => game.version,
  );
}

export function useBuildState(build: BuildMode): BuildViewState {
  const [state, setState] = useState<BuildViewState>(() => build.state);
  useEffect(() => {
    setState(build.state);
    return build.onState(setState);
  }, [build]);
  return state;
}
