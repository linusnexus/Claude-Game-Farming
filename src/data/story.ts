// Akt I der Geschichte als Daten: Auslöser, Dialoge, Ziele, Belohnungen und Weltveränderungen.
// Neue Akte = neue Einträge in CHAPTERS.
import type { Condition, Cost, Reward } from '../core/types';
import { BUILDINGS } from './buildings';
import { CHARACTERS } from './characters';
import { REGIONS, REGION_LIST } from './regions';
import { RESOURCES } from './resources';
import { SKILL_IDS } from './skills';
import { SPECIES_LIST } from './species';
import { registerValidator, statError } from './validate';

export type SceneMood = 'happy' | 'neutral' | 'sad' | 'surprised' | 'thinking';

export interface SceneLine {
  /** 'narrator' (Erzähltext), 'player' oder eine Figur aus CHARACTERS */
  speaker: string;
  /** mit Platzhaltern {player} und {village} */
  text: string;
  mood?: SceneMood;
}

export interface SceneDef {
  id: string;
  lines: SceneLine[];
}

export interface ObjectiveDef {
  id: string;
  text: string;
  /** Ziel ist erfüllt, sobald die Bedingung gilt … */
  condition?: Condition;
  /** … und/oder die Waren abgegeben wurden */
  deliver?: Cost;
}

export interface ChapterEffects {
  flags?: string[];
  regions?: string[];
  unlocks?: string[];
  /** Story-Figuren, die ins Dorf ziehen */
  villagers?: string[];
}

export interface ChapterDef {
  id: string;
  act: number;
  title: string;
  /** Kapitel beginnt, wenn das vorige abgeschlossen ist und alle Auslöser gelten */
  trigger: Condition[];
  intro: SceneDef;
  objectives: ObjectiveDef[];
  outro: SceneDef;
  reward: Reward;
  effects?: ChapterEffects;
}

export interface StoryNames {
  player: string;
  village: string;
}

