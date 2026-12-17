import { describe, expect, it } from 'vitest';
import { Game } from '../../src/core/game';
import { newGame } from '../../src/core/newgame';
import { totalXpForLevel } from '../../src/core/progression';
import { clockAt } from '../../src/core/clock';
import { regionIdAt } from '../../src/core/worldgen';
import { currentChapter, objectiveProgress } from '../../src/core/sim/story';
import { CHAPTERS, chapterById, formatStoryText, speakerName } from '../../src/data/story';
import { validateContent } from '../../src/data/validate';
import type { GameEvent } from '../../src/core/events';
import type { Season } from '../../src/core/types';

const T0 = Date.UTC(2026, 5, 1, 12, 0, 0); // Herbst

function fresh(at = T0): Game {
  return new Game(newGame({ playerName: 'Lina', villageName: 'Sonnental', seed: 42, now: at }));
}

function setLevel(game: Game, level: number): void {
  game.state.villageXp = totalXpForLevel(level);
}

/** Erster Zeitpunkt ab `from` in der gewünschten Jahreszeit (stundenweise gesucht) */
function seasonStart(season: Season, from = T0): number {
  for (let t = from; t < from + 30 * 86_400_000; t += 60_000) if (clockAt(t).season === season) return t;
  throw new Error('Jahreszeit nicht gefunden');
}

/** Springt an den Anfang eines Kapitels; alle früheren gelten als erledigt */
function jumpTo(game: Game, id: string, phase: 'intro' | 'waiting' = 'intro'): void {
  const idx = CHAPTERS.findIndex((c) => c.id === id);
  game.state.story = { chapter: id, phase, delivered: [], done: CHAPTERS.slice(0, idx).map((c) => c.id), seen: [] };
}

function watch(game: Game, part: 'intro' | 'outro'): void {
  const ch = currentChapter(game.state)!;
  expect(game.dispatch({ type: 'storySceneDone', sceneId: ch[part].id })).toEqual({ ok: true });
}

function collect(game: Game): GameEvent[] {
  const ev: GameEvent[] = [];
  game.events.on((e) => ev.push(e));
  return ev;
}

