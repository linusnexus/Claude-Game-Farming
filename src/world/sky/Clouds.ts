// Anime-Wolken: große Kumulus-Haufen am Himmel, Wolkenbänder vor der Felswand des Schlossbergs und das Wolkenmeer
// in der Schlucht unter der Südkante.
// Jede Wolke besteht aus vielen weichen Kugeln (instanziert); Licht in Stufen, violette Schattenseiten,
// leuchtende Ränder im Gegenlicht – abends glühen sie orange-rosa.
import {
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { CLOUD_LEVEL, castlePlace, homeOrigin, rimZ, worldHeight } from '../../core/worldgen';
import { mulberry32 } from '../../core/rng';
import { ENV_PARS, TOON_LIB, type EnvLike } from '../materials/toon';
import type { QualitySettings } from '../quality';

/** Kantenlänge des Quadrats um die Kamera, über das die Himmelswolken ziehen */
const SKY_WRAP = 6400;

const PUFF_VERTEX = /* glsl */ `
${ENV_PARS}
attribute vec4 aCluster;
attribute vec2 aShape;
uniform vec4 uWrap;
uniform vec2 uDriftAxis;
varying vec3 vN;
varying vec3 vWP;
varying float vSeed;
varying float vH;
varying vec3 vCN;
void main() {
  vec3 p = position;
  float bump = texture2D(uNoise, normal.xy * 0.31 + normal.z * 0.17 + aCluster.xy * 0.0013).g;
  p *= 0.86 + 0.28 * bump;
  vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
  // flache Unterseite: alles unter dem Wolkenboden wird plattgedrückt
  if (wp.y < aShape.x) wp.y = aShape.x + (wp.y - aShape.x) * 0.12;
  vH = aShape.y > 0.0 ? clamp((wp.y - aShape.x) / aShape.y, 0.0, 1.0) : 1.0;
  vec2 c = aCluster.xy + uCloudOffset * uDriftAxis * aCluster.z;
  vec2 wrapped = uWrap.xy + mod(c - uWrap.xy, uWrap.zw);
  wp.xz += wrapped - aCluster.xy;
  vWP = wp.xyz;
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  // Normale der ganzen Wolke: die Kugeln werden zu einem zusammenhängenden Haufen schattiert
  vec3 center = vec3(wrapped.x, aShape.x + aShape.y * 0.42, wrapped.y);
  vCN = aShape.y > 0.0 ? normalize((wp.xyz - center) * vec3(1.0, 1.7, 1.25)) : vN;
  vSeed = aCluster.w;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CLOUD_LIGHT = /* glsl */ `
uniform float uFogScale;
vec3 cloudShade(vec3 n, vec3 wp, float shadeBias) {
  vec3 v = normalize(cameraPosition - wp);
  vec3 hemi = mix(uAmbientGround, uAmbientSky, n.y * 0.5 + 0.5);
  float ndl = dot(n, uSunDir) + shadeBias;
  float lit = smoothstep(-0.3, 0.3, ndl);
  // Anime-Stufen: drei klare Töne mit weichem Übergang
  lit = mix(lit, (smoothstep(0.26, 0.38, lit) + smoothstep(0.62, 0.74, lit)) * 0.5, 0.65);
  vec3 base = vec3(0.97);
  vec3 shadowCol = base * hemi * mix(vec3(1.0), uShadowTint * 1.7, 0.65) * 1.05;
  vec3 litCol = base * (hemi * 0.6 + uSunColor * 0.92);
  vec3 col = mix(shadowCol, litCol, lit);
  // flache, kühlere Unterseite
  col *= mix(vec3(0.74, 0.74, 0.86), vec3(1.0), smoothstep(-0.75, 0.15, n.y));
  // Silberrand und Durchleuchten zur Sonne
  float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.4);
  float toward = pow(clamp(dot(-v, uSunDir), 0.0, 1.0), 3.0);
  col += uSunColor * fres * (0.18 + 1.1 * toward) * 0.55;
  // Luftperspektive (bei Wolken schwächer, sie stehen im freien Himmel)
  vec3 dv = wp - cameraPosition;
  float d = length(dv);
  float f = 1.0 - exp(-d * uFogDensity * uFogScale);
  return mix(col, hazeColor(dv / max(d, 1e-3)), clamp(f, 0.0, 1.0));
}
`;

const PUFF_FRAGMENT = /* glsl */ `
${ENV_PARS}
${TOON_LIB}
${CLOUD_LIGHT}
varying vec3 vN;
varying vec3 vWP;
varying float vSeed;
varying float vH;
varying vec3 vCN;
void main() {
  vec3 n = normalize(mix(normalize(vN), normalize(vCN), 0.55));
  // feine Beulen
  vec4 nz = texture2D(uNoise, n.xy * 0.7 + n.z * 0.4 + vSeed * 0.37);
  n = normalize(n + (nz.rgb - 0.5) * 0.35);
  // unten im Haufen ist es dunkler (Tiefe), oben strahlend
  vec3 col = cloudShade(n, vWP, (vH - 0.45) * 0.5);
  col *= mix(vec3(0.8, 0.8, 0.92), vec3(1.0), smoothstep(0.0, 0.7, vH));
  gl_FragColor = vec4(col, 1.0);
}
`;

const SEA_VERTEX = /* glsl */ `
varying vec3 vWP;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SEA_FRAGMENT = /* glsl */ `
${ENV_PARS}
${TOON_LIB}
${CLOUD_LIGHT}
varying vec3 vWP;
float seaH(vec2 p) {
  vec2 q = p + vec2(uCloudOffset.x * 1.2, 0.0);
  return texture2D(uNoise, q * 0.0021).r * 0.65 + texture2D(uNoise, q * 0.0087 + 0.3).g * 0.35;
}
void main() {
  float e = 3.0;
  float h0 = seaH(vWP.xz);
  float hx = seaH(vWP.xz + vec2(e, 0.0));
  float hz = seaH(vWP.xz + vec2(0.0, e));
  vec3 n = normalize(vec3((h0 - hx) * 10.0, 1.0, (h0 - hz) * 10.0));
  vec3 col = cloudShade(n, vWP, 0.25 + (h0 - 0.5) * 0.4);
  gl_FragColor = vec4(col, 1.0);
}
`;

