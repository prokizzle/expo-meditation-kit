// A native decode or load failure arrives as a `state` event ('error' with a message, after the
// engine's own retry), not as a rejected call. The manager reports it and the store
// shows the failed state; builds before the contract send 'failed', which reads the same. A late
// failure from a session the engine no longer holds, and a state this bundle does not know, are
// left alone.
import { createPlaybackManager } from './manager';
import { fakeEngine, fakeEnv, fakeReporter, memoryStorage, variableStore } from './testing/fakes';

let mockState: Record<string, unknown>;

const engine = fakeEngine();
const reporter = fakeReporter();
const store = variableStore(
  () => mockState,
  (next) => {
    mockState = next;
  },
);
const playbackManager = createPlaybackManager({
  engine,
  store,
  storage: memoryStorage({ 'meditation-health:requested': 'asked' }),
  env: fakeEnv(),
  randomId: () => 'client-1',
  reporter,
});

const initialState = () => ({ hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0 });

beforeEach(async () => {
  mockState = initialState();
  await playbackManager.stop();
  mockState = initialState();
  await playbackManager.loadSession({
    lessonId: 'lesson-a',
    snapshot: { lessonId: 'lesson-a', title: 'Lesson A', meta: '', coverKey: null, totalSeconds: 60 },
    chunks: [{ id: 'c1', url: 'https://example.com/a.mp3', durationMs: 60_000, function: 'body' }],
    targetDurationMs: 60_000,
    metadata: { title: 'Lesson A', artist: 'A', artworkUrl: 'https://example.com/cover.jpg' },
  });
  jest.mocked(reporter.captureException).mockClear();
});

test("'error' with a message is reported and shows the failed state", () => {
  engine.emitState({ state: 'error', message: 'Chunk c1 could not be decoded' });
  expect(mockState.playbackState).toBe('failed');
  expect(mockState.isPlaying).toBe(false);
  expect(reporter.captureException).toHaveBeenCalledTimes(1);
  const [err, ctx] = jest.mocked(reporter.captureException).mock.calls[0] as [Error, Record<string, unknown>];
  expect(err.message).toBe('Chunk c1 could not be decoded');
  expect(ctx).toEqual({
    tags: { area: 'playback', stage: 'native' },
    extra: { lessonId: 'lesson-a', nativeState: 'error' },
  });
});

test("an older build's 'failed' reads the same", () => {
  engine.emitState({ state: 'failed' });
  expect(mockState.playbackState).toBe('failed');
  expect((jest.mocked(reporter.captureException).mock.calls[0][0] as Error).message).toBe('Native playback failed');
});

test('other states are not reported', () => {
  engine.emitState({ state: 'playing' });
  expect(mockState.playbackState).toBe('playing');
  expect(mockState.isPlaying).toBe(true);
  expect(reporter.captureException).not.toHaveBeenCalled();
});

test('a failure the engine could not recover from releases the session', () => {
  engine.emitState({ state: 'error' });
  expect(playbackManager.currentLesson).toBeNull();
});

test('a late failure from a session no longer held is neither reported nor shown', async () => {
  await playbackManager.stop();
  engine.emitState({ state: 'error', message: 'late' });
  expect(mockState.playbackState).toBe('idle');
  expect(reporter.captureException).not.toHaveBeenCalled();
});

test('a state this bundle does not know is ignored, not read as a failure', () => {
  engine.emitState({ state: 'playing' });
  engine.emitState({ state: 'buffering' });
  expect(mockState.playbackState).toBe('playing');
  expect(reporter.captureException).not.toHaveBeenCalled();
  expect(playbackManager.currentLesson).toBe('lesson-a');
});

test('a prepare that fails with a native error event too is reported once', async () => {
  await playbackManager.stop();
  jest.mocked(engine.prepare).mockImplementationOnce(async () => {
    engine.emitState({ state: 'error', message: 'decode failed' });
    throw new Error('decode failed');
  });
  await playbackManager.loadSession({
    lessonId: 'lesson-b',
    snapshot: { lessonId: 'lesson-b', title: 'Lesson B', meta: '', coverKey: null, totalSeconds: 60 },
    chunks: [{ id: 'c1', url: 'https://example.com/b.mp3', durationMs: 60_000, function: 'body' }],
    targetDurationMs: 60_000,
    metadata: { title: 'Lesson B', artist: 'A' },
  });
  expect(mockState.playbackState).toBe('failed');
  expect(reporter.captureException).toHaveBeenCalledTimes(1);
  expect(jest.mocked(reporter.captureException).mock.calls[0][1]).toMatchObject({ tags: { stage: 'prepare' } });
});
