// Anime-Material: weiche 3-Stufen-Schattierung, blau-violette Schatten, warmes Licht, Randlicht,
// Schattenkarte (three.js), Nebel mit Luftperspektive, optional Wind, Schnee und Nachtleuchten.
// Die GLSL-Bausteine werden auch von Gelände, Bergen, Wolken und Wasser benutzt.
import { Color, DoubleSide, FrontSide, ShaderMaterial, UniformsLib, UniformsUtils, type Side } from 'three';
import type { SharedUniforms } from '../env/Environment';

export interface EnvLike {
  uniforms: SharedUniforms;
}

/** Deklarationen aller gemeinsamen Uniforms (Vertex- und Fragment-Shader) */
export const ENV_PARS = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
uniform vec3 uShadowTint;
uniform vec3 uRimColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec2 uFogHeight;
uniform float uSnow;
uniform float uAutumn;
uniform float uSpring;
uniform float uWinterBare;
uniform float uWind;
uniform float uRain;
uniform float uWet;
uniform float uNight;
uniform vec2 uCloudOffset;
uniform sampler2D uNoise;
uniform float uSnowLine;
uniform float uCloudCover;
uniform float uShadeLine;
uniform vec4 uFocus;
`;

/**
 * Nur in Fragment-Shadern: Anteil (0…1), um den etwas zwischen Kamera und Blickpunkt bzw. dicht vor der Kamera
 * ausgeblendet wird. Gerastert verworfen statt transparent – keine Sortierung nötig, Schatten bleiben.
 */
export const FOCUS_LIB = /* glsl */ `
float focusFade(vec3 p) {
  if (uFocus.w < 0.5) return 0.0;
  vec3 ab = uFocus.xyz - cameraPosition;
  float L = length(ab);
  vec3 dir = ab / max(L, 1e-3);
  vec3 cp = p - cameraPosition;
  float t = dot(cp, dir);
  float dl = length(cp - dir * t);
  float seg = step(0.0, t) * (1.0 - smoothstep(L - 1.4, L - 0.3, t));
  float line = seg * (1.0 - smoothstep(1.1, 2.6, dl));
  float near = 1.0 - smoothstep(1.4, 3.2, length(cp));
  return clamp(max(line, near), 0.0, 1.0) * 0.92;
}
float ditherIGN() {
  return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
}
`;

/** Hilfsfunktionen: Farben, Rauschen, Toon-Licht und Luftperspektive */
export const TOON_LIB = /* glsl */ `
vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }
#define RGB(r, g, b) srgb(vec3(float(r), float(g), float(b)) / 255.0)

float noiseA(vec2 p) { return texture2D(uNoise, p).r; }
float noiseB(vec2 p) { return texture2D(uNoise, p).g; }
vec4 noise4(vec2 p) { return texture2D(uNoise, p); }

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

/** Weiche Stufen: Schatten (0) · Halbton (0.55) · Licht (1) */
float toonRamp(float ndl) {
  float a = smoothstep(-0.06, 0.06, ndl);
  float b = smoothstep(0.38, 0.5, ndl);
  return a * 0.55 + b * 0.45;
}

/** Wolkenschatten, die über das Land ziehen */
float cloudShadow(vec3 wp) {
  float n = texture2D(uNoise, (wp.xz + uCloudOffset * 14.0) * 0.0019).r;
  float c = smoothstep(0.62 - uCloudCover * 0.32, 0.78 - uCloudCover * 0.32, n);
  return 1.0 - c * (0.42 + 0.2 * uCloudCover) * (1.0 - uNight);
}

/**
 * Anime-Beleuchtung. base = Albedo (linear), n = Weltnormale, v = Richtung zur Kamera,
 * shadow = Schattenkarte (1 = beleuchtet).
 */
