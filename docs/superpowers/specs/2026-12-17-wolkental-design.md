# Wolkental – Design (Grundspiel, Ausbaustufe 1)

Stand: 2026-12-17 · Arbeitstitel „Wolkental“ (eigenständiger Name, leicht änderbar über eine Konstante)

## 1. Absicht und Warum

Ein gemütliches 3D-Aufbau-, Farming-, Wirtschafts- und Dorfspiel im Browser, inspiriert von Everdale, aber eigenständig
und deutlich tiefer. Es soll über Jahre motivieren: kein schnelles Max-Level, sondern viele parallele Ziele (Tag/Woche/Monat/
Jahr/Jahrzehnt). Spieler sollen sich mit ihrem Dorf, den Einwohnern, Tieren und der Natur emotional verbunden fühlen.
Die Welt soll wie ein hochwertiger Anime-Fantasy-Film aussehen: extrem detailreich, kräftige harmonische Farben, nicht
fotorealistisch, mit riesigen Bergen. Dazu eine ruhige Bauern-Story mit Intro und Schlüsselmomenten.

## 2. Vom Nutzer festgelegt

- Browser-Spiel, auch im Handy-Browser spielbar (Touch).
- Konto mit E-Mail-Login, Speicherstand persistent.
- Deployment auf Vercel.
- Echtes 3D mit three.js – die Spielwelt ist kein HTML.
- Grafik nach der „Ultra-Detailed Visual Art Direction“ (Manga/Anime-Fantasy, handgemalter Look, Berge, Wasserfälle,
  Jahreszeiten, Licht, Mikrodetails, leicht erhöhte isometrisch anmutende Kamera mit Zoom) – Kamera ersetzt durch
  Third-Person mit eigener Spielfigur (Abschnitt 15).
- Landschaft: Berge. Story: chillige Farmer-Story mit Intro („wie man hergekommen ist“) und Schlüsselpunkten.
- Master-Prompt: zuerst Welt, Dorf, Landwirtschaft, Einwohner, Ressourcen, Gebäude, Produktionsketten, Levelsystem,
  Upgrade-System, Speichern/Laden – spielbar, nicht nur Demo; Architektur für 1000 Level pro System und tausende Inhalte;
  danach systematisch erweitern. Kein Pay-to-Win, keine aggressiven Echtgeld-Angebote, keine künstliche Frustration.

## 3. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele (diese Ausbaustufe):** spielbares Grundspiel mit allen 10 Kernsystemen + Story-Akt I + Konto/Cloud-Save +
Vercel-fähig; Fortschrittssysteme technisch bis Level 1000; datengetriebene Inhalte; schöne 3D-Welt auf Desktop und Handy.

**Nicht-Ziele (später, Architektur bereitet vor):** Mehrspieler (Handel zwischen Spielern, Gemeinschaften, globale Events),
Expeditionen in neue Biome (Inseln, Dschungel, Höhlen …), Familien/Kinder, Prestige/Meisterschaft, Echtgeld (gar nicht).

**Anti-Ziele (Fehlschlag, auch wenn es „funktioniert“):** sieht billig/generisch/flach aus; leere Demo; Wartezeiten, die nur
nerven; Fortschritt, der nach Wochen „durch“ ist; ruckelt auf normalen Handys unspielbar; Spielstand geht verloren.

## 4. Randbedingungen

- Keine fertigen Grafiken/Modelle verfügbar → alles prozedural im Code (Geometrie, Shader, Icons per Render-to-Texture).
- Browser/WebGL2 auf Handys: Qualitätsstufen (Niedrig/Mittel/Hoch/Ultra) mit Auto-Erkennung und dynamischer Auflösung.
- E-Mail-Login braucht einen Dienst: Supabase (Auth + Postgres). Projekt muss der Nutzer selbst anlegen; bis dahin
  Gastmodus mit lokalem Spielstand. Deploy über Vercel-GitHub-Import durch den Nutzer.
- Supabase-Standard-Mailversand ist eingeschränkt → Login per E-Mail + Passwort (kein Magic Link); Doku erklärt
  „E-Mail-Bestätigung“ und SMTP für Passwort-Zurücksetzen.
- Deutsche Oberfläche (Texte zentral gesammelt, später übersetzbar). DSGVO-freundlich: Schriften selbst gehostet.

## 5. Ansätze (betrachtet)

1. **Vite + TypeScript + three.js (eigene Shader) + React nur für Menüs + Supabase** – *gewählt*. Volle Kontrolle über den
   Anime-Look (eigene Toon-/Terrain-/Wasser-/Himmel-Shader), kleine Bundles, Vercel-Standard, Spiel-Logik als reines TS
   testbar.
2. Next.js + react-three-fiber: bequemer für React-Entwickler, aber Render-Loop/Performance schwerer zu kontrollieren,
   serverseitige Teile werden hier nicht gebraucht.
3. Game-Engine (Babylon.js/PlayCanvas): viel eingebaut, aber three.js ist vom Nutzer vorgegeben.

## 6. Architektur

```
src/
  core/      reine Spiel-Logik (kein DOM, kein three.js): Zustand, Aktionen, Simulation, Fortschritt, Story, Speichern
  data/      Inhalts-Datenbank (Ressourcen, Gebäude, Rezepte, Pflanzen, Skills, Forschung, Story, Arten, Namen) + Validierung
  world/     three.js-Darstellung: Gelände, Berge, Himmel, Wasser, Vegetation, Gebäude, Figuren, Tiere, Effekte, Kamera
  app/       React-Oberfläche: Login, Intro, HUD, Panels (Bauen, Gebäude, Einwohner, Skills, Forschung, Markt, Aufträge, …)
  services/  Supabase-Client, Auth (E-Mail, Claude), Cloud-/Lokal-Speicher, Clans
supabase/migrations/  SQL (saves, profiles, Dorf-Schnappschüsse, Clans, Claude-Zuordnung + Row Level Security)
api/       Vercel-Funktionen (Mit Claude anmelden)
```

- **Zustand:** ein serialisierbares `GameState`-Objekt (JSON). Spieler-Aktionen sind Funktionen `action(state, params)`,
  die validieren, ändern und Ereignisse ausgeben. Die 3D-Welt hört auf Ereignisse und aktualisiert sich inkrementell.
  Die UI abonniert den Zustand (useSyncExternalStore).
