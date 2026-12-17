# Wolkental – Grundspiel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Spielbares 3D-Aufbau-/Farming-Spiel „Wolkental“ im Browser (Desktop + Handy) mit Anime-Grafik, Story-Akt I,
Fortschritt bis Level 1000, E-Mail-Konto mit Cloud-Speicherstand und Vercel-Deployment.

**Architecture:** Reine TypeScript-Spiel-Logik (`src/core`) auf einem serialisierbaren `GameState`, gesteuert über Aktionen
und Ereignisse; Inhalte als typisierte Datensätze (`src/data`); three.js-Welt (`src/world`) hört auf Ereignisse und rendert
mit eigenen Anime-Shadern; React-Overlay (`src/app`) für Menüs; Supabase für Auth + Speicherstände (`src/services`).

**Tech Stack:** Vite, TypeScript, three.js (WebGL2, eigene GLSL-Shader, EffectComposer), React 19, Vitest, Playwright
(vorinstalliert), @supabase/supabase-js, @fontsource (selbst gehostete Schriften).

**Spec:** `docs/superpowers/specs/2026-12-17-wolkental-design.md`

## Global Constraints

- Oberfläche komplett Deutsch; alle Texte in Daten/`src/app/i18n.ts`, nicht verstreut.
- Spielwelt ausschließlich three.js/WebGL; HTML nur für Menüs/Overlays.
- Kein Echtgeld, keine bezahlte Beschleunigung, keine Serien-Strafen.
- Zeit: 1 Echtsekunde = 1 Spielminute; Tag = 1440 Spielminuten; Jahreszeit = 7 Spieltage; globale Uhr ab `EPOCH = Date.UTC(2026,0,1)`.
- Raster 64×64 Kacheln, 1 Kachel = 2 Welteinheiten, Raster-Mitte = Weltursprung (Kachel (i,j) beginnt bei x=(i-32)*2, z=(j-32)*2).
- Alle Fortschrittssysteme bis `MAX_LEVEL = 1000`; `xpToNext(L) = floor(20 · L^1.55 · 1.0035^L)`.
- Gebäude: Kosten `base · L^1.8 · 1.004^L` (gerundet), Tempo `L^0.6`, max. Stufe 1000.
- Spielstand: `SAVE_VERSION` + Migrationen; lokale Sicherung immer; Cloud nur mit Konto.
- Env-Variablen: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (Fallback: `NEXT_PUBLIC_SUPABASE_URL`/`_ANON_KEY`, `SUPABASE_URL`/`SUPABASE_ANON_KEY`).
- Mobile: Touch-Gesten, Safe-Area, keine Seiten-Zoom-Gesten, Qualitätsstufen low/medium/high/ultra.

## Review Focus

1. Lange Abwesenheit (z. B. 30 Tage): Nachsimulation darf den Browser nicht einfrieren (Deckel 14 Tage, grobe Schritte), Lager-Deckel greift, Zusammenfassung erscheint → Test in Task 5.
2. Zwei Geräte am selben Konto: neuerer Cloud-Stand darf nicht still überschrieben werden → Konfliktabfrage; Test in Task 19.
3. Supabase nicht konfiguriert / offline / Speicherfehler: Spiel läuft lokal weiter, kein Datenverlust, Hinweis → Test in Task 19.
4. Platzieren auf ungültigen Kacheln (Wasser, gesperrte Region, Bäume/Felsen, Rand, Überlappung, nach Drehung) → abgelehnt mit Meldung → Tests in Task 4.
5. Beschädigter oder alter Spielstand in localStorage → Migration bzw. Sicherungskopie + Neustart statt weißer Seite → Test in Task 8.
6. Clan-Daten: Nicht-Mitglieder dürfen fremde Dorf-Schnappschüsse und die Pinnwand nicht lesen; zweiter Clan, voller Clan (30), geschlossener Clan ohne Code → abgelehnt → Tests (PGlite + RLS) in Task 21.
7. Mit Claude anmelden: falscher/fehlender state, falsches iss/aud/nonce, abgelaufenes ID-Token, manipuliertes Cookie, bestehendes E-Mail-Konto ohne `email_verified` → keine Sitzung, deutsche Fehlermeldung → Tests in Task 20.
8. Geschenke/Spenden: Geschenk an Nicht-Mitglied, 11. Geschenk am Tag, Wert über Tagesgrenze, doppeltes Annehmen auf zwei Geräten, Spende an eigene Anfrage → abgelehnt bzw. nur einmal gutgeschrieben → Tests in Task 22.
(Zusätzlich: Tab im Hintergrund → beim Zurückkehren Aufholen wie offline (Task 8); WebGL-Kontextverlust → Meldung + Neuaufbau (Task 24).)

---

## Dateistruktur

```
index.html, vite.config.ts, vitest.config.ts, tsconfig.json, package.json, vercel.json, .env.example
supabase/migrations/001_init.sql
docs/SETUP.md, README.md
src/main.tsx
src/core/   types.ts rng.ts clock.ts progression.ts formulas.ts worldgen.ts events.ts game.ts actions.ts
            modifiers.ts harmony.ts conditions.ts save.ts newgame.ts
            sim/ tick.ts construction.ts production.ts fields.ts villagers.ts economy.ts research.ts goals.ts story.ts arrivals.ts
src/data/   resources.ts buildings.ts recipes.ts crops.ts skills.ts research.ts regions.ts characters.ts names.ts
            species.ts orders.ts goals.ts achievements.ts wishes.ts story.ts validate.ts index.ts
src/world/  WorldView.ts quality.ts env/Environment.ts materials/toon.ts materials/noiseTexture.ts
            sky/Sky.ts sky/Clouds.ts terrain/Terrain.ts terrain/GroundPaint.ts terrain/Mountains.ts
            water/Water.ts water/Waterfall.ts vegetation/TreeFactory.ts vegetation/Forest.ts vegetation/Grass.ts
            vegetation/GroundDetails.ts buildings/kit.ts buildings/BuildingFactory.ts buildings/BuildingLayer.ts
            characters/CharacterFactory.ts characters/VillagerLayer.ts characters/pathfinding.ts
            animals/AnimalFactory.ts animals/AnimalLayer.ts fauna/Fauna.ts fx/Weather.ts fx/Particles.ts fx/LightShafts.ts
            fx/PostFX.ts camera/CameraController.ts input/Picker.ts placement/Placement.ts intro/IntroCinematic.ts
            icons/IconRenderer.ts portraits/PortraitRenderer.ts audio/AudioEngine.ts
src/app/    App.tsx i18n.ts store.ts styles/*.css ui/*.tsx screens/*.tsx hud/*.tsx panels/*.tsx
src/services/ config.ts supabase.ts auth.ts saveStores.ts SaveManager.ts claudeLogin.ts clans.ts snapshots.ts
api/auth/claude/start.ts api/auth/claude/callback.ts api/_lib/*.ts
supabase/migrations/001_init.sql 002_claude.sql 003_clans.sql
tests/core/*.test.ts tests/data/*.test.ts tests/api/*.test.ts tests/services/*.test.ts tests/e2e/smoke.mjs
```

