// Globale Spieluhr: 1 Echtsekunde = 1 Spielminute. Alle Spieler teilen Tageszeit, Jahreszeit und Wetter.
import { hash2, smoothstep } from './rng';
import type { Season, WeatherKind } from './types';

export const EPOCH = Date.UTC(2026, 0, 1);
export const MINUTES_PER_DAY = 1440;
export const DAYS_PER_SEASON = 7;
export const DAYS_PER_YEAR = DAYS_PER_SEASON * 4;
/** Echte Millisekunden pro Spielminute */
export const MS_PER_GAME_MINUTE = 1000;

export interface Clock {
  ms: number;
  totalMinutes: number;
  day: number;
  hour: number;
  minute: number;
  /** Stunde mit Nachkommastellen */
  hourF: number;
  dayFraction: number;
  season: Season;
  /** 0..1 Fortschritt innerhalb der Jahreszeit */
  seasonProgress: number;
  dayOfSeason: number;
  year: number;
  weather: WeatherKind;
  /** Wetter des nächsten Viertel-Tages (für weiche Übergänge) */
  nextWeather: WeatherKind;
  /** 0..1 Fortschritt im aktuellen Viertel-Tag */
  quarterProgress: number;
  isNight: boolean;
  sunrise: number;
  sunset: number;
  /** 0 Nacht … 1 Tag, weich um Sonnenauf-/-untergang */
  daylight: number;
}

const SUNRISE = [6.0, 5.0, 6.5, 7.5];
const SUNSET = [19.5, 21.0, 18.5, 17.0];

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function seasonOfDay(day: number): Season {
  return mod(Math.floor(day / DAYS_PER_SEASON), 4) as Season;
}

const WEATHER_TABLE: Record<Season, [WeatherKind, number][]> = {
  0: [['clear', 40], ['cloudy', 25], ['rain', 25], ['fog', 10]],
  1: [['clear', 55], ['cloudy', 20], ['rain', 12], ['storm', 8], ['fog', 5]],
  2: [['clear', 30], ['cloudy', 25], ['rain', 25], ['fog', 20]],
  3: [['clear', 30], ['cloudy', 25], ['snow', 35], ['fog', 10]],
};

function rollWeather(season: Season, r: number): WeatherKind {
  const table = WEATHER_TABLE[season];
  let total = 0;
  for (const [, w] of table) total += w;
  let x = r * total;
  for (const [k, w] of table) {
    x -= w;
    if (x < 0) return k;
  }
  return table[0][0];
}

/** Deterministisches Wetter für Tag `day` und Viertel `quarter` (0..3). */
export function weatherFor(day: number, quarter: number): WeatherKind {
  const season = seasonOfDay(day);
  let w = rollWeather(season, hash2(day, 0, 7331));
  for (let q = 1; q <= quarter; q++) {
    if (hash2(day, q, 9127) < 0.55) continue; // Wetter hält an
    w = rollWeather(season, hash2(day, q, 4241));
  }
  return w;
}

export function clockAt(ms: number): Clock {
  const totalMinutes = (ms - EPOCH) / MS_PER_GAME_MINUTE;
  const day = Math.floor(totalMinutes / MINUTES_PER_DAY);
  const minuteOfDay = totalMinutes - day * MINUTES_PER_DAY;
  const hourF = minuteOfDay / 60;
  const hour = Math.floor(hourF);
  const minute = Math.floor(minuteOfDay % 60);
  const season = seasonOfDay(day);
  const dayOfSeason = mod(day, DAYS_PER_SEASON);
  const seasonProgress = (dayOfSeason + minuteOfDay / MINUTES_PER_DAY) / DAYS_PER_SEASON;
  const next = ((season + 1) % 4) as Season;
  // Tageslänge gleitet über die Jahreszeit zur nächsten
  const blend = smoothstep(0.5, 1, seasonProgress) * 0.5;
  const sunrise = SUNRISE[season] + (SUNRISE[next] - SUNRISE[season]) * blend;
  const sunset = SUNSET[season] + (SUNSET[next] - SUNSET[season]) * blend;
  const daylight = smoothstep(sunrise - 0.75, sunrise + 0.75, hourF) * (1 - smoothstep(sunset - 0.75, sunset + 0.75, hourF));
  const quarter = Math.min(3, Math.floor(hourF / 6));
  const weather = weatherFor(day, quarter);
  const nextWeather = quarter < 3 ? weatherFor(day, quarter + 1) : weatherFor(day + 1, 0);
  return {
    ms,
    totalMinutes,
    day,
    hour,
    minute,
    hourF,
    dayFraction: minuteOfDay / MINUTES_PER_DAY,
    season,
    seasonProgress,
    dayOfSeason,
    year: Math.floor(day / DAYS_PER_YEAR),
    weather,
    nextWeather,
    quarterProgress: (hourF - quarter * 6) / 6,
    isNight: hourF < sunrise || hourF >= sunset,
    sunrise,
    sunset,
    daylight,
  };
}

export const WEATHER_NAMES: Record<WeatherKind, string> = {
  clear: 'Sonnig',
  cloudy: 'Bewölkt',
  rain: 'Regen',
  fog: 'Nebel',
  storm: 'Gewitterschauer',
  snow: 'Schnee',
};

export function isWet(w: WeatherKind): boolean {
  return w === 'rain' || w === 'storm';
}
