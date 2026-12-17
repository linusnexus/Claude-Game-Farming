import { describe, expect, it } from 'vitest';
import { EPOCH, clockAt, weatherFor } from '../../src/core/clock';

const DAY_MS = 1440 * 1000;

describe('clock', () => {
  it('starts in spring at midnight on the epoch', () => {
    const c = clockAt(EPOCH);
    expect(c.season).toBe(0);
    expect(c.hour).toBe(0);
    expect(c.day).toBe(0);
  });

  it('one real minute is one game hour', () => {
    expect(clockAt(EPOCH + 60_000).hour).toBe(1);
    expect(clockAt(EPOCH + 90_000).minute).toBe(30);
  });

  it('switches to summer after 7 game days', () => {
    expect(clockAt(EPOCH + 7 * DAY_MS).season).toBe(1);
    expect(clockAt(EPOCH + 7 * DAY_MS - 1000).season).toBe(0);
    expect(clockAt(EPOCH + 28 * DAY_MS).season).toBe(0);
    expect(clockAt(EPOCH + 28 * DAY_MS).year).toBe(1);
  });

  it('is night at 2 o’clock and day at noon', () => {
    expect(clockAt(EPOCH + 2 * 60_000).isNight).toBe(true);
    expect(clockAt(EPOCH + 12 * 60_000).isNight).toBe(false);
    expect(clockAt(EPOCH + 12 * 60_000).daylight).toBeCloseTo(1, 5);
  });

  it('weather is deterministic and fits the season', () => {
    for (let d = 0; d < 400; d++) {
      for (let q = 0; q < 4; q++) {
        const w = weatherFor(d, q);
        expect(weatherFor(d, q)).toBe(w);
        const season = Math.floor(d / 7) % 4;
        if (season === 3) expect(w).not.toBe('rain');
        if (season !== 3) expect(w).not.toBe('snow');
      }
    }
  });
});