---

### Task 1: Projektgerüst

**Files:** Create `package.json`, `vite.config.ts`, `vitest.config.ts`, `tsconfig.json`, `index.html`, `vercel.json`, `.gitignore`, `.env.example`, `src/main.tsx`, `src/app/App.tsx`, `src/app/styles/base.css`, `tests/smoke.test.ts`

**Interfaces:** Produces npm scripts `dev`, `build` (= `tsc --noEmit && vite build`), `test` (= `vitest run`), `typecheck`, `e2e`.

- [ ] Step 1: `tests/smoke.test.ts`: `expect(1 + 1).toBe(2)`; `npm test` → PASS.
- [ ] Step 2: Vite-Config mit React-Plugin, `envPrefix: ['VITE_', 'NEXT_PUBLIC_']`, `define` für `SUPABASE_URL`/`SUPABASE_ANON_KEY`-Fallback, `build.target: 'es2022'`, manuelle Chunks `three`, `react`, `supabase`.
- [ ] Step 3: `index.html`: `viewport` mit `width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover`, `theme-color`, Titel „Wolkental“.
- [ ] Step 4: `vercel.json`: SPA-Rewrite `/(.*)` → `/index.html`, Cache-Header `immutable` für `/assets/(.*)`.
- [ ] Step 5: `npm run build` → erzeugt `dist/index.html`. Commit.

### Task 2: Inhalts-Datenbank + Validierung

**Files:** Create alle `src/data/*.ts`; Test `tests/data/validate.test.ts`

**Interfaces (Produces):**
- `ResourceDef { id; name; tier; category: 'currency'|'raw'|'crop'|'animal'|'processed'|'food'|'goods'; basePrice; xp; skill: SkillId; food?: { nutrition: number; joy: number }; color: number }` → `RESOURCES: Record<string, ResourceDef>`
- `BuildingDef { id; name; description; category: 'housing'|'production'|'farming'|'storage'|'service'|'decoration'|'special'; size: [number, number]; unlock: Unlock; cost: Cost; buildTime: number; maxLevel: number; workers: number; recipes: string[]; housing?: number; storage?: number; beauty?: number; harmony?: number; radius?: number; skill: SkillId; unique?: boolean; placement?: 'land'|'nearWater'|'region:bergfuss'; paint?: boolean; tree?: string }` → `BUILDINGS`
- `RecipeDef { id; building; name; inputs: Cost; outputs: Cost; time: number; unlock?: Unlock }` → `RECIPES`
- `CropDef { id; name; resource; seasons: Season[]; growTime: number; yield: number; seedCost: Cost; unlock?: Unlock; color: number }` → `CROPS`
- `SkillDef { id: SkillId; name; description; milestones: Record<number, Reward> }` → `SKILLS`, `SKILL_IDS`
- `RegionDef { id; name; rect: [i0, j0, i1, j1]; unlock: Unlock & { cost?: Cost; chapter?: string } }` → `REGIONS`
- `CharacterDef { id; name; appearance: Appearance; role }` → `CHARACTERS`; `FIRST_NAMES`, `TRAITS: TraitDef[]`
- `SpeciesDef { id; name; group: 'butterfly'|'bird'|'fish'|'insect'|'mammal'|'flower'|'spirit'; rarity: 1|2|3|4|5; seasons: Season[]; hours: [number, number]; weather?: WeatherKind[]; habitat: 'meadow'|'forest'|'water'|'mountain'|'village'|'sky'; harmonyMin: number; description; color: number }` → `SPECIES`
- `ORDER_POOL`, `GOAL_TEMPLATES`, `ACHIEVEMENTS`, `WISH_TEMPLATES`, `CHAPTERS` (Typen siehe Task 7), `RESEARCH_CORE` (Typen siehe Task 6)
- `Unlock = { villageLevel?: number; research?: string; chapter?: string; skill?: [SkillId, number] }`, `Cost = Partial<Record<string, number>>`, `Reward = { resources?: Cost; xp?: number; skillXp?: Partial<Record<SkillId, number>>; unlocks?: string[]; title?: string }`
- `validateContent(): string[]` (leer = ok)

Werte: Ressourcen, Gebäude, Rezepte, Pflanzen gemäß Spec 7.3–7.5 (≈38 Ressourcen, 25 Gebäude, 12 Deko, ≈25 Rezepte, 11 Pflanzen, 14 Skills, 7 Regionen, ≥40 Arten).

- [ ] Step 1: Test `validateContent() returns no errors`; `every recipe output/input is a resource`; `every building recipe exists`; `every crop resource exists`; `SKILL_IDS.length === 14`; `region rects inside 0..63 and non-overlapping`; `at least 40 species`.
- [ ] Step 2: Run → FAIL (Module fehlen).
- [ ] Step 3: Datendateien + `validateContent` schreiben.
- [ ] Step 4: Run → PASS. Commit.

### Task 3: Kern-Grundlagen (RNG, Uhr, Fortschritt, Formeln, Weltgenerierung)

**Files:** Create `src/core/types.ts`, `rng.ts`, `clock.ts`, `progression.ts`, `formulas.ts`, `worldgen.ts`; Tests `tests/core/{clock,progression,formulas,worldgen}.test.ts`

**Interfaces (Produces):**
- `type SkillId = 'farming'|'woodcutting'|'mining'|'crafting'|'trade'|'research'|'architecture'|'husbandry'|'cooking'|'nature'|'community'|'transport'|'decoration'|'adventure'`; `type Season = 0|1|2|3`; `type WeatherKind = 'clear'|'cloudy'|'rain'|'fog'|'storm'|'snow'`
- `mulberry32(seed): () => number`; `hash2(a, b, seed): number` (0..1)
- `clockAt(ms: number): Clock` mit `Clock { totalMinutes; day; hour; minute; dayFraction; season; dayOfSeason; year; weather; isNight; sunrise; sunset; daylight /*0..1*/ }`; `weatherFor(day: number, quarter: number): WeatherKind`
- `xpToNext(level)`, `totalXpForLevel(level)`, `levelFromXp(xp): { level; into; needed; progress }`, `skillMultiplier(level) = 1 + 0.01·(level-1)`, `MAX_LEVEL`
- `buildingCost(def, level): Cost`, `buildingSpeed(level)`, `constructionTime(def, level) = buildTime · level^0.85`, `workerSlots(def, level) = workers + floor((level-1)/10)` (max workers·3), `housingAt(def, level) = housing + floor((level-1)/5)`, `storageFor(level counts)`
- `WorldMap { seed; heights: Float32Array /*65×65 Kachel-Ecken*/; tiles: Uint8Array /*64×64 TileKind*/; region: Uint8Array; riverPath: Vec2[]; bridge: { i: number; j: number; len: number; dir: 'x'|'z' } }`; `TileKind = 0 grass | 1 water | 2 sand | 3 rock | 4 cliff`; `generateWorld(seed): WorldMap`; `worldHeight(x, z, seed): number` (kontinuierlich, auch außerhalb des Rasters: Tal → Vorberge → Gebirge); `tileCenter(i, j): [x, z]`; `initialTrees(map): {i,j,species}[]`; `initialRocks(map)`

