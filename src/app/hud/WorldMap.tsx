// Weltkarte: runde Minikarte oben rechts (genordet, du in der Mitte, darunter die Landschaft, in der du stehst) und
// die große Karte (Taste M oder Antippen der Minikarte) mit Zoom bis zur ganzen Welt, Verschieben und „Zu mir“.
// Die Kacheln backt ein gemeinsamer MapTileBaker zeilenweise im Zeitbudget je Bild.
import { useEffect, useRef, useState } from 'react';
import { homeOrigin } from '../../core/worldgen';
import { BIOME_NAMES, biomeAt, nearestBeach } from '../../core/worldmap/WorldGen';
import { MAP_TILE, MapTileBaker, tileKey, type MapTile } from '../../core/worldmap/mapColor';
import { MAP_SCALES, clampMapScale, headingAngle, tileScaleFor, visibleTiles } from '../../core/worldmap/mapView';
import type { PlayerController } from '../../world/player/PlayerController';
import { T } from '../i18n';

/** Meter je Pixel der Minikarte (148 px ≈ 1,2 km) */
const MINI_MPP = 8;
const MINI_SIZE = 148;

/** gebackene Kacheln als kleine Canvas, wächst Zeile um Zeile mit */
class TileCanvases {
  readonly baker = new MapTileBaker(() => performance.now(), 500);
  private readonly canvases = new Map<string, { c: HTMLCanvasElement; row: number; tile: MapTile }>();
  private frame = 0;

  canvasOf(t: MapTile): HTMLCanvasElement | null {
    if (t.row === 0) return null;
    let e = this.canvases.get(t.key);
    // eine verdrängte und neu angefragte Kachel ist ein neues Objekt: dann von vorn
    if (!e || e.tile !== t) {
      const c = e?.c ?? document.createElement('canvas');
      c.width = MAP_TILE;
      c.height = MAP_TILE;
      e = { c, row: 0, tile: t };
      this.canvases.set(t.key, e);
    }
    if (e.row !== t.row) {
      const rows = t.row - e.row;
      const part = t.pixels.slice(e.row * MAP_TILE * 4, t.row * MAP_TILE * 4);
      e.c.getContext('2d')!.putImageData(new ImageData(part, MAP_TILE, rows), 0, e.row);
      e.row = t.row;
    }
    return e.c;
  }

  /** einmal je Bild: backen und gelegentlich verdrängte Kacheln freigeben */
  step(budgetMs: number): void {
    this.baker.bake(budgetMs);
    if (++this.frame % 120 === 0) for (const k of this.canvases.keys()) if (!this.baker.peek(k)) this.canvases.delete(k);
  }
}

let shared: TileCanvases | null = null;
const tilesOf = () => (shared ??= new TileCanvases());

interface Spot {
  x: number;
  z: number;
}

/** zeichnet den Kartenausschnitt um (cx, cz); fehlende Kacheln vorerst aus einer gröberen Stufe */
function drawMap(ctx: CanvasRenderingContext2D, w: number, h: number, cx: number, cz: number, mpp: number): void {
  const tiles = tilesOf();
  ctx.fillStyle = '#1a3f86';
  ctx.fillRect(0, 0, w, h);
  const scale = tileScaleFor(mpp);
  const span = MAP_TILE * scale;
  const size = span / mpp;
  const parents = new Set<string>();
  for (const { tx, tz } of visibleTiles(cx, cz, mpp, w, h, scale)) {
    const t = tiles.baker.request(scale, tx, tz);
    const sx = Math.floor(w / 2 + (tx * span - cx) / mpp);
    const sy = Math.floor(h / 2 + (tz * span - cz) / mpp);
    const sz = Math.ceil(size) + 1;
    if (!t.done) {
      // gröbere Vorschau, solange die feine Kachel noch backt
      for (let k = 1; k <= 4; k++) {
        const s2 = scale * 2 ** k;
        if (s2 > MAP_SCALES[MAP_SCALES.length - 1]) break;
        const span2 = MAP_TILE * s2;
        const ptx = Math.floor((tx * span) / span2);
        const ptz = Math.floor((tz * span) / span2);
        if (k === 2) parents.add(`${s2}:${ptx}:${ptz}`);
        const p = tiles.baker.peek(tileKey(s2, ptx, ptz));
        const pc = p?.done ? tiles.canvasOf(p) : null;
        if (!pc) continue;
        const srcX = (tx * span - ptx * span2) / s2;
        const srcZ = (tz * span - ptz * span2) / s2;
        ctx.drawImage(pc, srcX, srcZ, span / s2, span / s2, sx, sy, sz, sz);
        break;
      }
    }
    const c = tiles.canvasOf(t);
    if (c) ctx.drawImage(c, 0, 0, MAP_TILE, t.row, sx, sy, sz, Math.ceil((size * t.row) / MAP_TILE) + 1);
  }
  // die grobe Vorschau zuletzt anfragen: sie backt zuerst und füllt schnell die ganze Fläche
  for (const key of parents) {
    const [s, x, z] = key.split(':').map(Number);
    tiles.baker.request(s, x, z);
  }
}

