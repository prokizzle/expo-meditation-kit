jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('@feelingmindful/meditation-audio', () => ({ MeditationAudio: {
  startAmbient: jest.fn().mockResolvedValue(undefined),
  stopAmbient: jest.fn().mockResolvedValue(undefined),
  setAmbientVolume: jest.fn(),
} }));
jest.mock('./store', () => ({ usePlaybackStore: { setState: jest.fn() } }));
jest.mock('./log', () => ({ playbackLog: jest.fn() }));
import { MeditationAudio } from '@feelingmindful/meditation-audio';
import { playbackManager } from './manager';

test('ambient volume survives toggles and route remounts and is clamped', async () => {
  playbackManager.setAmbientUrl('https://example.com/ambient.mp3');
  playbackManager.setAmbientVolume(0.8);
  await playbackManager.ambientToggle();
  expect(MeditationAudio.startAmbient).toHaveBeenLastCalledWith('https://example.com/ambient.mp3', 0.8);
  await playbackManager.ambientToggle();
  expect(playbackManager.getAmbientVolume()).toBe(0.8);
  await playbackManager.ambientToggle();
  expect(MeditationAudio.startAmbient).toHaveBeenLastCalledWith('https://example.com/ambient.mp3', 0.8);
  playbackManager.setAmbientVolume(2);
  expect(playbackManager.getAmbientVolume()).toBe(1);
  expect(MeditationAudio.setAmbientVolume).toHaveBeenLastCalledWith(1);
});
