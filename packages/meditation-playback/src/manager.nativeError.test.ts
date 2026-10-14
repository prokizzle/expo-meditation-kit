// A native decode or load failure arrives as a `state` event ('error' with a message, after the
// engine's own retry), not as a rejected call. The manager reports it to Sentry and the store
// shows the failed state; builds before the contract send 'failed', which reads the same. A late
// failure from a session the engine no longer holds, and a state this bundle does not know, are
// left alone.
import * as Sentry from '@sentry/react-native';
import { MeditationAudio } from '@feelingmindful/meditation-audio';
import { playbackManager } from './manager';

type StateEvent = { state: string; message?: string };
let mockStateCb: ((e: StateEvent) => void) | null = null;
let mockState: Record<string, unknown>;

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'client-1' }));
jest.mock('@feelingmindful/meditation-audio', () => ({
  MeditationAudio: {
    addStateListener: (cb: (e: StateEvent) => void) => {
      mockStateCb = cb;
    },
    addProgressListener: jest.fn(),
    addFinishedListener: jest.fn(),
    prepare: jest.fn(async () => undefined),
    play: jest.fn(async () => undefined),
    stop: jest.fn(async () => undefined),
    startAmbient: jest.fn(async () => undefined),
    stopAmbient: jest.fn(async () => undefined),
    setAmbientVolume: jest.fn(),
  },
}));
jest.mock('./store', () => ({
  usePlaybackStore: {
    getState: () => mockState,
    setState: (update: unknown) => {
      const patch = typeof update === 'function' ? (update as (mockS: unknown) => object)(mockState) : update;
      mockState = { ...mockState, ...(patch as object) };
    },
    subscribe: () => () => undefined,
  },
}));
jest.mock('./log', () => ({ playbackLog: jest.fn() }));

const initialState = () => ({ hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0 });

beforeEach(async () => {
  mockState = initialState();
  await playbackManager.stop();
  mockState = initialState();
  await playbackManager.loadSession({
    lessonId: 'lesson-a',
    snapshot: { lessonId: 'lesson-a', title: 'Lesson A', meta: '', coverKind: 'grounding', totalSeconds: 60 },
    chunks: [{ id: 'c1', url: 'https://example.com/a.mp3', durationMs: 60_000, function: 'body' }],
    targetDurationMs: 60_000,
    metadata: { title: 'Lesson A', artist: 'A', artworkUrl: 'https://example.com/cover.jpg' },
  });
  jest.mocked(Sentry.captureException).mockClear();
});

test("'error' with a message is reported to Sentry and shows the failed state", () => {
  mockStateCb?.({ state: 'error', message: 'Chunk c1 could not be decoded' });
  expect(mockState.playbackState).toBe('failed');
  expect(mockState.isPlaying).toBe(false);
  expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  const [err, ctx] = jest.mocked(Sentry.captureException).mock.calls[0] as [Error, Record<string, unknown>];
  expect(err.message).toBe('Chunk c1 could not be decoded');
  expect(ctx).toEqual({
    tags: { area: 'playback', stage: 'native' },
    extra: { lessonId: 'lesson-a', nativeState: 'error' },
  });
});

test("an older build's 'failed' reads the same", () => {
  mockStateCb?.({ state: 'failed' });
  expect(mockState.playbackState).toBe('failed');
  expect((jest.mocked(Sentry.captureException).mock.calls[0][0] as Error).message).toBe('Native playback failed');
});

test('other states are not reported', () => {
  mockStateCb?.({ state: 'playing' });
  expect(mockState.playbackState).toBe('playing');
  expect(mockState.isPlaying).toBe(true);
  expect(Sentry.captureException).not.toHaveBeenCalled();
});

test('a failure the engine could not recover from releases the session', () => {
  mockStateCb?.({ state: 'error' });
  expect(playbackManager.currentLesson).toBeNull();
});

test('a late failure from a session no longer held is neither reported nor shown', async () => {
  await playbackManager.stop();
  mockStateCb?.({ state: 'error', message: 'late' });
  expect(mockState.playbackState).toBe('idle');
  expect(Sentry.captureException).not.toHaveBeenCalled();
});

test('a state this bundle does not know is ignored, not read as a failure', () => {
  mockStateCb?.({ state: 'playing' });
  mockStateCb?.({ state: 'buffering' });
  expect(mockState.playbackState).toBe('playing');
  expect(Sentry.captureException).not.toHaveBeenCalled();
  expect(playbackManager.currentLesson).toBe('lesson-a');
});

test('a prepare that fails with a native error event too is reported once', async () => {
  await playbackManager.stop();
  jest.mocked(MeditationAudio.prepare).mockImplementationOnce(async () => {
    mockStateCb?.({ state: 'error', message: 'decode failed' });
    throw new Error('decode failed');
  });
  await playbackManager.loadSession({
    lessonId: 'lesson-b',
    snapshot: { lessonId: 'lesson-b', title: 'Lesson B', meta: '', coverKind: 'grounding', totalSeconds: 60 },
    chunks: [{ id: 'c1', url: 'https://example.com/b.mp3', durationMs: 60_000, function: 'body' }],
    targetDurationMs: 60_000,
    metadata: { title: 'Lesson B', artist: 'A' },
  });
  expect(mockState.playbackState).toBe('failed');
  expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  expect(jest.mocked(Sentry.captureException).mock.calls[0][1]).toMatchObject({ tags: { stage: 'prepare' } });
});
