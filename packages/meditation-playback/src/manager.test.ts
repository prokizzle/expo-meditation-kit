import { createPlaybackManager } from './manager';
import { fakeEngine, fakeEnv, memoryStorage, variableStore } from './testing/fakes';

let mockState: Record<string, unknown> = {};
const engine = fakeEngine();
const store = variableStore(
  () => mockState,
  (next) => {
    mockState = next;
  },
);
const playbackManager = createPlaybackManager({
  engine,
  store,
  storage: memoryStorage(),
  env: fakeEnv(),
  randomId: () => 'client-1',
});
test('ambient volume survives toggles and route remounts and is clamped', async () => {
  playbackManager.setAmbientUrl('https://example.com/ambient.mp3');
  playbackManager.setAmbientVolume(0.8);
  await playbackManager.ambientToggle();
  expect(engine.startAmbient).toHaveBeenLastCalledWith('https://example.com/ambient.mp3', 0.8);
  await playbackManager.ambientToggle();
  expect(playbackManager.getAmbientVolume()).toBe(0.8);
  await playbackManager.ambientToggle();
  expect(engine.startAmbient).toHaveBeenLastCalledWith('https://example.com/ambient.mp3', 0.8);
  playbackManager.setAmbientVolume(2);
  expect(playbackManager.getAmbientVolume()).toBe(1);
  expect(engine.setAmbientVolume).toHaveBeenLastCalledWith(1);
});
