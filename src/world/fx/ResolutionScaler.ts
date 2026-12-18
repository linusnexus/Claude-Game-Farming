// Dynamische Auflösung: rendert so fein wie das Gerät es flüssig schafft. Fällt die Bildrate über ein Messfenster
// deutlich unter das Ziel, sinkt das Pixelverhältnis um einen Schritt; nach einer Ruhezeit mit viel Luft steigt es
// wieder. Einzelne Ruckler und lange Pausen (Tab im Hintergrund) zählen nicht.

export interface ScalerOptions {
  /** höchstes Pixelverhältnis (Gerät und Qualitätsstufe) */
  max: number;
  /** niedrigstes Pixelverhältnis */
  min: number;
  /** Ziel-Bildrate */
  target: number;
  /** Schrittweite */
  step?: number;
}

/** Länge eines Messfensters (s) */
const WINDOW = 1.5;
/** so lange nach einem Absenken wird nicht wieder angehoben (s) */
const RAISE_COOLDOWN = 8;
/** so viele Fenster hintereinander mit viel Luft, bevor angehoben wird */
const RAISE_WINDOWS = 3;

export class ResolutionScaler {
  ratio: number;
  private readonly o: Required<ScalerOptions>;
  private time = 0;
  private frames = 0;
  private sinceDrop = Infinity;
  private goodWindows = 0;

  constructor(o: ScalerOptions) {
    this.o = { step: 0.25, ...o };
    this.o.min = Math.min(this.o.min, this.o.max);
    this.ratio = this.o.max;
  }

  /** ein Bild mit Dauer dt (s) melden; true, wenn sich das Pixelverhältnis geändert hat */
  sample(dt: number): boolean {
    if (!(dt > 0) || dt > 0.5) return false;
    this.time += dt;
    this.frames++;
    this.sinceDrop += dt;
    if (this.time < WINDOW) return false;
    const fps = this.frames / this.time;
    this.time = 0;
    this.frames = 0;
    const { min, max, target, step } = this.o;
    if (fps < target * 0.85) {
      this.goodWindows = 0;
      if (this.ratio <= min) return false;
      this.ratio = Math.max(min, round(this.ratio - step));
      this.sinceDrop = 0;
      return true;
    }
    if (fps > target * 1.2 && this.ratio < max) {
      this.goodWindows++;
      if (this.goodWindows >= RAISE_WINDOWS && this.sinceDrop >= RAISE_COOLDOWN) {
        this.goodWindows = 0;
        this.ratio = Math.min(max, round(this.ratio + step));
        return true;
      }
    } else this.goodWindows = 0;
    return false;
  }
}

const round = (v: number) => Math.round(v * 100) / 100;
