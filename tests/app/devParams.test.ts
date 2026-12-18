import { describe, expect, it } from 'vitest';
import { readDevParams } from '../../src/app/devParams';

describe('Entwickler-Parameter in der Adresse', () => {
  it('liest dev, skipIntro, Uhrzeit, Jahreszeit und Qualität', () => {
    const p = readDevParams('?dev=1&skipIntro=1&hour=15.5&season=2&quality=high&weather=clear');
    expect(p).toEqual({ dev: true, skipIntro: true, hour: 15.5, season: 2, quality: 'high', weather: 'clear' });
  });

  it('ohne dev=1 gelten Uhrzeit und Jahreszeit nicht, die Qualität schon', () => {
    const p = readDevParams('?hour=3&season=1&quality=low');
    expect(p.dev).toBe(false);
    expect(p.hour).toBeUndefined();
    expect(p.season).toBeUndefined();
    expect(p.quality).toBe('low');
  });

  it('dev=buildings öffnet die Gebäude-Schau und gilt als dev', () => {
    const p = readDevParams('?dev=buildings&hour=19');
    expect(p.dev).toBe(true);
    expect(p.scene).toBe('buildings');
    expect(p.hour).toBe(19);
    expect(readDevParams('?dev=1').scene).toBeUndefined();
    expect(readDevParams('?dev=welt').dev).toBe(false);
  });

  it('cam=free startet mit der freien Kamera statt hinter der Figur (nur mit dev=1)', () => {
    expect(readDevParams('?dev=1&cam=free').control).toBe('free');
    expect(readDevParams('?dev=1').control).toBeUndefined();
    expect(readDevParams('?cam=free').control).toBeUndefined();
    expect(readDevParams('?dev=1&cam=drone').control).toBeUndefined();
  });

  it('ignoriert ungültige Werte', () => {
    const p = readDevParams('?dev=1&hour=abc&season=7&quality=mega&weather=hagel');
    expect(p.weather).toBeUndefined();
    expect(p.hour).toBeUndefined();
    expect(p.season).toBeUndefined();
    expect(p.quality).toBeNull();
    expect(readDevParams('').dev).toBe(false);
  });
});