- **Simulation:** `tick(state, dt)` in Echtzeit; beim Laden wird verpasste Zeit nachsimuliert (grobe Schritte, bis 14 Tage),
  danach „Willkommen zurück“-Zusammenfassung. Natürliche Grenze ist der Lagerplatz.
- **Datengetrieben:** Inhalte sind typisierte Datensätze mit IDs; Generatoren erzeugen skalierende Inhalte (Level-Kurven
  bis 1000, Meilenstein-Belohnungen, Forschungs-Meisterschaftsstufen, Erfolgs-Stufen). Neue Gebäude/Pflanzen/Tiere/
  Rezepte/Kapitel = neue Datensätze. Eine Validierung prüft alle Querverweise (Test).
- **Speicherstand:** Version + Migrationen. Lokal (localStorage) immer; mit Konto zusätzlich Supabase-Tabelle `saves`
  (eine Zeile pro Nutzer, JSONB). Autosave alle 20 s nach Änderungen + beim Verlassen. Gast-Spielstand wird beim
  Registrieren übernommen; bei Konflikt (lokal vs. Cloud) fragt das Spiel, welcher Stand gilt.

## 7. Spielsysteme (Ausbaustufe 1)

### 7.1 Zeit, Jahreszeiten, Wetter
- 1 Echtminute = 1 Spielstunde (Tag = 24 min). Globale Uhr ab festem Startdatum → alle Spieler teilen Tageszeit,
  Jahreszeit und Wetter (wichtig für spätere Mehrspieler-Events).
- Jahreszeit wechselt alle 7 Spieltage (≈2,8 h): Frühling, Sommer, Herbst, Winter. Tageslänge variiert mit der Jahreszeit.
- Wetter pro Viertel-Tag aus Seed (Jahreszeit-abhängig): Sonne, Wolken, Regen, Nebel, Gewitterschauer (sanft), Schnee.
  Regen gießt Felder (+50 % Wachstum). Optional in den Einstellungen: Jahreszeit für die Optik festhalten.

### 7.2 Welt und Regionen
- Spielbares Tal: Raster 64×64 Kacheln (1 Kachel = 2 m) in einem Ring gigantischer Berge. Fluss vom Wasserfall im Norden
  zum Bergsee im Süden. Bäume und Felsen blockieren Bauplätze und können gefällt/abgebaut werden.
- Regionen werden nacheinander freigeschaltet (Nebel/Wolken liegen über gesperrten Gebieten): Talgrund (Start),
  Ostwiese (über die alte Brücke, Story), Nordwald, Seeufer, Bergfuß (Minen), Wasserfallhain (Schrein, Story),
  Passstraße (Händler, Story).

- **Welt-Umgebung (Nachtrag 17.12.2026, nach der Referenzskizze des Nutzers `docs/reference/weltkarte-referenz.jpg` –
  übernommen werden nur Grafik, Farben und Umgebung, nicht Wege, Zonen-Aufteilung oder Gebäude-Anordnung):** Das Tal liegt
  auf einem hohen Plateau. Im Süden endet es an einer Felskante; der Bergsee läuft dort als großer Wasserfall in ein
  Wolkenmeer, tief darunter glitzert das Meer. Im Norden gigantische Schneegipfel mit Wasserfällen, im Osten und Westen
  Hügel mit flachen Terrassen (dort erscheinen die Dörfer der Clan-Mitglieder, siehe 7.12). Farbwelt: sattes Grün,
  türkisblaues Wasser, Kirschblüten-Rosa, bunte Blumenwiesen, warmes goldenes Licht, weiße Wolkenbänke.
- **Schloss auf dem Berg (Nachtrag 17.12.2026, vom Nutzer gewünscht):** Auf einem Felsgipfel im Gebirgsring über dem Tal
  thront ein altes Schloss: helle Mauern, spitze Turmdächer, Wehrgang, Torhaus mit Treppe den Fels hinauf, wehende Banner;
  nachts leuchten die Fenster warm. Vom Dorf aus gut sichtbar, mit Luftperspektive (leichter Dunst), bei Sonnenuntergang
  im Gegenlicht. Vorerst reine Kulisse; später Story-Ort (Roadmap). → Ersetzt durch das gigantische Schloss im
  Weltzentrum (Abschnitt 15.6), das vom Dorf aus am Horizont zu sehen ist.

### 7.3 Gebäude und Upgrades
- ~25 Gebäudetypen + ~12 Dekorationen (siehe Datenbank): Dorfhalle, Wohnhaus, Holzfäller, Förster, Steinbruch, Feld,
  Brunnen, Lagerhaus, Windmühle, Bäckerei, Sägewerk, Hühnerstall, Kuhstall, Schafweide, Weberei, Dorfküche, Teehaus,
  Bergwerk, Ziegelei, Schmiede, Schreinerei, Marktplatz, Bibliothek, Fischerhütte, Imkerei; Wege, Blumenbeete, Laternen,
  Bänke, Zäune, Bäume, Kirschbäume, Brunnen, Statuen, Teiche …
- Jedes Gebäude ist bis Stufe 1000 ausbaubar. Kosten wachsen polynomiell-exponentiell (`base · L^1.8 · 1.004^L`),
  Geschwindigkeit `L^0.6`. Sichtbare Optik-Stufen bei 1/5/10/25/50/100/250/500/1000 (größer, Stein statt Holz,
  zweites Stockwerk, Blumenkästen, Laternen, Banner, goldene/leuchtende Akzente).
- Bauen und Aufwerten dauert kurze Echtzeit (Sekunden → Minuten, wächst moderat), mehrere Bauaufträge parallel nach Forschung.

- **Natürliches Dorfzentrum (Nachtrag 17.12.2026, vom Nutzer gewünscht):** Das Dorf wächst um einen Dorfplatz herum.
  Der Platz ist unregelmäßig mit Kopfstein gepflastert (organischer Rand, Gras in den Fugen), in der Mitte steht die alte
  Dorflinde mit Rundbank, daneben ein Brunnen. Dorfhalle und erste Häuser stehen am Platz und schauen mit der Tür zu ihm;
  geschwungene Trampelpfade führen von den Türen der Häuser und Werkstätten zum Platz. Der Dorfplatz ist ein eigenes,
  einzigartiges Gebäude (`plaza`): zu Spielbeginn gesetzt, versetzbar, nicht abreißbar, begehbar; er wächst mit seinen
  Stufen (mehr Pflaster, Blumen, Laternen, Wimpelketten, später Springbrunnen und Musikpavillon), erhöht die Schönheit in
  seiner Umgebung und ist abends der Lieblingstreffpunkt der Bewohner. Ältere Spielstände bekommen ihn per Migration vor
  der Dorfhalle.

