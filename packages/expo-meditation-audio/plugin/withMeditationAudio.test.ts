// eslint-disable-next-line @typescript-eslint/no-require-imports
const { applyBackgroundAudio } = require('./withMeditationAudio');

describe('withMeditationAudio', () => {
  test('adds the audio background mode once, even when applied twice', () => {
    const once = applyBackgroundAudio({});
    const twice = applyBackgroundAudio(once);
    expect(twice.UIBackgroundModes).toEqual(['audio']);
    expect(twice).toEqual(once);
  });

  test('keeps the background modes and plist keys already there', () => {
    const input = { UIBackgroundModes: ['fetch'], Other: 'x' };
    const out = applyBackgroundAudio(input);
    expect(out.UIBackgroundModes).toEqual(['fetch', 'audio']);
    expect(out.Other).toBe('x');
    expect(input.UIBackgroundModes).toEqual(['fetch']);
  });
});
