// The mindful-minutes permission is asked after the first meditation finishes, never when the
// player opens (it would cover the session and race its prepare), and never after a talk.
import { MeditationAudio } from '@feelingmindful/meditation-audio';
import { playbackManager } from './manager';

let mockFinishedCb: (() => void) | null = null;
let mockState: Record<string, unknown>;
const mockStorage = new Map<string, string>();

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'client-1' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStorage.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      mockStorage.set(k, v);
    }),
  },
}));
jest.mock('@feelingmindful/meditation-audio', () => ({
  MeditationAudio: {
    addStateListener: jest.fn(),
    addProgressListener: jest.fn(),
    addFinishedListener: (cb: () => void) => {
      mockFinishedCb = cb;
    },
    prepare: jest.fn(async () => undefined),
    play: jest.fn(async () => undefined),
    stop: jest.fn(async () => undefined),
    stopAmbient: jest.fn(async () => undefined),
    requestHealthKitAuthorization: jest.fn(async () => true),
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

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function load(lessonId: string, kind?: 'talk') {
  return playbackManager.loadSession({
    lessonId,
    snapshot: { lessonId, title: lessonId, meta: '', coverKind: 'grounding', totalSeconds: 60, ...(kind ? { kind } : {}) },
    chunks: [{ id: 'c1', url: 'https://example.com/a.mp3', durationMs: 60_000, function: 'body' }],
    targetDurationMs: 60_000,
    metadata: { title: lessonId, artist: 'A' },
    autoplay: true,
  });
}

beforeEach(() => {
  mockState = { hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0 };
});

test('opening and playing a session never asks', async () => {
  await load('talk-a', 'talk');
  expect(MeditationAudio.requestHealthKitAuthorization).not.toHaveBeenCalled();
});

test('a finished talk never asks', async () => {
  mockFinishedCb?.();
  await flush();
  expect(MeditationAudio.requestHealthKitAuthorization).not.toHaveBeenCalled();
});

test('the first finished meditation asks, once per install', async () => {
  await load('med-a');
  mockFinishedCb?.();
  await flush();
  await load('med-b');
  mockFinishedCb?.();
  await flush();
  expect(MeditationAudio.requestHealthKitAuthorization).toHaveBeenCalledTimes(1);
});

test("Settings' Connect button asks whenever pressed", async () => {
  await expect(playbackManager.requestHealthKitAuthorization()).resolves.toBe(true);
  expect(MeditationAudio.requestHealthKitAuthorization).toHaveBeenCalledTimes(2);
});
