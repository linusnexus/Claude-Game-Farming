// Die 3D-Welt: Renderer, Szene, Licht, Himmel, Wolken, Gelände, Gebirge, Wasser, Wald, Wiesen, Felsen,
// Kamera und Nachbearbeitung.
// Läuft in einer eigenen Bildschleife; im Spielmodus rückt sie auch die Spielzeit vor.
import { PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import type { Game } from '../core/game';
import { EPOCH, clockAt, type Clock } from '../core/clock';
import type { Season, WeatherKind } from '../core/types';
import { homeOrigin, rimZ, tileCenter, worldHeight } from '../core/worldgen';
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
import { ResolutionScaler } from './fx/ResolutionScaler';
import { Water } from './water/Water';
import { Waterfall } from './water/Waterfall';
import { Boulders } from './terrain/Boulders';
import { Forest } from './vegetation/Forest';
import { Grass } from './vegetation/Grass';
import { GroundDetails } from './vegetation/GroundDetails';
import { BuildingLayer } from './buildings/BuildingLayer';
import { VillagerLayer } from './characters/VillagerLayer';
import { Bridge } from './terrain/Bridge';
import { Castle, castleCovers, castleSite } from './scenery/Castle';
import { MASK_CHUNKS, WorldStreaming } from './streaming/WorldStreaming';
import { CHUNK } from '../core/worldmap/WorldGen';
import { InputSource, type InputState } from './input/InputState';
import { FollowCamera } from './camera/FollowCamera';
import { PlayerController } from './player/PlayerController';
import { PlayerAvatar } from './player/PlayerAvatar';
import { PLAYER_RADIUS, VillageGround, landingSpot } from './player/collision';
import { findInteraction, nearbyInteractions, performInteraction, type Interaction } from './interact/Interactions';
import { BuildMode } from './interact/BuildMode';

export type ViewMode = 'play' | 'intro' | 'backdrop';
/** wer die Kamera führt: die Spielfigur (Third-Person) oder die freie Übersichts-Kamera (Dev, Bildschirmfotos) */
export type ControlMode = 'player' | 'free';

export interface DevOverrides {
  /** feste Uhrzeit (Stunde mit Nachkommastellen) – nur Anzeige */
  hour?: number;
  /** feste Jahreszeit – nur Anzeige */
  season?: Season;
  /** festes Wetter – nur Anzeige */
  weather?: WeatherKind;
  /** feste Renderauflösung (keine dynamische Anpassung) – für Tests und Bildschirmfotos */
  fixedResolution?: boolean;
}

export interface WorldViewOptions {
  quality: Quality;
  dev?: DevOverrides;
  control?: ControlMode;
}

export interface PlayerInfo {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  control: ControlMode;
  camera: 'follow' | 'build';
  /** Kamera-Abstand zum Blickpunkt */
  cameraDistance: number;
  prompt: string | null;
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
  player: PlayerInfo;
}

/** Spielzeit gilt als ruhig, wenn sie alle 250 ms fortgeschrieben wird */
const TICK_MS = 250;
const READY_FRAMES = 3;
/** so oft wird die Umgebung der Figur nach Zielen für die Aktionstaste abgesucht */
const SCAN_EVERY = 0.12;
/** Ausholen bis zum Treffer (Fällen, Abbauen) */
const HIT_DELAY = 0.42;
const STILL: InputState = { move: { x: 0, y: 0 }, run: false, jump: false, look: { x: 0, y: 0 }, zoom: 0, pan: { x: 0, y: 0 }, action: false, build: false };

export class WorldView {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly env: Environment;
  readonly cam: CameraController;
  readonly game: Game;
  /** Tastatur, Maus und Touch der Spielfigur (der Joystick der Oberfläche schreibt hier hinein) */
  readonly input = new InputSource();
  readonly ground: VillageGround;
  readonly player: PlayerController;
  readonly follow: FollowCamera;
  /** Bau-Modus: Geist, Auswahl, Ausbauen, Versetzen, Abreißen */
  readonly build: BuildMode;
  control: ControlMode;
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
  /** große Welt: nachgeladene Blöcke um die Figur */
  private streaming: WorldStreaming | null = null;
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
  private dirty = { trees: false, rocks: false, details: false, paint: false, buildings: false, villagers: false, ground: false };
  private readonly unsubscribe: () => void;
  private post: PostFX | null = null;
  /** passt die Renderauflösung an die Bildrate an: so scharf wie möglich, aber flüssig */
  private scaler: ResolutionScaler | null = null;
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
  private readonly avatar: PlayerAvatar;
  private interaction: Interaction | null = null;
  private scan = 0;
  private pendingHit: { it: Interaction; t: number } | null = null;
  private groundKey = '';
  private readonly promptListeners = new Set<(it: Interaction | null) => void>();
  private readonly feedbackListeners = new Set<(text: string) => void>();
  private readonly cameraModeListeners = new Set<(mode: 'follow' | 'build') => void>();
  private buildRefresh = false;
  private readonly detachBuildInput: () => void;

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

    // Spielfigur: Boden mit Hindernissen, Steuerung, Modell, Verfolger-Kamera
    this.ground = new VillageGround(game);
    this.groundKey = this.groundState();
    const ps = game.state.player;
    this.player = new PlayerController(this.ground, ps);
    this.follow = new FollowCamera(this.camera, {
      groundHeight: (x, z) => this.ground.heightAt(x, z),
      yaw: ps.heading + Math.PI,
      pitch: 0.3,
      distance: 6.5,
    });
    this.avatar = new PlayerAvatar(this.env, ps.appearance, QUALITY[this.quality].shadows > 0);
    this.scene.add(this.avatar.mesh);
    this.control = opts.control ?? (game.readOnly ? 'free' : 'player');
    this.build = new BuildMode(game, {
      camera: this.camera,
      viewport: () => ({ w: this.canvas.clientWidth || this.canvas.width, h: this.canvas.clientHeight || this.canvas.height }),
      pickBuilding: (ray) => this.buildings?.pick(ray) ?? null,
      placementOf: (id) => this.buildings?.placementOf(id) ?? null,
      groundHeight: (x, z) => worldHeight(x, z, seed),
    });
    this.scene.add(this.build.group);
    this.detachBuildInput = this.attachBuildInput(canvas);
    this.applyControl();

    const unsubChange = game.subscribe(() => {
      this.buildRefresh = true;
    });
    const unsubEvents = game.events.on((e) => {
      switch (e.type) {
        case 'treeAdded':
        case 'treeRemoved':
          this.dirty.trees = this.dirty.details = this.dirty.ground = true;
          this.villagers?.markDirty(false);
          break;
        case 'treeChanged':
          this.dirty.trees = true;
          break;
        case 'rockRemoved':
          this.dirty.rocks = this.dirty.details = this.dirty.ground = true;
          this.villagers?.markDirty(false);
          break;
        case 'buildingPlaced':
        case 'buildingChanged':
        case 'buildingRemoved':
          // Bäume auch: die Dorflinde wächst mit dem Platz
          this.dirty.paint = this.dirty.details = this.dirty.buildings = this.dirty.trees = this.dirty.ground = true;
          this.villagers?.markDirty(true);
          break;
        case 'villagerArrived':
        case 'villagerChanged':
          this.dirty.villagers = true;
          break;
      }
    });
    this.unsubscribe = () => {
      unsubChange();
      unsubEvents();
    };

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

  /**
   * Schnellreise: die Figur an den nächsten begehbaren Platz bei (gx, gz) in Weltkoordinaten setzen.
   * false, wenn im Umkreis von 3 km nichts begehbar ist (z. B. mitten im Meer weit hinter der Grenze).
   */
  travelTo(gx: number, gz: number, face?: { x: number; z: number }): boolean {
    const o = homeOrigin();
    const spot = landingSpot(this.ground, { x: gx - o.x, z: gz - o.z }, PLAYER_RADIUS);
    if (!spot) return false;
    // mit `face` blickt die Figur (und die Kamera hinter ihr) in diese Richtung, etwa am Strand aufs Meer
    const heading = face ? Math.atan2(face.x, face.z) : undefined;
    this.player.moveTo(spot.x, spot.z, heading);
    if (face) this.follow.yaw = Math.atan2(-face.x, -face.z);
    return true;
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
    this.applyControl();
  }

  /** Third-Person (Figur) oder freie Kamera; außerhalb des Spielmodus führt immer die freie Kamera */
  setControl(c: ControlMode): void {
    if (c === this.control) return;
    this.control = c;
    if (c === 'free') {
      // freie Kamera dort übernehmen, wo die Verfolger-Kamera gerade steht
      const off = this.camera.position.clone().sub(this.follow.pivot);
      const d = Math.max(4, off.length());
      this.cam.jumpTo(this.follow.pivot.clone(), d, Math.atan2(off.x, off.z), Math.asin(Math.max(-1, Math.min(1, off.y / d))));
    }
    this.applyControl();
  }

  /** Ziel der Aktionstaste hat sich geändert (null = nichts in Reichweite) */
  onPrompt(cb: (it: Interaction | null) => void): () => void {
    this.promptListeners.add(cb);
    cb(this.interaction);
    return () => this.promptListeners.delete(cb);
  }

  /** Third-Person oder Bau-Übersicht gewechselt */
  onCameraMode(cb: (mode: 'follow' | 'build') => void): () => void {
    this.cameraModeListeners.add(cb);
    return () => this.cameraModeListeners.delete(cb);
  }

  /** Bau-Übersicht ein- oder ausschalten (Knopf der Oberfläche) */
  setBuildMode(on: boolean): void {
    if ((this.follow.mode === 'build') === on) return;
    this.follow.setMode(on ? 'build' : 'follow');
    this.applyBuildMode();
  }

  /** kurze Rückmeldung, wenn eine Aktion nicht geht („Der Baum ist noch zu jung.“) */
  onFeedback(cb: (text: string) => void): () => void {
    this.feedbackListeners.add(cb);
    return () => this.feedbackListeners.delete(cb);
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
      player: {
        x: this.player.position.x,
        y: this.player.position.y,
        z: this.player.position.z,
        heading: this.player.heading,
        speed: this.player.speed,
        control: this.control,
        camera: this.follow.mode,
        cameraDistance: this.camera.position.distanceTo(this.follow.pivot),
        prompt: this.interaction?.label ?? null,
      },
    };
  }

  dispose(): void {
    this.stop();
    this.unsubscribe();
    this.resizeObserver?.disconnect();
    this.cam.detach();
    this.input.detach();
    this.detachBuildInput();
    this.scene.remove(this.build.group);
    this.build.dispose();
    this.scene.remove(this.avatar.mesh);
    this.avatar.dispose();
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
    if (this.dev.fixedResolution) {
      // Tests und Bildschirmfotos: feste, gerätegenaue Auflösung (Software-Renderer der Tests wäre sonst zu langsam)
      this.renderer.setPixelRatio(Math.min(dpr, s.dpr));
      this.scaler = null;
    } else {
      // mindestens doppelte Auflösung (auch auf Bildschirmen mit Pixelverhältnis 1: wirkt wie Supersampling);
      // wird es zu langsam, regelt die dynamische Auflösung stufenweise herunter
      const max = Math.max(Math.min(dpr, s.dpr), Math.min(2, s.dpr));
      this.renderer.setPixelRatio(max);
      this.scaler = new ResolutionScaler({ max, min: s.minDpr, target: s.targetFps });
    }
    const light = this.env.sunLight;
    light.castShadow = s.shadows > 0;
    this.avatar.mesh.castShadow = s.shadows > 0;
    this.renderer.shadowMap.enabled = s.shadows > 0;
    if (s.shadows > 0) {
      light.shadow.mapSize.set(s.shadows, s.shadows);
      light.shadow.bias = -0.0006;
      light.shadow.normalBias = 0.06;
      light.shadow.radius = 2.5;
    }
    light.shadow.map?.dispose();
    light.shadow.map = null;

    this.terrain = new Terrain(this.env, seed, this.paint.texture, s.terrainStep);
    this.clouds = new Clouds(this.env, seed, s);
    this.scene.add(this.terrain.mesh, this.clouds.group);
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
    // große Welt: Blöcke um die Figur (Gelände, Wald, Wasser); das Ferngelände taucht unter geladenen Blöcken ab
    const origin = homeOrigin();
    const site = castleSite(map);
    this.streaming = new WorldStreaming({
      env: this.env,
      quality: s,
      seed,
      origin,
      height: (x, z) => worldHeight(x, z, seed),
      skipTrees: (x, z) =>
        (Math.abs(x) < 80 && Math.abs(z) < 80) || (Math.hypot(x, z) < 560 && z < rimZ(x) - 4) || castleCovers(site, x, z),
      trees: this.forest,
      water: true,
    });
    this.mountains = new Mountains(this.env, seed, s.mountainSegments, { texture: this.streaming.mask, origin, corner: this.streaming.maskCorner, span: MASK_CHUNKS * CHUNK });
    this.scene.add(this.streaming.group, this.mountains.mesh);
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
    if (this.streaming) {
      this.scene.remove(this.streaming.group);
      this.streaming.dispose();
      this.streaming = null;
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
    // Boden der Figur: nach Bauen, Fällen, Abbauen, Freischalten und Brücken-Reparatur neu einlesen
    const key = this.groundState();
    if (d.ground || key !== this.groundKey) {
      this.ground.refresh();
      this.groundKey = key;
      d.ground = false;
      // steckt die Figur jetzt fest (Gebäude auf ihrem Platz), an den nächsten freien Platz
      const p = this.player.position;
      this.player.moveTo(p.x, p.z);
      this.scan = 0;
    }
  }

  private groundState(): string {
    return `${this.game.state.regions.length}|${this.bridgeRepaired() ? 1 : 0}`;
  }

  /** Eingaben an Figur oder freie Kamera hängen */
  private applyControl(): void {
    const player = this.mode === 'play' && this.control === 'player';
    if (player) {
      this.cam.detach();
      this.input.attach(this.canvas);
    } else {
      this.input.detach();
      this.cam.attach(this.canvas);
      if (this.camera.near !== 0.5) {
        this.camera.near = 0.5;
        this.camera.updateProjectionMatrix();
      }
    }
    this.avatar.mesh.visible = this.mode === 'play';
    this.resize();
  }

  /** Figur bewegen, Kamera nachführen, Ziel der Aktionstaste suchen, Aktion auslösen */
  private updatePlayer(dt: number): void {
    const input = this.input.poll();
    if (input.build) {
      this.follow.setMode(this.follow.mode === 'build' ? 'follow' : 'build');
      this.applyBuildMode();
    }
    const building = this.follow.mode === 'build';
    const pl = this.player;
    pl.update(dt, building ? STILL : input, this.follow.yaw);
    this.follow.update(dt, pl.position, input, this.solid, { heading: pl.heading, moving: pl.speed > 0.3 });
    this.avatar.update(dt, pl, building ? Infinity : this.camera.position.distanceTo(this.follow.pivot));
    const ps = this.game.state.player;
    ps.x = pl.position.x;
    ps.z = pl.position.z;
    ps.heading = pl.heading;

    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = SCAN_EVERY;
      const it = building ? null : findInteraction(nearbyInteractions(this.game, pl.position.x, pl.position.z), { x: pl.position.x, z: pl.position.z, heading: pl.heading });
      const was = this.interaction;
      if (it?.kind !== was?.kind || it?.id !== was?.id || it?.label !== was?.label) {
        this.interaction = it;
        for (const cb of this.promptListeners) cb(it);
      }
    }
    if (input.action && this.interaction && !this.pendingHit && !building && !this.game.readOnly) {
      const it = this.interaction;
      // zum Ziel drehen, ausholen, beim Treffer ausführen
      pl.heading = Math.atan2(it.pos.x - pl.position.x, it.pos.z - pl.position.z);
      if ((it.kind === 'tree' || it.kind === 'rock') && !it.locked) {
        this.avatar.playSwing();
        this.pendingHit = { it, t: HIT_DELAY };
      } else this.act(it);
    }
    if (this.pendingHit) {
      this.pendingHit.t -= dt;
      if (this.pendingHit.t <= 0) {
        const it = this.pendingHit.it;
        this.pendingHit = null;
        this.act(it);
      }
    }
  }

  private applyBuildMode(): void {
    const on = this.follow.mode === 'build';
    this.build.setActive(on && !this.game.readOnly);
    this.input.panMode = on;
    for (const cb of this.cameraModeListeners) cb(this.follow.mode);
  }

  /**
   * Zeiger und Tasten des Bau-Modus: kurzes Antippen/Klicken wählt oder setzt, Ziehen bleibt der Kamera.
   * Die Maus ohne gedrückte Taste führt den Geist.
   */
  private attachBuildInput(canvas: HTMLCanvasElement): () => void {
    if (typeof window === 'undefined') return () => {};
    let press: { id: number; x: number; y: number; t: number; moved: boolean } | null = null;
    let multi = 0;
    const local = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const down = (e: PointerEvent) => {
      multi++;
      press = multi === 1 && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false } : null;
    };
    const move = (e: PointerEvent) => {
      if (press && press.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) press.moved = true;
      if (e.pointerType === 'mouse' && e.buttons === 0 && this.build.active) {
        const [x, y] = local(e);
        this.build.hover(x, y);
      }
    };
    const up = (e: PointerEvent) => {
      multi = Math.max(0, multi - 1);
      const p = press;
      press = null;
      if (!p || p.id !== e.pointerId || p.moved || performance.now() - p.t > 600 || !this.build.active) return;
      const [x, y] = local(e);
      this.build.tap(x, y, e.pointerType);
    };
    const cancel = () => {
      multi = Math.max(0, multi - 1);
      press = null;
    };
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (this.build.key(e.code)) e.preventDefault();
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
    };
  }

  private act(it: Interaction): void {
    const r = performInteraction(this.game, it);
    if (r && !r.ok) for (const cb of this.feedbackListeners) cb(r.reason);
    this.scan = 0;
  }

  private readonly solid = (from: Vector3, to: Vector3): number =>
    Math.min(this.buildings?.obstruction(from, to) ?? Infinity, this.ground.cameraHit(from, to));

  private bridgeRepaired(): boolean {
    return (this.game.state.flags.bridge ?? 0) > 0;
  }

  private resize(): void {
    const w = Math.max(1, this.canvas.clientWidth || this.canvas.width);
    const h = Math.max(1, this.canvas.clientHeight || this.canvas.height);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Hochformat (Handy): etwas weiteres Sichtfeld; hinter der Figur etwas weiter als in der Übersicht
    const third = this.mode === 'play' && this.control === 'player';
    this.camera.fov = w < h ? (third ? 64 : 58) : third ? 52 : 45;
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
    if (this.scaler?.sample(dt)) {
      this.renderer.setPixelRatio(this.scaler.ratio);
      this.resize();
    }
    const nowMs = Date.now();
    if (this.mode === 'play' && !this.game.readOnly && nowMs - this.lastTick >= TICK_MS) {
      this.lastTick = nowMs;
      this.game.tick(nowMs);
    }
    this.clock = this.clockFor(nowMs);
    const lockSeason = this.dev.season ?? (this.mode === 'intro' ? 0 : undefined);
    this.env.update(this.clock, dt, { lockSeason });
    this.syncWorld();
    if (this.buildRefresh) {
      this.buildRefresh = false;
      if (this.build.active) this.build.refresh();
    }
    this.build.update(dt);
    this.forest?.update();
    this.buildings?.update(dt, this.camera.position);
    this.villagers?.update(dt, this.clock, this.camera.position);
    this.castle?.update(dt, this.clock);
    if (this.mode === 'play' && this.control === 'player') {
      this.updatePlayer(dt);
      // Laub zwischen Kamera und Figur ausblenden (in der Bau-Übersicht nicht: dort sieht man von oben)
      const focus = this.env.uniforms.uFocus.value;
      if (this.follow.mode === 'follow') focus.set(this.follow.pivot.x, this.follow.pivot.y, this.follow.pivot.z, 1);
      else focus.w = 0;
      // Schatten um die Figur und ein Stück in Blickrichtung
      const f = this.follow.forward();
      const size = this.follow.mode === 'build' ? 110 : 56;
      this.env.aimShadow(this.player.position.clone().addScaledVector(f, size * 0.3), size);
    } else {
      this.env.uniforms.uFocus.value.w = 0;
      if (this.mode === 'backdrop' && !this.cam.isFlying) {
        this.orbit += dt * 0.03;
        this.cam.rotateBy(dt * 0.03, 0);
      }
      this.cam.update(dt);
      this.env.aimShadow(this.cam.target, clamp(this.cam.distance * 0.95, 32, 130));
    }
    // große Welt um die Figur (bzw. um den Blickpunkt der freien Kamera) nachladen
    const focusPos = this.mode === 'play' && this.control === 'player' ? this.player.position : this.cam.target;
    this.streaming?.update(focusPos.x, focusPos.z);
    if (this.mountains?.needsRecentre(focusPos.x, focusPos.z)) {
      // auf ein 512-u-Raster, damit kleine Schritte nicht ständig neu bauen
      this.mountains.recentre(Math.round(focusPos.x / 512) * 512, Math.round(focusPos.z / 512) * 512);
    }
    this.clouds?.update(this.camera.position.x, this.camera.position.z);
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
