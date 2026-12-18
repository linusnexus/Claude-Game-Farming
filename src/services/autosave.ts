// Automatisch speichern: in festem Takt, wenn sich seit dem letzten Speichern etwas geändert hat, und sofort beim
// Verlassen der Seite (flush). Fehler (z. B. voller Speicher) brechen nichts ab; beim nächsten Mal wird es wiederholt.
import type { Game } from '../core/game';
import { serialize } from '../core/save';
import type { SaveRecord } from './saveStores';

export interface AutosaveOptions {
  intervalMs: number;
  device: string;
}

export class Autosave {
  private savedVersion: number;
  private lastSave = -Infinity;
  private busy = false;

  constructor(
    private readonly game: Game,
    private readonly store: { save(rec: SaveRecord): Promise<void> },
    private readonly opts: AutosaveOptions,
  ) {
    this.savedVersion = game.version;
  }

  get dirty(): boolean {
    return !this.game.readOnly && this.game.version !== this.savedVersion;
  }

  async tick(now: number = Date.now()): Promise<void> {
    if (this.lastSave === -Infinity) this.lastSave = now;
    if (!this.dirty || now - this.lastSave < this.opts.intervalMs) return;
    await this.flush(now);
  }

  async flush(now: number = Date.now()): Promise<void> {
    if (!this.dirty || this.busy) return;
    this.busy = true;
    const version = this.game.version;
    try {
      await this.store.save({ data: serialize(this.game.state), updatedAt: now, device: this.opts.device });
      this.savedVersion = version;
      this.lastSave = now;
    } catch {
      // beim nächsten Takt erneut
    } finally {
      this.busy = false;
    }
  }
}
