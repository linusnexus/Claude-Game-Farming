import { describe, expect, it } from 'vitest';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { BUILDINGS } from '../../src/data';
import { buildMenu, CATEGORY_ORDER } from '../../src/core/buildMenu';

const T0 = Date.UTC(2026, 11, 17, 12);
const make = () => new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 }));

describe('Baumenü', () => {
  it('zeigt freigeschaltete Gebäude mit ihren Kosten', () => {
    const g = make();
    const house = buildMenu(g).find((e) => e.id === 'house');
    expect(house).toBeDefined();
    expect(house!.unlocked).toBe(true);
    expect(house!.name).toBe(BUILDINGS.house.name);
    expect(house!.cost).toEqual(BUILDINGS.house.cost);
  });

  it('lässt Einmaliges weg, das schon steht, und Unabreißbares', () => {
    const ids = buildMenu(make()).map((e) => e.id);
    expect(ids).not.toContain('townhall');
    for (const id of ids) expect(BUILDINGS[id].permanent).not.toBe(true);
  });

  it('gesperrte Gebäude tragen einen Hinweis, freigeschaltete keinen', () => {
    const menu = buildMenu(make());
    const locked = menu.filter((e) => !e.unlocked);
    expect(locked.length).toBeGreaterThan(0);
    for (const e of locked) expect(e.hint).toMatch(/\S/);
    for (const e of menu.filter((x) => x.unlocked)) expect(e.hint).toBeNull();
  });

  it('bezahlbar folgt den Vorräten; Fehlendes wird benannt', () => {
    const g = make();
    const house = () => buildMenu(g).find((e) => e.id === 'house')!;
    for (const k of Object.keys(g.state.resources)) g.state.resources[k] = 0;
    expect(house().affordable).toBe(false);
    expect(house().missing).toMatch(/\S/);
    for (const [k, v] of Object.entries(BUILDINGS.house.cost)) g.state.resources[k] = v ?? 0;
    expect(house().affordable).toBe(true);
    expect(house().missing).toBeNull();
  });

  it('freigeschaltete zuerst, innerhalb nach Kategorie-Reihenfolge', () => {
    const menu = buildMenu(make());
    const firstLocked = menu.findIndex((e) => !e.unlocked);
    expect(menu.slice(firstLocked).every((e) => !e.unlocked)).toBe(true);
    const unlocked = menu.slice(0, firstLocked).map((e) => CATEGORY_ORDER.indexOf(e.category));
    expect(unlocked).toEqual([...unlocked].sort((a, b) => a - b));
  });
});
