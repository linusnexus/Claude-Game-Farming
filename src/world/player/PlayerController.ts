/**
 * Bewegung der Spielfigur: relativ zur Kamera gehen und sprinten (kostet Ausdauer), auf Wegen etwas schneller, springen, an Hindernissen
 * entlanggleiten. Kennt nur den Boden (Höhe, Hindernisse, Wege) – das Modell setzt die Welt-Ansicht.
 */
import { Vector3 } from 'three';
import { PLAYER_RADIUS, freeSpotNear, moveWithCollision, type GroundQuery } from './collision';

export interface PlayerGround extends GroundQuery {
  onPath?(x: number, z: number): boolean;
}

export interface MoveInput {
  move: { x: number; y: number };
  run: boolean;
  jump: boolean;
}

export const WALK_SPEED = 2.4;
/** Sprint (kostet Ausdauer) */
export const RUN_SPEED = 6.2;
export const STAMINA_MAX = 100;
/** Ausdauer je Sekunde Sprint – voll reicht es für gut 8 Sekunden */
const STAMINA_DRAIN = 12;
/** Erholung je Sekunde beim Gehen oder Stehen (nach kurzer Pause) */
const STAMINA_REGEN = 16;
const REGEN_DELAY = 0.6;
/** erschöpft: erst ab diesem Stand geht der Sprint wieder */
const STAMINA_RECOVER = 30;
export const PATH_BONUS = 1.15;
const ACCEL = 12;
const TURN = 12;
const JUMP_SPEED = 4.4;
const GRAVITY = 12;

export class PlayerController {
  readonly position = new Vector3();
  heading: number;
  /** tatsächliches Tempo über Grund (für die Lauf-Animation) */
  speed = 0;
  grounded = true;
  /** Ausdauer 0…STAMINA_MAX */
  stamina = STAMINA_MAX;
  /** Ausdauer leer: kein Sprint, bis sie sich auf STAMINA_RECOVER erholt hat */
  exhausted = false;
  /** sprintet gerade (für Anzeige und Animation) */
  sprinting = false;
  private rest = 0;
  private readonly ground: PlayerGround;
  private readonly radius: number;
  private vx = 0;
  private vz = 0;
  private vy = 0;

  constructor(ground: PlayerGround, start: { x: number; z: number; heading: number }, radius = PLAYER_RADIUS) {
    this.ground = ground;
    this.radius = radius;
    this.heading = start.heading;
    this.moveTo(start.x, start.z);
  }

  /** an eine Stelle setzen (Laden, Schnellreise); steckt sie dort fest, an den nächsten freien Platz */
  moveTo(x: number, z: number, heading?: number): void {
    const p = freeSpotNear(this.ground, { x, z }, this.radius);
    this.position.set(p.x, this.ground.heightAt(p.x, p.z), p.z);
    if (heading !== undefined) this.heading = heading;
    this.vx = this.vz = this.vy = 0;
    this.speed = 0;
    this.grounded = true;
  }

  update(dt: number, input: MoveInput, cameraYaw: number): void {
    if (dt <= 0) return;
    const p = this.position;
    let mx = input.move.x;
    let my = input.move.y;
    const m = Math.hypot(mx, my);
    if (m > 1) {
      mx /= m;
      my /= m;
    }
    // vorwärts = von der Kamera weg
    const s = Math.sin(cameraYaw);
    const c = Math.cos(cameraYaw);
    const dirX = c * mx - s * my;
    const dirZ = -s * mx - c * my;
    const moving = Math.hypot(mx, my) > 0.05;
    this.sprinting = input.run && moving && !this.exhausted;
    if (this.sprinting) {
      this.stamina = Math.max(0, this.stamina - STAMINA_DRAIN * dt);
      this.rest = 0;
      if (this.stamina <= 0) {
        this.exhausted = true;
        this.sprinting = false;
      }
    } else {
      this.rest += dt;
      if (this.rest >= REGEN_DELAY) this.stamina = Math.min(STAMINA_MAX, this.stamina + STAMINA_REGEN * dt);
      if (this.exhausted && this.stamina >= STAMINA_RECOVER) this.exhausted = false;
    }
    const pace = (this.sprinting ? RUN_SPEED : WALK_SPEED) * (this.ground.onPath?.(p.x, p.z) ? PATH_BONUS : 1);
    const k = 1 - Math.exp(-dt * ACCEL);
    this.vx += (dirX * pace - this.vx) * k;
    this.vz += (dirZ * pace - this.vz) * k;
    if (Math.hypot(dirX, dirZ) > 0.05) {
      const want = Math.atan2(dirX, dirZ);
      const diff = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading));
      this.heading += diff * (1 - Math.exp(-dt * TURN));
    }
    const next = moveWithCollision(this.ground, p, { x: this.vx * dt, z: this.vz * dt }, this.radius);
    const moved = Math.hypot(next.x - p.x, next.z - p.z) / dt;
    // an der Wand verliert die Figur den Schwung in die Wand hinein
    if (Math.abs(next.x - p.x) < Math.abs(this.vx * dt) * 0.5) this.vx *= 0.5;
    if (Math.abs(next.z - p.z) < Math.abs(this.vz * dt) * 0.5) this.vz *= 0.5;
    p.x = next.x;
    p.z = next.z;
    this.speed += (moved - this.speed) * (1 - Math.exp(-dt * 15));

    const floor = this.ground.heightAt(p.x, p.z);
    if (this.grounded && input.jump) {
      this.vy = JUMP_SPEED;
      this.grounded = false;
    }
    if (this.grounded) p.y = floor;
    else {
      this.vy -= GRAVITY * dt;
      p.y += this.vy * dt;
      if (p.y <= floor) {
        p.y = floor;
        this.vy = 0;
        this.grounded = true;
      }
    }
  }
}
