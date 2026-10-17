import type { Meditation } from '../firebase/firestore';
import { chunkSessionFloorMsFor } from '../supabase/catalog';
import {
  CHUNK_SESSION_FLOOR_MS, MIN_CHUNK_GAP_MS, MIN_FLOORED_CHUNKS, chunkedRecordedMs, flooredMeditation,
} from './chunkFloor';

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

  it('keeps the minimum gap at today\'s behaviour until SAT-142 picks a value', () => {
    expect(MIN_CHUNK_GAP_MS).toBe(0);
  });
});

describe('flooredMeditation', () => {
  it('lifts a short chunk-built meditation to the floor, so every screen shows 10 minutes', () => {
    expect(flooredMeditation(meditation({ duration: 240 }), CHUNK_SESSION_FLOOR_MS, 3).duration).toBe(600);
  });

  it('lifts a chunk-built meditation with no recorded duration too', () => {
    expect(flooredMeditation(meditation({ duration: 0 }), CHUNK_SESSION_FLOOR_MS, 3).duration).toBe(600);
  });

  it('leaves a chunk-built meditation already past the floor as it is', () => {
    const long = meditation({ duration: 900 });
    expect(flooredMeditation(long, CHUNK_SESSION_FLOOR_MS, 3)).toBe(long);
  });

  it('exempts a whole-audio meditation of any length', () => {
    const whole = meditation({ hasChunks: false, duration: 180, audioUrl: 'storage://a.mp3' });
    expect(flooredMeditation(whole, CHUNK_SESSION_FLOOR_MS, 0)).toBe(whole);
  });

  it('changes nothing without a floor (BecomingOne)', () => {
    const short = meditation({ duration: 240 });
    expect(flooredMeditation(short, null, 3)).toBe(short);
  });

  it('exempts a meditation with fewer than two chunks: no gap to spread silence into', () => {
    // Android pads only between chunks, so a lone chunk ends at its speech (SAT-143 review).
    expect(MIN_FLOORED_CHUNKS).toBe(2);
    const lone = meditation({ duration: 240 });
    expect(flooredMeditation(lone, CHUNK_SESSION_FLOOR_MS, 1)).toBe(lone);
    expect(flooredMeditation(lone, CHUNK_SESSION_FLOOR_MS, 0)).toBe(lone);
    expect(flooredMeditation(lone, CHUNK_SESSION_FLOOR_MS, 2).duration).toBe(600);
  });

  it('returns a new object and leaves the input alone', () => {
    const short = meditation({ duration: 240 });
    const out = flooredMeditation(short, CHUNK_SESSION_FLOOR_MS, 3);
    expect(out).not.toBe(short);
    expect(short.duration).toBe(240);
  });
});

describe('chunkedRecordedMs', () => {
  it('is the recorded length when the chunks and the minimum gap fit inside it', () => {
    expect(chunkedRecordedMs(600_000, [100, 100, 100], 5_000)).toBe(600_000);
  });

  it('grows so every gap between chunks gets at least the minimum', () => {
    // 3 chunks of 200 s = 600 s of speech, plus 2 gaps of 5 s.
    expect(chunkedRecordedMs(600_000, [200, 200, 200], 5_000)).toBe(610_000);
  });

  it('adds nothing with today\'s minimum gap', () => {
    expect(chunkedRecordedMs(600_000, [200, 200, 200])).toBe(600_000);
  });

  it('has no gap to widen for a single chunk or none', () => {
    expect(chunkedRecordedMs(300_000, [400], 5_000)).toBe(300_000);
    expect(chunkedRecordedMs(300_000, [], 5_000)).toBe(300_000);
  });

  it('never stretches a lone chunk past its speech, even when its row says 10 minutes', () => {
    // A row an older publish.py floored to 600 s would otherwise promise 10:00 that Android
    // cannot play: it adds silence only between chunks.
    expect(chunkedRecordedMs(600_000, [240])).toBe(240_000);
    expect(chunkedRecordedMs(600_000, [240, Number.NaN])).toBe(240_000);
  });

  it('ignores a chunk with no usable duration', () => {
    expect(chunkedRecordedMs(0, [200, Number.NaN, -1, 200], 1_000)).toBe(401_000);
  });
});
