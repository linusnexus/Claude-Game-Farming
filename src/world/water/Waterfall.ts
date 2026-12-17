// Wasserfall: gebogener Wasserschleier (fließende Streifen, glasige Kante, ausgefranste Ränder),
// Gischt am Fuß und Sprühnebel, der langsam aufsteigt.
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type Material,
} from 'three';
import { mulberry32 } from '../../core/rng';
import { worldHeight } from '../../core/worldgen';
import { ENV_PARS, TOON_LIB, type EnvLike } from '../materials/toon';

export interface WaterfallOptions {
  /** Breite des Schleiers (Welteinheiten) */
  width?: number;
  seed?: number;
  /** Detailgrad 0.4 … 1.3 (Qualitätsstufe) */
  detail?: number;
  /** Gischt und Nebel am Fuß (aus, wenn der Fall im Wolkenmeer verschwindet) */
  splash?: boolean;
}

/**
 * Schleier vom oberen Rand `from` bis zum Becken `to`: wirft sich erst nach vorn und fällt dann steil,
 * hält dabei immer Abstand zur Felswand (über die Höhenfunktion abgetastet). uv.y = 0 oben, 1 unten.
 */
export function buildFallGeometry(from: Vector3, to: Vector3, width: number, seed: number, rows = 30, cols = 9): BufferGeometry {
  let dx = to.x - from.x;
  let dz = to.z - from.z;
  const run = Math.hypot(dx, dz);
  if (run < 1e-3) {
    dx = 0;
    dz = 1;
  } else {
    dx /= run;
    dz /= run;
  }
  const sx = -dz;
  const sz = dx;
  const pos = new Float32Array(rows * cols * 3);
  const uv = new Float32Array(rows * cols * 2);
  const drop = from.y - to.y;
  const start = -0.7;
  for (let r = 0; r < rows; r++) {
    const s = r / (rows - 1);
    const y = r === rows - 1 ? to.y - 0.3 : from.y - drop * s + (r === 0 ? 0.02 : 0);
    // Wurfbahn: schnell nach vorn, unten fast senkrecht
    let a = r === 0 ? start : run * (1 - (1 - s) * (1 - s));
    const spread = width * (1 + 0.22 * s);
    // Abstand zur Wand: letzte Stelle entlang der Fallrichtung, an der der Fels noch so hoch reicht
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1) - 0.5;
      const ox = sx * u * spread;
      const oz = sz * u * spread;
      for (let q = start - 2; q <= run + 1.5; q += 0.1) {
        if (worldHeight(from.x + dx * q + ox, from.z + dz * q + oz, seed) >= y - 0.05) a = Math.max(a, q + 0.7);
      }
    }
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1) - 0.5;
      const bulge = (1 - 4 * u * u) * 0.25 * Math.sin(Math.PI * Math.min(1, s * 1.4));
      const k = (r * cols + c) * 3;
      pos[k] = from.x + dx * (a + bulge) + sx * u * spread;
      pos[k + 1] = y;
      pos[k + 2] = from.z + dz * (a + bulge) + sz * u * spread;
      uv[(r * cols + c) * 2] = u + 0.5;
      uv[(r * cols + c) * 2 + 1] = s;
    }
  }
  const idx: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

const SHEET_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vWP;
varying vec3 vN;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SHEET_FRAGMENT = /* glsl */ `
${ENV_PARS}
${TOON_LIB}
uniform float uLen;
uniform float uWidth;
varying vec2 vUv;
varying vec3 vWP;
varying vec3 vN;
void main() {
  float u = vUv.x;
  float s = vUv.y;
  float t = uTime;
  // Streifen in Fallrichtung, unten schneller
  float sp = 0.9 + s * 1.3;
  vec2 p = vec2(u * uWidth * 0.16, s * uLen * 0.018 - t * 0.24 * sp);
  float a1 = texture2D(uNoise, p).r;
  float a2 = texture2D(uNoise, vec2(p.x * 2.3 + 0.31, p.y * 1.7 - t * 0.05)).g;
  float streak = a1 * 0.6 + a2 * 0.4;
  // glasige, ruhige Kante oben, dann weiß aufgewühlt
  float lip = 1.0 - smoothstep(0.02, 0.16, s);
  float white = smoothstep(0.36, 0.68, streak + s * 0.2 - lip * 0.35);
  vec3 base = mix(RGB(56, 148, 204), RGB(236, 248, 255), white);
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - vWP);
  vec3 hemi = mix(uAmbientGround, uAmbientSky, 0.75);
  float ndl = max(dot(n, uSunDir), 0.0) * 0.5 + 0.5;
  vec3 col = base * (hemi * 0.9 + uSunColor * (0.3 + 0.4 * ndl) * duskLight(vWP));
  col += uSunColor * lip * pow(max(dot(reflect(-v, n), uSunDir), 0.0), 20.0) * 0.6;
  // ausgefranste Ränder
  float side = min(u, 1.0 - u);
  float fray = texture2D(uNoise, vec2(u * 0.7 + 0.13, p.y * 0.8)).b;
  float alpha = (0.5 + 0.5 * white) * smoothstep(0.0, 0.14, side + (fray - 0.5) * 0.12);
  alpha *= 1.0 - smoothstep(0.9, 1.0, s) * 0.5;
  col = applyAtmosphere(col, vWP);
  gl_FragColor = vec4(col, alpha);
}
`;

