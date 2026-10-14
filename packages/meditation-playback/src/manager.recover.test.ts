// A signed URL can expire or be refused mid-session (SAT-126). The manager, not the player screen,
// signs the audio again once and prepares the session again, resuming at the prior position and
// playing if it was playing. Because it lives outside the React tree, it works with the player
// closed too (the mini player).
import * as Sentry from '@sentry/react-native';
import { MeditationAudio } from '@feelingmindful/meditation-audio';
import { playbackManager } from './manager';

type StateEvent = { state: string; message?: string };
let mockStateCb: ((e: StateEvent) => void) | null = null;
let mockState: Record<string, unknown>;
let mockPrepareResults: ('ok' | 'reject')[] = [];

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'client-1' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => 'asked'), setItem: jest.fn(async () => undefined) },
}));
jest.mock('@feelingmindful/meditation-audio', () => ({
  MeditationAudio: {
    addStateListener: (cb: (e: StateEvent) => void) => {
      mockStateCb = cb;
    },
    addProgressListener: jest.fn(),
    addFinishedListener: jest.fn(),
    prepare: jest.fn(async () => {
      if (mockPrepareResults.shift() === 'reject') throw new Error('load failed');
    }),
    play: jest.fn(async () => undefined),
    seek: jest.fn(),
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

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const FRESH = [{ id: 'c1', url: 'https://signed.example.com/fresh.mp3', durationMs: 60_000, function: 'body' }];
let resign: jest.Mock;

function load(withResign = true) {
  return playbackManager.loadSession({
    lessonId: 'med-a',
    snapshot: { lessonId: 'med-a', title: 'A', meta: '', coverKind: 'grounding', totalSeconds: 60 },
    chunks: [{ id: 'c1', url: 'https://signed.example.com/old.mp3', durationMs: 60_000, function: 'body' }],
    targetDurationMs: 60_000,
    metadata: { title: 'A', artist: 'A' },
    autoplay: true,
    ...(withResign ? { resign } : {}),
  });
}

const initialState = () => ({ hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0 });

beforeEach(async () => {
  mockState = initialState();
  await playbackManager.stop();
  mockState = initialState();
  mockPrepareResults = [];
  resign = jest.fn(async () => FRESH);
  jest.clearAllMocks();
});

test('a mid-session failure while playing re-signs, resumes at the prior position and plays', async () => {
  await load();
  mockStateCb?.({ state: 'playing' });
  mockState = { ...mockState, progress: 0.5 };
  mockStateCb?.({ state: 'error', message: 'Chunk c1 could not be loaded' });
  expect(mockState.playbackState).toBe('loading');
  await flush();
  expect(resign).toHaveBeenCalledTimes(1);
  // The re-prepare is marked `resume`, so native keeps the session's start for its mindful sample,
  // and carries the session id native stamps on that sample.
  expect(MeditationAudio.prepare).toHaveBeenLastCalledWith(FRESH, 60_000, {
    title: 'A',
    artist: 'A',
    sessionId: 'client-1',
    resume: true,
  });
  expect(MeditationAudio.seek).toHaveBeenLastCalledWith(0.5);
  expect(MeditationAudio.play).toHaveBeenCalledTimes(2);
  // The failure still reaches Sentry with the engine's message.
  expect((jest.mocked(Sentry.captureException).mock.calls[0][0] as Error).message).toBe('Chunk c1 could not be loaded');
});

test('a fresh prepare is not a resume: native starts a new mindful sample', async () => {
  await load();
  expect(MeditationAudio.prepare).toHaveBeenCalledWith(expect.any(Array), 60_000, {
    title: 'A',
    artist: 'A',
    sessionId: 'client-1',
  });
});

test('a failure during the resume seek or play is reported and fails the session', async () => {
  await load();
  mockStateCb?.({ state: 'playing' });
  mockState = { ...mockState, progress: 0.5 };
  // The recovered session fails again as it resumes playing.
  jest.mocked(MeditationAudio.play).mockImplementationOnce(async () => {
    mockStateCb?.({ state: 'error', message: 'resume failed' });
  });
  mockStateCb?.({ state: 'error', message: 'first failure' });
  await flush();
  expect(resign).toHaveBeenCalledTimes(1);
  const messages = jest.mocked(Sentry.captureException).mock.calls.map(([e]) => (e as Error).message);
  expect(messages).toEqual(['first failure', 'resume failed']);
  expect(mockState.playbackState).toBe('failed');
  expect(playbackManager.currentLesson).toBeNull();
});

test('a session that failed while paused comes back paused', async () => {
  await load();
  mockStateCb?.({ state: 'paused' });
  mockState = { ...mockState, progress: 0.25 };
  mockStateCb?.({ state: 'error' });
  await flush();
  expect(MeditationAudio.seek).toHaveBeenLastCalledWith(0.25);
  expect(MeditationAudio.play).toHaveBeenCalledTimes(1);
});

test('only once per session: a second failure shows the error', async () => {
  await load();
  mockStateCb?.({ state: 'playing' });
  mockStateCb?.({ state: 'error' });
  await flush();
  mockStateCb?.({ state: 'error' });
  expect(mockState.playbackState).toBe('failed');
  expect(resign).toHaveBeenCalledTimes(1);
});

test('audio that is not signed per session fails at once', async () => {
  await load(false);
  mockStateCb?.({ state: 'error' });
  expect(mockState.playbackState).toBe('failed');
});

test('a prepare that fails is signed again and prepared once more', async () => {
  mockPrepareResults = ['reject', 'ok'];
  await load();
  await flush();
  expect(resign).toHaveBeenCalledTimes(1);
  expect(MeditationAudio.prepare).toHaveBeenCalledTimes(2);
  expect(MeditationAudio.play).toHaveBeenCalledTimes(1);
  expect(mockState.playbackState).not.toBe('failed');
});

test('the error shows when the second prepare fails too, or signing fails', async () => {
  mockPrepareResults = ['reject', 'reject'];
  await load();
  await flush();
  expect(mockState.playbackState).toBe('failed');

  await playbackManager.stop();
  mockPrepareResults = [];
  resign = jest.fn(async () => {
    throw new Error('offline');
  });
  await load();
  mockStateCb?.({ state: 'error' });
  await flush();
  expect(mockState.playbackState).toBe('failed');
});

test('ending the session while it re-signs abandons the retry', async () => {
  let release: (v: typeof FRESH) => void = () => undefined;
  resign = jest.fn(() => new Promise<typeof FRESH>((resolve) => {
    release = resolve;
  }));
  await load();
  mockStateCb?.({ state: 'error' });
  await playbackManager.stop();
  release(FRESH);
  await flush();
  expect(MeditationAudio.prepare).toHaveBeenCalledTimes(1);
  expect(mockState.playbackState).toBe('idle');
});

test('a failure after the re-sign is spent stops the soundscape and releases the session', async () => {
  await load();
  playbackManager.setAmbientUrl('https://example.com/rain.mp3');
  await playbackManager.ambientToggle();
  expect(mockState.ambientOn).toBe(true);
  mockStateCb?.({ state: 'playing' });
  mockStateCb?.({ state: 'error' });
  await flush();
  mockStateCb?.({ state: 'error' });
  await flush();
  expect(mockState.playbackState).toBe('failed');
  expect(mockState.ambientOn).toBe(false);
  expect(MeditationAudio.stopAmbient).toHaveBeenCalled();
  expect(playbackManager.currentLesson).toBeNull();
});

test('a stop while the prepare runs never lets the autoplay start audio', async () => {
  let release: () => void = () => undefined;
  jest.mocked(MeditationAudio.prepare).mockImplementationOnce(
    () => new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  const loading = load();
  await flush();
  await playbackManager.stop();
  release();
  await loading;
  expect(MeditationAudio.play).not.toHaveBeenCalled();
});
