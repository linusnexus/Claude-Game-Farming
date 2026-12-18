// Umgebung: Sonnen-/Mondstand, Himmelsfarben, Licht, Nebel, Jahreszeiten- und Wetterwerte.
// Alle Shader teilen dieselben Uniform-Objekte, daher genügt ein update() pro Bild.
import { Color, DirectionalLight, Object3D, Vector2, Vector3, Vector4, type Texture } from 'three';
import type { Clock } from '../../core/clock';
import type { Season, WeatherKind } from '../../core/types';
import { clamp, lerp, smoothstep } from '../../core/rng';

export interface Uniform<T> {
  value: T;
}

export interface SharedUniforms {
  /** Sekunden seit Start der Ansicht */
  uTime: Uniform<number>;
  /** Richtung ZUM Hauptlicht (Sonne am Tag, Mond in der Nacht) */
  uSunDir: Uniform<Vector3>;
  /** Farbe × Stärke des Hauptlichts (linear) */
  uSunColor: Uniform<Color>;
  uSkyTop: Uniform<Color>;
  uSkyHorizon: Uniform<Color>;
  uAmbientSky: Uniform<Color>;
  uAmbientGround: Uniform<Color>;
  /** Färbung der Schattenseiten (blau-violett) */
  uShadowTint: Uniform<Color>;
  uRimColor: Uniform<Color>;
  uFogColor: Uniform<Color>;
  /** Dichte der Luftperspektive/des Nebels pro Welteinheit */
  uFogDensity: Uniform<number>;
  /** x = Obergrenze der Dunstschicht im Tal, y = Stärke */
  uFogHeight: Uniform<Vector2>;
  uSnow: Uniform<number>;
  uAutumn: Uniform<number>;
  uSpring: Uniform<number>;
  uWinterBare: Uniform<number>;
  uWind: Uniform<number>;
  uRain: Uniform<number>;
  uWet: Uniform<number>;
  uNight: Uniform<number>;
  uCloudOffset: Uniform<Vector2>;
  uNoise: Uniform<Texture | null>;
  /** Schneegrenze der Berge (Höhe) */
  uSnowLine: Uniform<number>;
  /** Bewölkung 0 (klar) … 1 (bedeckt) */
  uCloudCover: Uniform<number>;
  /** Schattengrenze bei tiefer Sonne (Höhe): darunter liegt alles im Schatten der Berge – Alpenglühen */
  uShadeLine: Uniform<number>;
  /** Blickpunkt der Kamera (xyz, Kopf der Spielfigur); w = 1: Laub zwischen Kamera und Figur ausblenden */
  uFocus: Uniform<Vector4>;
}

export interface EnvUpdateOptions {
  /** Jahreszeit fest einstellen (Intro, Menü-Hintergrund) */
  lockSeason?: Season;
}

const DEG = Math.PI / 180;

interface LightKey {
  e: number;
  top: number;
  horizon: number;
  sun: number;
  sunI: number;
  ambSky: number;
  ambGround: number;
  amb: number;
  shadow: number;
  rim: number;
  fog: number;
}

