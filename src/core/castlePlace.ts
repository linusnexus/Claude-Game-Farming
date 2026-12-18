// Maße des Schlosses und seiner Burgwiese. Das Schloss steht auf dem Felsplateau in der Weltmitte; das Plateau formt
// der Weltgenerator (core/worldmap/WorldGen), den Ort in Dorfkoordinaten liefert worldgen.castlePlace.

/** Höhe des Schlosses vom Hof bis zur Spitze der Wetterfahne (die Modellmaße in world/scenery/Castle.ts; ein Test hält beide gleich) */
export const CASTLE_HEIGHT = 159.9;
/** größte waagrechte Ausdehnung des Schlossmodells um seinen Mittelpunkt */
export const CASTLE_RADIUS = 80;
/** Radius der Grundplatte */
export const CASTLE_PLINTH = 70;
/** Bis hierhin ist der Berg flach: die Burgwiese rund um die Grundplatte */
export const CASTLE_FLAT = 86;
/** Die Burgwiese liegt so weit unter dem Hof */
export const MEADOW_DROP = 0.5;

export interface CastlePlace {
  x: number;
  /** Hofhöhe */
  y: number;
  z: number;
  /** Drehung um y: das Tor (+z) zeigt zum Tal */
  rot: number;
}
