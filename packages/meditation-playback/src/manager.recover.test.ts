// A signed URL can expire or be refused mid-session. The manager, not the player screen,
// signs the audio again once and prepares the session again, resuming at the prior position and
// playing if it was playing. Because it lives outside the React tree, it works with the player
// closed too (the mini player).
import { createPlaybackManager } from './manager';
import { fakeEngine, fakeEnv, fakeReporter, memoryStorage, variableStore } from './testing/fakes';

let mockState: Record<string, unknown>;
let mockPrepareResults: ('ok' | 'reject')[] = [];

const engine = fakeEngine({
  prepare: async () => {
    if (mockPrepareResults.shift() === 'reject') throw new Error('load failed');
  },
});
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

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const FRESH = [{ id: 'c1', url: 'https://signed.example.com/fresh.mp3', durationMs: 60_000, function: 'body' }];
let resign: jest.Mock;

function load(withResign = true) {
  return playbackManager.loadSession({
    lessonId: 'med-a',
    snapshot: { lessonId: 'med-a', title: 'A', meta: '', coverKey: null, totalSeconds: 60 },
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
  engine.emitState({ state: 'playing' });
  mockState = { ...mockState, progress: 0.5 };
  engine.emitState({ state: 'error', message: 'Chunk c1 could not be loaded' });
  expect(mockState.playbackState).toBe('loading');
  await flush();
  expect(resign).toHaveBeenCalledTimes(1);
  // The re-prepare is marked `resume`, so native keeps the session's start for its mindful sample,
  // and carries the session id native stamps on that sample.
  expect(engine.prepare).toHaveBeenLastCalledWith(FRESH, 60_000, {
    title: 'A',
    artist: 'A',
    sessionId: 'client-1',
    resume: true,
  });
  expect(engine.seek).toHaveBeenLastCalledWith(0.5);
  expect(engine.play).toHaveBeenCalledTimes(2);
  // The failure still reaches the reporter with the engine's message.
  expect((jest.mocked(reporter.captureException).mock.calls[0][0] as Error).message).toBe('Chunk c1 could not be loaded');
});

test('a fresh prepare is not a resume: native starts a new mindful sample', async () => {
  await load();
  expect(engine.prepare).toHaveBeenCalledWith(expect.any(Array), 60_000, {
    title: 'A',
    artist: 'A',
    sessionId: 'client-1',
  });
});

test('a failure during the resume seek or play is reported and fails the session', async () => {
  await load();
  engine.emitState({ state: 'playing' });
  mockState = { ...mockState, progress: 0.5 };
  // The recovered session fails again as it resumes playing.
  jest.mocked(engine.play).mockImplementationOnce(async () => {
    engine.emitState({ state: 'error', message: 'resume failed' });
  });
  engine.emitState({ state: 'error', message: 'first failure' });
  await flush();
  expect(resign).toHaveBeenCalledTimes(1);
  const messages = jest.mocked(reporter.captureException).mock.calls.map(([e]) => (e as Error).message);
  expect(messages).toEqual(['first failure', 'resume failed']);
  expect(mockState.playbackState).toBe('failed');
  expect(playbackManager.currentLesson).toBeNull();
});

test('a session that failed while paused comes back paused', async () => {
  await load();
  engine.emitState({ state: 'paused' });
  mockState = { ...mockState, progress: 0.25 };
  engine.emitState({ state: 'error' });
  await flush();
  expect(engine.seek).toHaveBeenLastCalledWith(0.25);
  expect(engine.play).toHaveBeenCalledTimes(1);
});

test('only once per session: a second failure shows the error', async () => {
  await load();
  engine.emitState({ state: 'playing' });
  engine.emitState({ state: 'error' });
  await flush();
  engine.emitState({ state: 'error' });
  expect(mockState.playbackState).toBe('failed');
  expect(resign).toHaveBeenCalledTimes(1);
});

test('audio that is not signed per session fails at once', async () => {
  await load(false);
  engine.emitState({ state: 'error' });
  expect(mockState.playbackState).toBe('failed');
});

test('a prepare that fails is signed again and prepared once more', async () => {
  mockPrepareResults = ['reject', 'ok'];
  await load();
  await flush();
  expect(resign).toHaveBeenCalledTimes(1);
  expect(engine.prepare).toHaveBeenCalledTimes(2);
  expect(engine.play).toHaveBeenCalledTimes(1);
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
  engine.emitState({ state: 'error' });
  await flush();
  expect(mockState.playbackState).toBe('failed');
});

test('ending the session while it re-signs abandons the retry', async () => {
  let release: (v: typeof FRESH) => void = () => undefined;
  resign = jest.fn(() => new Promise<typeof FRESH>((resolve) => {
    release = resolve;
  }));
  await load();
  engine.emitState({ state: 'error' });
  await playbackManager.stop();
  release(FRESH);
  await flush();
  expect(engine.prepare).toHaveBeenCalledTimes(1);
  expect(mockState.playbackState).toBe('idle');
});

test('a failure after the re-sign is spent stops the soundscape and releases the session', async () => {
  await load();
  playbackManager.setAmbientUrl('https://example.com/rain.mp3');
  await playbackManager.ambientToggle();
  expect(mockState.ambientOn).toBe(true);
  engine.emitState({ state: 'playing' });
  engine.emitState({ state: 'error' });
  await flush();
  engine.emitState({ state: 'error' });
  await flush();
  expect(mockState.playbackState).toBe('failed');
  expect(mockState.ambientOn).toBe(false);
  expect(engine.stopAmbient).toHaveBeenCalled();
  expect(playbackManager.currentLesson).toBeNull();
});

test('a stop while the prepare runs never lets the autoplay start audio', async () => {
  let release: () => void = () => undefined;
  jest.mocked(engine.prepare).mockImplementationOnce(
    () => new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  const loading = load();
  await flush();
  await playbackManager.stop();
  release();
  await loading;
  expect(engine.play).not.toHaveBeenCalled();
});
