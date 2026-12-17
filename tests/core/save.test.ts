import { describe, expect, it } from 'vitest';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { AWAY_SUMMARY_MS, SaveError, catchUp, deserialize, migrate, serialize } from '../../src/core/save';
import { SAVE_VERSION } from '../../src/core/types';
import { LocalSaveStore, MemoryStorage, deviceId, type KeyValueStorage, type SaveRecord } from '../../src/services/saveStores';

const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);
const HOUR = 3_600_000;

function played(): Game {
  const g = new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 }));
  g.dispatch({ type: 'storySceneDone', sceneId: 'prolog_intro' });
  g.dispatch({ type: 'observeSpecies', speciesId: 'rotkehlchen' });
  g.tick(T0 + HOUR);
  return g;
}

/** Ein Spielstand aus der Zeit vor SAVE_VERSION (Prototyp-Format) */
const V0_FIXTURE = {
  id: 'alt-1',
  createdAt: T0 - 10 * HOUR,
  lastTick: T0 - HOUR,
  playerName: 'Lina',
  villageName: 'Altdorf',
  seed: 7,
  resources: { coins: 500, wood: 30 },
  buildings: [
    { id: 1, type: 'townhall', i: 30, j: 28, rot: 0, level: 2, construction: null, workers: [], recipe: null, progress: 0, status: 'idle', crop: null, auto: true },
  ],
  villagers: [
    {
      id: 2,
      name: 'Opa Tomas',
      character: 'tomas',
      appearance: { skin: 1, hair: 2, hairStyle: 0, eyes: 3, outfit: 0, top: 4, bottom: 5, accessory: 0, height: 1 },
      traits: ['calm'],
      home: null,
      job: null,
      needs: { food: 80, energy: 80, fun: 80, social: 80 },
      mood: 70,
      xp: 0,
      friendship: 25,
      favoriteFood: 'soup',
      arrivedAt: T0 - 10 * HOUR,
    },
  ],
  trees: [{ id: 3, i: 20, j: 20, species: 'oak', growth: 1, scale: 1 }],
  rocks: [],
  nextId: 4,
  regions: ['talgrund'],
  villageXp: 120,
  skillsXp: { farming: 50 },
  research: ['farm_rotation'],
  codex: { rotkehlchen: 3 },
  story: { chapter: 'k2', phase: 'active', done: ['prolog', 'k1'] },
  stats: { planted: 4, decorations: 2, felled: 9 },
};

function record(data: string): SaveRecord {
  return { data, updatedAt: T0, device: 'test' };
}

describe('Spielstand (de)serialisieren', () => {
  it('Rundreise erhält den Spielstand vollständig', () => {
    const g = played();
    const back = deserialize(serialize(g.state));
    expect(back).toEqual(g.state);
    expect(back.version).toBe(SAVE_VERSION);
  });

  it('kaputtes JSON wirft SaveError', () => {
    expect(() => deserialize('{"version": 1, "seed": ')).toThrow(SaveError);
    expect(() => deserialize('42')).toThrow(SaveError);
    expect(() => deserialize('null')).toThrow(SaveError);
  });

  it('unvollständige Stände werden abgelehnt', () => {
    const s = JSON.parse(serialize(played().state));
    delete s.buildings;
    expect(() => deserialize(JSON.stringify(s))).toThrow(SaveError);
  });

  it('Stände aus einer neueren Spielversion werden nicht angefasst', () => {
    const s = JSON.parse(serialize(played().state));
    s.version = SAVE_VERSION + 1;
    try {
      deserialize(JSON.stringify(s));
      throw new Error('erwartet: SaveError');
    } catch (e) {
      expect(e).toBeInstanceOf(SaveError);
      expect((e as SaveError).kind).toBe('future');
    }
  });

  it('ein Version-0-Stand wird migriert und ist spielbar', () => {
    const s = migrate(structuredClone(V0_FIXTURE));
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.research).toEqual({ done: ['farm_rotation'], active: [] });
    expect(s.codex.rotkehlchen).toMatchObject({ count: 3 });
    expect(s.story).toMatchObject({ chapter: 'k2', phase: 'active', delivered: [], seen: [] });
    expect(s.stats).toMatchObject({ planted_trees: 4, decor_placed: 2, felled: 9 });
    expect(s.stats.planted).toBeUndefined();
    expect(s.villagers[0].lastFoods).toEqual([]);
    expect(s.villagers[0].wish).toBeNull();
    expect(s.skillsXp.farming).toBe(50);
    expect(s.skillsXp.nature).toBe(0);
    expect(s.orders).toEqual([]);
    expect(s.goals.daily.goals).toEqual([]);
    const g = new Game(s);
    expect(() => g.tick(T0)).not.toThrow();
    expect(g.state.orders.length).toBeGreaterThanOrEqual(3);
    expect(g.state.goals.daily.goals.length).toBe(3);
  });

  it('fehlende neuere Felder werden mit Standardwerten ergänzt', () => {
    const s = JSON.parse(serialize(played().state));
    delete s.codex;
    delete s.flags;
    delete s.achievements;
    const back = deserialize(JSON.stringify(s));
    expect(back.codex).toEqual({});
    expect(back.flags).toEqual({});
    expect(back.achievements).toEqual({});
  });

  it('nextId liegt immer über allen vergebenen IDs', () => {
    const s = JSON.parse(serialize(played().state));
    s.nextId = 1;
    const back = deserialize(JSON.stringify(s));
    const ids = [...back.buildings, ...back.villagers, ...back.trees, ...back.rocks, ...back.orders].map((x) => x.id);
    expect(back.nextId).toBeGreaterThan(Math.max(...ids));
  });
});

