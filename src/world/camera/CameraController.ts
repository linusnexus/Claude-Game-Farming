// Kamera über dem Tal: 1 Finger/linke Maustaste schiebt, 2 Finger zoomen, drehen und neigen,
// rechte Maustaste dreht, Mausrad zoomt; Tastatur: WASD/Pfeile schieben, Q/E drehen, +/- zoomen.
// Bewegungen werden weich nachgezogen; flyTo() fliegt mit sanfter Kurve zu einem Ziel.
import { MathUtils, Vector3, type PerspectiveCamera } from 'three';

const DEG = Math.PI / 180;
/** Ab diesem Abstand kippt die Ansicht Richtung Horizont (Bergpanorama) */
const PANORAMA_FROM = 110;
const PANORAMA_PITCH = 8 * DEG;
/** Blickpunkt hebt sich im Panorama (Anteil am Abstand), damit Gipfel und Himmel ins Bild kommen */
const PANORAMA_LIFT = 0.36;
/** so viel höher als sonst hält die Kamera im Panorama Abstand zum Boden (über Baumkronen) */
const PANORAMA_CLEARANCE = 20;

export interface CameraBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface CameraOptions {
  target?: Vector3;
  distance?: number;
  yaw?: number;
  pitch?: number;
  /** Geländehöhe, damit die Kamera nie im Boden steckt */
  groundHeight?: (x: number, z: number) => number;
}

interface Flight {
  from: { target: Vector3; distance: number; yaw: number; pitch: number };
  to: { target: Vector3; distance: number; yaw: number; pitch: number };
  t: number;
  seconds: number;
}

interface PointerInfo {
  x: number;
  y: number;
  button: number;
  type: string;
}