function toScreen(w: number, h: number, cx: number, cz: number, mpp: number, p: Spot): [number, number] {
  return [w / 2 + (p.x - cx) / mpp, h / 2 + (p.z - cz) / mpp];
}

function drawPin(ctx: CanvasRenderingContext2D, x: number, y: number, fill: string, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff6e8';
  ctx.stroke();
}

function drawCastle(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  // Turm mit Zinnen
  ctx.moveTo(-s, s);
  ctx.lineTo(-s, -s * 0.4);
  ctx.lineTo(-s * 0.6, -s * 0.4);
  ctx.lineTo(-s * 0.6, -s);
  ctx.lineTo(-s * 0.2, -s);
  ctx.lineTo(-s * 0.2, -s * 0.4);
  ctx.lineTo(s * 0.2, -s * 0.4);
  ctx.lineTo(s * 0.2, -s);
  ctx.lineTo(s * 0.6, -s);
  ctx.lineTo(s * 0.6, -s * 0.4);
  ctx.lineTo(s, -s * 0.4);
  ctx.lineTo(s, s);
  ctx.closePath();
  ctx.fillStyle = '#c9b8ff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#1b2150';
  ctx.stroke();
  ctx.restore();
}

function drawPlayer(ctx: CanvasRenderingContext2D, x: number, y: number, heading: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(headingAngle(heading));
  ctx.beginPath();
  ctx.moveTo(s, 0);
  ctx.lineTo(-s * 0.7, s * 0.65);
  ctx.lineTo(-s * 0.35, 0);
  ctx.lineTo(-s * 0.7, -s * 0.65);
  ctx.closePath();
  ctx.fillStyle = '#ff9b52';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff6e8';
  ctx.stroke();
  ctx.restore();
}

/** Markierungen: Schloss, eigenes Dorf, Spielfigur; `rim` hält Schloss und Dorf am Rand der runden Minikarte */
function drawMarkers(ctx: CanvasRenderingContext2D, w: number, h: number, cx: number, cz: number, mpp: number, me: Spot, heading: number, rim: number | null, labels: boolean): void {
  const place = (p: Spot): [number, number] => {
    let [x, y] = toScreen(w, h, cx, cz, mpp, p);
    if (rim !== null) {
      const dx = x - w / 2;
      const dy = y - h / 2;
      const d = Math.hypot(dx, dy);
      if (d > rim) {
        x = w / 2 + (dx / d) * rim;
        y = h / 2 + (dy / d) * rim;
      }
    }
    return [x, y];
  };
  const home = homeOrigin();
  const [hx, hy] = place(home);
  drawPin(ctx, hx, hy, '#6fbf7a', 6);
  const [kx, ky] = place({ x: 0, z: 0 });
  drawCastle(ctx, kx, ky, 8);
  const [px, py] = toScreen(w, h, cx, cz, mpp, me);
  drawPlayer(ctx, px, py, heading, 11);
  if (labels) {
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(27, 33, 80, 0.85)';
    ctx.fillStyle = '#fff6e8';
    for (const [t, x, y] of [
      [T.map.castle, kx, ky - 16],
      [T.map.home, hx, hy - 12],
      [T.map.you, px, py + 26],
    ] as [string, number, number][]) {
      ctx.strokeText(t, x, y);
      ctx.fillText(t, x, y);
    }
  }
}

function drawTarget(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-4, -8, -10, -12, -10, -19);
  ctx.arc(0, -19, 10, Math.PI, 0);
  ctx.bezierCurveTo(10, -12, 4, -8, 0, 0);
  ctx.fillStyle = '#e8702e';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#fff6e8';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -19, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = '#fff6e8';
  ctx.fill();
  ctx.restore();
}

const km = (m: number) => (m / 1000).toLocaleString('de-DE', { maximumFractionDigits: m < 10000 ? 1 : 0 });