describe('Story-Daten', () => {
  it('Akt I besteht aus Prolog und Kapiteln 1–9 mit gültigen Querverweisen', () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual(['prolog', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8', 'k9']);
    for (const c of CHAPTERS) {
      expect(c.act).toBe(1);
      expect(c.intro.lines.length).toBeGreaterThan(0);
      expect(chapterById(c.id)).toBe(c);
    }
    expect(validateContent()).toEqual([]);
  });

  it('ersetzt {player} und {village} und kennt die Sprecher', () => {
    expect(formatStoryText('Willkommen, {player}, in {village}!', { player: 'Lina', village: 'Sonnental' })).toBe(
      'Willkommen, Lina, in Sonnental!',
    );
    expect(speakerName('tomas', { player: 'Lina', village: 'Sonnental' })).toBe('Opa Tomas');
    expect(speakerName('player', { player: 'Lina', village: 'Sonnental' })).toBe('Lina');
    expect(speakerName('narrator', { player: 'Lina', village: 'Sonnental' })).toBe('');
  });
});

describe('Story-Ablauf', () => {
  it('eine neue Partie beginnt mit dem Prolog-Intro', () => {
    const g = fresh();
    expect(g.state.story.chapter).toBe('prolog');
    expect(g.state.story.phase).toBe('intro');
  });

  it('nach dem Prolog-Intro beginnt Kapitel 1', () => {
    const g = fresh();
    expect(g.dispatch({ type: 'storySceneDone', sceneId: 'prolog_intro' })).toEqual({ ok: true });
    expect(g.state.story.chapter).toBe('k1');
    expect(g.state.story.phase).toBe('intro');
    expect(g.state.story.done).toContain('prolog');
    expect(g.state.story.seen).toContain('prolog_intro');
  });

  it('eine Szene, die gerade nicht dran ist, wird abgelehnt', () => {
    const g = fresh();
    expect(g.dispatch({ type: 'storySceneDone', sceneId: 'k3_intro' })).toEqual({
      ok: false,
      reason: 'Diese Szene ist gerade nicht dran.',
    });
    expect(g.state.story.phase).toBe('intro');
  });

  it('das Ziel „3 Bäume fällen“ ist nach 3× fellTree erfüllt', () => {
    const g = fresh();
    watch(g, 'intro'); // Prolog
    watch(g, 'intro'); // K1
    expect(g.state.story.phase).toBe('active');
    const ch = currentChapter(g.state)!;
    const obj = ch.objectives.find((o) => o.condition?.kind === 'stat' && o.condition.id === 'felled')!;
    expect(obj).toBeTruthy();
    expect(objectiveProgress(g.state, ch, obj).done).toBe(false);
    const grown = g.state.trees.filter((t) => t.growth >= 1 && regionIdAt(g.map, t.i, t.j) === 'talgrund').slice(0, 3);
    expect(grown).toHaveLength(3);
    for (const t of grown) expect(g.dispatch({ type: 'fellTree', treeId: t.id })).toEqual({ ok: true });
    expect(objectiveProgress(g.state, ch, obj)).toMatchObject({ done: true, value: 3, target: 3 });
  });

  it('ein Liefer-Ziel zieht die Waren ab und zählt nur einmal', () => {
    const g = fresh();
    setLevel(g, 5);
    jumpTo(g, 'k4');
    watch(g, 'intro');
    const ch = currentChapter(g.state)!;
    const obj = ch.objectives.find((o) => o.deliver)!;
    expect(obj.id).toBe('k4_materials');
    g.state.resources.planks = 0;
    expect(g.dispatch({ type: 'deliverObjective', chapterId: 'k4', objectiveId: obj.id })).toEqual({
      ok: false,
      reason: 'Nicht genug Bretter.',
    });
    Object.assign(g.state.resources, { planks: 100, stone: 100 });
    expect(g.dispatch({ type: 'deliverObjective', chapterId: 'k4', objectiveId: obj.id })).toEqual({ ok: true });
    expect(g.state.resources.planks).toBe(100 - obj.deliver!.planks!);
    expect(g.state.resources.stone).toBe(100 - obj.deliver!.stone!);
    expect(objectiveProgress(g.state, ch, obj).done).toBe(true);
    expect(g.dispatch({ type: 'deliverObjective', chapterId: 'k4', objectiveId: obj.id })).toEqual({
      ok: false,
      reason: 'Das hast du schon abgegeben.',
    });
  });

  it('Liefern geht nur im aktiven Kapitel', () => {
    const g = fresh();
    Object.assign(g.state.resources, { planks: 100, stone: 100 });
    expect(g.dispatch({ type: 'deliverObjective', chapterId: 'k4', objectiveId: 'k4_materials' })).toEqual({
      ok: false,
      reason: 'Dieses Kapitel ist gerade nicht aktiv.',
    });
  });

  it('claimChapter gibt Belohnung und Effekte (k4 → Ostwiese, Brücke)', () => {
    const g = fresh();
    setLevel(g, 20); // hoch genug, dass die Kapitel-XP keinen Aufstieg (mit Extra-Talern) auslöst
    jumpTo(g, 'k4');
    watch(g, 'intro');
    const ev = collect(g);
    expect(g.dispatch({ type: 'claimChapter', chapterId: 'k4' })).toEqual({
      ok: false,
      reason: 'Dieses Kapitel ist noch nicht abgeschlossen.',
    });
    // Ziele erfüllen: Sägewerk fertig + Material abgeben
    const ch = currentChapter(g.state)!;
    for (const o of ch.objectives) {
      if (o.condition?.kind === 'building') {
        g.state.buildings.push({
          id: 9000 + g.state.buildings.length,
          type: o.condition.id,
          i: 1,
          j: 1,
          rot: 0,
          level: o.condition.level ?? 1,
          construction: null,
          workers: [],
          recipe: null,
          progress: 0,
          status: 'idle',
          crop: null,
          auto: true,
        });
      }
      if (o.deliver) {
        Object.assign(g.state.resources, o.deliver);
        expect(g.dispatch({ type: 'deliverObjective', chapterId: 'k4', objectiveId: o.id })).toEqual({ ok: true });
      }
    }
    g.tick(g.state.lastTick + 1000);
    expect(g.state.story.phase).toBe('outro');
    watch(g, 'outro');
    expect(g.state.story.phase).toBe('reward');
    const coins = g.state.resources.coins;
    const xp = g.state.villageXp;
    expect(g.dispatch({ type: 'claimChapter', chapterId: 'k4' })).toEqual({ ok: true });
    expect(g.state.resources.coins).toBe(coins + (ch.reward.resources?.coins ?? 0));
    expect(g.state.villageXp).toBeGreaterThan(xp);
    expect(g.state.regions).toContain('ostwiese');
    expect(g.state.flags.bridge).toBeTruthy();
    expect(g.state.story.done).toContain('k4');
    expect(g.state.story.chapter).toBe('k5');
    expect(ev.some((e) => e.type === 'region' && e.id === 'ostwiese')).toBe(true);
    expect(g.state.chronicle.some((c) => c.text.includes(ch.title))).toBe(true);
  });

  it('Kapitel 5 wartet, bis sein Auslöser erfüllt ist (Herbst)', () => {
    const spring = seasonStart(0);
    const g = fresh(spring);
    setLevel(g, 9);
    jumpTo(g, 'k5', 'waiting');
    g.tick(spring + 60_000);
    expect(g.state.story.chapter).toBe('k5');
    expect(g.state.story.phase).toBe('waiting');
    const autumn = seasonStart(2, spring);
    const ev = collect(g);
    g.tick(autumn + 60_000);
    expect(g.state.story.phase).toBe('intro');
    expect(ev.some((e) => e.type === 'story' && e.chapter === 'k5' && e.phase === 'intro')).toBe(true);
  });

  it('Kapitel 5 wartet im Herbst trotzdem auf das nötige Dorflevel', () => {
    const g = fresh(); // Herbst
    setLevel(g, 6);
    jumpTo(g, 'k5', 'waiting');
    g.tick(T0 + 60_000);
    expect(g.state.story.phase).toBe('waiting');
    setLevel(g, 9);
    g.tick(T0 + 120_000);
    expect(g.state.story.phase).toBe('intro');
  });

  it('Kapitel 3 bringt die Kräuterkundige Hanna ins Dorf', () => {
    const g = fresh();
    jumpTo(g, 'k3');
    g.state.story.phase = 'reward';
    expect(g.dispatch({ type: 'claimChapter', chapterId: 'k3' })).toEqual({ ok: true });
    expect(g.state.villagers.filter((v) => v.character === 'hanna')).toHaveLength(1);
  });

  it('nach Kapitel 9 endet Akt I ohne weiteres Kapitel', () => {
    const g = fresh();
    jumpTo(g, 'k9');
    g.state.story.phase = 'reward';
    expect(g.dispatch({ type: 'claimChapter', chapterId: 'k9' })).toEqual({ ok: true });
    expect(g.state.story.chapter).toBeNull();
    expect(g.state.flags.act1_done).toBeTruthy();
    g.tick(g.state.lastTick + 5000);
    expect(g.state.story.chapter).toBeNull();
  });
});
