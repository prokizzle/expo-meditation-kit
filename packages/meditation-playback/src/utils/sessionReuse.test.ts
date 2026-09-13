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

  it.each<PlaybackState>(['finished', 'failed'])(
    'does not reuse the same lesson once %s, so it can be prepared again',
    (state) => {
      expect(isLoadedSessionReusable('a', 'a', state)).toBe(false);
    },
  );
});
