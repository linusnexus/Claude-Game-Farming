// Story-Engine: Ein Kapitel läuft Intro-Szene → Ziele → Abschluss-Szene → Belohnung.
// Danach wartet das nächste Kapitel auf seine Auslöser (Dorflevel, Jahreszeit …).
import { CHAPTERS, chapterById, nextChapterId, type ChapterDef, type ObjectiveDef } from '../../data';
import type { Game } from '../game';
import type { GameState, StoryPhase } from '../types';
import { registerAction, no, OK, unlockRegionNow } from '../actions';
import { evaluate, type KnownValues, type Progress } from '../conditions';
import { addChronicle, bump, grantReward, missingFor, notEnough, pay } from '../helpers';
import { createVillager } from '../people';
import { mulberry32 } from '../rng';
import { assignHomes } from './arrivals';
import { registerSimStep } from './tick';
import type { SimContext } from './context';

export function currentChapter(state: GameState): ChapterDef | null {
  return state.story.chapter ? (chapterById(state.story.chapter) ?? null) : null;
}

/** Stand eines Kapitel-Ziels (Bedingung und/oder Abgabe). */
export function objectiveProgress(state: GameState, chapter: ChapterDef, obj: ObjectiveDef, known: KnownValues = {}): Progress {
  if (state.story.done.includes(chapter.id)) return { done: true, value: 1, target: 1 };
  const delivered = !obj.deliver || (state.story.chapter === chapter.id && state.story.delivered.includes(obj.id));
  if (obj.condition) {
    const p = evaluate(state, obj.condition, known);
    return { ...p, done: p.done && delivered };
  }
  return { done: delivered, value: delivered ? 1 : 0, target: 1 };
}

export function objectivesDone(state: GameState, chapter: ChapterDef, known: KnownValues = {}): boolean {
  return chapter.objectives.every((o) => objectiveProgress(state, chapter, o, known).done);
}

export function triggerMet(state: GameState, chapter: ChapterDef, known: KnownValues = {}): boolean {
  return chapter.trigger.every((c) => evaluate(state, c, known).done);
}

function setPhase(game: Game, phase: StoryPhase): void {
  const st = game.state.story;
  st.phase = phase;
  if (!st.chapter) return;
  game.emit({ type: 'story', chapter: st.chapter, phase });
  if (phase === 'intro') {
    const ch = chapterById(st.chapter);
    if (ch) game.emit({ type: 'toast', text: `Neues Kapitel: ${ch.title}`, kind: 'info' });
  }
}

/** Eine Story-Figur zieht ins Dorf (einmalig). */
function joinVillage(game: Game, character: string): void {
  const s = game.state;
  if (s.villagers.some((v) => v.character === character)) return;
  const rand = mulberry32((s.seed ^ Math.imul(s.nextId, 2654435761)) >>> 0);
  const v = createVillager(s, rand, { character, now: s.lastTick });
  s.villagers.push(v);
  assignHomes(game);
  bump(s, 'arrivals');
  addChronicle(game, `${v.name} ist ins Wolkental gezogen.`, 'heart');
  game.emit({ type: 'villagerArrived', villager: v });
}

function completeChapter(game: Game, ch: ChapterDef): void {
  const s = game.state;
  grantReward(game, ch.reward);
  const fx = ch.effects ?? {};
  for (const f of fx.flags ?? []) s.flags[f] = s.lastTick || 1;
  for (const r of fx.regions ?? []) unlockRegionNow(game, r);
  for (const u of fx.unlocks ?? []) if (!s.unlocks.includes(u)) s.unlocks.push(u);
  for (const c of fx.villagers ?? []) joinVillage(game, c);
  if (!s.story.done.includes(ch.id)) s.story.done.push(ch.id);
  bump(s, 'chapters');
  if (ch.objectives.length) {
    addChronicle(game, `Kapitel „${ch.title}“ abgeschlossen.`, 'book');
    game.emit({ type: 'toast', text: `Kapitel abgeschlossen: ${ch.title}`, kind: 'reward' });
  }
  const next = nextChapterId(ch.id);
  s.story.chapter = next;
  s.story.phase = 'waiting';
  s.story.delivered = [];
  if (next) game.emit({ type: 'story', chapter: next, phase: 'waiting' });
}

/** Schaltet die Story so weit wie möglich weiter, ohne auf den Spieler zu warten. */
export function advanceStory(game: Game, known: KnownValues = {}): void {
  const s = game.state;
  for (let guard = 0; guard < CHAPTERS.length * 4; guard++) {
    const ch = currentChapter(s);
    if (!ch) return;
    switch (s.story.phase) {
      case 'waiting':
        if (triggerMet(s, ch, known)) setPhase(game, 'intro');
        return; // die Intro-Szene startet der Spieler
      case 'intro':
        return;
      case 'active':
        if (!objectivesDone(s, ch, known)) return;
        setPhase(game, 'outro');
        break;
      case 'outro':
        if (ch.outro.lines.length) return;
        setPhase(game, 'reward');
        break;
      case 'reward':
        // Kapitel ohne Ziele und ohne Abschluss-Szene (Prolog) enden von selbst
        if (ch.objectives.length || ch.outro.lines.length) return;
        completeChapter(game, ch);
        break;
    }
  }
}

registerAction('storySceneDone', (game, a) => {
  const st = game.state.story;
  const ch = currentChapter(game.state);
  let next: StoryPhase | null = null;
  if (ch && st.phase === 'intro' && a.sceneId === ch.intro.id) next = 'active';
  else if (ch && st.phase === 'outro' && a.sceneId === ch.outro.id) next = 'reward';
  if (!next) return st.seen.includes(a.sceneId) ? OK : no('Diese Szene ist gerade nicht dran.');
  if (!st.seen.includes(a.sceneId)) st.seen.push(a.sceneId);
  setPhase(game, next);
  advanceStory(game);
  return OK;
});

registerAction('deliverObjective', (game, a) => {
  const s = game.state;
  const ch = currentChapter(s);
  if (!ch || ch.id !== a.chapterId || s.story.phase !== 'active') return no('Dieses Kapitel ist gerade nicht aktiv.');
  const obj = ch.objectives.find((o) => o.id === a.objectiveId);
  if (!obj?.deliver) return no('Hier gibt es nichts abzugeben.');
  if (s.story.delivered.includes(obj.id)) return no('Das hast du schon abgegeben.');
  const missing = missingFor(s, obj.deliver);
  if (missing) return no(notEnough(missing));
  pay(s, obj.deliver);
  s.story.delivered.push(obj.id);
  advanceStory(game);
  return OK;
});

registerAction('claimChapter', (game, a) => {
  const s = game.state;
  if (s.story.done.includes(a.chapterId)) return no('Die Belohnung für dieses Kapitel hast du schon.');
  const ch = currentChapter(s);
  if (!ch || ch.id !== a.chapterId || s.story.phase !== 'reward') return no('Dieses Kapitel ist noch nicht abgeschlossen.');
  completeChapter(game, ch);
  advanceStory(game);
  return OK;
});

export function stepStory(ctx: SimContext): void {
  advanceStory(ctx.game, { harmony: ctx.harmony });
}

registerSimStep('story', 65, stepStory);