const list: ChapterDef[] = [
  {
    id: 'prolog',
    act: 1,
    title: 'Der Brief',
    trigger: [],
    intro: {
      id: 'prolog_intro',
      lines: [
        { speaker: 'narrator', text: 'Hoch über den Wolken, dort wo die Gipfel im ersten Morgenlicht rosa glühen, liegt ein kleines Tal.' },
        { speaker: 'narrator', text: 'Eines Morgens liegt ein Brief auf deinem Küchentisch. Daneben ein alter, schwerer Schlüssel.' },
        { speaker: 'elda', text: 'Mein liebes Kind, wenn du diese Zeilen liest, bin ich zu meiner letzten großen Reise aufgebrochen.', mood: 'neutral' },
        { speaker: 'elda', text: 'Ich bin im Wolkental aufgewachsen. Es war ein Ort voller Lachen, Brotduft und Lieder.', mood: 'happy' },
        { speaker: 'elda', text: 'Dann kam der lange Winter. Eine Lawine verschüttete den Pass, und fast alle sind fortgegangen.', mood: 'sad' },
        { speaker: 'elda', text: 'Nur der alte Tomas ist geblieben, mit seiner Enkelin Mira. Die beiden halten das Licht im Tal am Brennen.', mood: 'thinking' },
        { speaker: 'elda', text: 'Ich wünsche mir, dass du hinaufgehst und dem Tal wieder Leben schenkst. Ganz in deinem eigenen Tempo.', mood: 'happy' },
        { speaker: 'elda', text: 'Der Schlüssel öffnet mehr als eine Tür. Du wirst sehen. In Liebe, deine Großmutter Elda.', mood: 'happy' },
        { speaker: 'narrator', text: 'Also packst du deinen Karren, wanderst über den alten Pass … und siehst zum ersten Mal das Wolkental.' },
      ],
    },
    objectives: [],
    outro: { id: 'prolog_outro', lines: [] },
    reward: {},
  },
  {
    id: 'k1',
    act: 1,
    title: 'Ankunft im Wolkental',
    trigger: [],
    intro: {
      id: 'k1_intro',
      lines: [
        { speaker: 'tomas', text: 'Na sieh mal einer an! Ein neues Gesicht – und das bei uns hier oben. Willkommen im Wolkental!', mood: 'happy' },
        { speaker: 'mira', text: 'Opa, schau doch! Das muss {player} sein! Großmutter Elda hat in ihren Briefen so oft von dir erzählt!', mood: 'surprised' },
        { speaker: 'tomas', text: 'Elda … dass ich das noch erleben darf. Sie hat immer gesagt, eines Tages kommt jemand zurück.', mood: 'thinking' },
        { speaker: 'tomas', text: 'Viel ist nicht übrig, {player}. Zwei Häuser, ein Feld und eine Menge Bäume.', mood: 'neutral' },
        { speaker: 'mira', text: 'Aber zusammen kriegen wir das hin! Ich zeig dir alles. Zuerst brauchen wir Holz.', mood: 'happy' },
        { speaker: 'tomas', text: 'Und das Feld dort ist reif. Ernte den Weizen und säe gleich wieder aus – so hat es schon mein Vater gemacht.', mood: 'happy' },
      ],
    },
    objectives: [
      { id: 'k1_fell', text: 'Fälle 3 Bäume', condition: { kind: 'stat', id: 'felled', min: 3 } },
      { id: 'k1_harvest', text: 'Ernte den reifen Weizen', condition: { kind: 'stat', id: 'harvest:wheat', min: 1 } },
      { id: 'k1_sow', text: 'Säe neuen Weizen aus', condition: { kind: 'stat', id: 'sown', min: 1 } },
      { id: 'k1_lumberjack', text: 'Baue eine Holzfällerhütte', condition: { kind: 'building', id: 'lumberjack', min: 1 } },
      { id: 'k1_house', text: 'Baue ein weiteres Wohnhaus', condition: { kind: 'building', id: 'house', min: 3 } },
    ],
    outro: {
      id: 'k1_outro',
      lines: [
        { speaker: 'mira', text: 'Schau nur, Opa! Rauch aus einem neuen Schornstein!', mood: 'happy' },
        { speaker: 'tomas', text: 'Das hat dieses Tal lange nicht gesehen. Du hast ein gutes Händchen, {player}.', mood: 'happy' },
        { speaker: 'tomas', text: 'Ab heute ist {village} wieder ein richtiges Dorf. Komm, darauf trinken wir einen Becher Tee.', mood: 'happy' },
      ],
    },
    reward: { resources: { coins: 150, wood: 30 }, xp: 60 },
  },
  {
    id: 'k2',
    act: 1,
    title: 'Das erste Brot',
    trigger: [{ kind: 'villageLevel', min: 3 }],
    intro: {
      id: 'k2_intro',
      lines: [
        { speaker: 'mira', text: '{player}, weißt du, was ich am meisten vermisse? Den Duft von frischem Brot am Morgen.', mood: 'thinking' },
        { speaker: 'tomas', text: 'Früher hat sich die Windmühle am Hang Tag und Nacht gedreht. Der Bäcker hat für das ganze Tal gebacken.', mood: 'neutral' },
        { speaker: 'mira', text: 'Lass uns wieder eine Mühle bauen! Und eine Bäckerei! Dann gibt es ein Abendessen auf dem Dorfplatz – für alle!', mood: 'happy' },
      ],
    },
    objectives: [
      { id: 'k2_windmill', text: 'Baue eine Windmühle', condition: { kind: 'building', id: 'windmill', min: 1 } },
      { id: 'k2_bakery', text: 'Baue eine Bäckerei', condition: { kind: 'building', id: 'bakery', min: 1 } },
      { id: 'k2_bake', text: 'Backe 5 Brote', condition: { kind: 'stat', id: 'produced:bread', min: 5 } },
      { id: 'k2_dinner', text: 'Bringe 5 Brote zum Abendessen auf dem Dorfplatz', deliver: { bread: 5 } },
    ],
    outro: {
      id: 'k2_outro',
      lines: [
        { speaker: 'narrator', text: 'Am Abend stehen lange Tische auf dem Dorfplatz. Laternen schaukeln im Wind, und es duftet nach warmem Brot.' },
        { speaker: 'tomas', text: 'Wie früher … Elda hätte das gefallen.', mood: 'happy' },
        { speaker: 'mira', text: 'Auf {village}! Und auf {player}!', mood: 'happy' },
      ],
    },
    reward: { resources: { coins: 250, flour: 10 }, xp: 150 },
  },
  {
    id: 'k3',
    act: 1,
    title: 'Neue Nachbarn',
    trigger: [{ kind: 'villageLevel', min: 4 }],
    intro: {
      id: 'k3_intro',
      lines: [
        { speaker: 'mira', text: 'Hast du es gehört? Unten im Tal erzählt man sich, dass hier oben wieder Licht brennt!', mood: 'surprised' },
        { speaker: 'tomas', text: 'Dann kommen bald Leute, die ein neues Zuhause suchen. Wir sollten bereit sein.', mood: 'thinking' },
        { speaker: 'mira', text: 'Wir brauchen mehr Häuser! Und alle sollen sich hier wohlfühlen – mit gutem Essen und hübschen Ecken.', mood: 'happy' },
      ],
    },
    objectives: [
      { id: 'k3_houses', text: 'Habe 3 Wohnhäuser', condition: { kind: 'building', id: 'house', min: 3 } },
      { id: 'k3_villagers', text: 'Heiße 5 Bewohner willkommen', condition: { kind: 'villagers', min: 5 } },
      { id: 'k3_mood', text: 'Sorge für gute Laune im Dorf (Durchschnitt 60)', condition: { kind: 'avgMood', min: 60 } },
    ],
    outro: {
      id: 'k3_outro',
      lines: [
        { speaker: 'mira', text: 'So viele neue Gesichter! Ich kann mir gar nicht alle Namen merken.', mood: 'happy' },
        { speaker: 'hanna', text: 'Guten Tag! Ich bin Hanna, aus dem Nachbartal. Man sagt, hier oben wachsen die besten Kräuter weit und breit.', mood: 'happy' },
        { speaker: 'hanna', text: 'Darf ich bleiben? Ich verstehe mich auf Tee, Salben und alles, was grünt.', mood: 'thinking' },
        { speaker: 'tomas', text: 'Ein Dorf sind nicht die Häuser, {player}. Es sind die Menschen darin. Willkommen, Hanna.', mood: 'happy' },
      ],
    },
    reward: { resources: { coins: 300, wood: 50, stone: 30 }, xp: 200 },
    effects: { villagers: ['hanna'] },
  },
  {
    id: 'k4',
    act: 1,
    title: 'Die alte Brücke',
    trigger: [{ kind: 'villageLevel', min: 5 }],
    intro: {
      id: 'k4_intro',
      lines: [
        { speaker: 'tomas', text: 'Siehst du die alte Brücke über den Fluss? Dahinter liegt die Ostwiese. Im Frühsommer blüht sie wie ein Meer.', mood: 'thinking' },
        { speaker: 'tomas', text: 'Seit dem großen Winter ist die Brücke morsch. Niemand hat sich mehr hinübergetraut.', mood: 'sad' },
        { speaker: 'mira', text: 'Dann reparieren wir sie! Mit Brettern aus dem Sägewerk und Steinen für die Pfeiler.', mood: 'happy' },
      ],
    },
    objectives: [
      { id: 'k4_sawmill', text: 'Baue ein Sägewerk', condition: { kind: 'building', id: 'sawmill', min: 1 } },
      { id: 'k4_materials', text: 'Bringe 30 Bretter und 40 Steine zur Brücke', deliver: { planks: 30, stone: 40 } },
    ],
    outro: {
      id: 'k4_outro',
      lines: [
        { speaker: 'narrator', text: 'Mit dem letzten Brett knarzt die alte Brücke zufrieden. Drüben wiegen sich tausend Blumen im Wind.' },
        { speaker: 'mira', text: 'Die Ostwiese! Sie ist noch schöner, als Opa erzählt hat!', mood: 'surprised' },
        { speaker: 'tomas', text: 'Jetzt gehört sie wieder zu {village}. Gib gut auf sie acht.', mood: 'happy' },
      ],
    },
    reward: { resources: { coins: 400 }, xp: 250, skillXp: { architecture: 100 } },
    effects: { regions: ['ostwiese'], flags: ['bridge'] },
  },
  {
    id: 'k5',
    act: 1,
    title: 'Das Erntefest',
    trigger: [
      { kind: 'villageLevel', min: 9 },
      { kind: 'season', is: 2 },
    ],
    intro: {
      id: 'k5_intro',
      lines: [
        { speaker: 'mira', text: 'Die Blätter werden golden! Weißt du, was das heißt? Erntefest!', mood: 'happy' },
        { speaker: 'tomas', text: 'Früher kamen Leute aus allen Tälern. Kürbisse so groß wie Wagenräder und Kuchen bis spät in die Nacht.', mood: 'happy' },
        { speaker: 'mira', text: 'Lass es uns wieder feiern – mit Laternen auf dem ganzen Platz!', mood: 'happy' },
      ],
    },
    objectives: [
      { id: 'k5_pumpkins', text: 'Bringe 10 Kürbisse für den Festtisch', deliver: { pumpkin: 10 } },
      { id: 'k5_pies', text: 'Bringe 3 Kürbiskuchen', deliver: { pumpkinpie: 3 } },
      { id: 'k5_lanterns', text: 'Stelle 3 Laternen auf', condition: { kind: 'building', id: 'lantern_post', min: 3 } },
    ],
    outro: {
      id: 'k5_outro',
      lines: [
        { speaker: 'narrator', text: 'Unter hunderten Laternen tanzt das ganze Dorf. Selbst Opa Tomas wagt ein kleines Tänzchen.' },
        { speaker: 'tomas', text: 'Ich hätte nicht gedacht, dass ich das noch einmal erlebe. Danke, {player}.', mood: 'happy' },
      ],
    },
    reward: { resources: { coins: 700, starshards: 2 }, xp: 400 },
    effects: { flags: ['harvest_festival'] },
  },
  {
    id: 'k6',
    act: 1,
    title: 'Das Lied des Wasserfalls',
    trigger: [{ kind: 'villageLevel', min: 12 }],
    intro: {
      id: 'k6_intro',
      lines: [
        { speaker: 'mira', text: 'Hörst du das? Nachts, wenn alles still ist, singt der Wasserfall. Wie eine Melodie!', mood: 'thinking' },
        { speaker: 'tomas', text: 'Die Alten sagten, hinter dem Wasserfall steht ein Schrein. Wer das Tal liebt, dem zeigt er sich.', mood: 'thinking' },
        { speaker: 'tomas', text: 'Aber nur, wenn Dorf und Natur im Einklang sind. Pflanze Bäume, leg Blumen an, gib dem Wald zurück, was wir ihm nehmen.', mood: 'neutral' },
      ],
    },
    objectives: [
      { id: 'k6_region', text: 'Erschließe den Wasserfallhain', condition: { kind: 'region', id: 'wasserfallhain' } },
      { id: 'k6_harmony', text: 'Erreiche eine Naturharmonie von 60', condition: { kind: 'harmony', min: 60 } },
      { id: 'k6_offering', text: 'Lege Honig und Kräuter als Gabe am Schrein nieder', deliver: { honey: 5, herbs: 10 } },
    ],
    outro: {
      id: 'k6_outro',
      lines: [
        { speaker: 'narrator', text: 'Hinter dem Wasserfall schimmert ein moosbewachsener Schrein. Aus dem Moos blinzeln dich zwei kleine Augen an.' },
        { speaker: 'moosling', text: 'Pip! Dich kenne ich! Du pflanzt die vielen Bäume! Der Wald hat mir von dir erzählt!', mood: 'happy' },
        { speaker: 'moosling', text: 'Ich bin Moosling. Darf ich ab und zu in dein Dorf kommen? Ich mag Blumen. Sehr.', mood: 'happy' },
        { speaker: 'mira', text: 'Ein echter Waldgeist! Opa, die Geschichten waren wahr!', mood: 'surprised' },
      ],
    },
    reward: { resources: { coins: 900, starshards: 3 }, xp: 500, skillXp: { nature: 300 } },
    effects: { flags: ['shrine', 'moss_spirit'] },
  },
  {
    id: 'k7',
    act: 1,
    title: 'Der erste Schnee',
    trigger: [{ kind: 'season', is: 3 }],
    intro: {
      id: 'k7_intro',
      lines: [
        { speaker: 'mira', text: 'Schnee! {player}, es schneit! Der erste Schnee, seit du bei uns bist!', mood: 'happy' },
        { speaker: 'tomas', text: 'Der Winter ist lang hier oben. Früher saßen wir alle im Teehaus und haben Geschichten erzählt.', mood: 'thinking' },
        { speaker: 'tomas', text: 'Und in der längsten Nacht gab es das Lichterfest. Jedes Fenster bekam ein Licht, damit der Frühling den Weg zurück findet.', mood: 'neutral' },
      ],
    },
    objectives: [
      { id: 'k7_teahouse', text: 'Baue ein Teehaus', condition: { kind: 'building', id: 'tea_house', min: 1 } },
      { id: 'k7_tea', text: 'Bringe 8 Kannen Tee für die Winterabende', deliver: { tea: 8 } },
      { id: 'k7_lights', text: 'Stelle 6 Laternen für das Lichterfest auf', condition: { kind: 'building', id: 'lantern_post', min: 6 } },
    ],
    outro: {
      id: 'k7_outro',
      lines: [
        { speaker: 'narrator', text: 'Im Teehaus dampfen die Tassen. Draußen leuchten die Laternen im Schnee wie kleine Sterne.' },
        { speaker: 'mira', text: 'Opa, erzähl die Geschichte vom Wolkenkoi!', mood: 'happy' },
        { speaker: 'tomas', text: 'Ein andermal, Kleine. Manche Geschichten muss man selbst erleben.', mood: 'thinking' },
      ],
    },
    reward: { resources: { coins: 1000, starshards: 3 }, xp: 600 },
    effects: { flags: ['light_festival'] },
  },
  {
    id: 'k8',
    act: 1,
    title: 'Der Händler vom Pass',
    trigger: [{ kind: 'villageLevel', min: 14 }],
    intro: {
      id: 'k8_intro',
      lines: [
        { speaker: 'tomas', text: 'Seit der Lawine ist der Pass verschüttet. Kein Händler kommt mehr herauf, kein Brief, kein Besuch.', mood: 'sad' },
        { speaker: 'mira', text: 'Aber wir sind jetzt so viele! Gemeinsam räumen wir die Felsen beiseite.', mood: 'happy' },
        { speaker: 'tomas', text: 'Dafür braucht es gutes Werkzeug und viel Stein für eine neue Stützmauer.', mood: 'thinking' },
      ],
    },
    objectives: [
      { id: 'k8_pass', text: 'Bringe Werkzeug, Stein und Ziegel zur Passstraße', deliver: { tools: 5, stone: 150, bricks: 40 } },
      { id: 'k8_market', text: 'Baue den Markt auf Stufe 3 aus', condition: { kind: 'building', id: 'market', min: 1, level: 3 } },
    ],
    outro: {
      id: 'k8_outro',
      lines: [
        { speaker: 'narrator', text: 'Als der letzte Felsen fällt, rumpelt ein bunter Wagen über den Pass. Glöckchen klingeln am Geschirr.' },
        { speaker: 'lio', text: 'Na so was! Ein Dorf, hier oben? Ich dachte, das Wolkental gibt es nur noch in Liedern!', mood: 'surprised' },
        { speaker: 'lio', text: 'Ich bin Lio. Ich handle mit allem, was gut ist – und ihr habt, wie ich sehe, eine ganze Menge davon.', mood: 'happy' },
        { speaker: 'lio', text: 'Wenn ihr nichts dagegen habt, schaue ich ab jetzt regelmäßig vorbei.', mood: 'happy' },
      ],
    },
    reward: { resources: { coins: 2000, starshards: 4 }, xp: 800, skillXp: { trade: 500 } },
    effects: { regions: ['passstrasse'], flags: ['pass_open', 'lio'] },
  },
  {
    id: 'k9',
    act: 1,
    title: 'Der Wolkenkoi',
    trigger: [{ kind: 'villageLevel', min: 15 }],
    intro: {
      id: 'k9_intro',
      lines: [
        { speaker: 'moosling', text: 'Pip! Pip! {player}! Der Wald summt, die Blumen flüstern … etwas Großes kommt!', mood: 'surprised' },
        { speaker: 'tomas', text: 'Der Wolkenkoi … Elda sagte immer, er zeigt sich nur einem Tal, das ganz im Einklang ist.', mood: 'thinking' },
        { speaker: 'mira', text: 'Dann machen wir {village} zum schönsten Ort der Welt!', mood: 'happy' },
      ],
    },
    objectives: [
      { id: 'k9_harmony', text: 'Erreiche eine Naturharmonie von 90', condition: { kind: 'harmony', min: 90 } },
      { id: 'k9_species', text: 'Entdecke 20 Arten für dein Naturbuch', condition: { kind: 'species', min: 20 } },
      { id: 'k9_villagers', text: 'Lass {village} auf 15 Bewohner wachsen', condition: { kind: 'villagers', min: 15 } },
    ],
    outro: {
      id: 'k9_outro',
      lines: [
        { speaker: 'narrator', text: 'Am Abend färbt sich der Himmel rosa. Dann gleitet – ganz langsam – ein riesiger Koi durch die Wolken um die Gipfel.' },
        { speaker: 'narrator', text: 'Seine Schuppen schimmern wie Perlmutt. Für einen Moment ist es vollkommen still im Tal.' },
        { speaker: 'tomas', text: 'Elda hat ihn auch gesehen, damals, als wir jung waren. Sie hat gesagt, er bringt Glück für hundert Jahre.', mood: 'happy' },
        { speaker: 'mira', text: 'Opa … er trägt etwas im Maul. Ist das … ein Schlüssel?', mood: 'surprised' },
        { speaker: 'tomas', text: 'Genau so einer wie deiner, {player}. Ich glaube, deine Großmutter hatte noch ein Geheimnis.', mood: 'thinking' },
        { speaker: 'narrator', text: 'Ende des ersten Akts. Hinter den Wolken wartet ein neues Kapitel …' },
      ],
    },
    reward: { resources: { coins: 3000, starshards: 10 }, xp: 1500, title: 'Hüter des Wolkentals' },
    effects: { flags: ['koi', 'act1_done'] },
  },
];