interface Puff {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  cx: number;
  cz: number;
  drift: number;
  seed: number;
  /** Wolkenboden (Weltkoordinate y) und Haufenhöhe; size 0 = ohne flachen Boden */
  base: number;
  size: number;
}

/** Anime-Kumulus: breiter, flacher Sockel, gewölbter Körper und eine Krone aus kleinen Buckeln */
function cumulus(r: () => number, cx: number, cy: number, cz: number, size: number, drift: number, out: Puff[]): void {
  const seed = r() * 100;
  const len = 1.1 + r() * 0.9;
  const height = size * (1.1 + r() * 0.5);
  const push = (x: number, y: number, z: number, rx: number, ry: number, rz: number): void => {
    out.push({ x, y, z, sx: rx, sy: ry, sz: rz, cx, cz, drift, seed, base: cy, size: height });
  };
  const nBase = 5 + Math.floor(r() * 4);
  for (let k = 0; k < nBase; k++) {
    const t = (k / (nBase - 1) - 0.5) * 2;
    const rad = size * (0.36 + 0.18 * r()) * (1 - 0.35 * Math.abs(t));
    push(cx + t * size * len + (r() - 0.5) * size * 0.3, cy + rad * 0.3, cz + (r() - 0.5) * size * 0.7, rad * 1.35, rad * 0.8, rad * 1.1);
  }
  const nBody = 6 + Math.floor(r() * 6);
  for (let k = 0; k < nBody; k++) {
    const t = (r() - 0.5) * 2;
    const central = 1 - Math.abs(t);
    const rad = size * (0.26 + 0.26 * central + 0.1 * r());
    push(cx + t * size * len * 0.75, cy + height * (0.3 + 0.38 * central) + r() * size * 0.1, cz + (r() - 0.5) * size * 0.6, rad * 1.05, rad * 0.95, rad);
  }
  const nTop = 5 + Math.floor(r() * 8);
  for (let k = 0; k < nTop; k++) {
    const t = (r() - 0.5) * 1.6;
    const central = 1 - Math.abs(t) / 0.8;
    const rad = size * (0.13 + 0.16 * r());
    push(cx + t * size * len * 0.6, cy + height * (0.62 + 0.4 * central) + r() * size * 0.12, cz + (r() - 0.5) * size * 0.5, rad, rad * 0.95, rad);
  }
}