- [ ] Step 1: Tests: `clockAt(EPOCH).season === 0 && hour === 0`; `clockAt(EPOCH + 7*1440*1000).season === 1`; `weatherFor` deterministisch und im Winter nie 'rain' ohne 'snow'-Alternative; `xpToNext(1) === 20`; `xpToNext` streng steigend 1..999; `levelFromXp(totalXpForLevel(n)).level === n` für n ∈ {1,2,10,100,999,1000}; `levelFromXp(1e300).level === 1000`; `buildingCost` steigend; `buildingSpeed(1) === 1`; `generateWorld(42)` deterministisch (gleiche Tiles bei gleichem Seed); Fluss hat ≥ 60 Wasser-Kacheln; Startregion hat ≥ 150 freie Gras-Kacheln; Brückenkachel liegt auf Wasser.
- [ ] Step 2: Run → FAIL.
- [ ] Step 3: Implementieren (Rauschen: eigenes 2D-Simplex in `rng.ts`, seedbar).
- [ ] Step 4: Run → PASS. Commit.

**Nachtrag Task 3 (17.12.2026, Referenzskizze – nur Umgebung):** In `worldgen.ts` Südkante und Nachbar-Terrassen ergänzen.
`SOUTH_EDGE_Z = 66` (Felskante hinter Kachelreihe 63), dahinter fällt das Gelände bis −90 ab; `SEA_LEVEL = -70`, `CLOUD_LEVEL = -28`
(Wolkenmeer, Darstellung in Task 10); `SOUTH_FALL = { x, z, top, bottom, width }` (Seeüberlauf als Wasserfall über die Kante);
`NEIGHBOR_SITES: { x: number; z: number; radius: number; height: number }[]` (8 flache Terrassen in den Ost-/West-/Nord-Hügeln,
Mittelpunkt 90–200 Einheiten vom Ursprung, Radius 22). Tests: `worldHeight(0, 140) < CLOUD_LEVEL`; `worldHeight(400, 300) > 60`
bleibt; jede Terrasse ist flach (Höhenspanne < 1,5 innerhalb 0,7 × Radius), liegt über dem Talboden (height > 4) und außerhalb
des Rasters; Terrassen überlappen sich nicht; Seeüberlauf: Kachelreihe 63 unter dem Fall ist Wasser.

### Task 4: GameState, neue Partie, Aktionen, Ereignisse

**Files:** Create `src/core/events.ts`, `newgame.ts`, `actions.ts`, `game.ts`, `conditions.ts`, `modifiers.ts`, `harmony.ts`; Test `tests/core/actions.test.ts`

**Interfaces (Produces):**
- `GameState` (siehe `types.ts`): `version, id, createdAt, lastTick, playerName, villageName, seed, resources, buildings: Building[], villagers: Villager[], trees: TreeEntity[], rocks: RockEntity[], nextId, regions: string[], villageXp, skillsXp: Record<SkillId, number>, unlocks: string[], research: { done: string[]; active: { id; progress } | null }, orders: Order[], orderRefill: number[], goals: { daily: GoalSet; weekly: GoalSet; giftDay: string }, achievements: Record<string, number>, stats: Record<string, number>, market: Record<string, number>, story: StoryState, codex: Record<string, { count: number; first: number }>, chronicle: ChronicleEntry[], flags: Record<string, number>, arrivalTimer: number`
- `Building { id; type; i; j; rot: 0|1|2|3; level; construction: { kind: 'build'|'upgrade'; remaining; total } | null; workers: number[]; recipe: string | null; progress: number; status: 'idle'|'working'|'storage_full'|'missing_input'|'no_worker'|'constructing'; crop: { id: string; growth: number } | null; auto: boolean }`
- `Villager { id; name; appearance: Appearance; traits: string[]; home: number | null; job: number | null; needs: { food; energy; fun; social }; mood; xp; friendship; favoriteFood; wish: Wish | null; wishTimer; arrivedAt; lastFoods: string[] }`
- `class EventBus<E extends { type: string }> { on(fn): () => void; emit(e: E) }`; `GameEvent` Union (buildingPlaced/Changed/Removed, treeRemoved/Added, rockRemoved, villagerArrived/Changed, gain {resource, amount, i, j}, levelUp {track: SkillId|'village', level, rewards}, story, region, toast {text, kind}, species, research, order).
- `newGame({ playerName, villageName, seed? }): GameState` (Dorfhalle, Wohnhaus, Feld mit Weizen, Tomas + Mira, Start-Ressourcen coins 150 wood 40 stone 20 wheat 10 bread 10)
- `class Game { state; map: WorldMap; events; version; constructor(state); dispatch(action: Action): ActionResult; tick(nowMs); subscribe(fn): () => void; occupancy(): Int32Array }`
- `Action` Union: `placeBuilding {building, i, j, rot}`, `upgradeBuilding {id}`, `moveBuilding {id, i, j, rot}`, `demolishBuilding {id}`, `assignWorker {buildingId, villagerId}`, `unassignWorker {villagerId}`, `setRecipe {buildingId, recipe}`, `setAuto {buildingId, auto}`, `plantCrop {buildingId, crop}`, `harvestField {buildingId}`, `fellTree {treeId}`, `mineRock {rockId}`, `sell {resource, amount}`, `buy {resource, amount}`, `startResearch {id}`, `deliverOrder {orderId}`, `discardOrder {orderId}`, `claimGoal {scope, index}`, `claimAchievement {id}`, `claimGift`, `fulfillWish {villagerId}`, `observeSpecies {speciesId}`, `unlockRegion {regionId}`, `storySceneDone {sceneId}`, `claimChapter {chapterId}`, `deliverObjective {chapterId, objectiveId}`, `rename {playerName?, villageName?}`
- `ActionResult = { ok: true } | { ok: false; reason: string }` (Deutsch)
- `canPlace(game, type, i, j, rot): { ok: boolean; reason?: string }`; `footprint(def, rot): [w, d]`
- `isUnlocked(state, kind: 'building'|'crop'|'recipe'|'research', id): boolean`; `evaluate(state, cond: Condition): { done: boolean; value: number; target: number }`
- `getModifiers(state): Modifiers` (gecacht pro `game.version`): `speed(buildingType)`, `yield(cropId)`, `storageBonus`, `sellBonus`, `wellRadius`, `offSeason`, `moodBonus`, `harmonyBonus`, `researchSlots`, `buildSlots`
- `computeHarmony(state, map): number` (0..100) laut Spec 7.11

- [ ] Step 1: Tests: Platzieren auf Wasser → `ok:false`; in gesperrter Region → false; auf Baum → false; überlappend → false; außerhalb Raster → false; gedreht 3×2 prüft 2×3-Fußabdruck; gültig → Ressourcen abgezogen + `buildingPlaced`-Event + `construction` gesetzt; zu wenig Ressourcen → false ohne Abzug; `upgradeBuilding` erhöht nach Bauzeit die Stufe; `fellTree` gibt Holz und entfernt Baum; `sell` gibt Taler, senkt Marktfaktor; `assignWorker` max. Arbeitsplätze; `plantCrop` nur freigeschaltete Pflanzen; `harvestField` nur bei growth ≥ 1.
- [ ] Step 2: Run → FAIL. Step 3: Implementieren. Step 4: Run → PASS. Commit.

