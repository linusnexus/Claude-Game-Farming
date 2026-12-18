// Die 3D-Welt: Renderer, Szene, Licht, Himmel, Wolken, Gelände, Gebirge, Wasser, Wald, Wiesen, Felsen,
// Kamera und Nachbearbeitung.
// Läuft in einer eigenen Bildschleife; im Spielmodus rückt sie auch die Spielzeit vor.
import { PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import type { Game } from '../core/game';
import { EPOCH, clockAt, type Clock } from '../core/clock';
import type { Season, WeatherKind } from '../core/types';
import { tileCenter, worldHeight } from '../core/worldgen';
import { clamp } from '../core/rng';
import { QUALITY, type Quality } from './quality';
import { Environment } from './env/Environment';
import { createNoiseTexture } from './materials/noiseTexture';
import { Sky } from './sky/Sky';
import { Clouds } from './sky/Clouds';
import { GroundPaint } from './terrain/GroundPaint';
import { Terrain } from './terrain/Terrain';
import { Mountains } from './terrain/Mountains';
import { CameraController } from './camera/CameraController';
import { PostFX } from './fx/PostFX';
import { Water } from './water/Water';
import { Waterfall } from './water/Waterfall';
import { Boulders } from './terrain/Boulders';
import { Forest } from './vegetation/Forest';
import { Grass } from './vegetation/Grass';
import { GroundDetails } from './vegetation/GroundDetails';
import { BuildingLayer } from './buildings/BuildingLayer';
import { VillagerLayer } from './characters/VillagerLayer';
import { Bridge } from './terrain/Bridge';
import { Castle } from './scenery/Castle';

export type ViewMode = 'play' | 'intro' | 'backdrop';

export interface DevOverrides {
  /** feste Uhrzeit (Stunde mit Nachkommastellen) – nur Anzeige */
  hour?: number;
  /** feste Jahreszeit – nur Anzeige */
  season?: Season;
  /** festes Wetter – nur Anzeige */
  weather?: WeatherKind;
}

export interface WorldViewOptions {
  quality: Quality;
  dev?: DevOverrides;
}

export interface SelectHit {
  kind: 'tile' | 'building' | 'tree' | 'rock' | 'villager' | 'animal' | 'species';
  i: number;
  j: number;
  id?: number | string;
}

export interface ViewInfo {
  quality: Quality;
  frames: number;
  fps: number;
  triangles: number;
  calls: number;
  mode: ViewMode;
  hour: number;
  season: Season;
  /** gezeigte Bäume und Felsen des Spielstands, Bodendetails (Blumen, Büsche, …) */
  trees: number;
  rocks: number;
  details: number;
  /** gezeigte Gebäude (Baustellen eingeschlossen) */
  buildings: number;
  /** sichtbare Bewohner (draußen, in Sichtweite) */
  villagers: number;
  /** alte Brücke: 'broken' vor, 'repaired' nach der Reparatur */
  bridge: 'broken' | 'repaired' | null;
  /** das Schloss auf dem Bergkamm: Hofmitte und Höhe der Turmspitze (Welteinheiten) */
  castle: { x: number; y: number; z: number; top: number } | null;
}

/** Spielzeit gilt als ruhig, wenn sie alle 250 ms fortgeschrieben wird */
const TICK_MS = 250;
const READY_FRAMES = 3;

export class WorldView {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly env: Environment;
  readonly cam: CameraController;
  readonly game: Game;
  quality: Quality;
  mode: ViewMode = 'play';
  ready = false;
  frames = 0;
  dev: DevOverrides;

  private readonly canvas: HTMLCanvasElement;
  private readonly paint = new GroundPaint();
  private readonly sky: Sky;
  private terrain: Terrain | null = null;
  private mountains: Mountains | null = null;
  private clouds: Clouds | null = null;
  private water: Water | null = null;
  private falls: Waterfall[] = [];
  private forest: Forest | null = null;
  private grass: Grass | null = null;
  private details: GroundDetails | null = null;
  private boulders: Boulders | null = null;
  private buildings: BuildingLayer | null = null;
  private villagers: VillagerLayer | null = null;
  private bridge: Bridge | null = null;
  private castle: Castle | null = null;
  /** Spielstand hat sich geändert: beim nächsten Bild nachziehen */
  private dirty = { trees: false, rocks: false, details: false, paint: false, buildings: false, villagers: false };
  private readonly unsubscribe: () => void;
  private post: PostFX | null = null;
  private raf = 0;
  private running = false;
  private lastFrame = 0;
  private lastTick = 0;
  private fps = 60;
  private clock: Clock;
  private readonly selectListeners = new Set<(hit: SelectHit) => void>();
  private readonly readyListeners = new Set<() => void>();
  private readonly resizeObserver: ResizeObserver | null = null;
  private orbit = 0;

  constructor(canvas: HTMLCanvasElement, game: Game, opts: WorldViewOptions) {
    this.canvas = canvas;
    this.game = game;
    this.quality = opts.quality;
    this.dev = opts.dev ?? {};
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.autoClear = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.camera = new PerspectiveCamera(45, 1, 0.5, 14000);
    this.env = new Environment({ noise: createNoiseTexture() });
    this.clock = this.clockFor(Date.now());

    this.sky = new Sky(this.env);
    this.scene.add(this.sky.mesh);
    this.scene.add(this.env.sunLight, this.env.sunLight.target);
    this.paint.fromWorld(game.map, game.state);

    const seed = game.state.seed;
    const [sx, sz] = tileCenter(game.map.start.i, game.map.start.j);
    this.cam = new CameraController(this.camera, {
      target: new Vector3(sx, worldHeight(sx, sz, seed), sz),
      distance: 78,
      yaw: -0.55,
      pitch: 0.62,
      groundHeight: (x, z) => worldHeight(x, z, seed),
    });
    this.cam.attach(canvas);

    this.unsubscribe = game.events.on((e) => {
      switch (e.type) {
        case 'treeAdded':
        case 'treeRemoved':
          this.dirty.trees = this.dirty.details = true;
          this.villagers?.markDirty(false);
          break;
        case 'treeChanged':
          this.dirty.trees = true;
          break;
        case 'rockRemoved':
          this.dirty.rocks = this.dirty.details = true;
          this.villagers?.markDirty(false);
          break;
        case 'buildingPlaced':
        case 'buildingChanged':
        case 'buildingRemoved':
          // Bäume auch: die Dorflinde wächst mit dem Platz
          this.dirty.paint = this.dirty.details = this.dirty.buildings = this.dirty.trees = true;
          this.villagers?.markDirty(true);
          break;
        case 'villagerArrived':
        case 'villagerChanged':
          this.dirty.villagers = true;
          break;
      }
    });

    this.buildQualityDependent();
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }
  }

  // ——— öffentliche Steuerung ———

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.disposeQualityDependent();
    this.buildQualityDependent();
    this.resize();
  }

  setMode(m: ViewMode): void {
    this.mode = m;
    this.cam.limits = m === 'play';
  }

  /** Kamera sanft auf eine Kachel ausrichten */
  focusOn(i: number, j: number, dist?: number): void {
    const [x, z] = tileCenter(i, j);
    const y = worldHeight(x, z, this.game.state.seed);
    this.cam.flyTo(new Vector3(x, Math.max(0, y), z), dist ?? Math.min(this.cam.distance, 60), undefined, undefined, 1.0);
  }

  /** Auswahl in der Welt (Kachel, Gebäude, …) – Treffer liefert die Interaktions-Schicht */
  onSelect(cb: (hit: SelectHit) => void): () => void {
    this.selectListeners.add(cb);
    return () => this.selectListeners.delete(cb);
  }

  onReady(cb: () => void): () => void {
    if (this.ready) cb();
    else this.readyListeners.add(cb);
    return () => this.readyListeners.delete(cb);
  }

  info(): ViewInfo {
    return {
      quality: this.quality,
      frames: this.frames,
      fps: Math.round(this.fps),
      triangles: this.renderer.info.render.triangles,
      calls: this.renderer.info.render.calls,
      mode: this.mode,
      hour: Math.round(this.clock.hourF * 100) / 100,
      season: this.env.season,
      trees: this.forest?.treeCount ?? 0,
      rocks: this.boulders?.rockCount ?? 0,
      details: this.details?.instanceCount ?? 0,
      buildings: this.buildings?.buildingCount ?? 0,
      villagers: this.villagers?.visibleCount ?? 0,
      bridge: this.bridge ? (this.bridge.repaired ? 'repaired' : 'broken') : null,
      castle: this.castle ? { x: this.castle.site.x, y: this.castle.site.y, z: this.castle.site.z, top: this.castle.site.y + this.castle.height } : null,
    };
  }

  dispose(): void {
    this.stop();
    this.unsubscribe();
    this.resizeObserver?.disconnect();
    this.cam.detach();
    this.disposeQualityDependent();
    this.sky.dispose();
    this.paint.dispose();
    this.env.uniforms.uNoise.value?.dispose();
    this.renderer.dispose();
  }

  // ——— intern ———

  private buildQualityDependent(): void {
    const s = QUALITY[this.quality];
    const seed = this.game.state.seed;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.renderer.setPixelRatio(Math.min(dpr, s.dpr));
    const light = this.env.sunLight;
    light.castShadow = s.shadows > 0;
    this.renderer.shadowMap.enabled = s.shadows > 0;
    if (s.shadows > 0) {
      light.shadow.mapSize.set(s.shadows, s.shadows);
      light.shadow.bias = -0.0006;
      light.shadow.normalBias = 0.06;
      light.shadow.radius = 2.5;
    }
    light.shadow.map?.dispose();
    light.shadow.map = null;

    this.mountains = new Mountains(this.env, seed, s.mountainSegments);
    this.terrain = new Terrain(this.env, seed, this.paint.texture, s.terrainStep);
    this.clouds = new Clouds(this.env, seed, s);
    this.scene.add(this.mountains.mesh, this.terrain.mesh, this.clouds.group);
    // Fluss, See, Wasserfall an der Nordklippe und Überlauf über die Südkante ins Wolkenmeer
    const map = this.game.map;
    this.water = new Water(this.env, map, s.waterDetail);
    const wf = map.waterfall;
    const sf = map.southFall;
    this.falls = [
      new Waterfall(this.env, new Vector3(wf.x, wf.top, wf.topZ), new Vector3(wf.x, wf.bottom, wf.bottomZ), {
        width: wf.width,
        seed,
        detail: s.waterDetail,
      }),
      new Waterfall(this.env, new Vector3(sf.x, sf.top, sf.z), new Vector3(sf.x, -45, sf.z + 6), {
        width: sf.width,
        seed,
        detail: s.waterDetail,
        splash: false,
      }),
    ];
    this.scene.add(this.water.group, ...this.falls.map((f) => f.group));
    // Wald (Spielstand und Hänge), Gras, Blumen und andere Bodendetails, Felsen
    this.forest = new Forest(this.env, this.game, s);
    this.grass = new Grass(this.env, map, this.paint, s);
    this.details = new GroundDetails(this.env, this.game, this.paint, s);
    this.boulders = new Boulders(this.env, this.game, s);
    this.scene.add(this.forest.group, this.grass.mesh, this.details.group, this.boulders.group);
    // Gebäude, Baustellen, Feldpflanzen
    this.buildings = new BuildingLayer(this.env, this.game, s);
    this.scene.add(this.buildings.group);
    // Bewohner mit Tagesablauf (finden Türen und Arbeitsplätze über die Gebäude-Ebene), alte Brücke
    this.villagers = new VillagerLayer(this.env, this.game, this.buildings, s);
    this.bridge = new Bridge(this.env, map, s);
    this.bridge.sync(this.bridgeRepaired());
    this.castle = new Castle(this.env, s, map);
    this.scene.add(this.villagers.group, this.bridge.group, this.castle.group);
    this.post = new PostFX(this.renderer, this.scene, this.camera, this.quality);
  }

  private disposeQualityDependent(): void {
    for (const part of [this.terrain, this.mountains]) {
      if (!part) continue;
      this.scene.remove(part.mesh);
      part.dispose();
    }
    if (this.clouds) {
      this.scene.remove(this.clouds.group);
      this.clouds.dispose();
    }
    if (this.water) {
      this.scene.remove(this.water.group);
      this.water.dispose();
    }
    for (const f of this.falls) {
      this.scene.remove(f.group);
      f.dispose();
    }
    for (const part of [this.forest, this.details, this.boulders, this.buildings, this.villagers, this.bridge, this.castle]) {
      if (!part) continue;
      this.scene.remove(part.group);
      part.dispose();
    }
    if (this.grass) {
      this.scene.remove(this.grass.mesh);
      this.grass.dispose();
    }
    this.forest = null;
    this.grass = null;
    this.details = null;
    this.boulders = null;
    this.buildings = null;
    this.villagers = null;
    this.bridge = null;
    this.castle = null;
    this.water = null;
    this.falls = [];
    this.post?.dispose();
    this.terrain = null;
    this.mountains = null;
    this.clouds = null;
    this.post = null;
  }

  /** Änderungen am Spielstand (Bäume, Felsen, Gebäude) in die Szene übernehmen */
  private syncWorld(): void {
    const d = this.dirty;
    if (d.paint) {
      this.paint.fromWorld(this.game.map, this.game.state);
      d.paint = false;
    }
    if (d.trees) {
      this.forest?.sync();
      d.trees = false;
    }
    if (d.rocks) {
      this.boulders?.sync();
      d.rocks = false;
    }
    if (d.details) {
      this.details?.syncTrees();
      d.details = false;
    }
    if (d.buildings) {
      this.buildings?.sync();
      d.buildings = false;
    }
    if (d.villagers) {
      this.villagers?.sync();
      d.villagers = false;
    }
    this.bridge?.sync(this.bridgeRepaired());
  }

  private bridgeRepaired(): boolean {
    return (this.game.state.flags.bridge ?? 0) > 0;
  }

  private resize(): void {
    const w = Math.max(1, this.canvas.clientWidth || this.canvas.width);
    const h = Math.max(1, this.canvas.clientHeight || this.canvas.height);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Hochformat (Handy): etwas weiteres Sichtfeld
    this.camera.fov = w < h ? 58 : 45;
    this.camera.updateProjectionMatrix();
    this.post?.setSize(w, h);
  }

  private clockFor(ms: number): Clock {
    let c = clockAt(ms);
    if (this.dev.hour !== undefined) c = clockAt(EPOCH + (c.day * 1440 + clamp(this.dev.hour, 0, 23.99) * 60) * 1000);
    if (this.dev.weather) c = { ...c, weather: this.dev.weather, nextWeather: this.dev.weather };
    return c;
  }

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = clamp((now - this.lastFrame) / 1000, 0, 0.1);
    this.lastFrame = now;
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
    const nowMs = Date.now();
    if (this.mode === 'play' && !this.game.readOnly && nowMs - this.lastTick >= TICK_MS) {
      this.lastTick = nowMs;
      this.game.tick(nowMs);
    }
    this.clock = this.clockFor(nowMs);
    const lockSeason = this.dev.season ?? (this.mode === 'intro' ? 0 : undefined);
    this.env.update(this.clock, dt, { lockSeason });
    this.syncWorld();
    this.forest?.update();
    this.buildings?.update(dt, this.camera.position);
    this.villagers?.update(dt, this.clock, this.camera.position);
    this.castle?.update(dt, this.clock);
    if (this.mode === 'backdrop' && !this.cam.isFlying) {
      this.orbit += dt * 0.03;
      this.cam.rotateBy(dt * 0.03, 0);
    }
    this.cam.update(dt);
    this.env.aimShadow(this.cam.target, clamp(this.cam.distance * 0.95, 32, 130));
    this.sky.update(this.env, this.camera.position, this.clock.dayFraction);
    if (this.post) {
      // nachts etwas mehr Belichtung, damit das Dorf erkennbar bleibt
      this.post.exposure = 1 + this.env.uniforms.uNight.value * 0.35;
      this.post.render(dt);
    }
    this.frames++;
    if (!this.ready && this.frames >= READY_FRAMES) {
      this.ready = true;
      for (const cb of [...this.readyListeners]) cb();
      this.readyListeners.clear();
    }
  };
}
