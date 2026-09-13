import { isLoadedSessionReusable } from './sessionReuse';
import type { PlaybackState } from '../store';

describe('isLoadedSessionReusable', () => {
  it('is false when no lesson is loaded', () => {
    expect(isLoadedSessionReusable(null, 'a', 'idle')).toBe(false);
  });

  it('is false for a different lesson', () => {
    expect(isLoadedSessionReusable('a', 'b', 'playing')).toBe(false);
  });

  it.each<PlaybackState>(['loading', 'ready', 'playing', 'paused', 'idle'])(
    'reuses the same lesson while %s',
    (state) => {
      expect(isLoadedSessionReusable('a', 'a', state)).toBe(true);
    },
  );

  it('does not reuse the loaded lesson while a load for another lesson is in flight', () => {
    // Rapid B → A: A is still current, but a load for B has not assigned currentLessonId yet.
    expect(isLoadedSessionReusable('a', 'a', 'playing', 'b')).toBe(false);
  });

  it('still reuses when the in-flight load is for the same lesson', () => {
    expect(isLoadedSessionReusable('a', 'a', 'playing', 'a')).toBe(true);
  });

  it.each<PlaybackState>(['finished', 'failed'])(
    'does not reuse the same lesson once %s, so it can be prepared again',
    (state) => {
      expect(isLoadedSessionReusable('a', 'a', state)).toBe(false);
    },
  );
});