### 7.4 Ressourcen und Produktionsketten
- ~35 Ressourcen in Stufen: Rohstoffe (Holz, Stein, Lehm, Erz, Feldfrüchte, Waldbeeren, Kräuter, Fisch, Eier, Milch,
  Wolle, Honig), Verarbeitet (Bretter, Ziegel, Mehl, Eisen, Stoff, Öl), Fertigwaren (Brot, Kuchen, Käse, Suppe, Saft, Tee,
  Werkzeug, Möbel, Laternen). Währungen: Taler, Wissen, Sternsplitter (selten, nicht kaufbar).
- Produktionsgebäude haben Rezepte (Eingaben → Ausgaben, Zeit) und Arbeitsplätze. Tempo = Gebäudestufe × Arbeiter
  (Laune, persönliche Stufe, Eigenschaften) × Skill-Bonus × Forschung × Jahreszeit × Harmonie. Volles Lager pausiert.
- Lager: Kapazität je Ressource (Dorfhalle + Lagerhäuser).

### 7.5 Landwirtschaft
- ~12 Pflanzen (Weizen, Karotte, Kartoffel, Erdbeere, Sonnenblume, Kürbis, Flachs, Tee, Grünkohl, Kräuter, später
  Mondblume …) mit Jahreszeiten, Wachstumszeit, Ertrag, 4 sichtbaren Wachstumsstufen. Außerhalb der Saison 25 % Tempo.
- Felder: manuell pflanzen/ernten (antippen) oder mit zugewiesenem Bauern automatisch. Brunnen in der Nähe +25 %, Regen +50 %.

### 7.6 Einwohner
- Start mit 3 Einwohnern; neue kommen, wenn Wohnraum frei ist und die Dorf-Anziehung reicht.
- Jeder hat Namen, Aussehen (Anime-Stil), 2 Eigenschaften (z. B. fleißig, verträumt, gesellig, Naturfreund, Feinschmecker),
  Bedürfnisse (Hunger, Energie, Freude, Gemeinschaft), Laune, Lieblingsessen, persönliche Berufsstufe (1–100) und
  Freundschaft zum Spieler.
- Sichtbarer Tagesablauf: morgens zur Arbeit, abends auf den Dorfplatz/ins Teehaus, nachts nach Hause (Fenster leuchten).
  Produktion läuft rund um die Uhr (vereinfacht für Offline-Fortschritt).
- **Wünsche:** Einwohner äußern Wünsche (ein bestimmtes Essen, eine Bank am See, eine Laterne vor dem Haus …). Erfüllen gibt
  Laune, Freundschaft und Belohnungen.
- Nahrung wird aus dem Lager verbraucht; Abwechslung erhöht die Laune. Laune beeinflusst das Arbeitstempo (0,6–1,4×).

### 7.7 Fortschritt (bis 1000)
- Dorflevel + 14 Fähigkeiten: Landwirtschaft, Holzfällerei, Bergbau, Handwerk, Handel, Forschung, Architektur, Tierzucht,
  Kochen, Naturforschung, Gemeinschaft, Transport, Dekoration, Abenteuer. Jede bis Level 1000.
- XP-Kurve `xpToNext(L) = 20 · L^1.55 · 1.0035^L`. Zielzeiten (mit Offline-Produktion): Lv 10 ≈ 1 h, Lv 25 ≈ 1 Tag,
  Lv 50 ≈ 1 Woche, Lv 100 ≈ 1–2 Monate, Lv 250 ≈ 6–9 Monate, Lv 500 ≈ 3–4 Jahre, Lv 1000 ≈ 20 Jahre. Ein Balance-Skript
  schätzt die Zeiten.
- Jedes Level: +1 % auf den Bereich. Meilensteine (5, 10, 15, 20, 25, 30, 40, 50, 75, 100, …, 1000): handgeschriebene
  Freischaltungen (Gebäude, Pflanzen, Rezepte, Deko, Titel) + generierte Belohnungen alle 5/10 Level.
- Dorflevel schaltet Gebäude, Regionen, Story-Kapitel frei.

### 7.8 Forschung
- Bibliothek erzeugt Wissen. Kernbaum (~40 handgeschriebene Knoten in 10 Kategorien: Landwirtschaft, Architektur,
  Handwerk, Tierzucht, Natur, Gemeinschaft, Transport, Handel, Mechanik, Kochkunst) + generierte Meisterschaftsstufen
  je Kategorie (1–100 → 1000 Knoten), Kosten steigend. Eine aktive Forschung (mehr Plätze per Forschung).

### 7.9 Aufträge und Ziele
- Auftragstafel (3–6 Aufträge, skaliert mit Dorflevel, erneuert sich), Tagesziele (3 pro Tag), Wochenziele (5),
  gestufte Erfolge (z. B. 10/100/1 000/10 000/… Weizen) und eine Dorfchronik mit historischen Meilensteinen.
- Tägliches kleines Geschenk ohne Strafe bei Pausen (keine Serien-Manipulation).

### 7.10 Markt
- Verkaufen mit dynamischen Preisen (Angebot senkt den Preis, erholt sich über Zeit), täglich „gesuchte“ Waren (+50 %),
  Kaufen von Grundrohstoffen mit Aufschlag. Handels-Skill verbessert Preise.

### 7.11 Eigene neue Systeme
- **Naturharmonie:** Balance zwischen Dorf und Natur (Bäume, Blumen, Teiche vs. Industrie, gefällte Bäume). Hohe Harmonie:
  mehr Wachstum, bessere Laune, seltene Tiere/Pflanzen, Glühwürmchen, magische Effekte, Story-Trigger.
- **Naturbuch:** Schmetterlinge, Vögel, Fische, Insekten, Wildtiere, Blumen und Talgeister erscheinen abhängig von
  Jahreszeit, Tageszeit, Wetter, Ort und Harmonie in der 3D-Welt. Antippen = beobachten → Eintrag, Forschungsstufe je Art
  (1–10), XP, seltene Funde geben Sternsplitter. Hunderte Arten über Daten erweiterbar.
- **Einwohner-Wünsche** (oben) und **Dorfchronik** (Erinnerungen an erste Ernte, erste Feste, neue Bewohner …).