// Farben nach Sonnenhöhe (Grad): Nacht → blaue Stunde (tiefes Indigo) → Sonnenuntergang (glühendes Orange,
// Magenta, Violett) → goldene Stunde → kräftiges Tagesblau. Bewusst satte, tiefe Töne (Wunsch des Spielers).
const KEYS: LightKey[] = [
  { e: -20, top: 0x050b24, horizon: 0x141f4a, sun: 0x8fa6ff, sunI: 0.32, ambSky: 0x2a3d80, ambGround: 0x0e1534, amb: 0.55, shadow: 0x3a3aa0, rim: 0x5a78d8, fog: 0x131d45 },
  { e: -6, top: 0x121a52, horizon: 0x6a3088, sun: 0x9a8ae0, sunI: 0.2, ambSky: 0x40358e, ambGround: 0x20163a, amb: 0.6, shadow: 0x3e2e9c, rim: 0xb860a8, fog: 0x40306e },
  { e: -3, top: 0x1a2266, horizon: 0xd83a6a, sun: 0xd070a0, sunI: 0.12, ambSky: 0x4e3a9a, ambGround: 0x2c1a3a, amb: 0.66, shadow: 0x3c2a9e, rim: 0xe0609a, fog: 0x7a3a7a },
  { e: 0, top: 0x1f2a7a, horizon: 0xff5a1f, sun: 0xff6a24, sunI: 0.95, ambSky: 0x6a50b0, ambGround: 0x4a2838, amb: 0.7, shadow: 0x3a2aa0, rim: 0xff7a40, fog: 0xa04a8a },
  { e: 4, top: 0x2846a6, horizon: 0xff7a2c, sun: 0xff8436, sunI: 1.15, ambSky: 0x7a6cc4, ambGround: 0x56343a, amb: 0.7, shadow: 0x4232a8, rim: 0xff9450, fog: 0xc0607a },
  { e: 9, top: 0x2c5cc0, horizon: 0xffae58, sun: 0xffa04c, sunI: 1.3, ambSky: 0x8e9ad8, ambGround: 0x5e4a3a, amb: 0.6, shadow: 0x4c40b4, rim: 0xffb870, fog: 0xeea47e },
  { e: 15, top: 0x2a6cd6, horizon: 0xf6dcc0, sun: 0xffc890, sunI: 1.35, ambSky: 0x9cb4ea, ambGround: 0x66684a, amb: 0.64, shadow: 0x5a54c6, rim: 0xffdcb0, fog: 0xb0c8ee },
  { e: 22, top: 0x2478e8, horizon: 0xa8d8ff, sun: 0xffe2b8, sunI: 1.4, ambSky: 0xa0c0f2, ambGround: 0x6c7a52, amb: 0.68, shadow: 0x6460d0, rim: 0xffeed0, fog: 0x94c2f2 },
  { e: 45, top: 0x1d6fe6, horizon: 0xa9dcff, sun: 0xfff2dc, sunI: 1.45, ambSky: 0x9fc4f6, ambGround: 0x708458, amb: 0.7, shadow: 0x6c68d8, rim: 0xffffff, fog: 0x8ebef4 },
];

const KEY_COLORS = KEYS.map((k) => ({
  top: new Color(k.top),
  horizon: new Color(k.horizon),
  sun: new Color(k.sun),
  ambSky: new Color(k.ambSky),
  ambGround: new Color(k.ambGround),
  shadow: new Color(k.shadow),
  rim: new Color(k.rim),
  fog: new Color(k.fog),
}));

interface WeatherLook {
  overcast: number;
  fog: number;
  wind: number;
  rain: number;
  cover: number;
}

const WEATHER: Record<WeatherKind, WeatherLook> = {
  clear: { overcast: 0, fog: 0.0008, wind: 0.35, rain: 0, cover: 0.25 },
  cloudy: { overcast: 0.45, fog: 0.001, wind: 0.5, rain: 0, cover: 0.65 },
  rain: { overcast: 0.8, fog: 0.0016, wind: 0.7, rain: 0.65, cover: 0.9 },
  storm: { overcast: 1, fog: 0.002, wind: 1.25, rain: 1, cover: 1 },
  fog: { overcast: 0.6, fog: 0.0045, wind: 0.15, rain: 0, cover: 0.55 },
  snow: { overcast: 0.7, fog: 0.0018, wind: 0.45, rain: 0, cover: 0.85 },
};

/** Schattengrenze: tagsüber unter dem Talboden, bei Sonnenuntergang hoch an den Bergflanken */
const SHADE_LOW = -30;
const SHADE_HIGH = 260;