### Task 5: Simulation (Tick + Offline)

**Files:** Create `src/core/sim/*.ts`; Test `tests/core/sim.test.ts`

**Interfaces (Produces):** `simulate(game: Game, fromMs: number, toMs: number): SimSummary` mit `SimSummary { seconds; produced: Record<string, number>; harvested: number; levelUps: number; arrivals: string[] }`. Schrittweite ≤ 1 s live, 60 s offline, Deckel `MAX_OFFLINE_MS = 14 Tage`. Teilsysteme `stepConstruction`, `stepProduction`, `stepFields`, `stepVillagers`, `stepEconomy` (Markt-Erholung 2 %/Spielstunde, Aufträge nachfüllen nach 90 s), `stepResearch`, `stepArrivals` (180 s Basis, nur bei freiem Wohnraum), `stepGoals` (Tages-/Wochenwechsel per Lokaldatum), `stepStory`.

Werte: Lager-Kapazität `150 + 50·Dorfhalle + Σ 200·L^0.85 (Lagerhaus) + Forschung`; Laune `0.35 food + 0.2 energy + 0.25 fun + 0.2 social + Modifikatoren`, Effizienz `0.6 + 0.8·mood/100`; Hunger −100 in 960 s, Essen ab < 60; Holzfäller-Faktor `clamp(Bäume im Radius 6 / 6, 0.2, 1.5)`; Feld: außerhalb Saison 25 %, Regen +50 %, Brunnen im Radius +25 %.

- [ ] Step 1: Tests: Sägewerk mit Arbeiter verbraucht 3 Holz → 2 Bretter nach 30 s; volles Lager → Status `storage_full`, keine Verluste; fehlende Eingaben → `missing_input`; Weizen reift in 120 s in Frühling, 4× länger im Winter; Regen beschleunigt; Bewohner isst bei Hunger < 60 und Laune steigt mit Abwechslung; neuer Bewohner nur bei freiem Wohnraum; `simulate` über 30 Tage endet < 2000 ms und begrenzt auf 14 Tage; XP aus Produktion → `levelUp`-Event; Bauauftrag schließt ab und emittiert `buildingChanged`.
- [ ] Step 2–4: FAIL → Implementieren → PASS. Commit.

### Task 6: Forschung

**Files:** Create `src/data/research.ts` (Kern), `src/core/sim/research.ts`; Test `tests/core/research.test.ts`

**Interfaces:** `ResearchDef { id; name; description; category: ResearchCategory; cost: { knowledge: number; resources?: Cost }; time: number; requires: string[]; villageLevel: number; effects: Effect[]; tier?: number }`; `Effect = { kind: 'speed'; target: string; amount } | { kind: 'yield'; target: string; amount } | { kind: 'unlock'; id: string } | { kind: 'storage'|'sellPrice'|'wellRadius'|'offSeason'|'mood'|'harmony'|'researchSlots'|'buildSlots'|'moveSpeed'; amount }`; `allResearch(): ResearchDef[]` (≈40 Kern + 10 Kategorien × 100 Meisterschaftsstufen, Kosten `60 · tier^1.7`); `researchById(id)`.

- [ ] Step 1: Tests: `allResearch().length >= 1040`; alle `requires` existieren; keine Zyklen; `startResearch` ohne Voraussetzung → false; mit Wissen → Abzug + aktiv; nach `time` Sekunden → `done` + Effekt in `getModifiers` sichtbar.
- [ ] Step 2–4: FAIL → Implementieren → PASS. Commit.

### Task 7: Story-Engine, Aufträge, Ziele, Erfolge, Chronik, Wünsche, Naturbuch

**Files:** Create `src/data/story.ts`, `src/core/sim/story.ts`, `src/core/sim/goals.ts`; Tests `tests/core/story.test.ts`, `tests/core/goals.test.ts`

**Interfaces:**
- `Condition = { kind: 'villageLevel'; min } | { kind: 'chapterDone'; id } | { kind: 'season'; is: Season } | { kind: 'harmony'; min } | { kind: 'villagers'; min } | { kind: 'building'; id; min; level? } | { kind: 'stat'; id; min } | { kind: 'flag'; id } | { kind: 'region'; id } | { kind: 'species'; min } | { kind: 'avgMood'; min }`
- `ChapterDef { id; act; title; trigger: Condition[]; intro: SceneDef; objectives: ObjectiveDef[]; outro: SceneDef; reward: Reward; effects?: { flags?: string[]; regions?: string[]; unlocks?: string[] } }`, `SceneDef { id; lines: { speaker: string; text: string; mood?: 'happy'|'neutral'|'sad'|'surprised'|'thinking' }[] }`, `ObjectiveDef { id; text; condition?: Condition; deliver?: Cost }`
- `StoryState { chapter: string | null; phase: 'intro'|'active'|'outro'|'reward'|'waiting'; delivered: string[]; done: string[]; seen: string[] }`
- `Order { id; items: Cost; reward: Reward; tier }`, `GoalSet { key: string; goals: { template: string; target: number; base: number; claimed: boolean }[] }`
- `CHAPTERS`: prolog, k1…k9 (Spec 8), Texte warm und ruhig, `{player}`/`{village}`-Platzhalter.

- [ ] Step 1: Tests: neue Partie → Kapitel `prolog` Phase `intro`; `storySceneDone('prolog_intro')` → `k1` intro; Ziel `stat trees_felled ≥ 3` erfüllt nach 3× `fellTree`; Liefer-Ziel zieht Ressourcen ab; `claimChapter` gibt Belohnung + Effekte (k4 → Region `ostwiese`, Flag `bridge`); k5 wartet bis Trigger; Aufträge: 3 Startaufträge, Liefern gibt Taler/XP und füllt nach 90 s nach; Tagesziele wechseln mit Datum; Erfolgsstufen 10/100/1000…; `observeSpecies` erhöht Zähler und gibt beim ersten Mal XP.
- [ ] Step 2–4: FAIL → Implementieren → PASS. Commit.

### Task 8: Speichern/Laden lokal + Hintergrund-Aufholen

**Files:** Create `src/core/save.ts`, `src/services/saveStores.ts`; Test `tests/core/save.test.ts`

**Interfaces:** `SAVE_VERSION = 1`; `serialize(state): string`; `deserialize(text): GameState` (wirft `SaveError`); `migrate(raw): GameState`; `interface SaveStore { load(): Promise<SaveRecord | null>; save(rec: SaveRecord): Promise<void> }`; `SaveRecord { data: string; updatedAt: number; device: string }`; `LocalSaveStore(key)`; Sicherungskopie unter `key + ':backup'` bei Lesefehler.

