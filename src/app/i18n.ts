// Alle Oberflächen-Texte an einer Stelle (Deutsch).
export const T = {
  appName: 'Wolkental',
  booting: 'Das Tal erwacht …',
  noWebGL: 'Dein Browser kann die 3D-Welt leider nicht anzeigen (WebGL 2 fehlt). Bitte versuche einen aktuellen Browser.',
  startFailed: 'Die Welt konnte nicht geladen werden.',
  reload: 'Neu laden',
  defaultPlayer: 'Gast',
  defaultVillage: 'Wolkental',
  /** Verben der Aktionstaste („Eintreten · Wohnhaus“) */
  interact: {
    door: 'Eintreten',
    villager: 'Reden',
    tree: 'Fällen',
    rock: 'Abbauen',
    field: 'Ernten',
    water: 'Angeln',
    species: 'Beobachten',
    seat: 'Hinsetzen',
    bed: 'Schlafen',
    object: 'Ansehen',
  },
  rockName: 'Felsbrocken',
  /** Steuerung */
  controls: {
    joystick: 'Laufen',
    jump: 'Springen',
    action: 'Handeln',
    build: 'Bauen',
    buildDone: 'Fertig',
    run: 'Rennen',
    hintDesktop: 'WASD laufen · Maus ziehen: umsehen · Leertaste springen · E handeln · B bauen',
  },
} as const;
