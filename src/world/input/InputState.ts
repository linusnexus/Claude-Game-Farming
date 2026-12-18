/**
 * Eingabe der Spielfigur aus Tastatur, Maus und Touch, einmal je Bild abgefragt. Bewegung und Rennen sind Zustände,
 * Springen, Handeln und Bau-Modus zählen nur im Bild des Drückens, Blick und Zoom sammeln sich bis zur Abfrage.
 */
export interface InputState {
  /** −1…1; y = vorwärts, x = rechts (relativ zur Kamera) */
  move: { x: number; y: number };
  run: boolean;
  jump: boolean;
  /** Blick-Eingabe seit dem letzten Bild (Pixel) */
  look: { x: number; y: number };
  /** Zoom seit dem letzten Bild (+ = weiter weg) */
  zoom: number;
  /** Karten-Ziehen seit dem letzten Bild (Pixel; nur im Karten-Modus) */
  pan: { x: number; y: number };
  action: boolean;
  build: boolean;
}

const FORWARD = ['KeyW', 'ArrowUp'];
const BACK = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const RUN = ['ShiftLeft', 'ShiftRight'];
/** ab diesem Stick-Ausschlag rennt die Figur */
const STICK_RUN = 0.9;

export function emptyInput(): InputState {
  return { move: { x: 0, y: 0 }, run: false, jump: false, look: { x: 0, y: 0 }, zoom: 0, pan: { x: 0, y: 0 }, action: false, build: false };
}

export class InputSource {
  private readonly keys = new Set<string>();
  private stick = { x: 0, y: 0 };
  private look = { x: 0, y: 0 };
  private pan = { x: 0, y: 0 };
  private zoom = 0;
  /** Karten-Modus (Bauen): Ziehen verschiebt die Ansicht, Ziehen mit der zweiten Taste dreht sie */
  panMode = false;
  private jump = false;
  private action = false;
  private build = false;
  private detachFns: (() => void)[] = [];

  keyDown(code: string): void {
    if (this.keys.has(code)) return;
    this.keys.add(code);
    if (code === 'Space') this.jump = true;
    else if (code === 'KeyE' || code === 'Enter') this.action = true;
    else if (code === 'KeyB') this.build = true;
  }

  keyUp(code: string): void {
    this.keys.delete(code);
  }

  /** Touch-Joystick: −1…1, y = vorwärts */
  setStick(x: number, y: number): void {
    this.stick = { x, y };
  }

  addLook(dx: number, dy: number): void {
    this.look.x += dx;
    this.look.y += dy;
  }

  /** Ziehen auf der Leinwand; `secondary` = rechte Maustaste */
  drag(dx: number, dy: number, secondary: boolean): void {
    if (this.panMode && !secondary) {
      this.pan.x += dx;
      this.pan.y += dy;
    } else this.addLook(dx, dy);
  }

  addZoom(d: number): void {
    this.zoom += d;
  }

  pressJump(): void {
    this.jump = true;
  }

  pressAction(): void {
    this.action = true;
  }

  pressBuild(): void {
    this.build = true;
  }

  releaseAll(): void {
    this.keys.clear();
    this.stick = { x: 0, y: 0 };
  }

  poll(): InputState {
    const has = (codes: string[]) => codes.some((c) => this.keys.has(c));
    let x = (has(RIGHT) ? 1 : 0) - (has(LEFT) ? 1 : 0);
    let y = (has(FORWARD) ? 1 : 0) - (has(BACK) ? 1 : 0);
    let run = has(RUN);
    if (x !== 0 && y !== 0) {
      x *= Math.SQRT1_2;
      y *= Math.SQRT1_2;
    }
    if (x === 0 && y === 0 && (this.stick.x !== 0 || this.stick.y !== 0)) {
      x = this.stick.x;
      y = this.stick.y;
      run = Math.hypot(x, y) >= STICK_RUN;
    }
    const out: InputState = { move: { x, y }, run, jump: this.jump, look: this.look, zoom: this.zoom, pan: this.pan, action: this.action, build: this.build };
    this.look = { x: 0, y: 0 };
    this.pan = { x: 0, y: 0 };
    this.zoom = 0;
    this.jump = this.action = this.build = false;
    return out;
  }

  /**
   * Tastatur am Fenster, Maus/Touch-Ziehen und Mausrad/Zwei-Finger-Zoom auf der Leinwand. Ein Zeiger, der auf
   * einem Bedienelement beginnt (Joystick, Knöpfe), gehört nicht der Leinwand.
   */
  attach(canvas: HTMLElement): void {
    this.detach();
    const typing = (e: Event) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      this.keyDown(e.code);
    };
    const up = (e: KeyboardEvent) => this.keyUp(e.code);
    const blur = () => this.releaseAll();
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const pdown = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture?.(e.pointerId);
      if (pointers.size === 2) pinch = spread();
    };
    const pmove = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (pointers.size === 1) {
        // im Karten-Modus folgt die Welt dem Finger 1:1; beim Umsehen dreht Touch etwas schneller
        const f = e.pointerType === 'touch' && !this.panMode ? 1.4 : 1;
        this.drag(dx * f, dy * f, (e.buttons & 2) !== 0);
      } else if (pointers.size === 2) {
        const s = spread();
        this.addZoom((pinch - s) * 6);
        pinch = s;
        // zwei Finger gemeinsam seitwärts: drehen
        if (this.panMode) this.addLook(dx * 0.5, 0);
      }
    };
    const pup = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 2) pinch = spread();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.addZoom(e.deltaY * (e.deltaMode === 1 ? 40 : 1));
    };
    const menu = (e: Event) => e.preventDefault();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    canvas.addEventListener('pointerdown', pdown);
    canvas.addEventListener('pointermove', pmove);
    canvas.addEventListener('pointerup', pup);
    canvas.addEventListener('pointercancel', pup);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('contextmenu', menu);
    this.detachFns = [
      () => window.removeEventListener('keydown', down),
      () => window.removeEventListener('keyup', up),
      () => window.removeEventListener('blur', blur),
      () => canvas.removeEventListener('pointerdown', pdown),
      () => canvas.removeEventListener('pointermove', pmove),
      () => canvas.removeEventListener('pointerup', pup),
      () => canvas.removeEventListener('pointercancel', pup),
      () => canvas.removeEventListener('wheel', wheel),
      () => canvas.removeEventListener('contextmenu', menu),
    ];
  }

  detach(): void {
    for (const f of this.detachFns) f();
    this.detachFns = [];
    this.releaseAll();
  }
}
