import type { Meditation } from '../firebase/firestore';
import { chunkBellReserveMsFor, chunkMinGapMsFor, chunkSessionFloorMsFor } from '../supabase/catalog';
import {
  CHUNK_SESSION_FLOOR_MS, CLOSING_BELL_MS, CLOSING_BELL_RESERVE_MS, MIN_CHUNK_GAP_MS, MIN_FLOORED_CHUNKS,
  chunkedRecordedMs, flooredMeditation,
} from './chunkFloor';
import { chunkStartFraction, sessionTargetMs } from './sessionLength';

const GAP = MIN_CHUNK_GAP_MS;

const meditation = (overrides: Partial<Meditation> = {}): Meditation => ({
  id: 'm1', title: 'Synthetic Breath', theme: 'rest', hasChunks: true, duration: 240, ...overrides,
});

describe('the chunk-built session floor (SAT-143)', () => {
  it('is ten minutes, for the Example catalog only', () => {
    expect(CHUNK_SESSION_FLOOR_MS).toBe(10 * 60_000);
    expect(chunkSessionFloorMsFor('example')).toBe(CHUNK_SESSION_FLOOR_MS);
    expect(chunkSessionFloorMsFor('becomingone')).toBeNull();
    expect(chunkSessionFloorMsFor(undefined)).toBeNull();
  });

  it('keeps five seconds between chunks, for the Example catalog only (SAT-142)', () => {
    expect(MIN_CHUNK_GAP_MS).toBe(5000);
    expect(chunkMinGapMsFor('example')).toBe(5000);
    expect(chunkMinGapMsFor('becomingone')).toBe(0);
    expect(chunkMinGapMsFor(undefined)).toBe(0);
  });
});

describe('flooredMeditation', () => {
  it('lifts a short chunk-built meditation to the floor, so every screen shows 10 minutes', () => {
    expect(flooredMeditation(meditation({ duration: 240 }), CHUNK_SESSION_FLOOR_MS, [80, 80, 80], GAP).duration).toBe(600);
  });

  it('lifts a chunk-built meditation with no recorded duration too', () => {
    expect(flooredMeditation(meditation({ duration: 0 }), CHUNK_SESSION_FLOOR_MS, [80, 80, 80], GAP).duration).toBe(600);
  });

  it('leaves a chunk-built meditation already past the floor as it is', () => {
    const long = meditation({ duration: 900 });
    expect(flooredMeditation(long, CHUNK_SESSION_FLOOR_MS, [80, 80, 80], GAP)).toBe(long);
  });

  it('exempts a whole-audio meditation of any length', () => {
    const whole = meditation({ hasChunks: false, duration: 180, audioUrl: 'storage://a.mp3' });
    expect(flooredMeditation(whole, CHUNK_SESSION_FLOOR_MS, [], GAP)).toBe(whole);
  });

  it('changes nothing without a floor (BecomingOne)', () => {
    const short = meditation({ duration: 240 });
    expect(flooredMeditation(short, null, [80, 80, 80], 0)).toBe(short);
  });

  it('exempts a meditation with fewer than two chunks: no gap to spread silence into', () => {
    // Android pads only between chunks, so a lone chunk ends at its speech (SAT-143 review).
    expect(MIN_FLOORED_CHUNKS).toBe(2);
    const lone = meditation({ duration: 240 });
    expect(flooredMeditation(lone, CHUNK_SESSION_FLOOR_MS, [240], GAP)).toBe(lone);
    expect(flooredMeditation(lone, CHUNK_SESSION_FLOOR_MS, [], GAP)).toBe(lone);
    expect(flooredMeditation(lone, CHUNK_SESSION_FLOOR_MS, [120, 120], GAP).duration).toBe(600);
  });

  it('lists a long meditation at its speech plus the minimum gaps, the length it plays (SAT-142)', () => {
    // 8 chunks of 90 s = 720 s of speech, plus 7 gaps of 5 s.
    const long = meditation({ duration: 720 });
    const listed = flooredMeditation(long, CHUNK_SESSION_FLOOR_MS, Array.from({ length: 8 }, () => 90), GAP);
    expect(listed.duration).toBe(755);
    expect(chunkedRecordedMs(listed.duration * 1000, Array.from({ length: 8 }, () => 90), GAP)).toBe(755000);
  });

  it('returns a new object and leaves the input alone', () => {
    const short = meditation({ duration: 240 });
    const out = flooredMeditation(short, CHUNK_SESSION_FLOOR_MS, [80, 80, 80], GAP);
    expect(out).not.toBe(short);
    expect(short.duration).toBe(240);
  });
});