vec3 toonShade(vec3 base, vec3 n, vec3 v, float shadow, float rimAmt) {
  float ndl = dot(n, uSunDir);
  float lit = toonRamp(ndl) * shadow;
  vec3 hemi = mix(uAmbientGround, uAmbientSky, n.y * 0.5 + 0.5);
  // Schatten: dunklere, kühle (blau-violette) Fassung der Grundfarbe – nie schwarz
  // (im Schatten etwas entsättigt, damit das kühle Umgebungslicht die Farbe trägt – wie gemalt)
  vec3 shadowBase = mix(vec3(luma(base)), base, 0.75);
  vec3 shadowCol = shadowBase * (hemi + uShadowTint * 0.6);
  // Sonnenlicht färbt nur zu drei Vierteln ein, damit Gras auch abends noch Gras bleibt
  float sm = max(max(uSunColor.r, uSunColor.g), max(uSunColor.b, 1e-4));
  vec3 sunTint = sm * mix(vec3(1.0), uSunColor / sm, 0.75);
  vec3 litCol = base * (hemi * 0.35 + sunTint);
  vec3 col = mix(shadowCol, litCol, lit);
  // Randlicht nur im Gegenlicht (Silhouetten leuchten zur Sonne hin)
  float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0);
  float back = smoothstep(-0.1, 0.8, dot(-v, uSunDir));
  col += uRimColor * fres * back * rimAmt * (0.12 + 0.4 * (1.0 - uNight)) * smoothstep(-0.2, 0.3, ndl + 0.3);
  return col;
}

/** 1 = noch in der Sonne, 0 = im Abendschatten der Berge (Grenze leicht gewellt) */
float duskLight(vec3 wp) {
  float wobble = (noiseA(wp.xz * 0.004) - 0.5) * 40.0;
  return smoothstep(uShadeLine - 18.0, uShadeLine + 18.0, wp.y + wobble);
}

/** Dunstfarbe in Blickrichtung (für Luftperspektive): zur Sonne hin warm glühend, sonst die Himmelsfarbe */
vec3 hazeColor(vec3 dir) {
  float m = max(max(uSunColor.r, uSunColor.g), max(uSunColor.b, 1e-3));
  vec3 sunHue = uSunColor / m;
  float day = 1.0 - uNight * 0.85;
  float toward = max(dot(dir, uSunDir), 0.0);
  float glow = (pow(toward, 3.0) * 0.55 + pow(toward, 12.0) * 0.45) * day;
  vec3 warm = sunHue * max(luma(uFogColor), 0.18) * 1.7;
  return mix(uFogColor, warm, clamp(glow, 0.0, 1.0));
}

/** Luftperspektive: Ferne wird heller und blauer; dazu Dunst in Tälern */
vec3 applyAtmosphere(vec3 col, vec3 wp) {
  vec3 dv = wp - cameraPosition;
  float d = length(dv);
  vec3 dir = dv / max(d, 1e-4);
  // die ersten 90 Einheiten bleiben klar, die Mitte bleibt kräftig, erst die Ferne wird blau-dunstig
  float ax = max(d - 90.0, 0.0) * uFogDensity;
  float aerial = 1.0 - exp(-pow(ax, 1.3));
  float layer = uFogHeight.y * exp(-max(wp.y - uFogHeight.x, 0.0) * 0.22) * (1.0 - exp(-d * 0.012));
  // unter dem Wolkenmeer verschwindet alles im Weiß
  float below = (1.0 - smoothstep(-40.0, -24.0, wp.y)) * (1.0 - exp(-d * 0.004));
  float f = clamp(aerial + layer + below, 0.0, 1.0);
  return mix(col, hazeColor(dir), f);
}
`;

/** Wind: Bäume biegen sich, Gras wiegt sich, Fahnen flattern (Attribut aFlag: x = Anteil zur Spitze, y = Ausschlag) */
export type WindKind = 'none' | 'tree' | 'grass' | 'flag';

export interface ToonOptions {
  vertexColors?: boolean;
  color?: number;
  /** Leuchten in der Nacht (Fenster, Laternen): Stärke */
  emissiveNight?: number;
  /** Leuchtfarbe für emissiveNight */
  emissiveColor?: number;
  wind?: WindKind;
  skinning?: boolean;
  snow?: boolean;
  transparent?: boolean;
  opacity?: number;
  side?: Side;
  /** Stärke des Randlichts (Standard 1) */
  rim?: number;
  /** Ecken-Attribut aFlat (0–1): flach gemalte Teile wie Augen und Mund ohne Schattenstufen */
  flat?: boolean;
  /** Atelier-Licht für Porträts und Symbole: keine Wolkenschatten, kein Abendschatten, kein Dunst */
  studio?: boolean;
}

const VERTEX = /* glsl */ `
#include <common>
#include <batching_pars_vertex>
#include <color_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
${ENV_PARS}
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vWindTip;
#ifdef FLAT_ATTR
  attribute float aFlat;
  varying float vFlat;
