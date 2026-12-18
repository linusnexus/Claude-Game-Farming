// Bau-Modus in der Welt: Geist des Gebäudes (grün = passt, rot = geht nicht), Grundriss auf dem Boden, Auswahl
// bestehender Gebäude durch Antippen, Ausbauen, Versetzen, Abreißen. Maus: der Geist folgt dem Zeiger, Klick baut.
// Touch: Antippen setzt den Geist, gebaut wird mit dem Knopf der Oberfläche.
import {
  BufferGeometry,
  Color,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Raycaster,
  Vector2,
  type PerspectiveCamera,
  type Ray,
} from 'three';
import type { Game } from '../../core/game';
import { footprint, type ActionResult } from '../../core/actions';
import { buildingById } from '../../core/helpers';
import { TILE } from '../../core/worldgen';
import { BUILDINGS } from '../../data';
import { buildBuildingModel, tierFor } from '../buildings/BuildingFactory';
import { buildingPlacement, type BuildingPlacement } from '../buildings/BuildingLayer';
import { Placement, type PlacementState } from './Placement';
import { groundHit, tileAt } from './groundPick';

export interface BuildModeDeps {
  camera: PerspectiveCamera;
  /** Größe der Leinwand in CSS-Pixeln */
  viewport: () => { w: number; h: number };
  pickBuilding: (ray: Ray) => number | null;
  placementOf: (id: number) => BuildingPlacement | null;
  groundHeight: (x: number, z: number) => number;
}

export interface BuildViewState {
  placement: PlacementState | null;
  selected: number | null;
}

export type ResultKind = 'place' | 'move' | 'upgrade' | 'demolish';

const OK_TINT = new Color(0.62, 1.0, 0.7);
const BAD_TINT = new Color(1.0, 0.45, 0.42);
const OK_PLATE = new Color('#6fbf7a');
const BAD_PLATE = new Color('#e5574a');
const SELECT_PLATE = new Color('#ff9b52');