describe('Lokaler Speicher', () => {
  it('speichert und liest einen Stand', async () => {
    const storage = new MemoryStorage();
    const store = new LocalSaveStore('wolkental:save', storage);
    expect(await store.load()).toBeNull();
    const rec = record(serialize(played().state));
    await store.save(rec);
    expect(await store.load()).toEqual(rec);
  });

  it('ein beschädigter Eintrag wird als Sicherungskopie aufgehoben, load() liefert null', async () => {
    const storage = new MemoryStorage();
    storage.setItem('wolkental:save', '{kaputt');
    const store = new LocalSaveStore('wolkental:save', storage);
    expect(store.recovered).toBe(false);
    expect(await store.load()).toBeNull();
    expect(storage.getItem('wolkental:save:backup')).toBe('{kaputt');
    expect(storage.getItem('wolkental:save')).toBeNull();
    expect(store.recovered).toBe(true);
  });

  it('auch ohne Platz für die Sicherungskopie startet das Spiel neu statt abzustürzen', async () => {
    const storage = new MemoryStorage();
    storage.setItem('wolkental:save', '{kaputt');
    const tight: KeyValueStorage = {
      getItem: (k) => storage.getItem(k),
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: (k) => storage.removeItem(k),
    };
    const store = new LocalSaveStore('wolkental:save', tight);
    expect(await store.load()).toBeNull();
  });

  it('auch kaputte Spieldaten in einem gültigen Eintrag landen in der Sicherungskopie', async () => {
    const storage = new MemoryStorage();
    const broken = JSON.stringify(record('{"version":1}'));
    storage.setItem('wolkental:save', broken);
    const store = new LocalSaveStore('wolkental:save', storage);
    expect(await store.load()).toBeNull();
    expect(storage.getItem('wolkental:save:backup')).toBe(broken);
  });

  it('ein Stand aus einer neueren Version bleibt unangetastet', async () => {
    const storage = new MemoryStorage();
    const s = JSON.parse(serialize(played().state));
    s.version = SAVE_VERSION + 1;
    const entry = JSON.stringify(record(JSON.stringify(s)));
    storage.setItem('wolkental:save', entry);
    const store = new LocalSaveStore('wolkental:save', storage);
    await expect(store.load()).rejects.toBeInstanceOf(SaveError);
    expect(storage.getItem('wolkental:save')).toBe(entry);
    expect(storage.getItem('wolkental:save:backup')).toBeNull();
  });

  it('ein voller Speicher meldet den Fehler', async () => {
    const full: KeyValueStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    };
    const store = new LocalSaveStore('wolkental:save', full);
    await expect(store.save(record('{}'))).rejects.toThrow();
  });

  it('jedes Gerät bekommt eine feste Kennung', () => {
    const storage = new MemoryStorage();
    const a = deviceId(storage);
    expect(a).toMatch(/^[a-z0-9-]{8,}$/);
    expect(deviceId(storage)).toBe(a);
  });
});

describe('Aufholen nach Pause oder Hintergrund-Tab', () => {
  it('rechnet die verpasste Zeit nach und meldet eine Zusammenfassung', () => {
    const g = new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 }));
    const r = catchUp(g, T0 + 2 * HOUR);
    expect(r.awayMs).toBe(2 * HOUR);
    expect(r.summary.seconds).toBe(7200);
    expect(r.showSummary).toBe(true);
    expect(g.state.lastTick).toBe(T0 + 2 * HOUR);
    const short = catchUp(g, T0 + 2 * HOUR + AWAY_SUMMARY_MS - 1000);
    expect(short.showSummary).toBe(false);
  });

  it('eine zurückgestellte Uhr bringt das Spiel nicht durcheinander', () => {
    const g = new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 }));
    const r = catchUp(g, T0 - HOUR);
    expect(r.awayMs).toBe(0);
    expect(r.showSummary).toBe(false);
    expect(g.state.lastTick).toBe(T0 - HOUR);
    catchUp(g, T0 - HOUR + 60_000);
    expect(g.state.lastTick).toBe(T0 - HOUR + 60_000);
  });
});
