/**
 * Das Modell der Spielfigur: dieselben Anime-Figuren wie die Bewohner, im Welt-Maßstab, mit eigener Bewegung –
 * Atmen im Stand, Gehen und Rennen nach dem echten Tempo, Sprung-Haltung in der Luft und ein Ausholen beim Fällen
 * oder Abbauen. Steht die Kamera fast in der Figur, wird sie ausgeblendet.
 */
import type { Bone, ShaderMaterial, SkinnedMesh } from 'three';
import type { Appearance } from '../../core/types';
import { createToonMaterial, type EnvLike } from '../materials/toon';
import { CHARACTER_SCALE, boneMap, buildCharacter, type BoneName } from '../characters/CharacterFactory';
import { RUN_SPEED, WALK_SPEED } from './PlayerController';

export interface AvatarDrive {
  position: { x: number; y: number; z: number };
  heading: number;
  speed: number;
  grounded: boolean;
}

/** unter diesem Kamera-Abstand (zum Blickpunkt) ist die Figur unsichtbar */
const HIDE_BELOW = 0.6;
const SWING_TIME = 0.75;

export class PlayerAvatar {
  readonly mesh: SkinnedMesh;
  private readonly material: ShaderMaterial;
  private readonly bones: Record<BoneName, Bone>;
  private readonly hipsY: number;
  private readonly height: number;
  private phase = 0;
  private walk = 0;
  private run = 0;
  private air = 0;
  private t = 0;
  private swing = 0;

  constructor(env: EnvLike, appearance: Appearance, shadows: boolean) {
    this.material = createToonMaterial(env, { vertexColors: true, flat: true, rim: 1.2 });
    this.mesh = buildCharacter(appearance, { lod: 0, expression: 'happy', material: this.material });
    this.mesh.scale.setScalar(CHARACTER_SCALE);
    this.mesh.name = 'player';
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.bones = boneMap(this.mesh);
    this.hipsY = this.bones.hips.position.y;
    this.height = Math.min(1.3, Math.max(0.7, appearance.height || 1));
  }

  /** Ausholen (Axt, Spitzhacke) einmal abspielen */
  playSwing(): void {
    this.swing = SWING_TIME;
  }

  update(dt: number, d: AvatarDrive, cameraDistance: number): void {
    this.t += dt;
    const m = this.mesh;
    m.position.set(d.position.x, d.position.y, d.position.z);
    m.rotation.y = d.heading;
    m.visible = cameraDistance > HIDE_BELOW;

    const moving = Math.min(1, d.speed / (WALK_SPEED * 0.6));
    const running = Math.max(0, Math.min(1, (d.speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)));
    const k = Math.min(1, dt * 8);
    this.walk += (moving - this.walk) * k;
    this.run += (running - this.run) * k;
    this.air += ((d.grounded ? 0 : 1) - this.air) * Math.min(1, dt * 14);
    this.swing = Math.max(0, this.swing - dt);
    // Schrittlänge wächst beim Rennen
    const stride = 1.05 * this.height * CHARACTER_SCALE * (1 + 0.35 * this.run);
    this.phase += ((Math.PI * 2 * Math.max(d.speed, this.walk * 0.5)) / stride) * dt;

    const B = this.bones;
    const t = this.t;
    const w = this.walk;
    const r = this.run;
    const sw = Math.sin(this.phase);
    const cw = Math.cos(this.phase);
    // Stand: ruhiges Atmen, Blick wandert ein wenig
    let legL = 0;
    let legR = 0;
    let armLx = 0.04 + 0.02 * Math.sin(t * 1.7);
    let armRx = armLx;
    let armLz = 0.1 + 0.02 * Math.sin(t * 1.7);
    let armRz = -armLz;
    let spineX = 0.015 * Math.sin(t * 1.7);
    let spineY = 0;
    let headX = 0.04 * Math.sin(t * 0.6);
    let headY = 0.25 * Math.sin(t * 0.23);
    const mix = (a: number, b: number, f: number): number => a + (b - a) * f;
    // Gehen und Rennen
    const amp = 0.55 + 0.35 * r;
    legL = mix(legL, -amp * sw, w);
    legR = mix(legR, amp * sw, w);
    armLx = mix(armLx, (0.45 + 0.5 * r) * sw, w);
    armRx = mix(armRx, -(0.45 + 0.5 * r) * sw, w);
    armLz = mix(armLz, 0.08 + 0.06 * r, w);
    armRz = mix(armRz, -0.08 - 0.06 * r, w);
    spineX = mix(spineX, 0.07 + 0.16 * r, w);
    spineY = mix(spineY, 0.1 * sw, w);
    headX = mix(headX, -0.04 - 0.08 * r, w);
    headY = mix(headY, -0.06 * sw, w);
    // in der Luft: Beine angezogen, Arme hoch
    const a = this.air;
    legL = mix(legL, -0.75, a);
    legR = mix(legR, 0.35, a);
    armLx = mix(armLx, -1.1, a);
    armRx = mix(armRx, -0.9, a);
    armLz = mix(armLz, 0.5, a);
    armRz = mix(armRz, -0.5, a);
    spineX = mix(spineX, -0.05, a);
    // Ausholen und Schlag mit dem rechten Arm
    if (this.swing > 0) {
      const p = 1 - this.swing / SWING_TIME;
      const raise = p < 0.6 ? p / 0.6 : 1 - (p - 0.6) / 0.25;
      const s = Math.max(0, Math.min(1, raise));
      const f = Math.min(1, this.swing / 0.12, p / 0.12);
      armRx = mix(armRx, -0.55 - 1.75 * s * s, f);
      armLx = mix(armLx, -0.6, f);
      armLz = mix(armLz, 0.2, f);
      spineX = mix(spineX, 0.18 - 0.08 * s, f);
      headX = mix(headX, 0.12, f);
    }
    B.legL.rotation.set(legL, 0, 0);
    B.legR.rotation.set(legR, 0, 0);
    B.armL.rotation.set(armLx, 0, armLz);
    B.armR.rotation.set(armRx, 0, armRz);
    B.spine.rotation.set(spineX, spineY, 0);
    B.head.rotation.set(headX, headY, 0);
    B.hips.position.y = this.hipsY + w * (1 - a) * Math.abs(cw) * (0.035 + 0.03 * r) * this.height;
    B.hips.rotation.set(0, 0, w * 0.04 * sw);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.skeleton.dispose();
    this.material.dispose();
  }
}