describe('chunkedRecordedMs', () => {
  it('is the recorded length when the chunks and the minimum gap fit inside it', () => {
    expect(chunkedRecordedMs(600_000, [100, 100, 100], 5000)).toBe(600_000);
  });

  it('grows so every gap between chunks gets at least the minimum', () => {
    // 3 chunks of 200 s = 600 s of speech, plus 2 gaps of 5 s.
    expect(chunkedRecordedMs(600_000, [200, 200, 200], 5000)).toBe(610_000);
  });

  it('adds nothing without a minimum gap (BecomingOne)', () => {
    expect(chunkedRecordedMs(600_000, [200, 200, 200], 0)).toBe(600_000);
  });

  it('has no gap to widen for a single chunk or none', () => {
    expect(chunkedRecordedMs(300_000, [400], 5000)).toBe(300_000);
    expect(chunkedRecordedMs(300_000, [], 5000)).toBe(300_000);
  });

  it('never stretches a lone chunk past its speech, even when its row says 10 minutes', () => {
    // A row an older publish.py floored to 600 s would otherwise promise 10:00 that Android
    // cannot play: it adds silence only between chunks.
    expect(chunkedRecordedMs(600_000, [240], GAP)).toBe(240_000);
    expect(chunkedRecordedMs(600_000, [240, Number.NaN], GAP)).toBe(240_000);
  });

  it('ignores a chunk with no usable duration', () => {
    expect(chunkedRecordedMs(0, [200, Number.NaN, -1, 200], 1_000)).toBe(401_000);
  });
});

describe('the minimum gap at every session length (SAT-142)', () => {
  /** The silence native puts between chunks: what the target leaves past the speech, shared equally. */
  const gapMs = (targetMs: number, durationsS: readonly number[]) =>
    (targetMs - durationsS.reduce((sum, s) => sum + s * 1000, 0)) / (durationsS.length - 1);

  it.each([
    ['short speech', [40, 50, 60]],
    ['speech near the floor', [150, 150, 150, 148]],
    ['speech past the floor', Array.from({ length: 8 }, () => 90)],
    ['speech past 30 minutes', Array.from({ length: 12 }, () => 160)],
  ])('keeps at least five seconds between chunks for %s, as recorded and at 10, 15, 20 and 30 minutes', (_, durations) => {
    const listed = flooredMeditation(meditation({ duration: durations.reduce((a, b) => a + b, 0) }), CHUNK_SESSION_FLOOR_MS, durations, GAP);
    const recordedMs = chunkedRecordedMs(listed.duration * 1000, durations, GAP);
    expect(recordedMs).toBe(listed.duration * 1000);
    for (const minutes of [null, 10, 15, 20, 30]) {
      expect(gapMs(sessionTargetMs(recordedMs, minutes), durations)).toBeGreaterThanOrEqual(GAP);
    }
  });

  it('keeps the gap before a closing bell too (SAT-146), the bell counted as the last chunk', () => {
    const withBell = [150, 150, 150, 148, 8];
    const recordedMs = chunkedRecordedMs(600_000, withBell, GAP);
    for (const minutes of [null, 10, 15, 20, 30]) {
      expect(gapMs(sessionTargetMs(recordedMs, minutes), withBell)).toBeGreaterThanOrEqual(GAP);
    }
  });

  it('still resumes a length change at the start of a chunk, in the gap before it', () => {
    const durationsMs = [90_000, 90_000, 90_000];
    const fromMs = chunkedRecordedMs(270_000, [90, 90, 90], GAP);
    expect(fromMs).toBe(280_000);
    // Mid-way through the second chunk, moved to 20 minutes: the second chunk starts at 90 s + one
    // gap of (1200 - 270) / 2 s, and the resume lands 500 ms before it.
    const at = chunkStartFraction(durationsMs, fromMs, 1_200_000, 140_000 / fromMs);
    expect(at * 1_200_000).toBeCloseTo(90_000 + 465000 - 500, 3);
  });
});

