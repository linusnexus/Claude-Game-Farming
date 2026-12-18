// Gebäude in der Welt: jedes Gebäude des Spielstands als Modell seiner Optik-Stufe auf seinem Grundriss.
// Gleiche Modelle teilen sich eine InstancedMesh (Hauptkörper im Anime-Material, Fenster/Laternen/Feuer im
// Leucht-Material). Baustellen zeigen Sockel und Gerüst, Ausbauten ein Gerüst um das Haus, Felder ihre Pflanzen
// in vier Wachstumsstufen (wiegen sich im Wind). Windmühlenflügel und Sägeblätter drehen sich; Rauch- und
// Lichtpunkte stehen für Partikel und Lichter bereit. Ferne Gebäude bekommen die sparsame Form.
import {
  Box3,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type BufferGeometry,
  Ray,
} from 'three';
import type { Game } from '../../core/game';
import { footprint } from '../../core/placement';
import type { Building } from '../../core/types';
import { HALF, TILE, worldHeight } from '../../core/worldgen';
import { BUILDINGS } from '../../data/buildings';
import { ENV_PARS, TOON_LIB, createToonMaterial, envUniforms, type EnvLike } from '../materials/toon';
import type { QualitySettings } from '../quality';
import {
  buildBuildingModel,
  buildConstructionSite,
  buildCropModel,
  buildScaffold,
  cropStage,
  fieldPlantSpots,
  tierFor,
  variantCount,
  type BuildingModel,
} from './BuildingFactory';
import type { Lod } from './kit';

/** Lage eines Gebäudes: Mitte des Grundrisses, Bodenhöhe, Drehung um y (Bogenmaß) */
export interface BuildingPlacement {
  x: number;
  y: number;
  z: number;
  rot: number;
}

/** Ab dieser Entfernung zur Kamera die sparsame Form, unterhalb von LOD_NEAR wieder die volle */
const LOD_FAR = 120;
const LOD_NEAR = 100;
const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);

/**
 * Bodenhöhe eines Gebäudes: höchster Geländepunkt unter dem Grundriss (Ecken und Kachelmitten), damit nichts
 * im Hang versinkt – die Stützmauer reicht nach unten. Kleine Deko sitzt auf der Mitte ihrer Kachel.
 */
export function buildingBase(b: Pick<Building, 'type' | 'i' | 'j' | 'rot'>, seed: number): number {
  const def = BUILDINGS[b.type];
  const [w, d] = def ? footprint(def, b.rot) : [1, 1];
  const x0 = (b.i - HALF) * TILE;
  const z0 = (b.j - HALF) * TILE;
  if (def?.category === 'decoration' && w * d === 1) return worldHeight(x0 + TILE / 2, z0 + TILE / 2, seed);
  let h = -Infinity;
  for (let a = 0; a <= w * 2; a++) for (let c = 0; c <= d * 2; c++) h = Math.max(h, worldHeight(x0 + (a * TILE) / 2, z0 + (c * TILE) / 2, seed));
  return h;
}

/** Lage eines Gebäudes in der Welt */
export function buildingPlacement(b: Pick<Building, 'type' | 'i' | 'j' | 'rot'>, seed: number): BuildingPlacement {
  const def = BUILDINGS[b.type];
  const [w, d] = def ? footprint(def, b.rot) : [1, 1];
  return { x: (b.i + w / 2 - HALF) * TILE, y: buildingBase(b, seed), z: (b.j + d / 2 - HALF) * TILE, rot: (-b.rot * Math.PI) / 2 };
}

/** Farbvariante eines Gebäudes (fest je Gebäude, Nachbarn unterscheiden sich) */
function variantOf(b: Building): number {
  const n = variantCount(b.type);
  return (Math.imul(b.id + 7, 2654435761) >>> 0) % n;
}

