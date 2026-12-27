// The real contract is the assignment below: `npm run typecheck` fails if the native module's
// JS surface stops satisfying the AudioEngine interface the manager drives.
import { MeditationAudio } from '@prokizzle/expo-meditation-audio';
import type { AudioEngine } from './engine';

jest.mock('expo-modules-core', () => {
  const fn = () => jest.fn();
  const native = {
    prepare: fn(),
    play: fn(),
    pause: fn(),
    stop: fn(),
    seek: fn(),
    requestHealthAuthorization: fn(),
    startAmbient: fn(),
    stopAmbient: fn(),
    setAmbientVolume: fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  };
  return { requireNativeModule: () => native };
});

const engine: AudioEngine = MeditationAudio;

test('MeditationAudio satisfies AudioEngine', () => expect(typeof engine.prepare).toBe('function'));
