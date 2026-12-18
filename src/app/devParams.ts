// Parameter in der Adresse: ?quality=low|medium|high|ultra für alle; mit ?dev=1 zusätzlich
// skipIntro, feste Uhrzeit (hour), Jahreszeit (season) und Wetter (weather) für Tests und Bildschirmfotos.
// ?cam=free (mit dev=1) startet mit der freien Übersichts-Kamera statt hinter der Spielfigur.
// ?dev=buildings zeigt statt des Spielstands die Gebäude-Schau (alle Gebäude in mehreren Stufen).
import type { Season, WeatherKind } from '../core/types';
import { parseQuality, type Quality } from '../world/quality';

export interface DevParams {
  dev: boolean;
  skipIntro: boolean;
  hour?: number;
  season?: Season;
  weather?: WeatherKind;
  quality: Quality | null;
  /** Schau statt Spielstand */
  scene?: 'buildings';
  /** freie Kamera statt Third-Person */
  control?: 'free';
}

const WEATHERS: readonly WeatherKind[] = ['clear', 'cloudy', 'rain', 'fog', 'storm', 'snow'];

export function readDevParams(search: string): DevParams {
  const q = new URLSearchParams(search);
  const dev = q.get('dev') === '1' || q.get('dev') === 'buildings';
  const out: DevParams = { dev, skipIntro: dev && q.get('skipIntro') === '1', quality: parseQuality(q.get('quality')) };
  if (q.get('dev') === 'buildings') out.scene = 'buildings';
  if (dev) {
    const hour = Number(q.get('hour'));
    if (q.has('hour') && Number.isFinite(hour) && hour >= 0 && hour < 24) out.hour = hour;
    const season = Number(q.get('season'));
    if (q.has('season') && Number.isInteger(season) && season >= 0 && season <= 3) out.season = season as Season;
    const weather = q.get('weather');
    if (weather && (WEATHERS as readonly string[]).includes(weather)) out.weather = weather as WeatherKind;
    if (q.get('cam') === 'free') out.control = 'free';
  }
  return out;
}