describe('a lone spoken chunk with the bell (review of #1225)', () => {
  it('keeps the row\'s ten minutes: the bell makes two chunks, so every build pads between them', () => {
    expect(chunkedRecordedMs(600_000, [240, 8], GAP)).toBe(600_000);
  });
});

describe('the closing bell\'s room, kept with the bell on or off (review of #1225, Nick 2026-11-01)', () => {
  const RESERVE = CLOSING_BELL_RESERVE_MS;
  /** The silence native puts between chunks: what the target leaves past the speech, shared equally. */
  const gapMs = (targetMs: number, durationsS: readonly number[]) =>
    (targetMs - durationsS.reduce((sum, s) => sum + s * 1000, 0)) / (durationsS.length - 1);
  // 8 chunks of 90 s = 720 s of speech, past the floor: 7 gaps of 5 s, then the bell's 13 s.
  const speechBound = Array.from({ length: 8 }, () => 90);
  const listedMs = (durations: readonly number[]) =>
    flooredMeditation(meditation({ duration: durations.reduce((a, b) => a + b, 0) }), CHUNK_SESSION_FLOOR_MS, durations, GAP, RESERVE)
      .duration * 1000;

  it('is the bell\'s gap and its ring, for the Example catalog only', () => {
    expect(CLOSING_BELL_MS).toBe(8000);
    expect(RESERVE).toBe(MIN_CHUNK_GAP_MS + CLOSING_BELL_MS);
    expect(chunkBellReserveMsFor('example')).toBe(13_000);
    expect(chunkBellReserveMsFor('becomingone')).toBe(0);
    expect(chunkBellReserveMsFor(undefined)).toBe(0);
  });

  it('changes nothing while the speech, its gaps and the room fit under 10:00', () => {
    expect(listedMs([80, 80, 80])).toBe(600_000);
    expect(chunkedRecordedMs(600_000, [80, 80, 80], GAP, RESERVE)).toBe(600_000);
    // 587 s of speech in two chunks: 587 + 5 + 13 = 605 s, just past the floor.
    expect(listedMs([290, 297])).toBe(605_000);
  });

  it('lists and plays a speech-bound session at one length, the bell on', () => {
    const listed = listedMs(speechBound);
    expect(listed).toBe(768_000);
    expect(chunkedRecordedMs(listed, speechBound, GAP, RESERVE)).toBe(listed);
    // The bell is the last chunk: every gap, the one before it included, keeps five seconds.
    const withBell = [...speechBound, CLOSING_BELL_MS / 1000];
    for (const minutes of [null, 10, 15, 20, 30]) {
      expect(gapMs(sessionTargetMs(listed, minutes), withBell)).toBeGreaterThanOrEqual(GAP);
    }
    expect(gapMs(listed, withBell)).toBe(GAP);
  });

  it('lists and plays a speech-bound session at one length, the bell off: the room is silence between the parts', () => {
    const listed = listedMs(speechBound);
    expect(chunkedRecordedMs(listed, speechBound, GAP, RESERVE)).toBe(listed);
    for (const minutes of [null, 10, 15, 20, 30]) {
      expect(gapMs(sessionTargetMs(listed, minutes), speechBound)).toBeGreaterThanOrEqual(GAP);
    }
    // The 13 s spread over the 7 gaps: (35 + 13) / 7 s each.
    expect(gapMs(listed, speechBound)).toBeCloseTo(48_000 / 7, 6);
  });

  it('keeps no room for a lone spoken chunk, which plays no longer than its speech', () => {
    expect(chunkedRecordedMs(600_000, [240], GAP, RESERVE)).toBe(240_000);
    const lone = meditation({ duration: 240 });
    expect(flooredMeditation(lone, CHUNK_SESSION_FLOOR_MS, [240], GAP, RESERVE)).toBe(lone);
  });
});