### 7.12 Clans (Nachtrag 17.12.2026, vom Nutzer gewünscht)
- Wer ein Konto hat, kann einen Clan gründen (Name 3–24 Zeichen, eindeutig; Wappen aus Symbol + Farbe; kurze
  Beschreibung; offen oder nur per Einladungscode) oder einem beitreten (Liste/Suche offener Clans oder 6-stelliger Code).
  Ein Spieler ist in höchstens einem Clan; höchstens 30 Mitglieder. Gründen kostet nichts.
- Rollen: Anführer(in) und Mitglieder. Die Anführerin kann Mitglieder entfernen, Einstellungen ändern und die Führung
  übergeben. Verlässt sie den Clan, geht die Führung an das dienstälteste Mitglied; ein leerer Clan wird gelöscht.
- Mitgliederliste: Spielername, Dorfname, Dorflevel, Titel, zuletzt aktiv.
- **Dörfer besuchen:** Antippen eines Mitglieds lädt dessen Dorf (letzter gespeicherter Stand) in die 3D-Welt – echtes 3D,
  gleiche Grafik, globale Tageszeit/Jahreszeit/Wetter. Nur ansehen (keine Aktionen), Kamera frei; oben
  „Zu Besuch in {Dorf}“ und „Nach Hause“. Einmal pro Tag und Dorf kann man ein Herz dalassen; der Besitzer sieht die
  Herzen und bekommt einen Chronik-Eintrag.
- **Clan-Pinnwand:** kurze Nachrichten (max. 200 Zeichen), nur für Mitglieder sichtbar.
- **Dorf-Schnappschuss:** beim Cloud-Speichern wird zusätzlich ein Schnappschuss des Dorfes gespeichert (Spielstand ohne
  E-Mail o. ä.), den nur Mitglieder desselben Clans lesen dürfen (Row Level Security).
- **Clan-Nachbarn in deiner Welt** (Nachtrag 17.12.2026): Bis zu 8 Mitglieder erscheinen als Nachbardörfer auf den
  Terrassen rund um dein Tal – echtes 3D aus ihrem letzten Schnappschuss (Ausschnitt um ihre Dorfhalle, in der Ferne
  einfachere Detailstufe), jeweils mit schwebendem Namensschild „{Spieler} · {Dorf} · Lv {n}“. Antippen: Besuchen,
  Geschenk senden, Herz geben. → Ersetzt durch die gemeinsame Welt (15.8): Clan-Mitglieder wohnen auf benachbarten
  Grundstücken; Antippen eines Spielers oder seines Namensschilds bietet weiterhin Besuchen, Geschenk, Herz.
- **Geschenke:** Ressourcen (keine Sternsplitter) mit kurzer Nachricht an ein Clan-Mitglied schicken. Der Empfänger nimmt
  sie beim nächsten Öffnen an („Mira hat dir 20 Brot geschenkt“). Tagesgrenze pro Absender: höchstens 10 Geschenke und
  ein Gesamtwert von 50 × Dorflevel Talern, damit es freundlich bleibt.
- **Spenden-Anfragen:** Jedes Mitglied kann alle 8 Stunden eine Anfrage stellen (eine Ressource, Menge nach Dorflevel).
  Andere spenden Teilmengen; Spender bekommen Gemeinschafts-XP und Taler als Dankeschön; die Anfrage schließt, wenn sie
  erfüllt ist oder nach 24 Stunden. Der Anfragende nimmt die Spenden an wie Geschenke.
- Fairness: Es gibt kein PvP und keine Ranglisten mit Echtgeld; der Server begrenzt Mengen je Tag und verhindert doppeltes
  Annehmen (Annahme per RPC mit Zeilensperre).
- Gastmodus/ohne Supabase: der Clan-Bereich erklärt, dass man dafür ein Konto braucht.
- Später (Roadmap): Clan-Aufträge, Handel und Geschenke zwischen Mitgliedern, Clan-Feste.

## 8. Story (Akt I)

Ruhig, warmherzig, keine Kämpfe. Dialoge im Visual-Novel-Stil (Porträts = gerenderte 3D-Köpfe der Figuren).

- **Prolog „Der Brief“** (Intro beim ersten Start): Kamerafahrt über wolkenumhüllte Berge bei Sonnenaufgang, Erzähltext:
  Die Großmutter hinterlässt einen Brief und einen alten Schlüssel. Sie wuchs im Wolkental auf, einem Dorf zwischen den
  Gipfeln, das nach einem harten Winter und dem verschütteten Pass fast verlassen wurde. Sie bittet dich, dem Tal wieder
  Leben zu schenken. Du kommst mit dem Karren über den Pass. Spieler wählt seinen Namen und den Dorfnamen.
- **K1 Ankunft im Wolkental:** Opa Tomas (letzter Bauer) und Enkelin Mira begrüßen dich. Tutorial: Bäume fällen, Feld,
  Weizen pflanzen/ernten, Wohnhaus.
- **K2 Das erste Brot:** Windmühle + Bäckerei, 5 Brote backen, kleines Abendessen auf dem Platz.
- **K3 Neue Nachbarn:** 5 Einwohner, 3 Wohnhäuser.
- **K4 Die alte Brücke:** Bretter + Stein sammeln, Brücke reparieren → Ostwiese.
- **K5 Das Erntefest:** im Herbst Kürbisse und Kuchen liefern, Laternenfest.
- **K6 Das Lied des Wasserfalls:** Harmonie 60, Schrein hinter dem Wasserfall, der kleine Moosgeist.
- **K7 Der erste Schnee:** Winter, Teehaus, Lichterfest.
- **K8 Der Händler vom Pass:** Passstraße freiräumen → Händler Lio, Markt-Erweiterung.
- **K9 Der Wolkenkoi:** Harmonie 90: der riesige Wolkenkoi zieht um die Gipfel; Großmutters Geheimnis. Ausblick auf Akt II.

Kapitel sind Daten (Auslöser, Dialoge, Ziele, Belohnungen, Weltveränderungen); neue Akte = neue Daten.

## 9. Grafik-Umsetzung der Art Direction

- **Licht/Shader:** eigenes Toon-Material (weiche 3–4-stufige Schattierung, farbige blau-violette Schatten, warmes Licht,
  Randlicht/Gegenlicht), Schatten, Bloom, Anime-Farbgrading (Sättigung, Split-Toning, Vignette), Lichtstrahlen und
  atmosphärische Perspektive (Berge werden mit Distanz blauer/heller), Nebel in Tälern.
