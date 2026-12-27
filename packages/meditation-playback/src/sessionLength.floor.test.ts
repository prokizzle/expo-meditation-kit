// The catalog's minimum gap holds at every session length the player offers. chunkFloor.ts moved
// to @prokizzle/meditation-catalog; these cases tie its floor to sessionLength.ts, so they stay here.
import {
  CHUNK_SESSION_FLOOR_MS, CLOSING_BELL_MS, CLOSING_BELL_RESERVE_MS, MIN_CHUNK_GAP_MS, chunkedRecordedMs, flooredMeditation,
  type Meditation,
} from '@prokizzle/meditation-catalog';
import { chunkStartFraction, sessionTargetMs } from './sessionLength';

const GAP = MIN_CHUNK_GAP_MS;

const meditation = (overrides: Partial<Meditation> = {}): Meditation => ({
  id: 'm1', title: 'Synthetic Breath', theme: 'rest', hasChunks: true, duration: 240, ...overrides,
});

describe('the minimum gap at every session length', () => {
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

  it('keeps the gap before a closing bell too, the bell counted as the last chunk', () => {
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

describe('the closing bell\'s room at every session length', () => {
  const RESERVE = CLOSING_BELL_RESERVE_MS;
  /** The silence native puts between chunks: what the target leaves past the speech, shared equally. */
  const gapMs = (targetMs: number, durationsS: readonly number[]) =>
    (targetMs - durationsS.reduce((sum, s) => sum + s * 1000, 0)) / (durationsS.length - 1);
  // 8 chunks of 90 s = 720 s of speech, past the floor: 7 gaps of 5 s, then the bell's 13 s.
  const speechBound = Array.from({ length: 8 }, () => 90);
  const listedMs = (durations: readonly number[]) =>
    flooredMeditation(meditation({ duration: durations.reduce((a, b) => a + b, 0) }), CHUNK_SESSION_FLOOR_MS, durations, GAP, RESERVE)
      .duration * 1000;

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
});
