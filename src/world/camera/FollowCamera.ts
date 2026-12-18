/**
 * Third-Person-Kamera: folgt der Spielfigur über der Schulter, lässt sich drehen, neigen und zoomen, rückt vor Wände
 * und Hänge und dreht sich nach einer Weile ohne Eingabe wieder hinter die laufende Figur. Im Bau-Modus hebt sie sich
 * sanft in eine Übersicht, deren Blickpunkt sich mit der Bewegungs-Eingabe verschieben lässt.
 */
import { MathUtils, Vector3, type PerspectiveCamera } from 'three';

export interface CameraInput {
  /** Dreh-/Neige-Eingabe seit dem letzten Bild (Pixel bzw. Stick-Pixel) */
  look: { x: number; y: number };
  /** Zoom-Eingabe seit dem letzten Bild (Mausrad-Einheiten, + = weiter weg) */
  zoom: number;
  /** Bewegung (nur im Bau-Modus: verschiebt den Blickpunkt) */
  move?: { x: number; y: number };
  /** Ziehen wie auf einer Karte seit dem letzten Bild (Pixel; nur im Bau-Modus) */
  pan?: { x: number; y: number };
}

/** Abstand vom Start `from` bis zum ersten Hindernis auf dem Weg nach `to` (Infinity = frei) */
export type SolidQuery = (from: Vector3, to: Vector3) => number;

export type CameraMode = 'follow' | 'build';

/** Blickpunkt über den Füßen der Figur (Kopfhöhe) */
export const LOOK_HEIGHT = 0.95;
export const MIN_DISTANCE = 2.5;
export const MAX_DISTANCE = 18;
export const MIN_PITCH = MathUtils.degToRad(-5);
export const MAX_PITCH = MathUtils.degToRad(70);
const LOOK_SENS = 0.006;
const ZOOM_SENS = 0.001;
/** nach so vielen Sekunden ohne Dreh-Eingabe dreht sich die Kamera hinter die laufende Figur */
const AUTO_BEHIND_AFTER = 2;
const AUTO_BEHIND_RATE = 1.5;
/** so dicht bleibt die Kamera vor einer Wand bzw. über dem Boden */
const WALL_GAP = 0.2;
const GROUND_GAP = 0.3;
const MIN_PULL = 0.35;
const BUILD_PITCH = 0.95;
const BUILD_MIN = 20;
const BUILD_MAX = 110;
const BLEND_TIME = 0.6;
/** Karten-Ziehen: Meter je Pixel und Meter Abstand */
const PAN_SENS = 0.0025;

export interface FollowCameraOptions {
  groundHeight: (x: number, z: number) => number;
  yaw?: number;
  pitch?: number;
  distance?: number;
}

export class FollowCamera {
  readonly camera: PerspectiveCamera;
  mode: CameraMode = 'follow';
  /** Wunschwerte der Verfolgung */
  yaw: number;
  pitch: number;
  distance: number;
  buildDistance = 42;
  /** aktueller Blickpunkt (zwischen Figur und Bau-Übersicht gemischt) */
  readonly pivot = new Vector3();
  /** tatsächlicher Abstand nach Wänden und Hängen */
  actualDistance: number;
  private readonly ground: (x: number, z: number) => number;
  private readonly buildPivot = new Vector3();
  private blend = 0;
  private sinceLook = Infinity;
  private readonly tmpFollow = new Vector3();
  private readonly tmpPos = new Vector3();
  private readonly tmpProbe = new Vector3();

  constructor(camera: PerspectiveCamera, opts: FollowCameraOptions) {
    this.camera = camera;
    this.ground = opts.groundHeight;
    this.yaw = opts.yaw ?? 0;
    this.pitch = MathUtils.clamp(opts.pitch ?? 0.32, MIN_PITCH, MAX_PITCH);
    this.distance = MathUtils.clamp(opts.distance ?? 6.5, MIN_DISTANCE, MAX_DISTANCE);
    this.actualDistance = this.distance;
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    if (mode === 'build' && this.blend === 0) this.buildPivot.copy(this.tmpFollow);
    this.mode = mode;
  }