- [ ] Step 1: Tests: Rundreise `deserialize(serialize(s))` deep-equal; kaputtes JSON → `SaveError`; Version 0-Fixture → migriert; `LocalSaveStore` mit Fake-Storage speichert/liest; beschädigter Eintrag → Backup angelegt, `load()` → null.
- [ ] Step 2–4: FAIL → Implementieren → PASS. Commit.

### Task 9: Render-Fundament (Himmel, Gelände, Berge, Licht, Kamera, Post-FX)

**Files:** Create `src/world/WorldView.ts`, `quality.ts`, `env/Environment.ts`, `materials/toon.ts`, `materials/noiseTexture.ts`, `sky/Sky.ts`, `sky/Clouds.ts`, `terrain/Terrain.ts`, `terrain/GroundPaint.ts`, `terrain/Mountains.ts`, `camera/CameraController.ts`, `fx/PostFX.ts`; e2e `tests/e2e/smoke.mjs`

**Interfaces:**
- `type Quality = 'low'|'medium'|'high'|'ultra'`; `detectQuality(): Quality`; `QUALITY: Record<Quality, { dpr; shadows: 0|1024|2048|4096; msaa; bloom; grass; flowers; shafts; farTrees }>`
- `class Environment { uniforms: SharedUniforms; update(clock: Clock, dt: number, opts: { lockSeason?: Season }) }` – `SharedUniforms` = `{ uTime, uSunDir, uSunColor, uSkyTop, uSkyHorizon, uAmbientSky, uAmbientGround, uShadowTint, uRimColor, uFogColor, uFogDensity, uFogHeight, uSnow, uAutumn, uSpring, uWinterBare, uWind, uRain, uWet, uNight, uCloudOffset, uNoise }` (alle `{ value }`)
- `createToonMaterial(env, opts: { vertexColors?: boolean; color?: number; emissiveNight?: number; wind?: 'none'|'tree'|'grass'; skinning?: boolean; snow?: boolean; transparent?: boolean }): THREE.ShaderMaterial` (weiche 3-Stufen-Schattierung, farbige Schatten, Randlicht, Schatten-Map, Nebel mit atmosphärischer Perspektive)
- `class WorldView { constructor(canvas, game, opts: { quality: Quality }); start(); stop(); dispose(); setQuality(q); setMode(m: 'play'|'intro'|'backdrop'); focusOn(i, j, dist?); onSelect(cb); beginPlacement(...); readonly camera; readonly env }`
- `class CameraController { target: Vector3; distance; yaw; pitch; attach(dom); update(dt); flyTo(target, dist, yaw?, pitch?, seconds) }` (1 Finger = schieben, 2 Finger = Zoom/Drehen/Neigen, Maus links schieben, rechts drehen, Rad zoomen; Grenzen Abstand 10–170, Neigung 25°–72°)
- `class PostFX { constructor(renderer, scene, camera, quality); render(); setSize(w, h) }` (RenderPass → Bloom → FinalPass: Tonemapping, sRGB, Anime-Grading, Vignette)

- [ ] Step 1: `tests/e2e/smoke.mjs` (Playwright): Vite-Preview starten, Seite laden mit `?dev=1&skipIntro=1`, warten auf `window.__wolkental.ready`, Screenshot Desktop 1280×800 + Handy (iPhone 13), prüfen dass Canvas nicht einfarbig ist (Pixel-Varianz > Schwelle).
- [ ] Step 2: Run → FAIL. Step 3: Implementieren. Step 4: Run → PASS + Screenshots ansehen (Himmel, Berge, Tal, Sonne). Commit.

### Task 10: Wasser und Wasserfall

**Files:** Create `src/world/water/Water.ts`, `Waterfall.ts` · Interfaces: `new Water(env, map)` (Tiefe/Fluss-Textur aus `worldHeight`, Ufer-Schaum, Glitzern, Fresnel-Himmel, Flussbett-Steine, Seerosen, Schilf), `new Waterfall(env, from, to)` (Streifen-Shader, Gischt, Nebel). Prüfung: Screenshot zeigt Fluss + See + Wasserfall. Commit.

### Task 11: Vegetation und Bodendetails

**Files:** Create `src/world/vegetation/TreeFactory.ts`, `Forest.ts`, `Grass.ts`, `GroundDetails.ts`

**Interfaces:** `TREE_SPECIES = ['oak','pine','birch','cherry','maple','willow']`; `buildTree(species, seed, lod: 0|1): { geometry: BufferGeometry }` (Attribute `aLeaf`, `aHeight`, Blatt-Normalen kugelförmig); `class Forest { constructor(env, game, quality); sync(); pick(ray): number | null }` (Instanzen je Art/Variante; Deko-Wälder an Hängen); `class Grass { constructor(env, map, groundPaint, quality) }` (Halme, Wind, Belegungs-Maske, Schnee); `class GroundDetails` (Blumen ≥ 8 Formen, Farne, Klee, Pilze, Kiesel, Büsche, Laub).

- Prüfung: Screenshots Frühling/Herbst/Winter (per `?season=`) zeigen unterschiedliche Farben, keine Löcher. Commit.

### Task 12: Gebäude

**Files:** Create `src/world/buildings/kit.ts`, `BuildingFactory.ts`, `BuildingLayer.ts`

**Interfaces:** `tierFor(level): number` (Stufen 1/5/10/25/50/100/250/500/1000 → 0..8); `buildBuildingModel(type, tier, seed): BuildingModel { geometry; windows?: BufferGeometry; animated: THREE.Object3D[]; smoke: Vector3[]; lights: Vector3[] }`; Bausatz: `stoneFoundation`, `timberWalls`, `stoneWalls`, `gableRoof` (Einzelschindeln, Moos), `chimney`, `windowSet` (Läden, Blumenkasten), `door`, `lantern`, `fence`, `props` (Fässer, Kisten, Holzstapel, Heu, Säcke); `class BuildingLayer { constructor(env, game); sync(); pick(ray): number | null; update(dt) }` (Baugerüst während Bau, Feld-Pflanzen in 4 Stufen, Windmühlenflügel, Rauch-Punkte, Fenster nachts warm).

- Prüfung: Debug-Szene `?dev=buildings` zeigt alle Typen in Stufe 1, 10, 50; Screenshot. Commit.

### Task 13: Einwohner, Tiere, Naturbuch-Wesen

**Files:** Create `src/world/characters/CharacterFactory.ts`, `VillagerLayer.ts`, `pathfinding.ts`, `src/world/animals/AnimalFactory.ts`, `AnimalLayer.ts`, `src/world/fauna/Fauna.ts`, `src/world/portraits/PortraitRenderer.ts`; Test `tests/core/pathfinding.test.ts`