function makeMaterial(env: EnvLike, wrap: Vector4, axis: [number, number], fogScale: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      ...env.uniforms,
      uWrap: { value: wrap },
      uDriftAxis: { value: new Vector2(axis[0], axis[1]) },
      uFogScale: { value: fogScale },
    },
    vertexShader: PUFF_VERTEX,
    fragmentShader: PUFF_FRAGMENT,
    fog: false,
  });
}

function puffMesh(puffs: Puff[], material: ShaderMaterial, detail: [number, number]): InstancedMesh {
  const geo = new SphereGeometry(1, detail[0], detail[1]);
  const mesh = new InstancedMesh(geo, material, puffs.length);
  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const s = new Vector3();
  const cluster = new Float32Array(puffs.length * 4);
  const shape = new Float32Array(puffs.length * 2);
  puffs.forEach((pf, k) => {
    m.compose(p.set(pf.x, pf.y, pf.z), q, s.set(pf.sx, pf.sy, pf.sz));
    mesh.setMatrixAt(k, m);
    cluster.set([pf.cx, pf.cz, pf.drift, pf.seed], k * 4);
    shape.set([pf.base, pf.size], k * 2);
  });
  geo.setAttribute('aCluster', new InstancedBufferAttribute(cluster, 4));
  geo.setAttribute('aShape', new InstancedBufferAttribute(shape, 2));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
}

export class Clouds {
  readonly group = new Group();
  private readonly materials: ShaderMaterial[] = [];
  private readonly skyMat: ShaderMaterial;
  private readonly deck: Mesh;

