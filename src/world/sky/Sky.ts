// Himmelskuppel: Farbverlauf nach Tageszeit (Sonnenauf-/-untergänge mit Rosa und Orange), Sonne mit Glanz,
// Mond mit Phase, funkelnde Sterne und Milchstraße.
import { BackSide, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { ENV_PARS, TOON_LIB, type EnvLike } from '../materials/toon';
import type { Environment } from '../env/Environment';

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

const FRAGMENT = /* glsl */ `
${ENV_PARS}
${TOON_LIB}
uniform vec3 uSunTrue;
uniform vec3 uMoonDir;
uniform float uMoonPhase;
uniform float uSkyRot;
varying vec3 vDir;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

vec3 rotY(vec3 v, float a) {
  float c = cos(a), s = sin(a);
  return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}
vec3 rotX(vec3 v, float a) {
  float c = cos(a), s = sin(a);
  return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
}

float stars(vec3 d, float scale, float threshold) {
  vec3 p = d * scale;
  vec3 cell = floor(p);
  vec3 f = fract(p) - 0.5;
  float h = hash13(cell);
  vec3 o = (hash33(cell) - 0.5) * 0.6;
  float s = step(threshold, h) * (1.0 - smoothstep(0.0, 0.11, length(f - o)));
  float tw = 0.65 + 0.35 * sin(uTime * (1.5 + h * 4.0) + h * 80.0);
  return s * tw * (0.5 + 1.5 * fract(h * 37.0));
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // Grundverlauf
  float t = pow(clamp(h, 0.0, 1.0), 0.5);
  vec3 col = mix(uSkyHorizon, uSkyTop, t);
  // Sonnenauf-/-untergang: warm zur Sonne, rosa-violett gegenüber
  float sunLow = (1.0 - smoothstep(-0.02, 0.22, uSunTrue.y)) * smoothstep(-0.3, -0.04, uSunTrue.y);
  float toward = dot(normalize(vec3(d.x, 0.0, d.z) + 1e-4), normalize(vec3(uSunTrue.x, 0.0, uSunTrue.z) + 1e-4)) * 0.5 + 0.5;
  // tiefe Abendfarben: glühendes Orange-Rot zur Sonne, Magenta darüber, Purpur gegenüber, Indigo im Zenit
  vec3 ember = RGB(255, 70, 20);
  vec3 gold = RGB(255, 150, 36);
  vec3 magenta = RGB(216, 44, 110);
  vec3 purple = RGB(92, 38, 140);
  vec3 band = mix(purple, magenta, smoothstep(0.0, 0.55, toward));
  band = mix(band, ember, smoothstep(0.5, 0.88, toward));
  band = mix(band, gold, smoothstep(0.88, 1.0, toward) * (1.0 - smoothstep(0.0, 0.18, h)));
  float bandH = 1.0 - smoothstep(0.0, 0.45 + 0.35 * toward, h);
  col = mix(col, band, sunLow * bandH * (1.0 - uCloudCover * 0.6));
  col = mix(col, RGB(30, 26, 100), sunLow * smoothstep(0.3, 0.95, h) * 0.55);
  // Dunst am Horizont: gleiche Farbe wie die Luftperspektive der Berge
  col = mix(hazeColor(d), col, smoothstep(-0.02, 0.22, h));
  // unter dem Horizont (Blick ins Wolkenmeer)
  col = mix(col, uFogColor * 0.92, (1.0 - smoothstep(-0.25, 0.0, h)));

  // Sonne: Glanz + Scheibe (hell genug für Bloom)
  float m = max(max(uSunColor.r, uSunColor.g), max(uSunColor.b, 1e-3));
  float sd = max(dot(d, uSunTrue), 0.0);
  float vis = smoothstep(-0.12, 0.02, uSunTrue.y);
  vec3 sunHue = mix(vec3(1.0, 0.92, 0.78), RGB(255, 140, 80), sunLow);
  float clear = 1.0 - uCloudCover * 0.75;
  col += sunHue * (pow(sd, 6.0) * 0.22 + pow(sd, 48.0) * 0.5 + pow(sd, 600.0) * 2.0) * vis * clear;
  float disc = smoothstep(0.99955, 0.99975, sd) * smoothstep(-0.03, 0.01, h);
  col += sunHue * disc * 22.0 * vis * clear;

  // Nacht: Sterne, Milchstraße, Mond
  float night = uNight * clear * smoothstep(-0.05, 0.15, h);
  if (night > 0.01) {
    vec3 sd3 = rotX(rotY(d, uSkyRot), 0.5);
    float s = stars(sd3, 230.0, 0.985) + stars(sd3, 520.0, 0.992) * 0.6;
    vec3 mwN = normalize(vec3(0.3, 0.55, 0.78));
    float mw = exp(-pow(dot(sd3, mwN) / 0.16, 2.0));
    float mwNoise = texture2D(uNoise, sd3.xz * 2.1 + sd3.y * 0.7).g * 0.6 + texture2D(uNoise, sd3.xz * 5.3).r * 0.4;
    vec3 mwCol = mix(RGB(90, 80, 170), RGB(190, 150, 220), mwNoise) * mw * smoothstep(0.4, 0.8, mwNoise) * 0.1;
    s += stars(sd3, 800.0, 0.975) * mw * 0.8;
    col += (vec3(0.9, 0.93, 1.0) * s * 1.6 + mwCol) * night;
  }
  float md = dot(d, uMoonDir);
  float moonVis = smoothstep(0.0, 0.05, uMoonDir.y) * (0.25 + 0.75 * uNight) * clear;
  if (md > 0.99) {
    float disc = smoothstep(0.99935, 0.9995, md);
    // Phase: beleuchtete Seite verschiebt sich
    vec3 side = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)) + 1e-4);
    float lit = smoothstep(-0.2, 0.2, dot(normalize(d - uMoonDir * md), side) * 1.0 + (uMoonPhase * 2.0 - 1.0) * 1.2);
    vec3 moonCol = mix(RGB(70, 80, 120), RGB(255, 248, 225), lit) * (0.9 + 0.1 * texture2D(uNoise, d.xz * 40.0).r);
    col = mix(col, moonCol * 3.0, disc * moonVis);
  }
  col += RGB(200, 210, 255) * pow(max(md, 0.0), 300.0) * 0.4 * moonVis * uNight;

  gl_FragColor = vec4(col, 1.0);
}
`;

export class Sky {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;

  constructor(env: EnvLike, radius = 10000) {
    this.material = new ShaderMaterial({
      uniforms: {
        ...env.uniforms,
        uSunTrue: { value: new Vector3(0, 1, 0) },
        uMoonDir: { value: new Vector3(0, 1, 0) },
        uMoonPhase: { value: 1 },
        uSkyRot: { value: 0 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.mesh = new Mesh(new SphereGeometry(radius, 48, 24), this.material);
    this.mesh.name = 'sky';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
  }

  update(env: Environment, cameraPosition: Vector3, dayFraction: number): void {
    const u = this.material.uniforms;
    (u.uSunTrue.value as Vector3).copy(env.sunDirection);
    (u.uMoonDir.value as Vector3).copy(env.moonDirection);
    u.uMoonPhase.value = env.moonPhase;
    u.uSkyRot.value = dayFraction * Math.PI * 2;
    this.mesh.position.copy(cameraPosition);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
