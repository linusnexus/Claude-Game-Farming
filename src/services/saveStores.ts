// Speicherorte für Spielstände. Lokal (localStorage) wird immer gespeichert; die Cloud kommt mit Konto dazu.
import { SaveError, deserialize } from '../core/save';

export interface SaveRecord {
  /** serialisierter Spielstand (siehe core/save.ts) */
  data: string;
  /** Zeitpunkt des Speicherns (ms) */
  updatedAt: number;
  /** Kennung des Geräts, das gespeichert hat */
  device: string;
}

export interface SaveStore {
  load(): Promise<SaveRecord | null>;
  save(rec: SaveRecord): Promise<void>;
}

/** Der Teil der Web-Storage-Schnittstelle, den das Spiel braucht */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Ersatz, wenn localStorage fehlt oder gesperrt ist (z. B. privater Modus) – und für Tests */
export class MemoryStorage implements KeyValueStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

let fallback: MemoryStorage | null = null;

/** localStorage, falls nutzbar – sonst ein Speicher nur für diese Sitzung */
export function browserStorage(): KeyValueStorage {
  try {
    const ls = (globalThis as { localStorage?: KeyValueStorage }).localStorage;
    if (ls) {
      const probe = '__wolkental_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    }
  } catch {
    // gesperrt oder voll: weiter mit dem Ersatz
  }
  fallback ??= new MemoryStorage();
  return fallback;
}

export const LOCAL_SAVE_KEY = 'wolkental:save';
export const DEVICE_KEY = 'wolkental:device';

function randomId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Feste Kennung dieses Geräts (für die Konfliktabfrage zwischen Geräten) */
export function deviceId(storage: KeyValueStorage = browserStorage()): string {
  const known = storage.getItem(DEVICE_KEY);
  if (known && /^[a-z0-9-]{8,}$/.test(known)) return known;
  const id = randomId().toLowerCase();
  try {
    storage.setItem(DEVICE_KEY, id);
  } catch {
    // ohne Speicher gilt die Kennung nur für diese Sitzung
  }
  return id;
}

function isSaveRecord(v: unknown): v is SaveRecord {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return typeof r.data === 'string' && typeof r.updatedAt === 'number' && typeof r.device === 'string';
}

export class LocalSaveStore implements SaveStore {
  /** true, nachdem ein beschädigter Stand in die Sicherungskopie verschoben wurde (für einen Hinweis) */
  recovered = false;

  constructor(
    readonly key: string = LOCAL_SAVE_KEY,
    private readonly storage: KeyValueStorage = browserStorage(),
  ) {}

  get backupKey(): string {
    return `${this.key}:backup`;
  }

  /**
   * Liest den Stand. Ist er beschädigt, wird er unter `<key>:backup` aufgehoben und null geliefert (das Spiel
   * startet dann neu statt mit einer weißen Seite). Stände aus einer neueren Spielversion bleiben unangetastet
   * und werfen SaveError ('future').
   */
  async load(): Promise<SaveRecord | null> {
    const text = this.storage.getItem(this.key);
    if (text === null) return null;
    try {
      const rec: unknown = JSON.parse(text);
      if (!isSaveRecord(rec)) throw new SaveError('Der Spielstand ist beschädigt.');
      deserialize(rec.data);
      return rec;
    } catch (e) {
      if (e instanceof SaveError && e.kind === 'future') throw e;
      try {
        this.storage.setItem(this.backupKey, text);
      } catch {
        // kein Platz für die Sicherungskopie – der beschädigte Stand ist ohnehin nicht mehr lesbar
      }
      this.storage.removeItem(this.key);
      this.recovered = true;
      return null;
    }
  }

  async save(rec: SaveRecord): Promise<void> {
    this.storage.setItem(this.key, JSON.stringify(rec));
  }
}
