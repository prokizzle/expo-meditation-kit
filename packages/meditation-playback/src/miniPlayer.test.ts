import { isMiniPlayerVisible, miniPlayerToggleAction } from './miniPlayer';

const session = { lessonId: 'med-a' };

describe('isMiniPlayerVisible', () => {
  it('shows while a session is loading, ready, playing or paused', () => {
    for (const playbackState of ['loading', 'ready', 'playing', 'paused'] as const) {
      expect(isMiniPlayerVisible({ nowPlaying: session, playbackState, savedProgress: 0 })).toBe(true);
    }
  });

  it('hides with nothing loaded', () => {
    expect(isMiniPlayerVisible({ nowPlaying: null, playbackState: 'playing', savedProgress: 0.5 })).toBe(false);
  });

  it('hides after a finish or a failure the engine could not recover from', () => {
    expect(isMiniPlayerVisible({ nowPlaying: session, playbackState: 'finished', savedProgress: 0 })).toBe(false);
    expect(isMiniPlayerVisible({ nowPlaying: session, playbackState: 'failed', savedProgress: 0.4 })).toBe(false);
  });

  it('hides after End session: idle, with no position left to resume', () => {
    expect(isMiniPlayerVisible({ nowPlaying: session, playbackState: 'idle', savedProgress: 0 })).toBe(false);
    expect(isMiniPlayerVisible({ nowPlaying: session, playbackState: 'idle', savedProgress: undefined })).toBe(false);
  });

  it('stays after a relaunch while a saved position can be resumed', () => {
    expect(isMiniPlayerVisible({ nowPlaying: session, playbackState: 'idle', savedProgress: 0.3 })).toBe(true);
  });
});

describe('miniPlayerToggleAction', () => {
  it('toggles the session the engine holds', () => {
    for (const playbackState of ['ready', 'playing', 'paused'] as const) {
      expect(miniPlayerToggleAction({ lessonId: 'med-a', loadedLessonId: 'med-a', playbackState })).toBe('toggle');
    }
  });

  it('opens the player (which resumes and plays) when the engine holds nothing to toggle', () => {
    expect(miniPlayerToggleAction({ lessonId: 'med-a', loadedLessonId: null, playbackState: 'idle' })).toBe('open');
    expect(miniPlayerToggleAction({ lessonId: 'med-a', loadedLessonId: 'med-b', playbackState: 'playing' })).toBe('open');
  });

  it('does nothing while the session is still loading', () => {
    expect(miniPlayerToggleAction({ lessonId: 'med-a', loadedLessonId: 'med-a', playbackState: 'loading' })).toBe('none');
  });
});
