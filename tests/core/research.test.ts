import { describe, expect, it } from 'vitest';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { getModifiers } from '../../src/core/modifiers';
import { isUnlocked } from '../../src/core/conditions';
import { totalXpForLevel } from '../../src/core/progression';
import { RESEARCH_CATEGORIES, allResearch, masteryCost, researchById, validateResearch } from '../../src/data/research';
import { validateContent } from '../../src/data/validate';
import type { GameEvent } from '../../src/core/events';
import { BUILDINGS, CROPS, RECIPES } from '../../src/data';

const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);

function fresh(level = 8, knowledge = 100_000): Game {
  const g = new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: T0 }));
  g.state.villageXp = totalXpForLevel(level);
  g.state.resources.knowledge = knowledge;
  Object.assign(g.state.resources, { stone: 150, planks: 150 });
  return g;
}

/** Forschung sofort abschließen (für Voraussetzungen) */
function grant(g: Game, ...ids: string[]): void {
  g.state.research.done.push(...ids);
}

function finishActive(g: Game): void {
  const longest = Math.max(...g.state.research.active.map((a) => researchById(a.id)!.time));
  g.tick(g.state.lastTick + (longest + 1) * 1000);
}

describe('Forschungsbaum', () => {
  const all = allResearch();

  it('hat ~40 Kernknoten und 10 × 100 Meisterschaftsstufen', () => {
    expect(all.length).toBeGreaterThanOrEqual(1040);
    expect(RESEARCH_CATEGORIES).toHaveLength(10);
    const core = all.filter((r) => r.tier === undefined);
    expect(core.length).toBeGreaterThanOrEqual(40);
    for (const c of RESEARCH_CATEGORIES) {
      expect(core.filter((r) => r.category === c.id).length).toBeGreaterThanOrEqual(4);
      expect(all.filter((r) => r.category === c.id && r.tier !== undefined)).toHaveLength(100);
    }
  });

  it('hat eindeutige IDs, nur existierende Voraussetzungen und keine Zyklen', () => {
    const ids = new Set(all.map((r) => r.id));
    expect(ids.size).toBe(all.length);
    for (const r of all) for (const q of r.requires) expect(ids.has(q), `${r.id} → ${q}`).toBe(true);
    const state = new Map<string, 0 | 1 | 2>();
    const visit = (id: string): void => {
      const s = state.get(id) ?? 0;
      if (s === 2) return;
      expect(s, `Zyklus bei ${id}`).toBe(0);
      state.set(id, 1);
      for (const q of researchById(id)!.requires) visit(q);
      state.set(id, 2);
    };
    for (const r of all) visit(r.id);
  });

  it('Meisterschaft kostet 60 · Stufe^1,7 Wissen und baut aufeinander auf', () => {
    expect(masteryCost(1)).toBe(60);
    expect(masteryCost(10)).toBe(Math.round(60 * Math.pow(10, 1.7)));
    const m10 = researchById('farming_m10')!;
    expect(m10.cost.knowledge).toBe(masteryCost(10));
    expect(m10.requires).toEqual(['farming_m9']);
    expect(researchById('farming_m1')!.requires.every((q) => researchById(q)!.tier === undefined)).toBe(true);
    expect(researchById('farming_m11')!.villageLevel).toBeGreaterThan(m10.villageLevel);
  });

  it('Wirkungen zeigen auf existierende Gebäude, Pflanzen und Rezepte', () => {
    for (const r of all)
      for (const e of r.effects) {
        if (e.kind === 'speed') expect(['all', 'field', 'research'].includes(e.target) || !!BUILDINGS[e.target], `${r.id}: ${e.target}`).toBe(true);
        if (e.kind === 'yield') expect(e.target === 'all' || !!CROPS[e.target], `${r.id}: ${e.target}`).toBe(true);
        if (e.kind === 'unlock') {
          const [kind, id] = e.id.split(':');
          const table = kind === 'crop' ? CROPS : kind === 'building' ? BUILDINGS : RECIPES;
          expect(!!table[id], `${r.id}: ${e.id}`).toBe(true);
        }
      }
  });

  it('besteht die Inhaltsprüfung', () => {
    expect(validateResearch()).toEqual([]);
    expect(validateContent()).toEqual([]);
  });

  it('jeder Knoten hat Namen, Beschreibung, Zeit und mindestens eine Wirkung', () => {
    for (const r of all) {
      expect(r.name.length).toBeGreaterThan(2);
      expect(r.description.length).toBeGreaterThan(5);
      expect(r.time).toBeGreaterThan(0);
      expect(r.effects.length).toBeGreaterThan(0);
    }
  });
});