**Interfaces:** `Appearance { skin; hair; hairStyle: 0..5; eyes; outfit: 0..4; top; bottom; accessory: 0..4; height }`; `buildCharacter(appearance): THREE.SkinnedMesh` (Knochen: root, hips, spine, head, armL, armR, legL, legR; große Anime-Augen mit Glanzpunkten, Strähnen-Frisuren mit Glanzband); `findPath(passable: (i,j)=>number, from, to): [i,j][]` (A*, Wege billiger); `VillagerLayer.update(dt, clock)` (Tagesablauf: 6–17 Arbeit, 17–21 Platz/Teehaus, 21–6 Zuhause); Tiere je Stall; `Fauna` spawnt Arten nach Bedingungen, `pick(screenX, screenY): string | null` (40 px Toleranz); `renderPortrait(appearance, mood): string` (dataURL).

- [ ] Test: `findPath` findet Weg um Wasser, bevorzugt Wege, gibt [] bei unerreichbar. Run → FAIL → Implementieren → PASS. Screenshot nah an Figuren. Commit.

**Nachtrag Task 13 (17.12.2026, vom Nutzer gewünscht – natürliches Dorfzentrum und Schloss, Spec 7.2/7.3):**
Dorfplatz `plaza` (3×3, einzigartig, begehbar, Stufen) in `src/data/buildings.ts`; neue Partie legt ihn in die Mitte der
Start-Lichtung, Dorfhalle und Häuser drumherum mit Türen zum Platz (`src/core/newgame.ts`); reine Logik für Platzmitte und
Trampelpfade (`src/core/village.ts`); Migration für alte Spielstände (`src/core/save.ts`); Modell mit Pflaster, Dorflinde,
Rundbank, Brunnen und Stufen-Schmuck (`BuildingFactory.ts`); organischer Pflasterrand und Trampelpfade in `GroundPaint.ts`;
Bewohner treffen sich bevorzugt dort und laufen über Platz und Pfade (`routine.ts`). Schloss auf einem Felsgipfel des
Gebirgsrings (`src/world/scenery/Castle.ts`), in `WorldView` eingebunden. Tests: Platz in der Mitte mit Türen zum Platz,
Migration, Platz nicht überbaubar, Platz und Pfade begehbar und billig, Pfade verbinden Häuser mit dem Platz; Schloss steht
auf dem Gipfel, liegt im Blickfeld der Startkamera und ist deterministisch.

### Task 14: Wetter und Effekte

**Files:** Create `src/world/fx/Weather.ts`, `Particles.ts`, `LightShafts.ts` · Regen (Streifen + Nässe), Schnee (Flocken + `uSnow`), Nebelbänke, Blüten/Blätter, Glühwürmchen, Pollen, Rauch, Lichtstrahlen, Ernte-/Level-Funkeln. Prüfung: Screenshots `?weather=rain`, `?weather=snow&season=3`, `?hour=20`. Commit.

### Task 15: Interaktion (Auswählen, Platzieren, Fällen)

**Files:** Create `src/world/input/Picker.ts`, `src/world/placement/Placement.ts`

**Interfaces:** `Selection = { kind: 'building'; id } | { kind: 'tree'; id } | { kind: 'rock'; id } | { kind: 'villager'; id } | { kind: 'species'; speciesId } | { kind: 'tile'; i; j } | null`; `Placement.begin(type)`, `.moveTo(i, j)`, `.rotate()`, `.confirm(): ActionResult`, `.cancel()`, `.state: { i; j; rot; valid; reason? }`; Mal-Modus für Wege/Zäune/Beete (Ziehen platziert mehrere).

- Prüfung (e2e): Bauen-Menü → Wohnhaus → Bestätigen → Gebäude im State + sichtbar. Commit.

### Task 16: UI-Gerüst

**Files:** Create `src/app/store.ts`, `i18n.ts`, `styles/theme.css`, `ui/{Panel,Button,Bar,Icon,ResourceChip,Modal}.tsx`, `hud/{TopBar,BottomNav,Toasts,SelectionCard,PlacementBar,ObjectiveTracker,FloatingGains}.tsx`, `src/world/icons/IconRenderer.ts`

**Interfaces:** `useGame<T>(selector: (g: Game) => T): T` (useSyncExternalStore auf `game.version`); `GameContext`, `ViewContext`; `IconRenderer.get(key: string): string` (dataURL, 3D-gerenderte Ressourcen-/Gebäude-Icons, Cache).

- Prüfung: Handy-Screenshot: oben Ressourcen + Level + Uhr/Jahreszeit/Wetter, unten Navigation, nichts überlappt die Safe-Area. Commit.

### Task 17: Panels

**Files:** Create `src/app/panels/{BuildPanel,BuildingPanel,VillagersPanel,StoragePanel,MarketPanel,OrdersPanel,SkillsPanel,ResearchPanel,CodexPanel,ChroniclePanel,SettingsPanel,WelcomeBack}.tsx`

- Jedes Panel nutzt nur `dispatch`/`useGame`. Forschungsbaum: Kategorien als Spalten, Meisterschaft virtualisiert (nur sichtbare Stufen). Skills: Level, Fortschritt, nächster Meilenstein. Prüfung: e2e öffnet jedes Panel ohne Fehler in der Konsole. Commit.

### Task 18: Story-Präsentation

**Files:** Create `src/world/intro/IntroCinematic.ts`, `src/app/screens/{NewGameScreen,IntroOverlay}.tsx`, `src/app/hud/DialogueOverlay.tsx`

**Interfaces:** `IntroCinematic.play(view, onLine: (i) => void, onDone)`, Kamerapfad (CatmullRom) über Wolken → Gipfel → Pass → Tal, ≈45 s, überspringbar; Dialog mit Porträt, Schreibmaschinen-Effekt, Antippen = weiter.

- Prüfung (e2e): neue Partie → Intro überspringen → Namen eingeben → Dialog K1 → Ziel-Tracker zeigt „Fälle 3 Bäume“. Commit.

### Task 19: Konto und Cloud-Speicher

**Files:** Create `src/services/{config,supabase,auth,SaveManager}.ts`, `src/app/screens/AuthScreen.tsx`, `supabase/migrations/001_init.sql`; Test `tests/core/saveManager.test.ts`

**Interfaces:** `getConfig(): { supabaseUrl?: string; supabaseKey?: string; cloudEnabled: boolean }`; `auth.signUp(email, pw, villageName)`, `signIn`, `signOut`, `requestReset(email)`, `updatePassword(pw)`, `onChange(cb)`; `class CloudSaveStore implements SaveStore` (Tabelle `saves(user_id pk, data jsonb, version int, updated_at timestamptz, device text)`); `class SaveManager { constructor(local: SaveStore, cloud: SaveStore | null); loadBest(): Promise<{ state; conflict?: { local; cloud } }>; schedule(state); flush(): Promise<void>; status: 'saved'|'saving'|'offline'|'error' }` (Autosave 20 s, `visibilitychange`/`pagehide`).

- [ ] Test: Cloud neuer als lokal und anderes Gerät → `conflict` gesetzt; Cloud-Fehler beim Speichern → Status `offline`, lokale Kopie trotzdem geschrieben, späterer Erfolg → `saved`; nur lokal vorhanden + Cloud leer → lokaler Stand wird hochgeladen (Gast-Übernahme).
- [ ] FAIL → Implementieren → PASS. SQL mit RLS (`auth.uid() = user_id`). Commit.