interface Entry {
  id: number;
  type: string;
  key: string;
  lod: Lod;
  site: boolean;
  upgrading: boolean;
  place: BuildingPlacement;
  matrix: Matrix4;
  model: BuildingModel | null;
  /** eigene Objekte in der Szene (Flügel, Baustelle, Gerüst) */
  parts: Object3D[];
  /** drehende Teile */
  anim: Object3D[];
  box: Box3;
}

interface Bucket {
  main: InstancedMesh;
  glow: InstancedMesh | null;
  capacity: number;
}

/** Leucht-Material: Glas spiegelt tagsüber den Himmel und leuchtet nachts warm; Laternen, Feuer, Kristalle */
export function createGlowMaterial(env: EnvLike): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: envUniforms(env),
    vertexShader: /* glsl */ `
      #include <common>
      #include <color_pars_vertex>
      attribute float aGlow;
      varying float vGlow;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        #include <color_vertex>
        #include <beginnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <project_vertex>
        vec4 wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vWorldPos = wp.xyz;
        vWorldNormal = transformNormalByInverseViewMatrix(transformedNormal, viewMatrix);
        vGlow = aGlow;
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <color_pars_fragment>
      ${ENV_PARS}
      ${TOON_LIB}
      varying float vGlow;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec3 base = vColor.rgb;
        vec3 n = normalize(vWorldNormal);
        vec3 v = normalize(cameraPosition - vWorldPos);
        float flick = 0.9 + 0.1 * sin(uTime * 7.0 + vWorldPos.x * 3.1 + vWorldPos.z * 2.3) * sin(uTime * 3.3 + vWorldPos.y * 5.0);
        vec3 col;
        if (vGlow < 0.999) {
          // Glas und Wasser: tagsüber Himmel im Spiegel, nachts warmes Licht hinter den meisten Fenstern
          float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.0);
          vec3 r = reflect(-v, n);
          vec3 sky = mix(uSkyHorizon, uSkyTop, clamp(r.y, 0.0, 1.0));
          vec3 day = toonShade(base, n, v, 1.0, 0.0) * 0.85 + sky * (0.16 + 0.5 * fres) * (1.0 - uNight * 0.75);
          float glint = pow(max(dot(r, uSunDir), 0.0), 40.0) * (1.0 - uNight);
          day += uSunColor * glint * 0.6;
          float on = step(0.25, vGlow) * smoothstep(0.3, 0.7, uNight + vGlow * 0.18);
          vec3 warm = mix(RGB(255, 200, 120), RGB(255, 150, 72), vGlow) * (2.3 + 0.9 * vGlow) * flick;
          col = mix(day, warm, on);
        } else if (vGlow < 1.5) {
          float on = smoothstep(0.15, 0.55, uNight);
          col = mix(base * (0.9 + 0.25 * max(dot(n, uSunDir), 0.0)), RGB(255, 206, 120) * 3.2 * flick, on);
        } else if (vGlow < 2.5) {
          float f = 0.5 + 0.5 * sin(uTime * 9.0 + vWorldPos.x * 7.0 + vWorldPos.z * 5.0);
          col = mix(RGB(255, 112, 36), RGB(255, 198, 90), f) * (1.7 + 1.3 * uNight) * flick;
        } else {
          float pulse = 0.78 + 0.22 * sin(uTime * 1.6 + vWorldPos.y * 2.0);
          col = RGB(140, 238, 255) * (1.3 + 1.9 * uNight) * pulse + RGB(255, 255, 255) * 0.25 * pow(1.0 - abs(dot(n, v)), 3.0);
        }
        col = applyAtmosphere(col, vWorldPos);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    vertexColors: true,
    fog: false,
    lights: false,
  });
}

export class BuildingLayer {
  readonly group = new Group();
  private readonly env: EnvLike;
  private readonly game: Game;
  private readonly fixedLod: Lod | null;
  private readonly shadows: boolean;
  private readonly material: ShaderMaterial;
  private readonly cropMaterial: ShaderMaterial;
  private readonly glowMaterial: ShaderMaterial;
  private readonly models = new Map<string, BuildingModel>();
  private readonly buckets = new Map<string, Bucket>();
  private readonly entries = new Map<number, Entry>();
  private readonly lodOf = new Map<number, Lod>();
  private readonly siteGeoms = new Map<string, BufferGeometry>();
  private readonly scaffoldGeoms = new Map<string, BufferGeometry>();
  private readonly cropGeoms = new Map<string, BufferGeometry>();
  private readonly cropBuckets = new Map<string, { mesh: InstancedMesh; capacity: number }>();
  private cropSig = '';
  private poll = 0;

  constructor(env: EnvLike, game: Game, quality: QualitySettings) {
    this.env = env;
    this.game = game;
    this.fixedLod = quality.treeLod === 1 ? 1 : null;
    this.shadows = quality.shadows > 0;
    this.group.name = 'buildings';
    this.material = createToonMaterial(env, { vertexColors: true, snow: true, rim: 0.7 });
    this.cropMaterial = createToonMaterial(env, { vertexColors: true, wind: 'grass', rim: 0.5 });
    this.glowMaterial = createGlowMaterial(env);
    this.sync();
  }

  /** Anzahl gezeigter Gebäude */
  get buildingCount(): number {
    return this.entries.size;
  }

  /** Anzahl gezeigter Feldpflanzen */
  get cropCount(): number {
    let n = 0;
    for (const b of this.cropBuckets.values()) n += b.mesh.count;
    return n;
  }

  /** Anzahl der Baugerüste (Neubau und Ausbau) */
  get scaffoldCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.site || e.upgrading) n++;
    return n;
  }

  /** Drehende Teile aller Gebäude (Windmühlenflügel, Sägeblätter) */
  get animated(): Object3D[] {
    const out: Object3D[] = [];
    for (const e of this.entries.values()) out.push(...e.anim);
    return out;
  }

  placementOf(id: number): BuildingPlacement | null {
    const e = this.entries.get(id);
    return e ? { ...e.place } : null;
  }

  /** Schlüssel des gezeigten Modells (Typ, Optik-Stufe, Variante, Detailstufe) */
  modelKeyOf(id: number): string | null {
    return this.entries.get(id)?.key ?? null;
  }

  /** Platz vor der Tür in Weltkoordinaten */
  doorOf(id: number): Vector3 | null {
    const e = this.entries.get(id);
    if (!e) return null;
    return (e.model?.door.clone() ?? new Vector3(0, 0, 2)).applyMatrix4(e.matrix);
  }

  /** Rauchende Schornsteine (fertige Gebäude) in Weltkoordinaten */
  smokeSources(): Vector3[] {
    const out: Vector3[] = [];
    for (const e of this.entries.values()) if (e.model) for (const p of e.model.smoke) out.push(p.clone().applyMatrix4(e.matrix));
    return out;
  }

  /** Laternen und Kristalle in Weltkoordinaten */
  lightSources(): Vector3[] {
    const out: Vector3[] = [];
    for (const e of this.entries.values()) if (e.model) for (const p of e.model.lights) out.push(p.clone().applyMatrix4(e.matrix));
    return out;
  }

  /** Nach Bauen, Ausbauen, Abreißen oder Drehen: Gebäude aus dem Spielstand übernehmen */
  sync(): void {
    const s = this.game.state;
    const seen = new Set<number>();
    let changed = false;
    for (const b of s.buildings) {
      const def = BUILDINGS[b.type];
      if (def?.tree) continue;
      seen.add(b.id);
      const place = buildingPlacement(b, s.seed);
      const lod = this.fixedLod ?? this.lodOf.get(b.id) ?? 0;
      const site = b.construction?.kind === 'build';
      const upgrading = b.construction?.kind === 'upgrade';
      const key = site ? `site|${b.type}` : `${b.type}|${tierFor(b.level)}|${variantOf(b)}|${lod}`;
      const old = this.entries.get(b.id);
      if (old && old.key === key && old.upgrading === upgrading && samePlace(old.place, place)) continue;
      if (old) this.dropParts(old);
      this.entries.set(b.id, this.makeEntry(b, key, lod, site, upgrading, place));
      changed = true;
    }
    for (const [id, e] of this.entries)
      if (!seen.has(id)) {
        this.dropParts(e);
        this.entries.delete(id);
        this.lodOf.delete(id);
        changed = true;
      }
    if (changed) this.rebuildInstances();
    this.syncCrops(changed);
  }

  /** Gebäude unter dem Strahl (nächster Treffer), sonst null */
  private readonly tmpRay = new Ray();
  private readonly tmpDir = new Vector3();
  private readonly tmpHit = new Vector3();

  pick(ray: Ray): number | null {
    let best = Infinity;
    let id: number | null = null;
    const hit = new Vector3();
    for (const e of this.entries.values()) {
      if (!ray.intersectBox(e.box, hit)) continue;
      const d = hit.distanceTo(ray.origin);
      if (d < best) {
        best = d;
        id = e.id;
      }
    }
    return id;
  }

  /**
   * Abstand von `from` bis zur ersten Gebäude-Hülle auf dem Weg nach `to` (Infinity = frei) – für die Kamera.
   * Begehbares (Platz, Wege), Felder und kleine Deko zählen nicht, ebenso eine Hülle, in der `from` selbst steht.
   */
  obstruction(from: Vector3, to: Vector3): number {
    const len = from.distanceTo(to);
    if (len === 0) return Infinity;
    const ray = this.tmpRay.set(from, this.tmpDir.subVectors(to, from).divideScalar(len));
    let best = Infinity;
    for (const e of this.entries.values()) {
      const def = BUILDINGS[e.type];
      if (!def || def.walkable || e.type === 'field' || e.type === 'path_dirt' || e.type === 'path_stone' || def.category === 'decoration') continue;
      if (e.box.containsPoint(from) || !ray.intersectBox(e.box, this.tmpHit)) continue;
      const d = this.tmpHit.distanceTo(from);
      if (d < len && d < best) best = d;
    }
    return best;
  }

  /** Jedes Bild: Flügel drehen; alle halbe Sekunde Felder und Detailstufe prüfen */
  update(dt: number, camera?: Vector3): void {
    const wind = this.env.uniforms.uWind.value;
    for (const e of this.entries.values())
      for (const o of e.anim) {
        if (o.name === 'sails') o.rotation.z -= dt * (0.45 + 1.3 * wind);
        else if (o.name === 'saw') o.rotation.z -= dt * 14;
      }
    this.poll += dt;
    if (this.poll < 0.5) return;
    this.poll = 0;
    this.syncCrops(false);
    if (camera && this.fixedLod === null) this.updateLod(camera);
  }

  dispose(): void {
    for (const e of this.entries.values()) this.dropParts(e);
    this.entries.clear();
    for (const b of this.buckets.values()) {
      b.main.dispose();
      b.glow?.dispose();
    }
    this.buckets.clear();
    for (const b of this.cropBuckets.values()) b.mesh.dispose();
    this.cropBuckets.clear();
    this.group.clear();
    for (const m of this.models.values()) {
      m.geometry.dispose();
      m.windows?.dispose();
      for (const a of m.animated) if (a instanceof Mesh) a.geometry.dispose();
    }
    this.models.clear();
    for (const g of [...this.siteGeoms.values(), ...this.scaffoldGeoms.values(), ...this.cropGeoms.values()]) g.dispose();
    this.siteGeoms.clear();
    this.scaffoldGeoms.clear();
    this.cropGeoms.clear();
    this.material.dispose();
    this.cropMaterial.dispose();
    this.glowMaterial.dispose();
  }

  // ——— intern ———

  private model(type: string, tier: number, variant: number, lod: Lod): BuildingModel {
    const key = `${type}|${tier}|${variant}|${lod}`;
    let m = this.models.get(key);
    if (!m) {
      m = buildBuildingModel(type, tier, variant, lod);
      this.models.set(key, m);
    }
    return m;
  }

  private makeEntry(b: Building, key: string, lod: Lod, site: boolean, upgrading: boolean, place: BuildingPlacement): Entry {
    const matrix = new Matrix4().compose(new Vector3(place.x, place.y, place.z), new Quaternion().setFromAxisAngle(UP, place.rot), ONE);
    const e: Entry = { id: b.id, type: b.type, key, lod, site, upgrading, place, matrix, model: null, parts: [], anim: [], box: new Box3() };
    const local = new Box3();
    if (site) {
      let g = this.siteGeoms.get(b.type);
      if (!g) this.siteGeoms.set(b.type, (g = buildConstructionSite(b.type)));
      this.addPart(e, new Mesh(g, this.material));
      local.copy(g.boundingBox!);
    } else {
      const model = this.model(b.type, tierFor(b.level), variantOf(b), lod);
      e.model = model;
      local.copy(model.geometry.boundingBox!);
      if (model.windows) local.union(model.windows.boundingBox!);
      for (const a of model.animated) {
        const clone = a.clone();
        if (clone instanceof Mesh) {
          clone.material = this.material;
          clone.castShadow = this.shadows;
        }
        const holder = new Group();
        holder.add(clone);
        this.addPart(e, holder);
        e.anim.push(clone);
      }
      if (upgrading) {
        const def = BUILDINGS[b.type];
        const [sw, sd] = def?.size ?? [2, 2];
        const w = Math.max(1, sw * TILE - 1.2);
        const d = Math.max(1, sd * TILE - 1.2);
        const h = Math.min(6, Math.max(2, model.height * 0.75));
        const sk = `${w}|${d}|${h.toFixed(1)}`;
        let g = this.scaffoldGeoms.get(sk);
        if (!g) this.scaffoldGeoms.set(sk, (g = buildScaffold(w, d, Number(h.toFixed(1)))));
        this.addPart(e, new Mesh(g, this.material));
      }
    }
    local.min.y = Math.max(local.min.y, -0.3);
    local.max.y = Math.max(local.max.y, 0.8);
    e.box.copy(local).applyMatrix4(matrix);
    return e;
  }

  private addPart(e: Entry, o: Object3D): void {
    o.matrixAutoUpdate = false;
    o.matrix.copy(e.matrix);
    o.matrixWorldNeedsUpdate = true;
    if (o instanceof Mesh) {
      o.castShadow = this.shadows;
      o.receiveShadow = true;
    }
    this.group.add(o);
    e.parts.push(o);
  }

  private dropParts(e: Entry): void {
    for (const o of e.parts) this.group.remove(o);
    e.parts = [];
    e.anim = [];
  }

  private bucket(key: string, model: BuildingModel, need: number): Bucket {
    const old = this.buckets.get(key);
    if (old && old.capacity >= need) return old;
    if (old) {
      this.group.remove(old.main);
      old.main.dispose();
      if (old.glow) {
        this.group.remove(old.glow);
        old.glow.dispose();
      }
    }
    const capacity = Math.ceil(Math.max(need, 2) * 1.5);
    const main = new InstancedMesh(model.geometry, this.material, capacity);
    main.castShadow = this.shadows;
    main.receiveShadow = true;
    main.name = `building-${key}`;
    main.count = 0;
    this.group.add(main);
    let glow: InstancedMesh | null = null;
    if (model.windows) {
      glow = new InstancedMesh(model.windows, this.glowMaterial, capacity);
      glow.name = `windows-${key}`;
      glow.count = 0;
      this.group.add(glow);
    }
    const b: Bucket = { main, glow, capacity };
    this.buckets.set(key, b);
    return b;
  }

  private rebuildInstances(): void {
    const groups = new Map<string, Entry[]>();
    for (const e of this.entries.values()) {
      if (!e.model) continue;
      let list = groups.get(e.key);
      if (!list) groups.set(e.key, (list = []));
      list.push(e);
    }
    for (const b of this.buckets.values()) {
      b.main.count = 0;
      if (b.glow) b.glow.count = 0;
    }
    for (const [key, list] of groups) {
      const b = this.bucket(key, list[0].model!, list.length);
      list.forEach((e, i) => {
        b.main.setMatrixAt(i, e.matrix);
        b.glow?.setMatrixAt(i, e.matrix);
      });
      for (const m of [b.main, b.glow]) {
        if (!m) continue;
        m.count = list.length;
        m.instanceMatrix.needsUpdate = true;
        m.computeBoundingSphere();
      }
    }
  }

  /** Pflanzen auf den Feldern neu setzen, wenn sich Sorte oder Wachstumsstufe geändert hat */
  private syncCrops(force: boolean): void {
    const fields: { e: Entry; crop: string; stage: number }[] = [];
    let sig = '';
    for (const b of this.game.state.buildings) {
      if (b.type !== 'field' || !b.crop) continue;
      const e = this.entries.get(b.id);
      if (!e || e.site) continue;
      const stage = cropStage(b.crop.growth);
      fields.push({ e, crop: b.crop.id, stage });
      sig += `${b.id}:${b.crop.id}:${stage}:${e.place.x},${e.place.z},${e.place.rot};`;
    }
    if (!force && sig === this.cropSig) return;
    this.cropSig = sig;
    const groups = new Map<string, Entry[]>();
    for (const f of fields) {
      const key = `${f.crop}:${f.stage}`;
      let list = groups.get(key);
      if (!list) groups.set(key, (list = []));
      list.push(f.e);
    }
    for (const b of this.cropBuckets.values()) b.mesh.count = 0;
    const def = BUILDINGS.field;
    const spots = fieldPlantSpots(def.size[0] * TILE, def.size[1] * TILE);
    const local = new Matrix4();
    const m = new Matrix4();
    const q = new Quaternion();
    const s = new Vector3();
    for (const [key, list] of groups) {
      const mesh = this.cropBucket(key, list.length * spots.length);
      let n = 0;
      for (const e of list)
        spots.forEach((p, i) => {
          const r = Math.sin((e.id * 31 + i) * 12.9898) * 43758.5453;
          const f = r - Math.floor(r);
          q.setFromAxisAngle(UP, f * Math.PI * 2);
          s.setScalar(0.85 + 0.3 * ((f * 7.31) % 1));
          local.compose(p, q, s);
          m.multiplyMatrices(e.matrix, local);
          mesh.setMatrixAt(n++, m);
        });
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  private cropBucket(key: string, need: number): InstancedMesh {
    const old = this.cropBuckets.get(key);
    if (old && old.capacity >= need) return old.mesh;
    if (old) {
      this.group.remove(old.mesh);
      old.mesh.dispose();
    }
    let g = this.cropGeoms.get(key);
    if (!g) {
      const [crop, stage] = key.split(':');
      this.cropGeoms.set(key, (g = buildCropModel(crop, Number(stage))));
    }
    const capacity = Math.ceil(Math.max(need, 25) * 1.5);
    const mesh = new InstancedMesh(g, this.cropMaterial, capacity);
    mesh.name = `crops-${key}`;
    mesh.receiveShadow = true;
    mesh.count = 0;
    this.group.add(mesh);
    this.cropBuckets.set(key, { mesh, capacity });
    return mesh;
  }

  /** Detailstufe nach Entfernung zur Kamera (mit Abstand zwischen Hin- und Rückweg) */
  private updateLod(camera: Vector3): void {
    let changed = false;
    for (const e of this.entries.values()) {
      if (e.site) continue;
      const d = Math.hypot(e.place.x - camera.x, e.place.y - camera.y, e.place.z - camera.z);
      const want: Lod = d > LOD_FAR ? 1 : d < LOD_NEAR ? 0 : e.lod;
      if (want !== e.lod) {
        this.lodOf.set(e.id, want);
        changed = true;
      }
    }
    if (changed) this.sync();
  }
}

function samePlace(a: BuildingPlacement, b: BuildingPlacement): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z && a.rot === b.rot;
}
