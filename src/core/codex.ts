// Naturbuch: Tiere, Pflanzen und Talgeister beobachten. Welche Art wann erscheint, entscheidet die 3D-Welt
// (Jahreszeit, Uhrzeit, Wetter, Harmonie); der Kern zählt Beobachtungen, vergibt XP und prüft Story-Geister.
import { SPECIES } from '../data';
import { registerAction, no, OK } from './actions';
import { addChronicle, bump, gainXp, grantReward } from './helpers';

/** Dieselbe Art zählt frühestens nach dieser Zeit erneut */
export const OBSERVE_COOLDOWN_S = 30;
/** Beobachtungen für Forschungsstufe 1–10 einer Art */
export const SPECIES_LEVEL_AT = [1, 3, 6, 10, 15, 22, 30, 40, 55, 75] as const;

export function speciesLevel(count: number): number {
  let level = 0;
  for (const need of SPECIES_LEVEL_AT) if (count >= need) level++;
  return level;
}

/** Naturforschungs-XP für eine Beobachtung */
export function observationXp(rarity: number, first: boolean): number {
  return first ? 10 * rarity * rarity : 2 * rarity;
}

registerAction('observeSpecies', (game, a) => {
  const s = game.state;
  const def = SPECIES[a.speciesId];
  if (!def) return no('Diese Art gibt es nicht.');
  if (def.flag && !s.flags[def.flag]) return no('Diese Art hat sich dir noch nicht gezeigt.');
  const now = s.lastTick;
  const entry = s.codex[def.id];
  if (entry && now - entry.last < OBSERVE_COOLDOWN_S * 1000) return no('Diese Art hast du gerade erst beobachtet.');
  const first = !entry;
  const count = (entry?.count ?? 0) + 1;
  const levelBefore = speciesLevel(count - 1);
  const levelAfter = speciesLevel(count);
  s.codex[def.id] = { count, first: entry?.first ?? now, last: now };
  bump(s, 'observations');
  let xp = observationXp(def.rarity, first);
  if (!first && levelAfter > levelBefore) xp += 5 * levelAfter * def.rarity;
  gainXp(game, 'nature', xp);
  if (first) {
    bump(s, 'species_seen');
    if (def.rarity >= 4) grantReward(game, { resources: { starshards: def.rarity - 3 } });
    if (def.rarity >= 3) addChronicle(game, `Zum ersten Mal beobachtet: ${def.name}.`, 'leaf');
  }
  game.emit({ type: 'species', id: def.id, first });
  if (first) game.emit({ type: 'toast', text: `Neu im Naturbuch: ${def.name}`, kind: 'success' });
  return OK;
});