### Task 20: Mit Claude anmelden (Sign in with Claude)

**Files:** Create `api/auth/claude/start.ts`, `api/auth/claude/callback.ts`, `api/_lib/{oidc,cookies,admin,env}.ts`, `supabase/migrations/002_claude.sql`, `src/services/claudeLogin.ts`; Modify `vercel.json` (Rewrite schließt `/api` aus), `vite.config.ts` (`__CLAUDE_LOGIN__` = Ja/Nein), `src/env.d.ts`, `tsconfig.json` (include `api`), `src/app/screens/AuthScreen.tsx`; Test `tests/api/claudeAuth.test.ts`. Abhängigkeit: `jose`.

**Interfaces:**
- Konstanten: `ISSUER = 'https://identity.anthropic.com/users'`, `AUTHORIZE_URL = 'https://auth.claude.com/oauth/authorize'`, `TOKEN_URL = 'https://auth.claude.com/v1/oauth/token'`, `JWKS_URL = 'https://identity.anthropic.com/users/jwks.json'`, Scope `openid email profile`, Algorithmus nur `ES256`.
- `createPkce(): Promise<{ verifier: string; challenge: string }>` (S256, base64url ohne Padding); `randomToken(bytes = 32): string`
- `sealCookie(payload: object, secret: string, maxAgeS = 600): string` / `openCookie(value: string, secret: string): object | null` (HMAC-SHA256, Ablaufzeit eingebettet)
- `handleStart(req: Request, env: ServerEnv): Promise<Response>` → 302 zur Authorize-URL + `Set-Cookie: wk_claude=…; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/claude; Max-Age=600`
- `handleCallback(req: Request, env: ServerEnv, deps: { fetch: typeof fetch; keys: JWTVerifyGetKey; admin: AdminApi }): Promise<Response>` → 302 auf `/#claude_token=<token_hash>` bzw. `/#claude_error=<code>` (codes: `state`, `iss`, `denied`, `exchange`, `token`, `email_unverified`, `no_email`, `server`), Cookie wird gelöscht
- `verifyIdToken(idToken: string, opts: { clientId: string; nonce: string; keys: JWTVerifyGetKey; now?: number }): Promise<{ sub: string; email?: string; emailVerified: boolean; name?: string }>`
- `interface AdminApi { findIdentity(sub: string): Promise<string | null>; linkIdentity(sub: string, userId: string): Promise<void>; getEmail(userId: string): Promise<string | null>; createUser(email: string, name?: string): Promise<{ id: string } | 'exists'>; magicLink(email: string): Promise<{ userId: string; tokenHash: string }> }`; `supabaseAdmin(env): AdminApi` (Service-Role-Key, nur serverseitig)
- Token-Austausch: `POST TOKEN_URL`, JSON `{ grant_type: 'authorization_code', code, code_verifier, redirect_uri, client_id, client_secret }`, `redirect: 'error'`
- Client: `claudeLoginAvailable(): boolean`, `startClaudeLogin(): void`, `consumeClaudeRedirect(sb: SupabaseClient, hash = location.hash): Promise<'none' | 'ok' | { error: string }>` (verifyOtp mit `token_hash`, danach Hash entfernen)
- SQL `002_claude.sql`: `claude_identities(sub text primary key, user_id uuid unique references auth.users on delete cascade, created_at)` mit RLS an und ohne Policies (nur Service-Role).

- [ ] Step 1: Tests (mit `jose` lokal erzeugtem ES256-Schlüssel, Fake-`fetch`, Fake-`AdminApi`): Start → 302 mit `code_challenge_method=S256`, `state`, `nonce`, Cookie gesetzt; Callback ohne/mit falschem Cookie oder abweichendem state → `claude_error=state`; `iss`-Parameter falsch → `iss`; `error=access_denied` → `denied`; Token-Endpunkt 400 → `exchange`; ID-Token mit falscher aud / falscher nonce / abgelaufen / falscher Signatur → `token`; neue sub + neue E-Mail → `createUser` + `linkIdentity` + Redirect mit `claude_token`; bekannte sub → kein `createUser`, Login über gespeicherte E-Mail; E-Mail existiert + `email_verified` fehlt → `email_unverified`, kein `linkIdentity`; `fetch` wurde mit `redirect: 'error'` und ohne Basic-Auth aufgerufen; `consumeClaudeRedirect` ruft `verifyOtp` und entfernt den Hash.
- [ ] Step 2–4: FAIL → Implementieren → PASS. Commit.

### Task 21: Clan-System und Dorfbesuche

**Files:** Create `supabase/migrations/003_clans.sql`, `src/services/clans.ts`, `src/services/snapshots.ts`, `src/app/panels/ClanPanel.tsx`, `src/app/hud/VisitBar.tsx`; Modify `src/services/SaveManager.ts` (Schnappschuss höchstens alle 120 s + beim Verlassen), `src/world/WorldView.ts` (`showVillage(game: Game)` tauscht die dargestellte Partie), `src/app/App.tsx`, `src/app/hud/BottomNav.tsx`; Tests `tests/services/clans.sql.test.ts` (PGlite), `tests/services/clans.test.ts`. Dev-Abhängigkeit: `@electric-sql/pglite`.

**Interfaces:**
- SQL: `clans(id uuid pk default gen_random_uuid(), name text, description text, emblem int, color int, open boolean, code text unique, leader uuid, member_count int, created_at)` + eindeutiger Index auf `lower(name)`; `clan_members(user_id uuid pk, clan_id uuid, role text check in ('leader','member'), joined_at)`; `clan_messages(id bigserial, clan_id, user_id, author text, body text check (char_length between 1 and 200), created_at)`; `village_snapshots(user_id uuid pk, player_name, village_name, village_level int, title text, data text, hearts int default 0, updated_at)`; `village_hearts(from_user, to_user, day date, primary key (from_user, to_user, day))`. RPCs `security definer` mit Fehlermeldungen auf Deutsch: `create_clan(p_name, p_description, p_emblem, p_color, p_open) returns uuid`, `join_clan(p_clan uuid, p_code text)`, `leave_clan()`, `kick_member(p_user uuid)`, `transfer_leadership(p_user uuid)`, `update_clan(p_description, p_emblem, p_color, p_open)`, `give_heart(p_to uuid) returns boolean`. RLS: `clans` lesbar für alle Angemeldeten; `clan_members` lesbar für Angemeldete; `clan_messages` lesen/schreiben nur Mitglieder desselben Clans; `village_snapshots` schreiben nur Besitzer, lesen Besitzer + Mitglieder desselben Clans; `village_hearts` lesen Absender/Empfänger. Max. 30 Mitglieder, ein Clan pro Person.
- `interface ClanService { myClan(): Promise<ClanInfo | null>; search(query?: string): Promise<ClanSummary[]>; create(input: { name; description; emblem; color; open }): Promise<string>; join(clanId: string | null, code?: string): Promise<void>; leave(): Promise<void>; kick(userId): Promise<void>; transfer(userId): Promise<void>; update(input): Promise<void>; members(clanId): Promise<MemberInfo[]>; messages(clanId): Promise<ClanMessage[]>; post(clanId, text): Promise<void>; loadVillage(userId): Promise<string | null>; giveHeart(userId): Promise<boolean> }`; `SupabaseClanService(sb)`.
- `makeSnapshot(state: GameState): SnapshotRow` (ohne private Felder), `visitGame(data: string, nowMs: number): Game` (deserialisieren, auf jetzt nachsimulieren, `readOnly: true`).
- `Game` aus Task 4 kennt `new Game(state, { readOnly: true })`: `dispatch` → `{ ok: false, reason: 'Du bist nur zu Besuch.' }`.

