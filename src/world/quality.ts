// Grafik-Qualitätsstufen: regeln Auflösung, Schatten, Nachbearbeitung und Dichte der Details.

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

export const QUALITY_LEVELS: readonly Quality[] = ['low', 'medium', 'high', 'ultra'];

export interface QualitySettings {
  /** Höchstes Geräte-Pixelverhältnis */
  dpr: number;
  /** Schattenkarten-Größe (0 = keine Schatten) */
  shadows: 0 | 1024 | 2048 | 4096;
  /** Kantenglättung (MSAA-Samples, 0 = aus) */
  msaa: number;
  /** nachträgliche Kantenglättung (FXAA) für Stufen ohne MSAA */
  fxaa: boolean;
  /** Bildrate, unter der die dynamische Auflösung das Pixelverhältnis senkt */
  targetFps: number;
  /** kleinstes Pixelverhältnis der dynamischen Auflösung */
  minDpr: number;
  bloom: boolean;
  /** Anzahl Grashalm-Büschel */
  grass: number;
  /** Anzahl Blumen */
  flowers: number;
  /** Lichtstrahlen */
  shafts: boolean;
  /** Anzahl ferner Bäume auf den Berghängen */
  farTrees: number;
  /** Abstand der Gelände-Punkte im Tal (Welteinheiten) */
  terrainStep: number;
  /** Winkel-Segmente des Gebirgsrings */
  mountainSegments: number;
  /** Anzahl Kumuluswolken am Himmel */
  clouds: number;
  /** Ufer-Details und Gischt (Seerosen, Schilf, Steine, Spritzer) */
  waterDetail: number;
  /** Detailstufe der Bäume im Tal (0 = Blattbüschel mit Blattkarten, 1 = sparsame Fernform) */
  treeLod: 0 | 1;
  /** Detailstufe des Schlosses am Horizont (0 = voll, 1 = mittel, 2 = Fernform) */
  castleLod: 0 | 1 | 2;
  /** Große Welt: Radius der nachgeladenen Gelände-Blöcke (in Blöcken zu 256 u) */
  streamRadius: number;
  /** feinste Detailstufe der Blöcke (0 = 2 u Raster, 1 = 4 u) */
  streamLod: number;
  /** Wälder der großen Welt: Dichte (0–1) und Radius in Blöcken */
  worldTrees: number;
  worldTreeRadius: number;
  /** Zeitbudget fürs Nachladen je Bild (ms) */
  streamBudget: number;
}

export const QUALITY: Record<Quality, QualitySettings> = {
  low: {
    dpr: 2,
    shadows: 0,
    msaa: 0,
    fxaa: true,
    targetFps: 30,
    minDpr: 1,
    bloom: false,
    grass: 6000,
    flowers: 600,
    shafts: false,
    farTrees: 1500,
    terrainStep: 1,
    mountainSegments: 192,
    clouds: 10,
    waterDetail: 0.4,
    treeLod: 1,
    castleLod: 2,
    streamRadius: 3,
    streamLod: 1,
    worldTrees: 0.35,
    worldTreeRadius: 1.3,
    streamBudget: 3,
  },
  medium: {
    dpr: 2,
    shadows: 1024,
    msaa: 2,
    fxaa: false,
    targetFps: 40,
    minDpr: 1,
    bloom: true,
    grass: 16000,
    flowers: 1500,
    shafts: false,
    farTrees: 4000,
    terrainStep: 0.75,
    mountainSegments: 288,
    clouds: 16,
    waterDetail: 0.7,
    treeLod: 0,
    castleLod: 2,
    streamRadius: 4,
    streamLod: 1,
    worldTrees: 0.6,
    worldTreeRadius: 1.7,
    streamBudget: 4,
  },
  high: {
    dpr: 2.5,
    shadows: 2048,
    msaa: 4,
    fxaa: false,
    targetFps: 50,
    minDpr: 1.25,
    bloom: true,
    grass: 36000,
    flowers: 3500,
    shafts: true,
    farTrees: 9000,
    terrainStep: 0.5,
    mountainSegments: 384,
    clouds: 22,
    waterDetail: 1,
    treeLod: 0,
    castleLod: 1,
    streamRadius: 5,
    streamLod: 0,
    worldTrees: 1,
    worldTreeRadius: 2.2,
    streamBudget: 5,
  },
  ultra: {
    dpr: 3,
    shadows: 4096,
    msaa: 4,
    fxaa: false,
    targetFps: 55,
    minDpr: 1.5,
    bloom: true,
    grass: 70000,
    flowers: 7000,
    shafts: true,
    farTrees: 16000,
    terrainStep: 0.5,
    mountainSegments: 512,
    clouds: 30,
    waterDetail: 1.3,
    treeLod: 0,
    castleLod: 1,
    streamRadius: 6,
    streamLod: 0,
    worldTrees: 1,
    worldTreeRadius: 2.6,
    streamBudget: 6,
  },
};

export function parseQuality(v: unknown): Quality | null {
  return typeof v === 'string' && (QUALITY_LEVELS as readonly string[]).includes(v) ? (v as Quality) : null;
}

export interface DeviceInfo {
  /** WebGL-Renderer-Name (z. B. „ANGLE (NVIDIA …)“) */
  renderer?: string;
  mobile?: boolean;
  /** Arbeitsspeicher in GB (navigator.deviceMemory) */
  memory?: number;
  cores?: number;
  webgl2?: boolean;
}

/** Liest die Geräte-Eigenschaften im Browser (außerhalb des Browsers: leere Angaben). */
export function readDeviceInfo(): DeviceInfo {
  if (typeof navigator === 'undefined' || typeof document === 'undefined') return {};
  const nav = navigator as Navigator & { deviceMemory?: number };
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const info: DeviceInfo = {
    mobile: /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent) || (coarse && Math.min(screen.width, screen.height) < 900),
    memory: nav.deviceMemory,
    cores: nav.hardwareConcurrency,
  };
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    info.webgl2 = !!gl;
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      info.renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    info.webgl2 = false;
  }
  return info;
}

/** Schätzt eine passende Qualitätsstufe für das Gerät. */
export function detectQuality(info: DeviceInfo = readDeviceInfo()): Quality {
  const r = (info.renderer ?? '').toLowerCase();
  if (info.webgl2 === false) return 'low';
  if (/swiftshader|llvmpipe|software|basic render/.test(r)) return 'low';
  const mem = info.memory ?? 4;
  const cores = info.cores ?? 4;
  if (info.mobile) {
    if (mem <= 3 || cores <= 4 || /mali-4|adreno \(tm\) [345]\d\d/.test(r)) return 'low';
    return 'medium';
  }
  if (/nvidia|geforce|rtx|radeon|apple m\d|apple gpu/.test(r) && mem >= 8) return 'high';
  if (/intel/.test(r) && cores <= 4) return 'low';
  return 'medium';
}