- **Himmel:** Verlauf nach Tageszeit (Shinkai-artige Sonnenauf-/-untergänge), große prozedurale Kumuluswolken,
  Wolken um Gipfel, Sonne, Mond, Sterne, Milchstraße.
- **Berge:** mehrere riesige Gebirgsringe mit unregelmäßigen Silhouetten, Schneegipfeln (Schneegrenze je Jahreszeit),
  Felsbändern, bewaldeten Hängen, Wasserfällen, Dunst-Schichten.
- **Gelände:** prozedurale Texturierung ohne sichtbare Kacheln (Gras-/Erd-/Fels-/Schneeübergänge, Wolkenschatten),
  Wege mit einzelnen Steinen, Kieselsteine, Pfützen nach Regen.
- **Vegetation:** Bäume prozedural (Eiche, Fichte, Birke, Kirsche, Ahorn, Weide) in vielen Varianten, Blattbüschel,
  Wurzeln, Moos, Pilze; tausende Grashalme mit Wind; Blumen in Dutzenden Farben, Farne, Klee, Büsche; Jahreszeitenfarben,
  Schnee, fallende Blätter/Blüten.
- **Wasser:** stilisiertes Wasser mit Tiefenfarbe, Schaumlinien am Ufer, Funkeln, Fließrichtung, Steine im Flussbett,
  Seerosen, Schilf, Wasserfall mit Gischt.
- **Gebäude:** modularer Baukasten: Steinfundament aus Einzelsteinen, Fachwerk-Balken, einzelne Dachschindeln, Moos,
  Fenster (nachts warm leuchtend), Fensterläden, Blumenkästen, Schornstein mit Rauch, Laternen, Zäune.
- **Figuren:** Anime-Proportionen, große ausdrucksstarke Augen, mehrschichtige Frisuren aus Strähnen, Kleidung mit
  Schichten/Accessoires, Lauf- und Arbeitsanimation; eine Zeichnung pro Figur (Performance).
- **Mikrodetails:** Schmetterlinge, Vögel auf Dächern, Libellen, Glühwürmchen, Rauch, Blätter im Fluss, Schilder.
- **Kamera:** Third-Person hinter der eigenen Figur, Bau-Modus mit erhöhter Übersicht (Abschnitt 15.3/15.4).
- **Referenz-Look (Nachtrag):** Farben und Detaildichte wie in der Referenzskizze: Wasserfälle über moosige Felskanten mit
  Gischt und Wolkenbänken, Kirschbäume im Vordergrund, Blumenteppiche, leuchtende Dachfarben (rot, blau, orange). Die
  Dorfhalle wächst über die Optik-Stufen zu einer kleinen Burg mit blauen Turmdächern; der Marktplatz bekommt bunte
  Marktstände.
- **Farbtiefe (Nachtrag 17.12.2026, vom Nutzer betont):** Farben und besonders die Sonnenuntergänge sollen schöne, tiefe,
  satte Farben haben: glühendes Orange und Rot am Horizont, Magenta und Rosa darüber, tiefes Violett und Blau zum Zenit;
  Wolken leuchten abends orange-rosa mit violetten Schattenseiten; die blaue Stunde ist tief indigo. Tagsüber kräftiges
  Himmelsblau und sattes Grün. Tonemapping und Grading dürfen die Farben nicht auswaschen (Sättigung bleibt erhalten).
- **Clan-Nachbarn:** Nachbardörfer auf den Terrassen mit Namensschildern (immer lesbar, mit Abstand kleiner werdend).

- Grenze: prozedural statt handgemalt; Qualitätsstufen regeln Dichte, Schatten, Nachbearbeitung.

## 10. Konto, Speichern, Deployment

- Login-Bildschirm über der 3D-Szene: Anmelden, Registrieren, Passwort vergessen/neu setzen, „Als Gast spielen“.
- Supabase: Tabellen `profiles` und `saves` mit RLS (nur eigene Zeile). Umgebungsvariablen `VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY` (auch Namen der Vercel-Supabase-Integration werden erkannt).
- Vercel: Vite-Preset, `vercel.json` (SPA-Rewrite außer `/api`, Caching), Funktionen unter `api/`. Anleitung `docs/SETUP.md` (Deutsch).
- **Mit Claude anmelden** (Nachtrag 17.12.2026, vom Nutzer gewünscht): zusätzlich zu E-Mail + Passwort und Gastmodus.
  Grundlage ist „Sign in with Claude“ (OpenID Connect, Beta von Anthropic seit 16.12.2026). Der Token-Endpunkt erlaubt kein
  CORS, daher läuft der Austausch in Vercel-Funktionen: `/api/auth/claude/start` erzeugt state, nonce und PKCE (S256),
  merkt sie in einem signierten HttpOnly-Cookie und leitet zu `https://auth.claude.com/oauth/authorize`
  (scope `openid email profile`). `/api/auth/claude/callback` prüft state und iss, tauscht den Code mit Client-Secret
  (`client_secret_post`) bei `https://auth.claude.com/v1/oauth/token` und prüft das ID-Token (Schlüssel von
  `https://identity.anthropic.com/users/jwks.json`, ES256, iss `https://identity.anthropic.com/users`, aud = Client-ID,
  exp, nonce).
- Brücke zu Supabase: Tabelle `claude_identities (sub → user_id)` (sub ist pro App stabil). Neue Claude-Nutzer werden über
  die Admin-API angelegt (E-Mail aus dem Token); ein bestehendes E-Mail-Konto wird nur verknüpft, wenn das Token
  `email_verified = true` enthält, sonst Hinweis „Bitte mit E-Mail und Passwort anmelden“. Danach erzeugt der Server per
  `generateLink(magiclink)` ein Einmal-Token, das die Seite mit `verifyOtp` in eine normale Supabase-Sitzung tauscht.
  So gelten Speicherstand, Clans und RLS für beide Anmeldearten gleich.
- Server-Variablen (nur Vercel, nie im Browser): `CLAUDE_CLIENT_ID`, `CLAUDE_CLIENT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`,
  `AUTH_COOKIE_SECRET`. Fehlen sie, ist der Claude-Knopf ausgeblendet (beim Build wird nur ein Ja/Nein eingebettet).
- Betreiber-Hinweise (SETUP.md): App in der Claude Console anlegen (Admin-Rolle, Organisation direkt auf der Claude-API),
  Redirect-URI `https://<domain>/api/auth/claude/callback`; im Testmodus können sich nur bis zu 10 eingetragene
  Test-Nutzer anmelden; für alle Claude-Nutzer ist eine Prüfung durch Anthropic nötig (eigene Domain,
  Datenschutzerklärung); Beta-Dienst.