export class BuildMode {
  readonly placement: Placement;
  /** alles, was der Bau-Modus in die Szene legt */
  readonly group = new Group();
  active = false;
  private sel: number | null = null;
  private readonly game: Game;
  private readonly deps: BuildModeDeps;
  private readonly ray = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly stateListeners = new Set<(s: BuildViewState) => void>();
  private readonly resultListeners = new Set<(r: ActionResult, kind: ResultKind, type: string) => void>();
  private readonly ghostMat = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.62, depthWrite: false });
  private readonly plateMat = new MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false });
  private readonly edgeMat = new LineBasicMaterial({ transparent: true, opacity: 0.95 });
  private readonly selectMat = new MeshBasicMaterial({ color: SELECT_PLATE, transparent: true, opacity: 0.45, depthWrite: false });
  private readonly ghosts = new Map<string, BufferGeometry>();
  private readonly ghost = new Mesh(new BufferGeometry(), this.ghostMat);
  private readonly plate = new Mesh(new PlaneGeometry(1, 1), this.plateMat);
  private readonly edges = new LineSegments(new EdgesGeometry(new PlaneGeometry(1, 1)), this.edgeMat);
  private readonly selectPlate = new Mesh(new PlaneGeometry(1, 1), this.selectMat);
  private ghostKey = '';
  private time = 0;

  constructor(game: Game, deps: BuildModeDeps) {
    this.game = game;
    this.deps = deps;
    this.placement = new Placement(game);
    this.plate.rotation.x = -Math.PI / 2;
    this.edges.rotation.x = -Math.PI / 2;
    this.selectPlate.rotation.x = -Math.PI / 2;
    for (const o of [this.ghost, this.plate, this.edges, this.selectPlate]) {
      o.frustumCulled = false;
      o.renderOrder = 10;
    }
    this.group.add(this.ghost, this.plate, this.edges, this.selectPlate);
    this.group.visible = false;
    this.placement.onChange(() => {
      this.syncGhost();
      this.notify();
    });
  }

  get selected(): number | null {
    return this.sel;
  }

  get state(): BuildViewState {
    return { placement: this.placement.state, selected: this.sel };
  }

  onState(fn: (s: BuildViewState) => void): () => void {
    this.stateListeners.add(fn);
    return () => {
      this.stateListeners.delete(fn);
    };
  }

  /** Ergebnis jeder Bau-Aktion (für Rückmeldungen der Oberfläche) */
  onResult(fn: (r: ActionResult, kind: ResultKind, type: string) => void): () => void {
    this.resultListeners.add(fn);
    return () => {
      this.resultListeners.delete(fn);
    };
  }

  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    if (!on) {
      this.placement.cancel();
      this.select(null);
    }
    this.syncGhost();
  }

  /** neues Gebäude: der Geist erscheint in der Bildmitte */
  begin(type: string): void {
    if (!BUILDINGS[type]) return;
    this.sel = null;
    const [ti, tj] = this.tileAtScreen(0.5, 0.5) ?? [32, 32];
    this.placement.begin(type, ti, tj);
    this.placement.centerOn(ti, tj);
  }

  beginMove(id: number): void {
    this.sel = null;
    this.placement.beginMove(id);
  }

  rotate(): void {
    this.placement.rotate();
  }

  confirm(): ActionResult {
    const s = this.placement.state;
    if (!s) return { ok: false, reason: 'Nichts ausgewählt.' };
    const r = this.placement.confirm();
    this.report(r, s.mode, s.type);
    return r;
  }

  cancel(): void {
    this.placement.cancel();
  }

  select(id: number | null): void {
    if (id === this.sel) return;
    this.sel = id;
    this.syncGhost();
    this.notify();
  }

  upgrade(id: number): ActionResult {
    const type = buildingById(this.game.state, id)?.type ?? '';
    const r = this.game.dispatch({ type: 'upgradeBuilding', id });
    this.report(r, 'upgrade', type);
    this.notify();
    return r;
  }

  demolish(id: number): ActionResult {
    const type = buildingById(this.game.state, id)?.type ?? '';
    const r = this.game.dispatch({ type: 'demolishBuilding', id });
    if (r.ok && this.sel === id) this.select(null);
    this.report(r, 'demolish', type);
    return r;
  }

  /** Zeiger ohne gedrückte Taste (Maus): der Geist folgt */
  hover(x: number, y: number): void {
    if (!this.active || !this.placement.state) return;
    const t = this.tileAtPixel(x, y);
    if (t) this.placement.centerOn(t[0], t[1]);
  }

  /** kurzes Antippen bzw. Klicken auf die Welt */
  tap(x: number, y: number, pointer: string): void {
    if (!this.active) return;
    if (this.placement.state) {
      const t = this.tileAtPixel(x, y);
      if (!t) return;
      this.placement.centerOn(t[0], t[1]);
      if (pointer === 'mouse') this.confirm();
      return;
    }
    this.setRay(x, y);
    const id = this.deps.pickBuilding(this.ray.ray);
    this.select(id);
  }

  /** Taste im Bau-Modus; true, wenn sie verbraucht wurde */
  key(code: string): boolean {
    if (!this.active) return false;
    if (this.placement.state) {
      if (code === 'KeyR') {
        this.rotate();
        return true;
      }
      if (code === 'Enter' || code === 'NumpadEnter') {
        this.confirm();
        return true;
      }
      if (code === 'Escape') {
        this.cancel();
        return true;
      }
      return false;
    }
    if (code === 'Escape' && this.sel !== null) {
      this.select(null);
      return true;
    }
    return false;
  }

  /** jedes Bild: Auswahl pulsieren lassen, verschwundene Auswahl aufheben */
  update(dt: number): void {
    this.time += dt;
    if (this.sel !== null && !buildingById(this.game.state, this.sel)) this.select(null);
    if (this.selectPlate.visible) this.selectMat.opacity = 0.3 + 0.18 * Math.sin(this.time * 4);
  }

  /** nach Änderungen im Spiel (Rohstoffe, Gebäude): Geist neu prüfen und Auswahl nachführen */
  refresh(): void {
    this.placement.refresh();
    this.syncGhost();
  }

  dispose(): void {
    for (const g of this.ghosts.values()) g.dispose();
    this.ghosts.clear();
    this.plate.geometry.dispose();
    this.edges.geometry.dispose();
    this.selectPlate.geometry.dispose();
    for (const m of [this.ghostMat, this.plateMat, this.edgeMat, this.selectMat]) m.dispose();
  }

  // ——— intern ———

  private report(r: ActionResult, kind: ResultKind, type: string): void {
    for (const fn of [...this.resultListeners]) fn(r, kind, type);
  }

  private notify(): void {
    const s = this.state;
    for (const fn of [...this.stateListeners]) fn(s);
  }

  private setRay(x: number, y: number): void {
    const { w, h } = this.deps.viewport();
    this.ndc.set((x / Math.max(1, w)) * 2 - 1, -(y / Math.max(1, h)) * 2 + 1);
    this.deps.camera.updateMatrixWorld();
    this.ray.setFromCamera(this.ndc, this.deps.camera);
  }

  private tileAtPixel(x: number, y: number): [number, number] | null {
    this.setRay(x, y);
    const hit = groundHit(this.ray.ray.origin, this.ray.ray.direction, this.deps.groundHeight);
    return hit ? tileAt(hit.x, hit.z) : null;
  }

  private tileAtScreen(fx: number, fy: number): [number, number] | null {
    const { w, h } = this.deps.viewport();
    return this.tileAtPixel(fx * w, fy * h);
  }

  private ghostGeometry(type: string, tier: number): BufferGeometry {
    const key = `${type}|${tier}`;
    let g = this.ghosts.get(key);
    if (!g) {
      g = buildBuildingModel(type, tier, 0, 1).geometry;
      this.ghosts.set(key, g);
    }
    return g;
  }

  private syncGhost(): void {
    const s = this.placement.state;
    const seed = this.game.state.seed;
    this.ghost.visible = this.plate.visible = this.edges.visible = !!s;
    if (s) {
      const def = BUILDINGS[s.type];
      const level = s.mode === 'move' && s.id !== undefined ? (buildingById(this.game.state, s.id)?.level ?? 1) : 1;
      const key = `${s.type}|${tierFor(level)}`;
      if (key !== this.ghostKey) {
        this.ghost.geometry = this.ghostGeometry(s.type, tierFor(level));
        this.ghostKey = key;
      }
      const place = buildingPlacement({ type: s.type, i: s.i, j: s.j, rot: s.rot }, seed);
      this.ghost.position.set(place.x, place.y + 0.02, place.z);
      this.ghost.rotation.y = place.rot;
      this.ghostMat.color.copy(s.ok ? OK_TINT : BAD_TINT);
      const [w, d] = footprint(def, s.rot);
      for (const o of [this.plate, this.edges]) {
        o.position.set(place.x, place.y + 0.06, place.z);
        o.scale.set(w * TILE, d * TILE, 1);
      }
      this.plateMat.color.copy(s.ok ? OK_PLATE : BAD_PLATE);
      this.edgeMat.color.copy(s.ok ? OK_PLATE : BAD_PLATE);
    }
    const b = this.sel !== null ? buildingById(this.game.state, this.sel) : undefined;
    this.selectPlate.visible = !!b && !s;
    if (b && BUILDINGS[b.type]) {
      const place = this.deps.placementOf(b.id) ?? buildingPlacement(b, seed);
      const [w, d] = footprint(BUILDINGS[b.type], b.rot);
      this.selectPlate.position.set(place.x, place.y + 0.08, place.z);
      this.selectPlate.scale.set(w * TILE + 0.6, d * TILE + 0.6, 1);
    }
    this.group.visible = this.active && (!!s || this.selectPlate.visible);
  }
}