const PUFF_VERTEX = /* glsl */ `
${ENV_PARS}
attribute vec4 aSeed;
uniform vec3 uOrigin;
uniform float uSpread;
uniform float uRise;
uniform float uRate;
uniform float uSize;
varying float vAlpha;
varying vec2 vUv;
varying vec3 vWP;
void main() {
  float life = fract(uTime * uRate * (0.7 + aSeed.y * 0.6) + aSeed.z);
  vec3 c = uOrigin;
  vec2 dir = vec2(cos(aSeed.x), sin(aSeed.x));
  c.xz += dir * uSpread * (0.2 + life) * (0.5 + aSeed.y);
  c.y += uRise * (life * 1.6 - life * life) * (0.6 + aSeed.y * 0.8);
  c.x += uWind * life * 1.2;
  vWP = c;
  float size = uSize * (0.4 + life * 1.1) * (0.6 + aSeed.w * 0.8);
  vec4 mv = viewMatrix * vec4(c, 1.0);
  mv.xy += position.xy * size;
  gl_Position = projectionMatrix * mv;
  vAlpha = sin(life * 3.14159);
  vUv = uv;
}
`;

const PUFF_FRAGMENT = /* glsl */ `
${ENV_PARS}
${TOON_LIB}
uniform float uOpacity;
varying float vAlpha;
varying vec2 vUv;
varying vec3 vWP;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.35, 1.0, d)) * vAlpha * uOpacity;
  vec3 hemi = mix(uAmbientGround, uAmbientSky, 0.7);
  vec3 col = hemi * 0.95 + uSunColor * 0.45 * duskLight(vWP);
  col = applyAtmosphere(col, vWP);
  gl_FragColor = vec4(col, a);
}
`;

interface PuffSettings {
  count: number;
  spread: number;
  rise: number;
  rate: number;
  size: number;
  opacity: number;
}

export class Waterfall {
  readonly group = new Group();
  readonly sheet: Mesh;
  private readonly materials: Material[] = [];

  constructor(env: EnvLike, from: Vector3, to: Vector3, opts: WaterfallOptions = {}) {
    const width = opts.width ?? 4;
    const seed = opts.seed ?? 1;
    const detail = opts.detail ?? 1;
    this.group.name = 'waterfall';
    const sheetMat = new ShaderMaterial({
      uniforms: { ...env.uniforms, uLen: { value: Math.max(1, from.y - to.y) }, uWidth: { value: width } },
      vertexShader: SHEET_VERTEX,
      fragmentShader: SHEET_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      fog: false,
    });
    this.materials.push(sheetMat);
    this.sheet = new Mesh(buildFallGeometry(from, to, width, seed), sheetMat);
    this.sheet.name = 'waterfall-sheet';
    this.sheet.renderOrder = 3;
    this.group.add(this.sheet);

    if (opts.splash !== false) {
      const base = new Vector3(to.x, to.y + 0.2, to.z + Math.sign(to.z - from.z || 1) * 0.6);
      // Gischt: viele kleine, schnelle Spritzer
      this.addPuffs(env, base, seed + 1, {
        count: Math.round(70 * detail),
        spread: width * 0.55,
        rise: 2.6,
        rate: 0.55,
        size: 1.1,
        opacity: 0.55,
      });
      // Sprühnebel: wenige große, langsame Schwaden
      this.addPuffs(env, base, seed + 2, {
        count: Math.round(14 * detail),
        spread: width * 1.3,
        rise: 6,
        rate: 0.08,
        size: 5.5,
        opacity: 0.22,
      });
    }
  }

  private addPuffs(env: EnvLike, origin: Vector3, seed: number, p: PuffSettings): void {
    if (p.count <= 0) return;
    const r = mulberry32(seed);
    const quad = new PlaneGeometry(1, 1);
    const geo = new InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    const seeds = new Float32Array(p.count * 4);
    for (let k = 0; k < p.count; k++) seeds.set([r() * Math.PI * 2, r(), r(), r()], k * 4);
    geo.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = p.count;
    const mat = new ShaderMaterial({
      uniforms: {
        ...env.uniforms,
        uOrigin: { value: origin.clone() },
        uSpread: { value: p.spread },
        uRise: { value: p.rise },
        uRate: { value: p.rate },
        uSize: { value: p.size },
        uOpacity: { value: p.opacity },
      },
      vertexShader: PUFF_VERTEX,
      fragmentShader: PUFF_FRAGMENT,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.materials.push(mat);
    const mesh = new Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    mesh.name = 'waterfall-spray';
    this.group.add(mesh);
  }

  dispose(): void {
    this.group.traverse((obj) => {
      const mesh = obj as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}