const MAX_ELEVATION: Record<Season, number> = { 0: 50, 1: 64, 2: 40, 3: 26 };
const SNOW_LINE: Record<Season, number> = { 0: 140, 1: 215, 2: 170, 3: 55 };

const OVERCAST_TOP = new Color(0x8d9ab4);
const OVERCAST_HORIZON = new Color(0xc9cfdb);
const OVERCAST_NIGHT = new Color(0x1a2035);

export class Environment {
  readonly uniforms: SharedUniforms;
  /** Gerichtetes Licht für die Schattenkarte (folgt dem Hauptlicht) */
  readonly sunLight: DirectionalLight;
  /** Wahre Richtung zur Sonne (auch unter dem Horizont) */
  readonly sunDirection = new Vector3(0, 1, 0);
  /** Richtung zum Mond */
  readonly moonDirection = new Vector3(0, 1, 0);
  /** Sonnenhöhe in Bogenmaß (negativ = unter dem Horizont) */
  sunElevation = 0;
  season: Season = 0;
  weather: WeatherKind = 'clear';
  /** 0 Neumond … 1 Vollmond */
  moonPhase = 1;
  private initialized = false;
  private readonly tmpA = new Color();
  private readonly tmpB = new Color();

  constructor(opts: { noise?: Texture | null } = {}) {
    this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new Vector3(0, 1, 0) },
      uSunColor: { value: new Color(1, 1, 1) },
      uSkyTop: { value: new Color() },
      uSkyHorizon: { value: new Color() },
      uAmbientSky: { value: new Color() },
      uAmbientGround: { value: new Color() },
      uShadowTint: { value: new Color() },
      uRimColor: { value: new Color() },
      uFogColor: { value: new Color() },
      uFogDensity: { value: 0.0011 },
      uFogHeight: { value: new Vector2(3, 0) },
      uSnow: { value: 0 },
      uAutumn: { value: 0 },
      uSpring: { value: 0 },
      uWinterBare: { value: 0 },
      uWind: { value: 0.35 },
      uRain: { value: 0 },
      uWet: { value: 0 },
      uNight: { value: 0 },
      uCloudOffset: { value: new Vector2() },
      uNoise: { value: opts.noise ?? null },
      uSnowLine: { value: 200 },
      uCloudCover: { value: 0.25 },
      uShadeLine: { value: -30 },
      uFocus: { value: new Vector4(0, 0, 0, 0) },
    };
    this.sunLight = new DirectionalLight(0xffffff, 1);
    this.sunLight.target = new Object3D();
  }

  update(clock: Clock, dt: number, opts: EnvUpdateOptions = {}): void {
    const u = this.uniforms;
    u.uTime.value += dt;
    const season = opts.lockSeason ?? clock.season;
    const progress = opts.lockSeason !== undefined ? 0.5 : clock.seasonProgress;
    this.season = season;
    this.weather = clock.weather;

    // ——— Sonne und Mond ———
    const next = ((season + 1) % 4) as Season;
    const seasonBlend = smoothstep(0.6, 1, progress);
    const maxElev = lerp(MAX_ELEVATION[season], MAX_ELEVATION[next], seasonBlend) * DEG;
    const h = clock.hourF;
    const S = clock.sunrise;
    const E = clock.sunset;
    let az: number;
    let elev: number;
    if (h >= S && h <= E) {
      const t = (h - S) / (E - S);
      az = Math.PI * t;
      elev = maxElev * Math.sin(Math.PI * t);
    } else {
      const nightLen = 24 - (E - S);
      const tn = (((h - E) % 24) + 24) % 24 / nightLen;
      az = Math.PI + Math.PI * tn;
      elev = -30 * DEG * Math.sin(Math.PI * tn);
    }
    this.sunElevation = elev;
    this.sunDirection.set(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev));
    const moonElev = -elev * 0.8 + 10 * DEG;
    const moonAz = az - Math.PI;
    this.moonDirection.set(Math.cos(moonAz) * Math.cos(moonElev), Math.sin(moonElev), Math.sin(moonAz) * Math.cos(moonElev));
    // Mondphase über einen 28-Tage-Zyklus
    this.moonPhase = 0.5 - 0.5 * Math.cos(((clock.day % 28) / 28) * Math.PI * 2);

    const eDeg = elev / DEG;
    const mainIsSun = eDeg > -3;
    u.uSunDir.value.copy(mainIsSun ? this.sunDirection : this.moonDirection);
    if (mainIsSun && u.uSunDir.value.y < 0.03) {
      // knapp unter dem Horizont: Licht streift flach über das Land
      u.uSunDir.value.y = 0.03;
      u.uSunDir.value.normalize();
    }

    // ——— Farben nach Sonnenhöhe ———
    let k = 0;
    while (k < KEYS.length - 2 && eDeg > KEYS[k + 1].e) k++;
    const t = clamp((eDeg - KEYS[k].e) / (KEYS[k + 1].e - KEYS[k].e), 0, 1);
    const a = KEY_COLORS[k];
    const b = KEY_COLORS[k + 1];
    const ka = KEYS[k];
    const kb = KEYS[k + 1];
    u.uSkyTop.value.lerpColors(a.top, b.top, t);
    u.uSkyHorizon.value.lerpColors(a.horizon, b.horizon, t);
    u.uSunColor.value.lerpColors(a.sun, b.sun, t);
    u.uAmbientSky.value.lerpColors(a.ambSky, b.ambSky, t);
    u.uAmbientGround.value.lerpColors(a.ambGround, b.ambGround, t);
    u.uShadowTint.value.lerpColors(a.shadow, b.shadow, t);
    u.uRimColor.value.lerpColors(a.rim, b.rim, t);
    u.uFogColor.value.lerpColors(a.fog, b.fog, t);
    let sunI = lerp(ka.sunI, kb.sunI, t);
    let amb = lerp(ka.amb, kb.amb, t);
    if (!mainIsSun) sunI *= 0.55 + 0.45 * this.moonPhase;

    // ——— Wetter (weicher Übergang zum nächsten Viertel-Tag) ———
    const wA = WEATHER[clock.weather];
    const wB = WEATHER[clock.nextWeather];
    const wt = smoothstep(0.8, 1, clock.quarterProgress);
    const overcast = lerp(wA.overcast, wB.overcast, wt);
    const night = clamp(1 - clock.daylight, 0, 1);
    sunI *= 1 - 0.62 * overcast;
    amb *= 1 + 0.35 * overcast;
    const greyTop = night > 0.5 ? OVERCAST_NIGHT : OVERCAST_TOP;
    const greyHorizon = night > 0.5 ? OVERCAST_NIGHT : OVERCAST_HORIZON;
    const dayness = 1 - night * 0.7;
    u.uSkyTop.value.lerp(this.tmpA.copy(greyTop), overcast * 0.75 * dayness);
    u.uSkyHorizon.value.lerp(this.tmpB.copy(greyHorizon), overcast * 0.7 * dayness);
    u.uFogColor.value.lerp(this.tmpB, overcast * 0.6 * dayness);
    u.uSunColor.value.multiplyScalar(sunI);
    u.uAmbientSky.value.multiplyScalar(amb);
    u.uAmbientGround.value.multiplyScalar(amb);
    u.uNight.value = night;
    // tiefe Sonne: das Tal liegt im Schatten des Gebirgsrings, nur die Gipfel glühen noch
    u.uShadeLine.value = mainIsSun ? SHADE_LOW + (SHADE_HIGH - SHADE_LOW) * (1 - smoothstep(0, 8, eDeg)) : SHADE_LOW;

    const fogDensity = lerp(wA.fog, wB.fog, wt);
    const wind = lerp(wA.wind, wB.wind, wt);
    const rain = lerp(wA.rain, wB.rain, wt);
    const cover = lerp(wA.cover, wB.cover, wt);
    // Morgendunst im Tal (4–9 Uhr) und Nebelwetter
    const mist = smoothstep(3.5, 5.5, h) * (1 - smoothstep(7.5, 9.5, h)) * 0.55 + (clock.weather === 'fog' ? 0.7 : 0);
    if (!this.initialized) {
      u.uFogDensity.value = fogDensity;
      u.uWind.value = wind;
      u.uRain.value = rain;
      u.uWet.value = rain > 0 ? 1 : 0;
      u.uCloudCover.value = cover;
      u.uFogHeight.value.set(3.5, mist);
      this.initialized = true;
    } else {
      const f = 1 - Math.exp(-dt / 4);
      u.uFogDensity.value += (fogDensity - u.uFogDensity.value) * f;
      u.uWind.value += (wind - u.uWind.value) * f;
      u.uRain.value += (rain - u.uRain.value) * f;
      u.uCloudCover.value += (cover - u.uCloudCover.value) * f;
      u.uFogHeight.value.y += (mist - u.uFogHeight.value.y) * f;
      // nass wird es schnell, trocken langsam
      const wetTarget = rain > 0.05 ? 1 : 0;
      const rate = wetTarget > u.uWet.value ? 1 / 90 : 1 / 600;
      u.uWet.value = clamp(u.uWet.value + Math.sign(wetTarget - u.uWet.value) * rate * dt, 0, 1);
    }
    const windAngle = 0.6 + 0.3 * Math.sin(u.uTime.value * 0.01);
    u.uCloudOffset.value.x += Math.cos(windAngle) * dt * (0.6 + u.uWind.value * 1.6);
    u.uCloudOffset.value.y += Math.sin(windAngle) * dt * (0.6 + u.uWind.value * 1.6);

    // ——— Jahreszeiten ———
    const p = progress;
    let spring = 0;
    let autumn = 0;
    let bare = 0;
    let snow = 0;
    if (season === 0) {
      spring = smoothstep(0, 0.2, p) * (1 - smoothstep(0.7, 1, p));
      bare = 0.6 * (1 - smoothstep(0, 0.3, p));
      snow = 0.3 * (1 - smoothstep(0, 0.15, p));
    } else if (season === 2) {
      autumn = smoothstep(0, 0.45, p);
      bare = 0.5 * smoothstep(0.75, 1, p);
    } else if (season === 3) {
      autumn = 1 - smoothstep(0, 0.3, p);
      bare = 0.5 + 0.5 * smoothstep(0, 0.15, p) - 0.4 * smoothstep(0.85, 1, p);
      snow = smoothstep(0.05, 0.3, p) * (1 - 0.7 * smoothstep(0.85, 1, p));
    }
    u.uSpring.value = spring;
    u.uAutumn.value = autumn;
    u.uWinterBare.value = bare;
    u.uSnow.value = snow;
    u.uSnowLine.value = lerp(SNOW_LINE[season], SNOW_LINE[next], smoothstep(0.6, 1, p));

    // Schattenlicht folgt dem Hauptlicht
    this.sunLight.color.copy(u.uSunColor.value);
    this.sunLight.intensity = 1;
  }

  /** Schattenlicht auf einen Bereich um `center` ausrichten (Kantenlänge 2·`radius`). */
  aimShadow(center: Vector3, radius: number): void {
    const l = this.sunLight;
    const d = this.uniforms.uSunDir.value;
    l.target.position.copy(center);
    l.position.copy(center).addScaledVector(d, 260);
    const cam = l.shadow.camera;
    cam.left = -radius;
    cam.right = radius;
    cam.top = radius;
    cam.bottom = -radius;
    cam.near = 1;
    cam.far = 600;
    cam.updateProjectionMatrix();
    l.target.updateMatrixWorld();
    l.updateMatrixWorld();
  }
}
