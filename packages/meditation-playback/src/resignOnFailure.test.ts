import { canResignAudio } from './resignOnFailure';

describe('canResignAudio (SAT-126)', () => {
  it('is true for a session with signed catalog audio', () => {
    expect(canResignAudio(['https://x.test/intro.mp3', 'storage://example-content/example/a.mp3'])).toBe(true);
  });
  it('is false for audio that is not signed per session', () => {
    expect(canResignAudio(['https://x.test/a.mp3'])).toBe(false);
    expect(canResignAudio([])).toBe(false);
  });
});
