import type { Building, Reward, SkillId, StoryPhase, TreeEntity, Villager } from './types';

/** Einfacher, typisierter Ereignis-Verteiler. */
export class EventBus<E extends { type: string }> {
  private fns = new Set<(e: E) => void>();

  on(fn: (e: E) => void): () => void {
    this.fns.add(fn);
    return () => {
      this.fns.delete(fn);
    };
  }

  emit(e: E): void {
    for (const fn of [...this.fns]) fn(e);
  }
}

export type ToastKind = 'info' | 'success' | 'warn' | 'reward';

/** Ereignisse der Spiel-Logik; die 3D-Welt und die Oberfläche hören darauf. */
export type GameEvent =
  | { type: 'buildingPlaced'; building: Building }
  | { type: 'buildingChanged'; building: Building }
  | { type: 'buildingRemoved'; id: number }
  | { type: 'treeAdded'; tree: TreeEntity }
  /** Ein junger Baum hat eine neue Größenstufe erreicht */
  | { type: 'treeChanged'; tree: TreeEntity }
  | { type: 'treeRemoved'; id: number }
  | { type: 'rockRemoved'; id: number }
  | { type: 'villagerArrived'; villager: Villager }
  | { type: 'villagerChanged'; villager: Villager }
  /** Schwebende Anzeige in der Welt; i/j in Kachel-Koordinaten (auch Bruchteile) */
  | { type: 'gain'; resource: string; amount: number; i: number; j: number }
  | { type: 'levelUp'; track: SkillId | 'village'; level: number; rewards: Reward }
  | { type: 'story'; chapter: string; phase: StoryPhase }
  | { type: 'region'; id: string }
  | { type: 'toast'; text: string; kind: ToastKind }
  | { type: 'species'; id: string; first: boolean }
  | { type: 'research'; id: string }
  | { type: 'order'; id: number; kind: 'new' | 'done' | 'discarded' };