describe('Forschen', () => {
  it('verlangt Voraussetzungen, Dorflevel und Wissen', () => {
    const g = fresh();
    const r1 = g.dispatch({ type: 'startResearch', id: 'farm_irrigation' });
    expect(r1.ok === false && r1.reason).toMatch(/Fruchtfolge/);
    const low = fresh(5);
    const r2 = low.dispatch({ type: 'startResearch', id: 'farm_rotation' });
    expect(r2.ok === false && r2.reason).toMatch(/Dorflevel 8/);
    const poor = fresh(8, 1);
    const r3 = poor.dispatch({ type: 'startResearch', id: 'farm_rotation' });
    expect(r3.ok === false && r3.reason).toMatch(/Wissen/);
    expect(g.dispatch({ type: 'startResearch', id: 'nope' }).ok).toBe(false);
  });

  it('zieht die Kosten ab, forscht und wirkt danach', () => {
    const g = fresh();
    const ev: GameEvent[] = [];
    g.events.on((e) => ev.push(e));
    const def = researchById('farm_rotation')!;
    expect(getModifiers(g.state).yield('wheat')).toBe(1);
    expect(g.dispatch({ type: 'startResearch', id: 'farm_rotation' })).toEqual({ ok: true });
    expect(g.state.resources.knowledge).toBe(100_000 - def.cost.knowledge);
    expect(g.state.research.active.map((a) => a.id)).toEqual(['farm_rotation']);
    const again = g.dispatch({ type: 'startResearch', id: 'farm_rotation' });
    expect(again.ok === false && again.reason).toMatch(/läuft/);
    g.tick(T0 + (def.time - 2) * 1000);
    expect(g.state.research.done).not.toContain('farm_rotation');
    g.tick(T0 + (def.time + 1) * 1000);
    expect(g.state.research.done).toContain('farm_rotation');
    expect(g.state.research.active).toEqual([]);
    expect(getModifiers(g.state).yield('wheat')).toBeGreaterThan(1);
    expect(ev.some((e) => e.type === 'research' && e.id === 'farm_rotation')).toBe(true);
    expect(g.state.skillsXp.research).toBeGreaterThan(0);
    const r = g.dispatch({ type: 'startResearch', id: 'farm_rotation' });
    expect(r.ok === false && r.reason).toMatch(/schon erforscht/);
  });

  it('zahlt auch Material-Kosten', () => {
    const g = fresh(12);
    const def = researchById('arch_cellars')!;
    expect(def.cost.resources).toBeDefined();
    const [res, n] = Object.entries(def.cost.resources!)[0];
    g.state.resources[res] = n! - 1;
    const r = g.dispatch({ type: 'startResearch', id: 'arch_cellars' });
    expect(r.ok).toBe(false);
    g.state.resources[res] = n! + 5;
    expect(g.dispatch({ type: 'startResearch', id: 'arch_cellars' })).toEqual({ ok: true });
    expect(g.state.resources[res]).toBe(5);
  });

  it('nur ein Forschungsplatz, bis die Gelehrtenrunde einen zweiten bringt', () => {
    const g = fresh(20);
    expect(g.dispatch({ type: 'startResearch', id: 'farm_rotation' })).toEqual({ ok: true });
    const r = g.dispatch({ type: 'startResearch', id: 'trade_scales' });
    expect(r.ok === false && r.reason).toMatch(/Forschungsplatz/);
    grant(g, 'com_school', 'com_scholars');
    expect(getModifiers(g.state).researchSlots).toBe(2);
    expect(g.dispatch({ type: 'startResearch', id: 'trade_scales' })).toEqual({ ok: true });
    finishActive(g);
    expect(g.state.research.done).toEqual(expect.arrayContaining(['farm_rotation', 'trade_scales']));
  });

  it('Wirkungen: Bautrupps, Lager, Freischaltungen', () => {
    const g = fresh(20);
    expect(getModifiers(g.state).buildSlots).toBe(2);
    grant(g, 'arch_scaffold');
    expect(getModifiers(g.state).buildSlots).toBe(3);
    grant(g, 'arch_cellars');
    expect(getModifiers(g.state).storageBonus).toBeGreaterThan(0);
    const low = fresh(15);
    expect(isUnlocked(low.state, 'crop', 'moonflower')).toBe(false);
    grant(low, 'farm_rotation', 'farm_irrigation', 'farm_greenhouse', 'farm_moonflower');
    expect(isUnlocked(low.state, 'crop', 'moonflower')).toBe(true);
    expect(getModifiers(low.state).offSeason).toBeGreaterThan(0.25);
  });

  it('Forschung beschleunigt mit dem Forschungs-Level', () => {
    const g = fresh();
    g.state.skillsXp.research = totalXpForLevel(51);
    const def = researchById('farm_rotation')!;
    expect(g.dispatch({ type: 'startResearch', id: 'farm_rotation' })).toEqual({ ok: true });
    g.tick(T0 + Math.ceil((def.time / 1.5) + 2) * 1000);
    expect(g.state.research.done).toContain('farm_rotation');
  });
});
