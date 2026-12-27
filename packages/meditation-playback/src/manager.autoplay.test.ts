// Opening a session starts it as soon as it is prepared (autoplay), exactly once; a re-bind of
// the loaded session (the player reopened from the mini player) keeps its play/pause state.
import { createPlaybackManager } from './manager';
import { fakeEngine, fakeEnv, memoryStorage, variableStore } from './testing/fakes';

let mockState: Record<string, unknown>;
const mockCalls: string[] = [];
let mockReleasePrepare: (() => void) | null = null;
let mockHoldPrepare = false;

const engine = fakeEngine({
  prepare: () => {
    mockCalls.push('prepare');
    if (!mockHoldPrepare) return Promise.resolve();
    return new Promise<void>((resolve) => {
      mockReleasePrepare = resolve;
    });
  },
  play: async () => {
    mockCalls.push('play');
  },
  seek: (fraction: number) => {
    mockCalls.push(`seek:${fraction}`);
  },
});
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
});

function load(lessonId: string, autoplay?: boolean) {
  return playbackManager.loadSession({
    lessonId,
    snapshot: { lessonId, title: lessonId, meta: '', coverKey: null, totalSeconds: 60 },
    chunks: [{ id: 'c1', url: 'https://example.com/a.mp3', durationMs: 60_000, function: 'body' }],
    targetDurationMs: 60_000,
    metadata: { title: lessonId, artist: 'A' },
    ...(autoplay === undefined ? {} : { autoplay }),
  });
}

const initialState = () => ({ hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0 });

beforeEach(async () => {
  mockState = initialState();
  await playbackManager.stop();
  mockState = initialState();
  mockCalls.length = 0;
  mockHoldPrepare = false;
  jest.mocked(engine.play).mockClear();
});

test('an opened session plays once it is prepared, never before', async () => {
  await load('med-a', true);
  expect(mockCalls).toEqual(['prepare', 'play']);
});

test('a saved position is restored before playback starts', async () => {
  mockState = { ...mockState, lastProgressByLesson: { 'med-a': 0.4 } };
  await load('med-a', true);
  expect(mockCalls).toEqual(['prepare', 'seek:0.4', 'play']);
});

test('re-binding the loaded session keeps its play/pause state', async () => {
  await load('med-a', true);
  mockState = { ...mockState, playbackState: 'paused' };
  await load('med-a', true);
  await load('med-a', true);
  expect(engine.play).toHaveBeenCalledTimes(1);
});

test('without autoplay the session waits for the listener', async () => {
  await load('med-a');
  expect(engine.play).not.toHaveBeenCalled();
});

test('a load ended before its prepare settles never starts playing', async () => {
  mockHoldPrepare = true;
  const loading = load('med-a', true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await playbackManager.stop();
  mockReleasePrepare?.();
  await loading;
  expect(engine.play).not.toHaveBeenCalled();
});

test('a double effect (StrictMode) starts one session, playing once', async () => {
  mockHoldPrepare = true;
  const first = load('med-a', true);
  const second = load('med-a', true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  while (mockReleasePrepare) {
    const release = mockReleasePrepare;
    mockReleasePrepare = null;
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  await Promise.all([first, second]);
  expect(engine.play).toHaveBeenCalledTimes(1);
});
