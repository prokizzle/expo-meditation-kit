import { RESUME_LEAD_MS, chunkStartFraction, parseSessionMinutes, sessionMinutesOnOpen, sessionTargetMs } from './sessionLength';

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

describe('chunkStartFraction (SAT-144: a length change resumes at the start of the current chunk)', () => {
  // Three one-minute chunks. As recorded (3 min) there is no silence; at 5 min each gap is 1 min.
  const chunks = [60_000, 60_000, 60_000];
  const asRecorded = 3 * 60_000;
  const fiveMin = 5 * 60_000;

  it('resumes inside the second chunk at its start in the new layout, a moment early', () => {
    // 90 s into 3 min is mid-chunk two. At 5 min chunk two starts at 2:00.
    expect(chunkStartFraction(chunks, asRecorded, fiveMin, 90 / 180)).toBeCloseTo((120_000 - RESUME_LEAD_MS) / fiveMin);
  });

  it('in the silence after a chunk, resumes at the next chunk, so nothing heard repeats', () => {
    // 1:30 into 5 min is the silence after chunk one; chunk two starts at 1:00 as recorded.
    expect(chunkStartFraction(chunks, fiveMin, asRecorded, 90 / 300)).toBeCloseTo((60_000 - RESUME_LEAD_MS) / asRecorded);
  });

  it('starts the first chunk at zero', () => {
    expect(chunkStartFraction(chunks, asRecorded, fiveMin, 0.1)).toBe(0);
  });

  it('past the last chunk, resumes at the end of its speech', () => {
    expect(chunkStartFraction([60_000], 60_000, fiveMin, 1)).toBeCloseTo(60_000 / fiveMin);
    expect(chunkStartFraction(chunks, fiveMin, fiveMin, 1)).toBe(1);
  });

  it('handles no chunks and out-of-range progress', () => {
    expect(chunkStartFraction([], asRecorded, fiveMin, 0.5)).toBe(0);
    expect(chunkStartFraction(chunks, asRecorded, fiveMin, -1)).toBe(0);
    expect(chunkStartFraction([0], 0, 0, 0.5)).toBe(0);
  });
});

describe('sessionMinutesOnOpen (review of #1224)', () => {
  const live = (playbackState: string, sessionMinutes?: number) => ({
    nowPlaying: { lessonId: 'm1', ...(sessionMinutes === undefined ? {} : { sessionMinutes }) },
    playbackState,
  });

  it('reopening the session in progress keeps the length it plays at, whatever the route says', () => {
    for (const state of ['loading', 'ready', 'playing', 'paused']) {
      expect(sessionMinutesOnOpen(live(state, 20), 'm1')).toBe(20);
    }
    expect(sessionMinutesOnOpen(live('playing'), 'm1')).toBeNull();
  });

  it('defers to the route for another lesson, a finished or failed session, or nothing loaded', () => {
    expect(sessionMinutesOnOpen(live('playing', 20), 'm2')).toBeUndefined();
    for (const state of ['idle', 'finished', 'failed']) {
      expect(sessionMinutesOnOpen(live(state, 20), 'm1')).toBeUndefined();
    }
    expect(sessionMinutesOnOpen({ nowPlaying: null, playbackState: 'idle' }, 'm1')).toBeUndefined();
  });
});
