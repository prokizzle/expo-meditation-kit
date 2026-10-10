import { shouldResignAfterFailure } from './resignOnFailure';

const REFS = ['storage://example-content/example/a.mp3'];

describe('shouldResignAfterFailure (SAT-126)', () => {
  it('re-signs once when a session of signed catalog audio fails', () => {
    expect(shouldResignAfterFailure({ playbackState: 'failed', alreadyRetried: false, audioValues: REFS })).toBe(true);
  });
  it('only once per opened lesson', () => {
    expect(shouldResignAfterFailure({ playbackState: 'failed', alreadyRetried: true, audioValues: REFS })).toBe(false);
  });
  it('never for audio that is not signed per session', () => {
    expect(shouldResignAfterFailure({ playbackState: 'failed', alreadyRetried: false, audioValues: ['https://x.test/a.mp3'] })).toBe(false);
  });
  it('never while the session is healthy', () => {
    for (const state of ['loading', 'ready', 'playing', 'paused', 'finished', undefined]) {
      expect(shouldResignAfterFailure({ playbackState: state, alreadyRetried: false, audioValues: REFS })).toBe(false);
    }
  });
});