/** runde Maßstabsangabe für etwa `px` Pixel */
function scaleBar(mpp: number, px = 110): { px: number; label: string } {
  const m = mpp * px;
  const p = 10 ** Math.floor(Math.log10(m));
  const nice = [1, 2, 5, 10].map((k) => k * p).filter((v) => v <= m).pop() ?? p;
  return { px: nice / mpp, label: nice >= 1000 ? `${nice / 1000} km` : `${nice} m` };
}

function useCanvasSize(canvas: React.RefObject<HTMLCanvasElement | null>, w: number, h: number): void {
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    c.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
  }, [canvas, w, h]);
}

function worldPos(player: PlayerController): Spot {
  const o = homeOrigin();
  return { x: player.position.x + o.x, z: player.position.z + o.z };
}

function Minimap({ player, onOpen, paused }: { player: PlayerController; onOpen: () => void; paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [where, setWhere] = useState('');
  useCanvasSize(canvas, MINI_SIZE, MINI_SIZE);

  useEffect(() => {
    if (paused) return;
    let raf = 0;
    let n = 0;
    let last = '';
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const ctx = canvas.current?.getContext('2d');
      if (!ctx) return;
      tilesOf().step(3);
      const me = worldPos(player);
      drawMap(ctx, MINI_SIZE, MINI_SIZE, me.x, me.z, MINI_MPP);
      drawMarkers(ctx, MINI_SIZE, MINI_SIZE, me.x, me.z, MINI_MPP, me, player.heading, MINI_SIZE / 2 - 10, false);
      if (n++ % 30 === 0) {
        const name = BIOME_NAMES[biomeAt(me.x, me.z)];
        if (name !== last) setWhere((last = name));
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [player, paused]);

  return (
    <div className="minimap">
      <button type="button" className="minimap-disc" onClick={onOpen} aria-label={T.map.open}>
        <canvas ref={canvas} style={{ width: MINI_SIZE, height: MINI_SIZE }} />
        <span className="minimap-north" aria-hidden="true">
          N
        </span>
      </button>
      <span className="minimap-where">{where}</span>
    </div>
  );
}

/** Schnellreise zu (gx, gz) in Weltkoordinaten; false, wenn dort nirgends gelandet werden kann */
export type Travel = (gx: number, gz: number, face?: { x: number; z: number }) => boolean;

function BigMap({ player, onClose, travel }: { player: PlayerController; onClose: () => void; travel: Travel }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const view = useRef({ cx: 0, cz: 0, mpp: 32 });
  const [info, setInfo] = useState({ bar: scaleBar(32), where: '' });
  const pin = useRef<Spot | null>(null);
  /** Blickrichtung bei der Ankunft (am Strand aufs Meer) */
  const face = useRef<Spot | undefined>(undefined);
  const [target, setTarget] = useState<{ name: string; away: string } | null>(null);
  const [failed, setFailed] = useState(false);

  const choose = (p: Spot | null, look?: Spot) => {
    pin.current = p;
    face.current = look;
    setFailed(false);
    if (!p) return setTarget(null);
    const me = worldPos(player);
    setTarget({ name: BIOME_NAMES[biomeAt(p.x, p.z)], away: T.map.away(km(Math.hypot(p.x - me.x, p.z - me.z))) });
  };
  const go = (p: Spot) => {
    if (travel(p.x, p.z, face.current)) onClose();
    else setFailed(true);
  };
  useCanvasSize(canvas, size.w, size.h);

  useEffect(() => {
    const me = worldPos(player);
    view.current.cx = me.x;
    view.current.cz = me.z;
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [player]);

  useEffect(() => {
    let raf = 0;
    let n = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const ctx = canvas.current?.getContext('2d');
      if (!ctx) return;
      tilesOf().step(14);
      const v = view.current;
      const me = worldPos(player);
      drawMap(ctx, size.w, size.h, v.cx, v.cz, v.mpp);
      drawMarkers(ctx, size.w, size.h, v.cx, v.cz, v.mpp, me, player.heading, null, true);
      if (pin.current) {
        const [x, y] = toScreen(size.w, size.h, v.cx, v.cz, v.mpp, pin.current);
        drawTarget(ctx, x, y);
      }
      if (n++ % 15 === 0) {
        setInfo({ bar: scaleBar(v.mpp), where: `${BIOME_NAMES[biomeAt(me.x, me.z)]} · ${T.map.fromCastle(km(Math.hypot(me.x, me.z)))}` });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [player, size]);

  const zoomAt = (factor: number, sx = size.w / 2, sy = size.h / 2) => {
    const v = view.current;
    const next = clampMapScale(v.mpp * factor);
    v.cx += (sx - size.w / 2) * (v.mpp - next);
    v.cz += (sy - size.h / 2) * (v.mpp - next);
    v.mpp = next;
  };

  // Ziehen verschiebt, zwei Finger zoomen
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  // Antippen ohne Ziehen setzt das Reiseziel
  const tap = useRef<{ x: number; y: number; moved: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap.current = pointers.current.size === 1 ? { x: e.clientX, y: e.clientY, moved: 0 } : null;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const ps = pointers.current;
    const prev = ps.get(e.pointerId);
    if (!prev) return;
    const v = view.current;
    if (ps.size === 1) {
      v.cx -= (e.clientX - prev.x) * v.mpp;
      v.cz -= (e.clientY - prev.y) * v.mpp;
    } else if (ps.size === 2) {
      const other = [...ps.entries()].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 4 && after > 4) zoomAt(before / after, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
    }
    ps.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (tap.current) tap.current.moved = Math.max(tap.current.moved, Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const t = tap.current;
    tap.current = null;
    if (e.type !== 'pointerup' || !t || t.moved > 6) return;
    const v = view.current;
    choose({ x: v.cx + (e.clientX - size.w / 2) * v.mpp, z: v.cz + (e.clientY - size.h / 2) * v.mpp });
  };

  return (
    <div className="bigmap" role="dialog" aria-label={T.map.title}>
      <canvas
        ref={canvas}
        className="bigmap-canvas"
        style={{ width: size.w, height: size.h }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={(e) => zoomAt(Math.exp(e.deltaY * 0.0015), e.clientX, e.clientY)}
      />
      <header className="bigmap-head">
        <h2>{T.map.title}</h2>
        <p>{info.where}</p>
      </header>
      <div className="bigmap-tools">
        <button type="button" onClick={() => zoomAt(0.5)} aria-label={T.map.zoomIn}>
          +
        </button>
        <button type="button" onClick={() => zoomAt(2)} aria-label={T.map.zoomOut}>
          −
        </button>
        <button
          type="button"
          onClick={() => {
            const me = worldPos(player);
            const b = nearestBeach(me.x, me.z);
            view.current = { cx: b.x, cz: b.z, mpp: 8 };
            // aufs Meer schauen: hinaus entlang der Achse, an der die Küste liegt
            const out = Math.abs(b.x) >= Math.abs(b.z) ? { x: Math.sign(b.x), z: 0 } : { x: 0, z: Math.sign(b.z) };
            choose(b, out);
          }}
        >
          {T.map.beach}
        </button>
        <button
          type="button"
          onClick={() => {
            const h = homeOrigin();
            view.current = { cx: h.x, cz: h.z, mpp: 8 };
            choose({ x: h.x, z: h.z });
          }}
        >
          {T.map.home2}
        </button>
        <button
          type="button"
          className="bigmap-me"
          onClick={() => {
            const me = worldPos(player);
            view.current.cx = me.x;
            view.current.cz = me.z;
          }}
        >
          {T.map.me}
        </button>
        <button type="button" className="bigmap-close" onClick={onClose}>
          <kbd>M</kbd>
          {T.map.close}
        </button>
      </div>
      <div className="bigmap-scale">
        <span style={{ width: info.bar.px }} />
        {info.bar.label}
      </div>
      <p className="bigmap-help">{T.map.help}</p>
      {target && pin.current && (
        <section className="bigmap-target" aria-label={T.map.target}>
          <div>
            <strong>{target.name}</strong>
            <span>{failed ? T.map.noLanding : target.away}</span>
          </div>
          <button type="button" className="bigmap-go" onClick={() => pin.current && go(pin.current)}>
            {T.map.travel}
          </button>
          <button type="button" className="bigmap-x" onClick={() => choose(null)} aria-label={T.map.clearTarget}>
            ×
          </button>
        </section>
      )}
    </div>
  );
}

/** `pause`: die 3D-Welt hinter der großen Karte anhalten (sie ist ganz verdeckt) – die Karte bekommt das ganze Bild */
export function WorldMap({ player, pause, travel }: { player: PlayerController; pause: (on: boolean) => void; travel: Travel }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    pause(true);
    return () => pause(false);
  }, [open, pause]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.code === 'KeyM' && !e.repeat) setOpen((o) => !o);
      else if (e.code === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <Minimap player={player} onOpen={() => setOpen(true)} paused={open} />
      {open && <BigMap player={player} onClose={() => setOpen(false)} travel={travel} />}
    </>
  );
}
