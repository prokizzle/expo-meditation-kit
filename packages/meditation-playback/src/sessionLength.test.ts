import { parseSessionMinutes, sessionTargetMs } from './sessionLength';

describe('parseSessionMinutes (SAT-124)', () => {
  it('reads a whole number of minutes from the player route', () => {
    expect(parseSessionMinutes('15')).toBe(15);
    expect(parseSessionMinutes(['20'])).toBe(20);
  });
  it('ignores anything else, so the session plays as recorded', () => {
    for (const bad of [undefined, '', 'abc', '0', '-5', '12.5', '181', ['x']]) {
      expect(parseSessionMinutes(bad)).toBeNull();
    }
  });
});

describe('sessionTargetMs', () => {
  it('pads to the chosen length', () => {
    expect(sessionTargetMs(8 * 60_000, 15)).toBe(15 * 60_000);
  });
  it('never goes below the recorded length', () => {
    expect(sessionTargetMs(12 * 60_000, 10)).toBe(12 * 60_000);
  });
  it('plays as recorded with no choice', () => {
    expect(sessionTargetMs(9 * 60_000, null)).toBe(9 * 60_000);
  });
});