  /** Blickrichtung am Boden (Einheitsvektor von der Kamera weg in die Welt) */
  forward(out = new Vector3()): Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  update(dt: number, target: Vector3, input: CameraInput, solid: SolidQuery, subject?: { heading: number; moving: boolean }): void {
    // Eingabe
    if (input.look.x !== 0 || input.look.y !== 0) {
      this.yaw -= input.look.x * LOOK_SENS;
      this.pitch = MathUtils.clamp(this.pitch + input.look.y * LOOK_SENS, MIN_PITCH, MAX_PITCH);
      this.sinceLook = 0;
    } else this.sinceLook += dt;
    if (input.zoom !== 0) {
      const f = Math.exp(input.zoom * ZOOM_SENS);
      if (this.mode === 'build') this.buildDistance = MathUtils.clamp(this.buildDistance * f, BUILD_MIN, BUILD_MAX);
      else this.distance = MathUtils.clamp(this.distance * f, MIN_DISTANCE, MAX_DISTANCE);
    }
    if (this.mode === 'follow' && subject?.moving && this.sinceLook > AUTO_BEHIND_AFTER) {
      const behind = subject.heading + Math.PI;
      const diff = Math.atan2(Math.sin(behind - this.yaw), Math.cos(behind - this.yaw));
      this.yaw += diff * (1 - Math.exp(-dt * AUTO_BEHIND_RATE));
    }
    if (this.mode === 'build' && input.move && (input.move.x !== 0 || input.move.y !== 0)) {
      const speed = this.buildDistance * 0.9 * dt;
      const s = Math.sin(this.yaw);
      const c = Math.cos(this.yaw);
      this.buildPivot.x += (c * input.move.x - s * input.move.y) * speed;
      this.buildPivot.z += (-s * input.move.x - c * input.move.y) * speed;
    }
    if (this.mode === 'build' && input.pan && (input.pan.x !== 0 || input.pan.y !== 0)) {
      // die Welt folgt dem Finger: Blickpunkt gegen die Zieh-Richtung
      const k = this.buildDistance * PAN_SENS;
      const s = Math.sin(this.yaw);
      const c = Math.cos(this.yaw);
      this.buildPivot.x += (-c * input.pan.x - s * input.pan.y) * k;
      this.buildPivot.z += (s * input.pan.x - c * input.pan.y) * k;
    }
    this.blend = MathUtils.clamp(this.blend + (this.mode === 'build' ? dt : -dt) / BLEND_TIME, 0, 1);
    const e = this.blend * this.blend * (3 - 2 * this.blend);

    // Verfolgung: Blickpunkt über der Figur, Abstand vor Wänden und Hängen
    const follow = this.tmpFollow.set(target.x, target.y + LOOK_HEIGHT, target.z);
    const wish = this.distance;
    let allowed = wish;
    if (e < 1) {
      const want = this.offset(follow, wish, this.pitch, this.tmpPos);
      const hit = Math.min(solid(follow, want), this.terrainHit(follow, want));
      if (hit < wish) allowed = Math.max(MIN_PULL, hit - WALL_GAP);
    }
    if (allowed < this.actualDistance) this.actualDistance = allowed;
    else this.actualDistance += (allowed - this.actualDistance) * (1 - Math.exp(-dt * 4));

    // Übersicht im Bau-Modus
    this.buildPivot.y = this.ground(this.buildPivot.x, this.buildPivot.z) + LOOK_HEIGHT;
    this.pivot.lerpVectors(follow, this.buildPivot, e);
    const dist = MathUtils.lerp(this.actualDistance, this.buildDistance, e);
    const pitch = MathUtils.lerp(this.pitch, BUILD_PITCH, e);
    const pos = this.offset(this.pivot, dist, pitch, this.camera.position);
    const floor = this.ground(pos.x, pos.z) + GROUND_GAP;
    if (pos.y < floor) pos.y = floor;
    this.camera.lookAt(this.pivot);

    const near = MathUtils.clamp(pos.distanceTo(this.pivot) * 0.04, 0.1, 0.5);
    if (Math.abs(near - this.camera.near) > 1e-3) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  private offset(from: Vector3, d: number, pitch: number, out: Vector3): Vector3 {
    const cp = Math.cos(pitch);
    return out.set(from.x + Math.sin(this.yaw) * cp * d, from.y + Math.sin(pitch) * d, from.z + Math.cos(this.yaw) * cp * d);
  }

  /** erster Punkt auf dem Weg, an dem der Boden der Kamera zu nahe kommt */
  private terrainHit(from: Vector3, to: Vector3): number {
    const len = from.distanceTo(to);
    const steps = 16;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const p = this.tmpProbe.lerpVectors(from, to, t);
      if (p.y < this.ground(p.x, p.z) + GROUND_GAP - 0.05) return Math.max(0, (t - 0.5 / steps) * len);
    }
    return Infinity;
  }
}
