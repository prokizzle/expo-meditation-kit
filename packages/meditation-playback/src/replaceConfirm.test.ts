import { shouldConfirmReplace } from './index';
import type { PlaybackState } from './store';

const current = { lessonId: 'lesson-1' };

describe('shouldConfirmReplace', () => {
  it('asks before a different session replaces one in progress', () => {
    for (const playbackState of ['loading', 'ready', 'playing', 'paused'] as const) {
      expect(shouldConfirmReplace({ nowPlaying: current, playbackState }, 'lesson-2')).toBe(true);
    }
  });

  it('does not ask when nothing is in progress', () => {
    for (const playbackState of ['idle', 'finished', 'failed'] as const) {
      expect(shouldConfirmReplace({ nowPlaying: current, playbackState }, 'lesson-2')).toBe(false);
    }
  });

  it('does not ask when nothing is loaded, whatever the state says', () => {
    expect(shouldConfirmReplace({ nowPlaying: null, playbackState: 'playing' }, 'lesson-2')).toBe(false);
  });

  it('does not ask when the next session is the one in progress', () => {
    const states: PlaybackState[] = ['loading', 'ready', 'playing', 'paused'];
    for (const playbackState of states) {
      expect(shouldConfirmReplace({ nowPlaying: current, playbackState }, 'lesson-1')).toBe(false);
    }
  });

  it('treats a talk like any other session', () => {
    const talk = { lessonId: 'talk-1', kind: 'talk' as const };
    expect(shouldConfirmReplace({ nowPlaying: talk, playbackState: 'playing' }, 'lesson-2')).toBe(true);
    expect(shouldConfirmReplace({ nowPlaying: talk, playbackState: 'playing' }, 'talk-1')).toBe(false);
  });
});