- [ ] Step 1: Tests SQL mit PGlite (Stub `auth.users`, `auth.uid()` über `set_config('request.jwt.claim.sub', …)`, Rolle `authenticated` per `SET ROLE`): Gründen → Anführer + `member_count = 1`; zweiter Clan → Fehler; geschlossener Clan ohne Code → Fehler, mit Code → ok; 31. Mitglied → „Der Clan ist voll“; Nicht-Mitglied liest fremden Schnappschuss/Pinnwand → 0 Zeilen; Mitglied → sichtbar; Anführer verlässt → Führung an dienstältestes Mitglied; letzter verlässt → Clan gelöscht; Herz zweimal am selben Tag → `false`, Zähler +1; Nachricht mit 201 Zeichen → Fehler; Nicht-Anführer `kick_member` → Fehler. Tests TS: `makeSnapshot` enthält Dorfname/Level, `visitGame` → readOnly und nachsimuliert.
- [ ] Step 2–4: FAIL → Implementieren → PASS. Prüfung (e2e mit Fake-Dienst `?dev=1&fakeClan=1`): Clan-Panel öffnen, Mitglied antippen → Besuchs-Leiste „Zu Besuch in …“, „Nach Hause“ kehrt zurück. Commit.

### Task 22: Clan-Nachbarn in der Welt, Geschenke und Spenden

**Files:** Create `supabase/migrations/004_gifts.sql`, `src/services/gifts.ts`, `src/world/neighbors/NeighborLayer.ts`, `src/world/neighbors/Nameplates.ts`, `src/app/panels/{GiftPanel,DonationsPanel}.tsx`; Modify `src/core/actions.ts`, `src/app/panels/ClanPanel.tsx`; Tests `tests/services/gifts.sql.test.ts` (PGlite), `tests/core/gifts.test.ts`.

**Interfaces:**
- SQL: `clan_gifts(id bigserial, clan_id, from_user, to_user, from_name, items jsonb, message text check (char_length <= 120), value int, created_at, claimed_at)`, `clan_requests(id bigserial, clan_id, user_id, user_name, resource, amount int, filled int, created_at, closes_at, closed bool)`, `clan_donations(id bigserial, request_id, to_user, from_user, from_name, resource, amount int, created_at, claimed_at)`. RPCs `security definer`: `send_gift(p_to uuid, p_items jsonb, p_message text, p_value int, p_level int) returns bigint` (gleicher Clan, nicht an sich selbst, ≤ 10 Geschenke je Tag, Tageswert ≤ 50 · Level), `claim_gifts() returns setof clan_gifts` (Zeilensperre, setzt `claimed_at`), `create_request(p_resource text, p_amount int, p_level int, p_name text) returns bigint` (eine offene Anfrage, 8 h Abstand, Menge ≤ 10 · Level + 20, schließt nach 24 h), `donate(p_request bigint, p_amount int, p_name text) returns int` (gleicher Clan, nicht eigene, kappt auf Restmenge, gibt gespendete Menge zurück), `claim_donations() returns setof clan_donations`.
- Kern-Aktionen: `sendGift { items: Cost }` (prüft Bestand, zieht ab; UI ruft sie erst nach Server-Erfolg auf), `receiveItems { items: Cost; from: string; kind: 'gift' | 'donation' }` (ohne Lagergrenze, Chronik-Eintrag, Toast), `donateItems { resource: string; amount: number }` (zieht ab, Gemeinschafts-XP 2 je Einheit, Dankeschön-Taler = Wert × 0,25). `giftValue(items: Cost): number` (Σ basePrice × Menge), `giftDailyLimit(level: number): number` (= 50 · level), `requestMax(level: number): number` (= 10 · level + 20).
- Welt: `NeighborLayer.show(neighbors: { userId: string; playerName: string; villageName: string; level: number; state: GameState }[])` setzt je Nachbar einen 24×24-Kachel-Ausschnitt um dessen Dorfhalle auf eine Terrasse aus `NEIGHBOR_SITES` (einfachere Detailstufe ab 150 Einheiten Abstand); `Nameplates` (HTML-Overlay, an die 3D-Position projiziert, mit Abstand verkleinert, antippbar → `onPick(userId)`).
- [ ] Step 1: Tests SQL: Geschenk an Nicht-Mitglied → Fehler; 11. Geschenk am Tag → Fehler; Tageswert überschritten → Fehler; `claim_gifts` zweimal → beim zweiten Mal leer; zweite Anfrage innerhalb 8 h → Fehler; Spende an eigene Anfrage → Fehler; Spende über Restmenge → gekappt, Anfrage geschlossen. Tests Kern: `sendGift` ohne genug Ressourcen → false ohne Abzug; `receiveItems` fügt über die Lagergrenze hinzu + Chronik; `donateItems` gibt Gemeinschafts-XP und Taler; `giftValue`/`giftDailyLimit`/`requestMax` liefern die Formeln.
- [ ] Step 2–4: FAIL → Implementieren → PASS. Prüfung (e2e mit Fake-Dienst `?dev=1&fakeClan=1`): zwei Nachbardörfer mit Namensschildern sichtbar; Antippen → Menü „Besuchen“, „Geschenk“, „Herz“. Commit.

### Task 23: Audio

**Files:** Create `src/world/audio/AudioEngine.ts` · Generative Musik (ruhige Pads + pentatonische Melodie, Hall), Natur-Ambiente (Wind, Vögel tags, Grillen nachts, Regen, Fluss), UI-Klänge; Lautstärke Musik/Umgebung/Effekte; Start nach erster Geste. Prüfung: keine Konsolenfehler, Mute funktioniert. Commit.

### Task 24: Leistung, Mobil-Feinschliff, Balance-Skript

**Files:** Modify `quality.ts`, `WorldView.ts`; Create `public/manifest.webmanifest`, `public/icon.svg`, `scripts/balance.ts`

- Dynamische Auflösung (FPS < 28 → DPR runter), `webglcontextlost` → Overlay + Neuaufbau, Draw-Call-Budget (`renderer.info.render.calls` < 350 bei high), Balance-Skript druckt geschätzte Zeiten bis Level 10/25/50/100/250/500/1000. Commit.

### Task 25: Doku, Endkontrolle, Push

**Files:** Create `README.md`, `docs/SETUP.md`

- `npm run typecheck && npm test && npm run build && npm run e2e` → alles grün, Screenshots Handy/Desktop ansehen; Push auf `claude/brave-brahmagupta-yki4yw`.