## 11. Qualität und Tests

- Vitest für die Spiel-Logik: Level-Kurven, Produktion, Lager, Felder/Jahreszeiten, Markt, Forschung, Aufträge, Story-Ziele,
  Speichern/Laden/Migration, Offline-Fortschritt, Daten-Validierung.
- Playwright-Rauchtest: Start im Gastmodus, 3D-Szene rendert, Gebäude bauen, Screenshots Handy + Desktop.
- Leistungsbudget über `renderer.info` (Draw Calls/Dreiecke je Qualitätsstufe).

## 12. Getroffene Entscheidungen (meine, korrigierbar)

- Name „Wolkental“; Spieler ist Dorfvorsteher(in) mit eigener Spielfigur (Abschnitt 15, ersetzt „ohne Spielfigur“).
- Zeitmodell 1 min = 1 Spielstunde, Jahreszeit = 7 Spieltage, globale Uhr; Produktion 24/7.
- Gastmodus erlaubt; kein Echtgeld-Shop.
- React für Menüs (Overlay über dem 3D-Canvas), Supabase für Konto/Speicher.

## 13. Dem Umsetzer überlassen

Exakte Zahlenwerte der Inhalte (Preise, Zeiten, Kosten) innerhalb der Kurven; Shader-Details; Modell-Details; UI-Layout im
Rahmen „Handy zuerst“; Dateistruktur im Rahmen von Abschnitt 6.

## 14. Spätere Ausbaustufen (Roadmap)

2. Mehrspieler: Freunde, Dörfer besuchen, Handelsposten zwischen Spielern, Gemeinschaftsprojekte, globale Feste.
3. Expeditionen & Biome: tropische Inseln, Schneehochland, Dschungel, Höhlen, Urwald, Ruinen, Schatzsuchen.
4. Gesellschaft: Familien, Beziehungen, Feste-Kalender, Kultur.
5. Endgame: Meisterschaftsränge nach Level 1000 (unendlich, ohne Reset), legendäre Gebäude, Sammlungen.
6. Inhalte massiv ausbauen (hunderte Pflanzen/Tiere/Rezepte/Deko) – über Daten.

## 15. Nachtrag 17.12.2026: Third-Person, Detailgrad, gemeinsame Welt mit Schlossstadt

Diese Abschnitte ersetzen, wo sie widersprechen, die Abschnitte 2 (Kamera), 7.2 (Schloss auf dem Berg, Nachbar-Terrassen),
7.12 (Nachbardörfer auf Terrassen), 9 (Kamera) und 12 (Spieler ohne Spielfigur).

### 15.1 Vom Nutzer festgelegt
- „3D mit Herumlaufen, nicht von oben“: eine eigene Spielfigur in Third-Person-Sicht.
- „Der Charakter soll kleiner sein als die Häuser“, „hereingehen können in alle Häuser“.
- „Alles hochdetailliert … nicht einfach ein einfarbiges Haus mit einem Dach, sondern hochdetailliert wie bei GTA 6, aber
  nur die Details, der Anime-Stil soll beibehalten bleiben.“ „Wichtig ist die Grafik: alles mit Farben und nur PERFEKTEN
  Modellen, nicht halbfertigen.“
- „So viele Mechaniken wie nur möglich, nimm Ideen von anderen Spielen.“
- „Die Welt so groß, dass es mindestens 2,5 Jahre dauert, sie zu erkunden.“
- „Das eigene Dorf aufbaubar, mit anderen Spielern auf der gleichen Welt im gleichen Server, NPCs und alles.“
- „Es soll ein Zentrum haben mit einem gigantischen Schloss.“

### 15.2 Detailgrad und Modell-Qualität (Qualitätsregel)
- Ziel: Detaildichte eines modernen Open-World-Spiels in Anime-Stil. Keine Fläche ohne Gestaltung: Mauern aus einzelnen
  Steinen mit Farbvarianz und Fugen, Putz mit Flecken und abgeplatzten Stellen, Holz mit Maserung, Astlöchern und Nägeln,
  Dächer aus Einzelschindeln mit First, Ortgang, Moos und Regenrinne mit Fallrohr, Fenster mit Rahmen, Sprossen, Fensterbank,
  Vorhängen und Licht dahinter, Türen mit Beschlägen, Klinke, Schwelle und Fußmatte, Schilder mit Symbolen, Kletterpflanzen,
  Töpfe, Werkzeuge, Fässer, Kisten, Wäscheleinen, Brennholz, Laternen.
- Oberflächen-Details zusätzlich im Shader (prozedurale Muster je Material: Holzmaserung, Mauerwerk, Putz, Schindeln,
  Erde, Stoff) – dreidimensional projiziert, damit es keine Textur-Kacheln und keine großen Downloads braucht.
- Detailstufen nach Entfernung (LOD 0–2 + Fern-Impostor), damit es auf dem Handy flüssig bleibt; Qualitätsstufen regeln
  die Nah-Details.
- **Qualitätsregel:** Ein Modell gilt erst als fertig, wenn es aus Figurenhöhe (Augenhöhe ≈ 1 u, Abstand 2–6 u) und aus
  der Übersicht per Screenshot geprüft wurde: keine schwebenden oder durchdringenden Teile, keine Lücken, kein
  Z-Fighting, keine leeren einfarbigen Flächen über 1 m², stimmige Farben nach Abschnitt 9, saubere Silhouette.
  Automatisch prüfbar: Bodenkontakt (Unterkante ≈ 0), Mindestzahl an Detail-Elementen je Modell, Dreiecks-Budget je LOD.
- Ehrliche Grenze: AAA-Niveau mit handgemachten Assets ist im Browser auf dem Handy nicht erreichbar; Maßstab ist die
  höchste Detaildichte, die bei 60 fps (Desktop) bzw. 30 fps (Mittelklasse-Handy) läuft.

### 15.3 Spielfigur, Maßstab, Kamera, Steuerung
- Eigene Anime-Figur (gleiche Technik wie die Bewohner), Name = Spielername, Aussehen bei neuer Partie wählbar und später im
  Kleiderschrank änderbar.
- Maßstab: Figuren ≈ 1,1 u hoch (1 u ≈ 1,5 m); Türen 1,3–1,75 u; Wohnhaus-Traufe ≥ 2,3 u; Dorfhalle und Schloss
  deutlich größer. Bewohner werden auf denselben Maßstab gebracht.
