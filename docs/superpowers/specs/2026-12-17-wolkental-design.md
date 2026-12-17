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
  Jahreszeiten, Licht, Mikrodetails, leicht erhöhte isometrisch anmutende Kamera mit Zoom).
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
  im Gegenlicht. Vorerst reine Kulisse; später Story-Ort (Roadmap).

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
  Geschenk senden, Herz geben.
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
- **Kamera:** erhöhte Perspektive, Drehen/Zoomen (Pinch), Zoom von Nahansicht bis Bergpanorama.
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

- Name „Wolkental“; Spieler ist Dorfvorsteher(in) ohne eigene Spielfigur.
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
