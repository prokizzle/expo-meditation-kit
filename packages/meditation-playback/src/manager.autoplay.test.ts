// Opening a session starts it as soon as it is prepared (autoplay), exactly once; a re-bind of
// the loaded session (the player reopened from the mini player) keeps its play/pause state.
import { MeditationAudio } from '@feelingmindful/meditation-audio';
import { playbackManager } from './manager';

let mockState: Record<string, unknown>;
const mockCalls: string[] = [];
let mockReleasePrepare: (() => void) | null = null;
let mockHoldPrepare = false;

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'client-1' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => 'asked'), setItem: jest.fn(async () => undefined) },
}));
jest.mock('@feelingmindful/meditation-audio', () => ({
  MeditationAudio: {
    addStateListener: jest.fn(),
    addProgressListener: jest.fn(),
    addFinishedListener: jest.fn(),
    prepare: jest.fn(() => {
      mockCalls.push('prepare');
      if (!mockHoldPrepare) return Promise.resolve();
      return new Promise<void>((resolve) => {
        mockReleasePrepare = resolve;
      });
    }),
    play: jest.fn(async () => {
      mockCalls.push('play');
    }),
    seek: jest.fn((fraction: number) => {
      mockCalls.push(`seek:${fraction}`);
    }),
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

function load(lessonId: string, autoplay?: boolean) {
  return playbackManager.loadSession({
    lessonId,
    snapshot: { lessonId, title: lessonId, meta: '', coverKind: 'grounding', totalSeconds: 60 },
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
  jest.mocked(MeditationAudio.play).mockClear();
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
  expect(MeditationAudio.play).toHaveBeenCalledTimes(1);
});

test('without autoplay the session waits for the listener', async () => {
  await load('med-a');
  expect(MeditationAudio.play).not.toHaveBeenCalled();
});

test('a load ended before its prepare settles never starts playing', async () => {
  mockHoldPrepare = true;
  const loading = load('med-a', true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await playbackManager.stop();
  mockReleasePrepare?.();
  await loading;
  expect(MeditationAudio.play).not.toHaveBeenCalled();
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
  expect(MeditationAudio.play).toHaveBeenCalledTimes(1);
});