- Bewegung: Gehen 2,4 u/s, Rennen 4,6 u/s, auf Wegen/Pflaster +15 %, Springen (kleine Kanten, Zäune nicht). Folgt dem
  Gelände; nicht begehbar: tiefes Wasser (später Schwimmen), Klippen, Gebäudekörper, Felsen, Baumstämme. Die alte Brücke
  erst nach der Reparatur. Bewohner weichen aus, blockieren aber nicht.
- Kamera: Verfolgerkamera hinter der Figur, Blick auf Schulterhöhe; Abstand 2,5–18 u, Neigung −5°…70°, freies Drehen;
  dreht sich beim Laufen sanft hinter die Figur, wenn 2 s nicht gedreht wurde; rückt näher, statt in Gelände oder Wände
  einzudringen; Nahebene 0,1. Ganz herausgezoomt sieht man das Dorf mit dem Bergpanorama.
- Desktop: WASD/Pfeile (relativ zur Kamera), Umschalt = rennen, Leertaste = springen, Maus ziehen = drehen, Rad = Zoom,
  E = Aktion, Klick auf Objekt in Reichweite = Aktion, Klick auf Boden = dorthin laufen, B = Bau-Modus, M = Karte,
  P = Fotomodus, Esc = zurück/Menü.
- Handy: virtueller Joystick unter dem Daumen in der linken Bildschirmhälfte (weit ausgelenkt = rennen), Ziehen rechts =
  drehen, Pinch = Zoom, runde Aktionstaste rechts unten mit Symbol und Text, Sprungtaste, Antippen wie Klick; Trefferflächen
  ≥ 48 px, Safe-Area beachten.
- Kontextaktion: Das nächstgelegene interaktive Ziel vor der Figur (Reichweite 1,6–2,4 u je Art) wird hervorgehoben und
  beschriftet („Eintreten · Wohnhaus“, „Sprechen · Mira“, „Fällen“, „Abbauen“, „Ernten“, „Sammeln · Beeren“, „Angeln“ …).
- Gespeichert werden Position, Blickrichtung, Ort (draußen oder Innenraum) und Aussehen; alte Spielstände starten auf dem
  Dorfplatz.

### 15.4 Bau-Modus
Bauen bleibt ein Werkzeug: Bau-Modus öffnen → Kamera fährt in eine erhöhte Übersicht über dem eigenen Tal (Drehen/Zoomen
wie bisher); Platzieren, Verschieben, Abreißen auf dem Raster wie bisher; Gebäude antippen = Gebäudekarte. Verlassen →
Kamera fährt zurück hinter die Figur. Steht die Figur dort, wo gebaut wird, wird sie an den nächsten freien Platz
geschoben. Gebaut wird nur im eigenen Dorftal.

### 15.5 Innenräume
- Betretbar ist jedes Gebäude mit Tür: Dorfhalle, Wohnhäuser, alle Betriebe (Holzfäller, Steinbruch-Hütte, Lager,
  Windmühle, Bäckerei, Sägewerk, Hühnerstall, Förster, Küche, Markthalle, Kuhstall, Fischerhütte, Bibliothek, Schafstall,
  Weberei, Teehaus, Ziegelei, Bergwerk-Stollen, Schmiede, Schreinerei) und in der Schlossstadt Schloss, Museum, Läden,
  Gasthaus. Nicht betretbar: Felder, Wege, Zäune, Beete, Deko, Brunnen, Bienenstöcke, Dorfplatz.
- Tür → Aktion „Eintreten“ → kurze warme Überblendung → Innenraum; Tür innen → draußen vor der Tür. Die Welt läuft weiter.
- Innenräume entstehen prozedural und deterministisch aus Typ, Optik-Stufe und Gebäude-Id; Größe und Ausstattung wachsen mit
  der Stufe (Holz → Stein → reich verziert), Stil passend zum Außenmodell, mindestens 25 Möbel und Details je Raum, gleiche
  Qualitätsregel wie außen.
- Licht innen: warmes Kamin- und Lampenlicht, durch die Fenster fällt das Tageslicht der aktuellen Uhrzeit.
- Bewohner sind auch drinnen zu sehen (wer dort arbeitet, wohnt oder zu Besuch ist) und stehen, sitzen oder schlafen an
  passenden Möbeln.
- Interaktive Möbel: Bett (eigenes Haus) „Schlafen“, Truhe/Regal (Lager) „Lager“, Schwarzes Brett „Aufträge“,
  Werkbank/Herd/Ofen „Herstellen“, Lesepult „Forschen“, Theke „Handeln“, Kleiderschrank „Umziehen“, Bewohner „Sprechen“.
- Kamera innen: gleiche Steuerung, Abstand auf den Raum begrenzt; Wände zwischen Kamera und Figur werden ausgeblendet.
- Das eigene Haus kann eingerichtet werden (Möbel stellen, drehen, einlagern).

### 15.6 Gemeinsame Welt
- Eine Welt für alle Spieler, aus einem festen Welt-Seed erzeugt: 8192 × 8192 u (≈ 12 × 12 km). Rennen von Rand zu Rand
  dauert ≈ 30 Minuten.
- **Zentrum: die Schlossstadt.** Auf einem gewaltigen Felsplateau in der Weltmitte steht ein gigantisches Schloss (Haupt-
  turm ≈ 150 u hoch, Mauerringe, Türme mit blauen Spitzdächern, Brücken, Wasserfälle aus dem Fels, Gärten). Darunter eine
  Stadt mit Gassen, Treppen, Plätzen, Markt, Museum, Gasthaus, Läden, Gilden-/Clanhalle, Hafen am See. Bewohnt von
  NPCs mit Tagesablauf; Ort für Feste, Aufträge, Handel und Treffen. Von überall in der Welt am Horizont zu sehen.
- **Siedlungsringe:** Um die Stadt liegen Grundstücke in Ringen. Jeder Spieler bekommt ein eigenes Dorftal (das bisherige
  64×64-Raster), das er ausbaut. Clan-Mitglieder bekommen nach Möglichkeit benachbarte Grundstücke.
