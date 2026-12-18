// Nachbearbeitung: Szene (HDR, Kantenglättung) → Leuchten (Bloom) → Abschluss: Tonemapping, Anime-Farbkorrektur,
// sRGB, Vignette. Das Tonemapping arbeitet über die Helligkeit, damit satte Farben (Sonnenuntergang!) erhalten bleiben.
import { HalfFloatType, ShaderMaterial, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { QUALITY, type Quality } from '../quality';

const FINAL_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FINAL_FRAGMENT = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uExposure;
uniform float uSaturation;
uniform float uVignette;
uniform vec2 uResolution;
uniform float uTime;
uniform float uSharpen;
varying vec2 vUv;

vec3 tonemap(vec3 c) {
  c *= uExposure;
  float L = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // erweiterter Reinhard auf der Helligkeit (Weißpunkt 3) – Farbton und Sättigung bleiben
  float Lt = L * (1.0 + L / 9.0) / (1.0 + L);
  vec3 col = c * (Lt / max(L, 1e-5));
  float mx = max(col.r, max(col.g, col.b));
  if (mx > 1.0) col = mix(col / mx, vec3(1.0), clamp((mx - 1.0) * 0.5, 0.0, 1.0));
  return col;
}

vec3 toSRGB(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec3 src = texture2D(tDiffuse, vUv).rgb;
  if (uSharpen > 0.0) {
    // leichtes Nachschärfen (Unschärfe-Maske über die vier Nachbarn), begrenzt gegen Lichthöfe
    vec2 px = 1.0 / max(uResolution, vec2(1.0));
    vec3 n = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb
      + texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
    vec3 d = (src - n * 0.25) * uSharpen;
    src = max(src + clamp(d, -0.25 * src - 0.02, 0.25 * src + 0.02), 0.0);
  }
  vec3 c = tonemap(src);
  // Sättigung (mittlere Töne am stärksten, damit nichts grell wird)
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float satBoost = mix(uSaturation, 1.0, smoothstep(0.75, 1.0, l));
  c = max(mix(vec3(l), c, satBoost), 0.0);
  // Split-Toning: Schatten kühl-violett, Lichter warm
  c *= mix(vec3(0.93, 0.93, 1.1), vec3(1.04, 1.0, 0.94), smoothstep(0.04, 0.55, l));
  vec3 s = toSRGB(c);
  // sanfte S-Kurve: tiefe Schatten, klare Lichter
  s = mix(s, s * s * (3.0 - 2.0 * s), 0.2);
  // Vignette mit leicht bläulicher Tönung
  vec2 q = vUv - 0.5;
  q.x *= uResolution.x / max(uResolution.y, 1.0);
  float vig = (1.0 - smoothstep(0.38, 1.05, length(q)));
  s *= mix(vec3(0.78, 0.78, 0.9), vec3(1.0), mix(1.0, vig, uVignette));
  // feines Rauschen gegen Farbstufen
  s += (fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(s, 1.0);
}
`;

export class PostFX {
  readonly composer: EffectComposer;
  private readonly finalPass: ShaderPass;
  private readonly bloom: UnrealBloomPass | null;
  private readonly fxaa: ShaderPass | null;
  private readonly renderer: WebGLRenderer;
  private time = 0;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: Camera, quality: Quality) {
    this.renderer = renderer;
    const settings = QUALITY[quality];
    const size = renderer.getSize(new Vector2());
    const pr = renderer.getPixelRatio();
    const target = new WebGLRenderTarget(Math.max(1, size.x * pr), Math.max(1, size.y * pr), {
      type: HalfFloatType,
      samples: settings.msaa,
    });
    target.texture.name = 'wolkental.scene';
    this.composer = new EffectComposer(renderer, target);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(size.x, size.y);
    this.composer.addPass(new RenderPass(scene, camera));
    if (settings.bloom) {
      // nur wirklich Helles leuchtet: Sonne, angestrahlte Wolkenränder, Fenster und Laternen
      this.bloom = new UnrealBloomPass(new Vector2(size.x, size.y), 0.32, 0.45, 2.2);
      this.composer.addPass(this.bloom);
    } else this.bloom = null;
    this.finalPass = new ShaderPass(
      new ShaderMaterial({
        uniforms: {
          tDiffuse: { value: null },
          uExposure: { value: 1.0 },
          uSaturation: { value: 1.1 },
          uVignette: { value: 1.0 },
          uResolution: { value: new Vector2(size.x * pr, size.y * pr) },
          uTime: { value: 0 },
          uSharpen: { value: 0.2 },
        },
        vertexShader: FINAL_VERTEX,
        fragmentShader: FINAL_FRAGMENT,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.composer.addPass(this.finalPass);
    if (settings.fxaa) {
      // ohne MSAA: Kanten nachträglich glätten (nach dem Tonemapping, auf dem fertigen Bild)
      this.fxaa = new ShaderPass(FXAAShader);
      this.composer.addPass(this.fxaa);
    } else this.fxaa = null;
    this.updateResolution(size.x, size.y, pr);
  }

  /** Stärke des Nachschärfens (0 = aus) */
  set sharpen(v: number) {
    this.finalPass.uniforms.uSharpen.value = v;
  }

  private updateResolution(w: number, h: number, pr: number): void {
    (this.finalPass.uniforms.uResolution.value as Vector2).set(w * pr, h * pr);
    if (this.fxaa) (this.fxaa.uniforms.resolution.value as Vector2).set(1 / Math.max(1, w * pr), 1 / Math.max(1, h * pr));
  }

  /** Belichtung (z. B. nachts etwas heller, damit man noch etwas erkennt) */
  set exposure(v: number) {
    this.finalPass.uniforms.uExposure.value = v;
  }

  setBloomStrength(v: number): void {
    if (this.bloom) this.bloom.strength = v;
  }

  render(dt = 1 / 60): void {
    this.time += dt;
    this.finalPass.uniforms.uTime.value = this.time;
    this.composer.render(dt);
  }

  setSize(w: number, h: number): void {
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.updateResolution(w, h, pr);
  }

  dispose(): void {
    this.composer.dispose();
    this.bloom?.dispose();
    this.finalPass.material.dispose();
    this.fxaa?.material.dispose();
  }
}