function ease(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export class CameraController {
  readonly camera: PerspectiveCamera;
  /** Aktueller Blickpunkt */
  readonly target = new Vector3();
  distance = 60;
  /** Drehung um die Hochachse (0 = Kamera im Süden, Blick nach Norden) */
  yaw = 0;
  /** Neigung über der Waagerechten */
  pitch = 42 * DEG;
  minDistance = 10;
  maxDistance = 170;
  minPitch = 25 * DEG;
  maxPitch = 72 * DEG;
  bounds: CameraBounds = { minX: -70, maxX: 70, minZ: -70, maxZ: 72 };
  /** false: keine Grenzen (Intro-Kamerafahrten) */
  limits = true;
  /** Antippen ohne Verschieben (Bildschirm-Koordinaten im Element) */
  onTap: ((x: number, y: number) => void) | null = null;
  /** Nutzer hat die Kamera bewegt */
  onUserMove: (() => void) | null = null;
  groundHeight: ((x: number, z: number) => number) | null;

  private readonly goalTarget = new Vector3();
  private goalDistance = 60;
  private goalYaw = 0;
  private goalPitch = 42 * DEG;
  private flight: Flight | null = null;
  private readonly panVelocity = new Vector3();
  private dom: HTMLElement | null = null;
  private readonly pointers = new Map<number, PointerInfo>();
  private gesture: { dist: number; angle: number; midY: number } | null = null;
  private tapStart: { x: number; y: number; time: number; moved: boolean } | null = null;
  private readonly keys = new Set<string>();
  private readonly cleanup: (() => void)[] = [];
  private readonly tmp = new Vector3();

  constructor(camera: PerspectiveCamera, opts: CameraOptions = {}) {
    this.camera = camera;
    this.groundHeight = opts.groundHeight ?? null;
    if (opts.target) this.target.copy(opts.target);
    this.distance = opts.distance ?? this.distance;
    this.yaw = opts.yaw ?? this.yaw;
    this.pitch = opts.pitch ?? this.pitch;
    this.goalTarget.copy(this.target);
    this.goalDistance = this.distance;
    this.goalYaw = this.yaw;
    this.goalPitch = this.pitch;
    this.applyLimits();
    this.target.copy(this.goalTarget);
    this.distance = this.goalDistance;
    this.pitch = this.goalPitch;
    this.place();
  }

  // ——— Steuerung (auch für Tests und Tastatur) ———

  /** Ziel in Welteinheiten verschieben (dx nach rechts, dz nach vorn im Bild) */
  panBy(dx: number, dz: number): void {
    this.flight = null;
    const s = Math.sin(this.goalYaw);
    const c = Math.cos(this.goalYaw);
    this.goalTarget.x += dx * c + dz * s;
    this.goalTarget.z += -dx * s + dz * c;
    this.applyLimits();
  }

  rotateBy(dyaw: number, dpitch: number): void {
    this.flight = null;
    this.goalYaw += dyaw;
    this.goalPitch += dpitch;
    this.applyLimits();
  }

  /** Faktor > 1 = weiter weg */
  zoomBy(factor: number): void {
    this.flight = null;
    this.goalDistance *= factor;
    this.applyLimits();
  }

  flyTo(target: Vector3, dist: number, yaw?: number, pitch?: number, seconds = 1.2): void {
    const toYaw = yaw ?? this.goalYaw;
    this.flight = {
      from: { target: this.target.clone(), distance: this.distance, yaw: this.yaw, pitch: this.pitch },
      to: {
        target: target.clone(),
        distance: dist,
        // kürzester Drehweg
        yaw: this.yaw + wrapAngle(toYaw - this.yaw),
        pitch: pitch ?? this.goalPitch,
      },
      t: 0,
      seconds: Math.max(0.01, seconds),
    };
    this.panVelocity.set(0, 0, 0);
  }

  /** Sofort an eine Stelle springen */
  jumpTo(target: Vector3, dist?: number, yaw?: number, pitch?: number): void {
    this.flight = null;
    this.goalTarget.copy(target);
    if (dist !== undefined) this.goalDistance = dist;
    if (yaw !== undefined) this.goalYaw = yaw;
    if (pitch !== undefined) this.goalPitch = pitch;
    this.applyLimits();
    this.target.copy(this.goalTarget);
    this.distance = this.goalDistance;
    this.yaw = this.goalYaw;
    this.pitch = this.goalPitch;
    this.place();
  }

  get isFlying(): boolean {
    return this.flight !== null;
  }

  /** 0 = normale Ansicht … 1 = Bergpanorama (ganz herausgezoomt) */
  get panorama(): number {
    if (!this.limits) return 0;
    const t = MathUtils.clamp((this.distance - PANORAMA_FROM) / (this.maxDistance - PANORAMA_FROM), 0, 1);
    return t * t * (3 - 2 * t);
  }

  update(dt: number): void {
    const step = Math.min(dt, 0.1);
    this.keyboard(step);
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + step / f.seconds);
      const k = ease(f.t);
      this.goalTarget.lerpVectors(f.from.target, f.to.target, k);
      // Zoom über die Flugbahn leicht nach außen (Bogen)
      const arc = Math.sin(Math.PI * k) * Math.min(40, f.from.target.distanceTo(f.to.target) * 0.25);
      this.goalDistance = MathUtils.lerp(f.from.distance, f.to.distance, k) + arc;
      this.goalYaw = MathUtils.lerp(f.from.yaw, f.to.yaw, k);
      this.goalPitch = MathUtils.lerp(f.from.pitch, f.to.pitch, k);
      if (this.limits) this.applyLimits();
      this.target.copy(this.goalTarget);
      this.distance = this.goalDistance;
      this.yaw = this.goalYaw;
      this.pitch = this.goalPitch;
      if (f.t >= 1) this.flight = null;
    } else {
      // Schwung nach dem Loslassen
      if (this.panVelocity.lengthSq() > 1e-6 && this.pointers.size === 0) {
        this.goalTarget.addScaledVector(this.panVelocity, step);
        this.panVelocity.multiplyScalar(Math.exp(-step * 5));
        this.applyLimits();
      }
      const k = 1 - Math.exp(-step * 12);
      this.target.lerp(this.goalTarget, k);
      this.distance += (this.goalDistance - this.distance) * k;
      this.yaw += (this.goalYaw - this.yaw) * k;
      this.pitch += (this.goalPitch - this.pitch) * k;
      if (Math.abs(this.goalDistance - this.distance) < 1e-4) this.distance = this.goalDistance;
      if (Math.abs(this.goalYaw - this.yaw) < 1e-5) this.yaw = this.goalYaw;
      if (Math.abs(this.goalPitch - this.pitch) < 1e-5) this.pitch = this.goalPitch;
      if (this.target.distanceToSquared(this.goalTarget) < 1e-8) this.target.copy(this.goalTarget);
    }
    this.place();
  }

  private place(): void {
    const pano = this.panorama;
    const pitch = MathUtils.lerp(this.pitch, PANORAMA_PITCH, pano);
    const cp = Math.cos(pitch);
    this.tmp.set(Math.sin(this.yaw) * cp, Math.sin(pitch), Math.cos(this.yaw) * cp);
    this.camera.position.copy(this.target).addScaledVector(this.tmp, this.distance);
    if (this.groundHeight) {
      // im Panorama über den Baumkronen der Hügel rund ums Tal, sonst knapp über dem Boden
      const g = this.groundHeight(this.camera.position.x, this.camera.position.z) + 2 + PANORAMA_CLEARANCE * pano;
      if (this.camera.position.y < g) this.camera.position.y = g;
    }
    this.tmp.copy(this.target);
    this.tmp.y += pano * this.distance * PANORAMA_LIFT;
    this.camera.lookAt(this.tmp);
    this.camera.updateMatrixWorld();
  }

  private applyLimits(): void {
    if (!this.limits) return;
    this.goalDistance = MathUtils.clamp(this.goalDistance, this.minDistance, this.maxDistance);
    this.goalPitch = MathUtils.clamp(this.goalPitch, this.minPitch, this.maxPitch);
    const b = this.bounds;
    this.goalTarget.x = MathUtils.clamp(this.goalTarget.x, b.minX, b.maxX);
    this.goalTarget.z = MathUtils.clamp(this.goalTarget.z, b.minZ, b.maxZ);
    if (this.groundHeight) {
      const g = this.groundHeight(this.goalTarget.x, this.goalTarget.z);
      this.goalTarget.y += (Math.max(g, 0) + 1 - this.goalTarget.y) * 0.5;
    }
  }

  // ——— Eingabe ———

  attach(dom: HTMLElement): void {
    this.detach();
    this.dom = dom;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      dom.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => dom.removeEventListener(type, fn as EventListener, opts));
    };
    on('pointerdown', (e) => this.pointerDown(e));
    on('pointermove', (e) => this.pointerMove(e));
    on('pointerup', (e) => this.pointerUp(e));
    on('pointercancel', (e) => this.pointerUp(e, true));
    on('wheel', (e) => this.wheel(e), { passive: false });
    on('contextmenu', (e) => e.preventDefault());
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      this.keys.add(e.key.toLowerCase());
    };
    const ku = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
    const blur = () => this.keys.clear();
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    this.cleanup.push(() => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', blur);
    });
  }

  detach(): void {
    for (const fn of this.cleanup.splice(0)) fn();
    this.pointers.clear();
    this.keys.clear();
    this.dom = null;
  }

  private viewHeight(): number {
    return this.dom?.clientHeight || 800;
  }

  /** Welteinheiten pro Bildschirm-Pixel am Blickpunkt */
  private unitsPerPixel(): number {
    const fov = (this.camera.fov * Math.PI) / 180;
    return (2 * this.distance * Math.tan(fov / 2)) / this.viewHeight();
  }

  private pointerDown(e: PointerEvent): void {
    this.dom?.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, type: e.pointerType });
    this.flight = null;
    this.panVelocity.set(0, 0, 0);
    if (this.pointers.size === 1) this.tapStart = { x: e.clientX, y: e.clientY, time: performance.now(), moved: false };
    else {
      this.tapStart = null;
      this.gesture = this.measure();
    }
  }

  private measure(): { dist: number; angle: number; midY: number } | null {
    const p = [...this.pointers.values()];
    if (p.length < 2) return null;
    const dx = p[1].x - p[0].x;
    const dy = p[1].y - p[0].y;
    return { dist: Math.hypot(dx, dy), angle: Math.atan2(dy, dx), midY: (p[0].y + p[1].y) / 2 };
  }

  private pointerMove(e: PointerEvent): void {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;
    if (this.tapStart && Math.hypot(e.clientX - this.tapStart.x, e.clientY - this.tapStart.y) > 8) this.tapStart.moved = true;
    if (this.pointers.size >= 2) {
      const g = this.measure();
      if (g && this.gesture) {
        if (g.dist > 10 && this.gesture.dist > 10) this.zoomBy(this.gesture.dist / g.dist);
        this.rotateBy(-wrapAngle(g.angle - this.gesture.angle), 0);
        this.rotateBy(0, ((g.midY - this.gesture.midY) / this.viewHeight()) * 1.6);
        this.onUserMove?.();
      }
      this.gesture = g;
      return;
    }
    const rotating = prev.type === 'mouse' && (prev.button === 2 || prev.button === 1 || e.shiftKey);
    if (rotating) {
      this.rotateBy(-dx * 0.006, dy * 0.004);
    } else {
      const u = this.unitsPerPixel();
      // Boden „festhalten“: Bewegung entgegen der Zugrichtung, in die Tiefe gestreckt
      const depth = 1 / Math.max(0.35, Math.sin(this.pitch));
      this.panBy(-dx * u, -dy * u * depth);
      const s = Math.sin(this.goalYaw);
      const c = Math.cos(this.goalYaw);
      const vx = (-dx * u * c - dy * u * depth * s) * 60;
      const vz = (dx * u * s - dy * u * depth * c) * 60;
      this.panVelocity.set(vx, 0, vz).multiplyScalar(0.8);
    }
    this.onUserMove?.();
  }

  private pointerUp(e: PointerEvent, cancelled = false): void {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.gesture = null;
    if (this.pointers.size === 1) {
      // nach dem Zoomen mit zwei Fingern nicht springen
      this.panVelocity.set(0, 0, 0);
    }
    const t = this.tapStart;
    if (!cancelled && t && !t.moved && performance.now() - t.time < 450 && this.pointers.size === 0 && e.button === 0) {
      this.panVelocity.set(0, 0, 0);
      const rect = this.dom?.getBoundingClientRect();
      this.onTap?.(e.clientX - (rect?.left ?? 0), e.clientY - (rect?.top ?? 0));
    }
    if (this.pointers.size === 0) this.tapStart = null;
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    this.zoomBy(Math.exp(delta * 0.0012));
    this.onUserMove?.();
  }

  private keyboard(dt: number): void {
    if (this.keys.size === 0) return;
    const has = (...k: string[]) => k.some((x) => this.keys.has(x));
    const sp = this.distance * 0.9 * dt;
    let dx = 0;
    let dz = 0;
    if (has('w', 'arrowup')) dz -= sp;
    if (has('s', 'arrowdown')) dz += sp;
    if (has('a', 'arrowleft')) dx -= sp;
    if (has('d', 'arrowright')) dx += sp;
    if (dx || dz) this.panBy(dx, dz);
    if (has('q')) this.rotateBy(dt * 1.4, 0);
    if (has('e')) this.rotateBy(-dt * 1.4, 0);
    if (has('r')) this.rotateBy(0, dt * 0.8);
    if (has('f')) this.rotateBy(0, -dt * 0.8);
    if (has('+', '=')) this.zoomBy(Math.exp(-dt * 1.5));
    if (has('-')) this.zoomBy(Math.exp(dt * 1.5));
    this.onUserMove?.();
  }
}