#endif
#ifdef WIND_FLAG
  attribute vec2 aFlag;
#endif

void main() {
  #ifdef FLAT_ATTR
    vFlat = aFlat;
  #endif
  #include <color_vertex>
  #include <morphcolor_vertex>
  #include <batching_vertex>
  #include <beginnormal_vertex>
  #include <morphinstance_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>

  vWindTip = 0.0;
  #if defined(WIND_TREE) || defined(WIND_GRASS)
    vec4 basePos = vec4(0.0, 0.0, 0.0, 1.0);
    #ifdef USE_INSTANCING
      basePos = instanceMatrix * basePos;
    #endif
    basePos = modelMatrix * basePos;
    float phase = dot(basePos.xz, vec2(0.071, 0.053));
    float gust = texture2D(uNoise, basePos.xz * 0.004 + uCloudOffset * 0.02).r;
    #ifdef WIND_TREE
      float hgt = max(transformed.y, 0.0);
      float bend = 0.0045 * hgt * hgt;
      float sway = sin(uTime * 1.25 + phase) * 0.7 + sin(uTime * 2.9 + phase * 1.7) * 0.25;
      float flutter = sin(uTime * 7.0 + dot(transformed, vec3(3.1, 2.3, 2.7))) * 0.035 * smoothstep(1.2, 3.0, hgt);
      vec2 w = vec2(sway, sway * 0.6) * bend * uWind * (0.6 + gust) + flutter * uWind;
      transformed.xz += w;
      vWindTip = clamp(bend, 0.0, 1.0);
    #else
      float tip = clamp(uv.y, 0.0, 1.0);
      float sway = sin(uTime * 2.2 + phase * 3.0) * 0.5 + 0.5 * sin(uTime * 3.7 + phase * 5.1);
      float push = (gust * 1.4 - 0.2) * uWind;
      vec2 w = vec2(0.8, 0.45) * (sway * 0.22 * uWind + push * 0.5) * tip * tip;
      transformed.xz += w;
      transformed.y -= dot(w, w) * 0.5;
      vWindTip = tip;
    #endif
  #endif

  #ifdef WIND_FLAG
    // Wellen laufen vom Mast zur Spitze, quer zur Fahnenfläche
    float wave = sin(uTime * 4.6 - aFlag.x * 7.0 + transformed.y * 0.35 + dot(transformed.xz, vec2(0.037, 0.029)));
    wave += 0.35 * sin(uTime * 9.1 - aFlag.x * 13.0);
    transformed += objectNormal * wave * aFlag.x * aFlag.y * (0.55 + 0.45 * uWind);
    vWindTip = aFlag.x;
  #endif

  #include <project_vertex>
  #include <logdepthbuf_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>

  vec4 wp = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    wp = batchingMatrix * wp;
  #endif
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
  #endif
  wp = modelMatrix * wp;
  vWorldPos = wp.xyz;
  vWorldNormal = transformNormalByInverseViewMatrix(transformedNormal, viewMatrix);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uEmissiveNight;
uniform vec3 uEmissiveColor;
uniform float uRim;
#include <common>
#include <packing>
#include <color_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${ENV_PARS}
${TOON_LIB}
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vWindTip;
#ifdef FLAT_ATTR
  varying float vFlat;
#endif

void main() {
  #include <logdepthbuf_fragment>
  vec4 base = vec4(uColor, uOpacity);
  #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
    base *= vColor;
  #endif
  vec3 n = normalize(vWorldNormal);
  #ifdef DOUBLE_SIDED
    n *= gl_FrontFacing ? 1.0 : -1.0;
  #endif
  vec3 v = normalize(cameraPosition - vWorldPos);
  #ifdef STUDIO
    float sh = 1.0;
  #else
    float sh = getShadowMask() * cloudShadow(vWorldPos) * duskLight(vWorldPos);
  #endif
  vec3 albedo = base.rgb;
  // Nässe: dunkler und satter
  albedo *= 1.0 - uWet * 0.18 * smoothstep(0.2, 0.9, n.y);
  #ifdef SNOW
    float sn = uSnow * smoothstep(0.35, 0.75, n.y + (noiseA(vWorldPos.xz * 0.05) - 0.5) * 0.5);
    albedo = mix(albedo, RGB(246, 250, 255), sn);
  #endif
  vec3 col = toonShade(albedo, n, v, sh, uRim);
  #ifdef FLAT_ATTR
    // flach gemalt (Augen, Mund): wie im vollen Licht, nur im Schatten etwas gedämpft
    float smx = max(max(uSunColor.r, uSunColor.g), max(uSunColor.b, 1e-4));
    vec3 sunT = smx * mix(vec3(1.0), uSunColor / smx, 0.75);
    vec3 flatCol = albedo * (uAmbientSky * 0.35 + sunT) * (0.55 + 0.45 * sh);
    col = mix(col, flatCol, vFlat);
  #endif
  col += uEmissiveColor * uEmissiveNight * uNight * base.rgb;
  #ifndef STUDIO
    col = applyAtmosphere(col, vWorldPos);
  #endif
  gl_FragColor = vec4(col, base.a);
}
`;

/** Gemeinsame Uniforms eines Materials: three.js-Lichter (Schatten) + Umgebung (geteilt, nicht kopiert) */
export function envUniforms(env: EnvLike, own: Record<string, { value: unknown }> = {}): Record<string, { value: unknown }> {
  return { ...UniformsUtils.clone(UniformsLib.lights), ...env.uniforms, ...own };
}

export function createToonMaterial(env: EnvLike, opts: ToonOptions = {}): ShaderMaterial {
  const defines: Record<string, string> = {};
  if (opts.wind === 'tree') defines.WIND_TREE = '';
  if (opts.wind === 'grass') defines.WIND_GRASS = '';
  if (opts.wind === 'flag') defines.WIND_FLAG = '';
  if (opts.snow) defines.SNOW = '';
  if (opts.flat) defines.FLAT_ATTR = '';
  if (opts.studio) defines.STUDIO = '';
  const side = opts.side ?? FrontSide;
  if (side === DoubleSide) defines.DOUBLE_SIDED = '';
  const mat = new ShaderMaterial({
    uniforms: envUniforms(env, {
      uColor: { value: new Color(opts.color ?? 0xffffff) },
      uOpacity: { value: opts.opacity ?? 1 },
      uEmissiveNight: { value: opts.emissiveNight ?? 0 },
      uEmissiveColor: { value: new Color(opts.emissiveColor ?? 0xffc070) },
      uRim: { value: opts.rim ?? 1 },
    }),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    defines,
    lights: true,
    fog: false,
    transparent: opts.transparent ?? false,
    vertexColors: opts.vertexColors ?? false,
    side,
  });
  if (opts.transparent) mat.depthWrite = false;
  return mat;
}