- **Regionen:** Dahinter 144 Regionen in 12 Landschaften (Blumenwiesen, Mischwald, Seenplatte, Flusstäler, Küste und
  Strände, Kirschblütenhügel, Hochmoor, Schneegebirge, Gletscher, Wolkeninseln, Höhlenwelt, alte Ruinen), jede mit
  Wegschrein, Aussichtspunkt, Wahrzeichen, Sternsplittern, Schatztruhen, Rätsel-Ruine oder Höhle, eigenen Arten und
  Wanderer-NPCs. Inhalte werden aus Vorlagen und dem Seed erzeugt (Namen, Orte), damit hunderte Regionen ohne Handarbeit
  entstehen; Schlossstadt und erster Ring sind von Hand gestaltet.
- Technik: Gelände, Wasser, Vegetation und Gebäude werden in Blöcken (256 u) gestreamt, mit Detailstufen nach Entfernung;
  ferne Berge und das Schloss als vereinfachte Silhouetten. Alles Weltgeschehen (NPC-Tagesablauf, Wetter, Arten) folgt der
  globalen Uhr und dem Seed und ist damit auf allen Geräten gleich, ohne Server-Simulation.

### 15.7 Erkundung und Tempo (≥ 2,5 Jahre)
- Regionen öffnen sich nacheinander durch Fortschritt: Dorf-Level, Story-Kapitel, Erkundungsrang und Werkzeuge
  (Brücken reparieren, Pässe räumen, Fährmann, Gleitsegel, Kletterhaken, Laterne für Höhlen). Ziel-Tempo für aktive
  Spieler (≈ 1 Stunde/Tag): im Schnitt eine neue Region pro Woche → 144 Regionen ≈ 2,8 Jahre; dazu Inhalte, die nur in
  bestimmten Jahreszeiten, bei Nacht oder Wetter erscheinen.
- Werkzeuge: Karte mit Nebel (entdeckte Gebiete), Wegschreine als Schnellreise, Aussichtspunkte decken die Karte auf,
  Erkundungs-Fortschritt je Region (Prozent), Sammelbuch.
- Kein Frust: gesperrte Gebiete sind sichtbar und zeigen, was zum Öffnen fehlt; nichts geht verloren.

### 15.8 Mehrspieler auf derselben Welt
- Mit Konto spielt man in der gemeinsamen Welt: andere Spieler sieht man live herumlaufen (Position, Laufrichtung,
  Animation, Namensschild „{Spieler} · Lv {n}“), ihre Dörfer stehen auf ihren Grundstücken (letzter gespeicherter Stand).
- Technik ohne eigenen Spielserver: Supabase Realtime (Presence + Broadcast) in Kanälen je Weltgebiet (1024 u); man
  abonniert nur das eigene und die angrenzenden Gebiete; Position wird nur beim Bewegen gesendet (≈ 4 pro Sekunde) und
  weich interpoliert. Grundstücke, Dorf-Schnappschüsse und Handel liegen in Postgres mit RLS.
- NPCs, Tiere und Weltereignisse sind deterministisch (Seed + globale Uhr) und daher für alle gleich. Sammelstellen sind pro
  Spieler (jeder hat seine eigenen), damit niemand anderen etwas wegnimmt.
- Kommunikation: Emotes und vorgegebene Schnellsätze für alle (sicher für Fremde); freier Text nur im Clan.
- Sichtbarkeit: Der Welt-Schnappschuss eines Dorfes (nur Sichtbares: Gebäude, Stufen, Bäume, Aussehen der Figuren,
  Spieler- und Dorfname, Level) ist für alle angemeldeten Spieler lesbar; der vollständige Spielstand bleibt privat,
  Pinnwand und freier Text bleiben Clan-intern. Keine E-Mail-Adressen in irgendeinem geteilten Datensatz.
- Ohne Konto (Gast) oder offline: dieselbe Welt ohne andere Spieler, das Dorf auf einem lokalen Grundstück.
- Ehrliche Grenze: Die Echtzeit-Kontingente von Supabase sind begrenzt; vor dem Live-Gang wird die erwartete Last mit dem
  Nutzer besprochen (Kosten).

### 15.9 Mechaniken (Ideen aus Stardew Valley, Animal Crossing, Zelda, Palia, Genshin, Dreamlight Valley)
- **A – Figur und Dorf:** Laufen, Rennen, Springen; Kontextaktionen; Eintreten; Gespräche mit Porträt (Zeilen nach
  Eigenschaften, Laune, Tageszeit, Wetter, Wunsch); Freundschaft 0–10 Herzen mit Herz-Belohnungen und Herz-Ereignissen;
  Geschenke (Lieblingsdinge zählen dreifach, 1×/Tag je Bewohner); Wünsche im Gespräch abgeben; Bäume fällen, Felsen
  abbauen, Felder pflanzen/gießen/ernten von Hand; Sammelstellen (Beeren, Kräuter, Pilze, Blumen, Muscheln, Kiesel)
  wachsen täglich nach; Hinsetzen; Schlafen (Bonus „Ausgeruht“, die Uhr läuft weiter); Winken und Emotes; Fotomodus.
- **B – Handwerk und Leben:** Angeln mit Zug-Minispiel (Fische nach Ort, Jahreszeit, Tageszeit, Wetter); Insektennetz;
  Graben nach Schätzen und Fossilien; Bäume schütteln; Tierpflege (streicheln, füttern, Eier/Milch/Wolle); Haustier, das
  folgt; Kochen mit Boni; Werkzeug-Stufen (Axt, Spitzhacke, Angel, Netz, Gießkanne, Schaufel); Haus einrichten;
  Kleiderschrank und Kleidung; Instrument spielen.
- **C – Welt und Erkundung:** Wegschreine und Schnellreise, Karte mit Nebel, Aussichtspunkte, Schatztruhen, Rätsel-Ruinen,
  Höhlen mit Ebenen, Schwimmen, Gleitsegel, Reittier, Boote und Fähren, Museum in der Schlossstadt (Fische, Insekten,
  Fossilien, Fundstücke spenden), Feste in der Stadt nach Jahreszeit, Aufträge von Stadt-NPCs, Bücher mit Geschichten.
- **D – Miteinander:** Live-Anwesenheit, Emotes, Schnellsätze, Dörfer besuchen, Koop-Bonus beim gemeinsamen Sammeln,
  Handel zwischen Spielern, Marktstände in der Stadt, Clan-Projekte (gemeinsames Bauwerk), gemeinsame Feste.
- Alle Mechaniken sind datengetrieben erweiterbar und folgen den Grundsätzen aus Abschnitt 3: kein Pay-to-Win, keine
  Strafen, kein Verlust.
