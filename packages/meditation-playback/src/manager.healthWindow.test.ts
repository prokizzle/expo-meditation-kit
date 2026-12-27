// A meditation often finishes with the screen locked. The mindful-minutes request then waits for
// the app to come to the foreground. The native finish path could not write the session that
// prompted it (access was not granted yet). Where native keeps that session itself (iOS) JS leaves
// it alone; elsewhere (Android) JS keeps it with its real start and finish.
import { HEALTH_PENDING_SESSIONS_KEY, HEALTH_PROMPT_KEY } from '@prokizzle/meditation-health';
import { createPlaybackManager } from './manager';
import { type FakeEngine, fakeEngine, memoryStorage, variableStore } from './testing/fakes';

let mockState: Record<string, unknown>;
const storage = memoryStorage();
const mockStorage = storage.data;
const mockForeground = { active: false, listeners: [] as (() => void)[] };
let mockNativeKeeps = false;

const store = variableStore(
  () => mockState,
  (next) => {
    mockState = next;
  },
);

/** A manager as the app builds it at launch: the platform authority is read once, then. */
function makeManager(engine: FakeEngine) {
  return createPlaybackManager({
    engine,
    store,
    storage,
    env: {
      isActive: () => mockForeground.active,
      onceActive: (cb) => {
        mockForeground.listeners.push(cb);
      },
      nativeKeepsPendingSession: () => mockNativeKeeps,
    },
    randomId: () => 'client-1',
  });
}

const engine = fakeEngine();
const playbackManager = makeManager(engine);

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

test('a locked-screen finish asks only on return to the app, and keeps that session', async () => {
  mockState = { hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0 };
  const now = jest.spyOn(Date, 'now');
  await playbackManager.loadSession({
    lessonId: 'med-a',
    snapshot: { lessonId: 'med-a', title: 'A', meta: '', coverKey: null, totalSeconds: 600 },
    chunks: [{ id: 'c1', url: 'https://example.com/a.mp3', durationMs: 600_000, function: 'body' }],
    targetDurationMs: 600_000,
    metadata: { title: 'A', artist: 'A' },
    autoplay: true,
  });
  now.mockReturnValue(10_000);
  engine.emitState({ state: 'playing' });
  now.mockReturnValue(20_000);
  // Paused and resumed: the window still starts at the first play.
  engine.emitState({ state: 'paused' });
  engine.emitState({ state: 'playing' });
  now.mockReturnValue(610_000);
  engine.emitFinished();
  await flush();
  expect(engine.requestHealthAuthorization).not.toHaveBeenCalled();
  expect(mockStorage.has(HEALTH_PROMPT_KEY)).toBe(false);

  mockForeground.active = true;
  mockForeground.listeners.splice(0).forEach((cb) => cb());
  await flush();
  expect(engine.requestHealthAuthorization).toHaveBeenCalledTimes(1);
  expect(mockStorage.get(HEALTH_PROMPT_KEY)).toBe('asked');
  expect(JSON.parse(mockStorage.get(HEALTH_PENDING_SESSIONS_KEY) ?? '[]')).toEqual([
    { id: 'client-1', startMs: 10_000, endMs: 610_000 },
  ]);
  now.mockRestore();
});

test('where native keeps the session (iOS), the grant leaves it to native and JS keeps nothing', async () => {
  mockNativeKeeps = true;
  mockStorage.clear();
  mockForeground.active = true;
  const audio = fakeEngine();
  const manager = makeManager(audio);
  mockState = { hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0 };
  await manager.loadSession({
    lessonId: 'med-b',
    snapshot: { lessonId: 'med-b', title: 'B', meta: '', coverKey: null, totalSeconds: 600 },
    chunks: [{ id: 'c1', url: 'https://example.com/b.mp3', durationMs: 600_000, function: 'body' }],
    targetDurationMs: 600_000,
    metadata: { title: 'B', artist: 'B' },
    autoplay: true,
  });
  audio.emitState({ state: 'playing' });
  audio.emitFinished();
  await flush();
  expect(audio.requestHealthAuthorization).toHaveBeenCalledTimes(1);
  expect(mockStorage.has(HEALTH_PENDING_SESSIONS_KEY)).toBe(false);
});