export const CHAPTERS: readonly ChapterDef[] = list;
const BY_ID: Record<string, ChapterDef> = Object.fromEntries(list.map((c) => [c.id, c]));

export function chapterById(id: string): ChapterDef | undefined {
  return BY_ID[id];
}

/** Nächstes Kapitel nach `id` oder null (Ende des letzten Akts) */
export function nextChapterId(id: string): string | null {
  const idx = list.findIndex((c) => c.id === id);
  return idx >= 0 && idx + 1 < list.length ? list[idx + 1].id : null;
}

export function formatStoryText(text: string, names: StoryNames): string {
  return text.replaceAll('{player}', names.player).replaceAll('{village}', names.village);
}

/** Anzeigename eines Sprechers; Erzähltext hat keinen Namen. */
export function speakerName(speaker: string, names: StoryNames): string {
  if (speaker === 'narrator') return '';
  if (speaker === 'player') return names.player;
  return CHARACTERS[speaker]?.name ?? speaker;
}

// ——— Prüfung ———

function conditionError(c: Condition): string | null {
  switch (c.kind) {
    case 'building':
      return BUILDINGS[c.id] ? null : `unbekanntes Gebäude ${c.id}`;
    case 'region':
      return REGIONS[c.id] ? null : `unbekannte Region ${c.id}`;
    case 'chapterDone':
      return BY_ID[c.id] ? null : `unbekanntes Kapitel ${c.id}`;
    case 'stat':
      return statError(c.id);
    case 'skill':
      return (SKILL_IDS as readonly string[]).includes(c.id) ? null : `unbekannte Fähigkeit ${c.id}`;
    default:
      return null;
  }
}