  constructor(env: EnvLike, seed: number, settings: QualitySettings) {
    this.group.name = 'clouds';
    const r = mulberry32(seed + 77);
    const detail: [number, number] = settings.clouds >= 20 ? [16, 12] : [12, 9];

    // Kumulus-Haufen am Himmel
    const sky: Puff[] = [];
    for (let c = 0; c < settings.clouds; c++) {
      const a = r() * Math.PI * 2;
      const dist = 600 + r() * 2400;
      const size = 60 + r() * 110;
      cumulus(r, Math.cos(a) * dist, 300 + r() * 260, Math.sin(a) * dist, size, 2.6, sky);
    }
    // Himmelswolken ziehen über ein Quadrat um die Kamera (update), so hat die ganze große Welt einen Himmel
    this.skyMat = makeMaterial(env, new Vector4(-SKY_WRAP / 2, -SKY_WRAP / 2, SKY_WRAP, SKY_WRAP), [1, 1], 0.45);
    this.materials.push(this.skyMat);
    const skyMesh = puffMesh(sky, this.skyMat, detail);
    skyMesh.name = 'sky-clouds';
    this.group.add(skyMesh);

    // Wolkenbänder vor der Felswand des Schlossbergs: ortsfest, hängen frei in der Luft vor der Klippe
    const band: Puff[] = [];
    const castle = castlePlace(seed);
    const bands = Math.max(4, Math.round(settings.clouds / 3));
    for (let c = 0; c < bands; c++) {
      const a = r() * Math.PI * 2;
      const dist = 300 + r() * 60;
      const y = castle.y * (0.42 + 0.26 * r());
      const size = 24 + r() * 30;
      const n = 6 + Math.floor(r() * 6);
      const seedC = r() * 100;
      const cx = castle.x + Math.cos(a) * dist;
      const cz = castle.z + Math.sin(a) * dist;
      // entlang der Felswand (tangential)
      const tx = -Math.sin(a);
      const tz = Math.cos(a);
      for (let k = 0; k < n; k++) {
        const t = (k / n - 0.5) * 2;
        const rad = size * (0.55 + 0.45 * (1 - Math.abs(t))) * (0.8 + 0.4 * r());
        const along = t * size * 2.6 + (r() - 0.5) * size;
        const out = (r() - 0.5) * size * 0.8;
        const x = cx + tx * along + Math.cos(a) * out;
        const z = cz + tz * along + Math.sin(a) * out;
        const py = y + (r() - 0.5) * size * 0.25;
        const sy = rad * 0.55;
        const rc = Math.hypot(x - castle.x, z - castle.z);
        // nur frei schwebend: nicht in der Klippe, nicht im Hang darunter
        if (rc < 210 || rc > 430 || py - sy < worldHeight(x, z, seed) + 4) continue;
        band.push({ x, y: py, z, sx: rad * 1.4, sy, sz: rad, cx, cz, drift: 0, seed: seedC, base: y - size * 0.35, size: size * 1.2 });
      }
    }
    const bandMat = makeMaterial(env, new Vector4(-1e5, -1e5, 2e5, 2e5), [0, 0], 0.45);
    this.materials.push(bandMat);
    const bandMesh = puffMesh(band, bandMat, detail);
    bandMesh.name = 'peak-clouds';
    this.group.add(bandMesh);

    // Wolkenmeer in der Schlucht unter der Südkante: dichte Bänke an der Klippe, weiter draußen lockerer
    const sea: Puff[] = [];
    const seaCount = Math.round(settings.clouds * 11);
    for (let k = 0; k < seaCount; k++) {
      const x = (r() - 0.5) * 520;
      const near = r() < 0.45;
      const z = rimZ(x) + (near ? 4 + r() * 40 : 30 + Math.pow(r(), 1.6) * 150);
      if (worldHeight(x, z, seed) > CLOUD_LEVEL - 2) continue;
      const rad = near ? 12 + r() * 18 : 16 + r() * 30;
      sea.push({
        x,
        y: CLOUD_LEVEL + (r() - 0.35) * 7 + (near ? 2 : 0),
        z,
        sx: rad * 1.5,
        sy: rad * 0.6,
        sz: rad * 1.1,
        cx: x,
        cz: z,
        drift: 1,
        seed: r() * 100,
        base: -1e5,
        size: 0,
      });
    }
    const seaMat = makeMaterial(env, new Vector4(-1000, -100000, 2000, 200000), [1.1, 0], 0.6);
    this.materials.push(seaMat);
    const seaMesh = puffMesh(sea, seaMat, [12, 9]);
    seaMesh.name = 'cloud-sea-puffs';
    this.group.add(seaMesh);

    // geschlossene Wolkendecke darunter
    const planeMat = new ShaderMaterial({
      uniforms: { ...env.uniforms, uFogScale: { value: 0.6 } },
      vertexShader: SEA_VERTEX,
      fragmentShader: SEA_FRAGMENT,
      fog: false,
    });
    this.materials.push(planeMat);
    // eine Decke unter der Welt (wandert mit der Kamera): sichtbar nur in Schluchten, Abgründen und hinter dem Weltrand
    const plane = new Mesh(new PlaneGeometry(20000, 20000, 1, 1), planeMat);
    plane.rotation.x = -Math.PI / 2;
    const o = homeOrigin();
    plane.position.set(-o.x, CLOUD_LEVEL - 4, -o.z);
    plane.name = 'cloud-sea';
    this.deck = plane;
    plane.frustumCulled = false;
    this.group.add(plane);
  }

  /** Himmelswolken um die Kamera legen (lokale Koordinaten) */
  update(x: number, z: number): void {
    (this.skyMat.uniforms.uWrap.value as Vector4).set(x - SKY_WRAP / 2, z - SKY_WRAP / 2, SKY_WRAP, SKY_WRAP);
    // die Wolkendecke unter der Welt reicht 10 km in jede Richtung – sie wandert mit
    this.deck.position.x = x;
    this.deck.position.z = z;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}