function costErrors(cost: Cost, where: string, errors: string[]): void {
  for (const [id, n] of Object.entries(cost)) {
    if (!RESOURCES[id]) errors.push(`${where}: unbekannte Ressource ${id}`);
    if (typeof n !== 'number' || !(n > 0)) errors.push(`${where}: ungültige Menge für ${id}`);
  }
}

export function validateStory(): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const unique = (id: string, label: string) => {
    if (ids.has(id)) errors.push(`Story: doppelte ID ${id} (${label})`);
    ids.add(id);
  };
  for (const c of list) {
    const where = `Kapitel ${c.id}`;
    unique(c.id, 'Kapitel');
    unique(c.intro.id, 'Szene');
    unique(c.outro.id, 'Szene');
    if (!c.title) errors.push(`${where}: Titel fehlt`);
    if (c.intro.lines.length === 0) errors.push(`${where}: Intro ohne Text`);
    for (const line of [...c.intro.lines, ...c.outro.lines]) {
      if (line.speaker !== 'narrator' && line.speaker !== 'player' && !CHARACTERS[line.speaker])
        errors.push(`${where}: unbekannter Sprecher ${line.speaker}`);
      if (!line.text.trim()) errors.push(`${where}: leere Zeile`);
    }
    for (const t of c.trigger) {
      const e = conditionError(t);
      if (e) errors.push(`${where}: Auslöser – ${e}`);
    }
    for (const o of c.objectives) {
      unique(o.id, 'Ziel');
      if (!o.text) errors.push(`${where}: Ziel ${o.id} ohne Text`);
      if (!o.condition && !o.deliver) errors.push(`${where}: Ziel ${o.id} ohne Bedingung`);
      if (o.condition) {
        const e = conditionError(o.condition);
        if (e) errors.push(`${where}: Ziel ${o.id} – ${e}`);
      }
      if (o.deliver) costErrors(o.deliver, `${where}: Ziel ${o.id}`, errors);
    }
    costErrors(c.reward.resources ?? {}, `${where}: Belohnung`, errors);
    for (const s of Object.keys(c.reward.skillXp ?? {}))
      if (!(SKILL_IDS as readonly string[]).includes(s)) errors.push(`${where}: unbekannte Fähigkeit ${s}`);
    for (const r of c.effects?.regions ?? []) {
      const def = REGIONS[r];
      if (!def) errors.push(`${where}: unbekannte Region ${r}`);
      else if (def.unlock.chapter !== c.id) errors.push(`${where}: Region ${r} gehört zu Kapitel ${def.unlock.chapter}`);
    }
    for (const v of c.effects?.villagers ?? [])
      if (!CHARACTERS[v]?.villager) errors.push(`${where}: ${v} ist keine Bewohner-Figur`);
  }
  const storyFlags = new Set(list.flatMap((c) => c.effects?.flags ?? []));
  for (const sp of SPECIES_LIST)
    if (sp.flag && !storyFlags.has(sp.flag)) errors.push(`Art ${sp.id}: kein Kapitel setzt das Flag ${sp.flag}`);
  for (const r of REGION_LIST) {
    if (!r.unlock.storyOnly) continue;
    const ch = r.unlock.chapter ? BY_ID[r.unlock.chapter] : undefined;
    if (!ch?.effects?.regions?.includes(r.id)) errors.push(`Region ${r.id}: kein Kapitel schaltet sie frei`);
  }
  return errors;
}

registerValidator(validateStory);
