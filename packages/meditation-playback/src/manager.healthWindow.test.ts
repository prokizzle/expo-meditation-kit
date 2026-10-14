// A meditation often finishes with the screen locked. The mindful-minutes request then waits for
// the app to come to the foreground. The native finish path could not write the session that
// prompted it (access was not granted yet). Where native keeps that session itself (iOS) JS leaves
// it alone; elsewhere (Android) JS keeps it with its real start and finish.
import { MeditationAudio } from '@feelingmindful/meditation-audio';
import { playbackManager } from './manager';
import { HEALTH_PENDING_SESSIONS_KEY, HEALTH_PROMPT_KEY } from './healthPrompt';

type StateEvent = { state: string; message?: string };
let mockStateCb: ((e: StateEvent) => void) | null = null;
let mockFinishedCb: (() => void) | null = null;
let mockState: Record<string, unknown>;
const mockStorage = new Map<string, string>();
const mockForeground = { active: false, listeners: [] as (() => void)[] };
let mockNativeKeeps = false;

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'client-1' }));
jest.mock('./appForeground', () => ({
  isAppActive: () => mockForeground.active,
  onceAppActive: (cb: () => void) => {
    mockForeground.listeners.push(cb);
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStorage.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      mockStorage.set(k, v);
    }),
    removeItem: jest.fn(async (k: string) => {
      mockStorage.delete(k);
    }),
  },
}));
jest.mock('@feelingmindful/meditation-audio', () => ({
  MeditationAudio: {
    addStateListener: (cb: (e: StateEvent) => void) => {
      mockStateCb = cb;
    },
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
jest.mock('./healthPendingAuthority', () => ({ nativeKeepsPendingSession: () => mockNativeKeeps }));

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

test('a locked-screen finish asks only on return to the app, and keeps that session', async () => {
  mockState = { hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0 };
  const now = jest.spyOn(Date, 'now');
  await playbackManager.loadSession({
    lessonId: 'med-a',
    snapshot: { lessonId: 'med-a', title: 'A', meta: '', coverKind: 'grounding', totalSeconds: 600 },
    chunks: [{ id: 'c1', url: 'https://example.com/a.mp3', durationMs: 600_000, function: 'body' }],
    targetDurationMs: 600_000,
    metadata: { title: 'A', artist: 'A' },
    autoplay: true,
  });
  now.mockReturnValue(10_000);
  mockStateCb?.({ state: 'playing' });
  now.mockReturnValue(20_000);
  // Paused and resumed: the window still starts at the first play.
  mockStateCb?.({ state: 'paused' });
  mockStateCb?.({ state: 'playing' });
  now.mockReturnValue(610_000);
  mockFinishedCb?.();
  await flush();
  expect(MeditationAudio.requestHealthKitAuthorization).not.toHaveBeenCalled();
  expect(mockStorage.has(HEALTH_PROMPT_KEY)).toBe(false);

  mockForeground.active = true;
  mockForeground.listeners.splice(0).forEach((cb) => cb());
  await flush();
  expect(MeditationAudio.requestHealthKitAuthorization).toHaveBeenCalledTimes(1);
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
  let manager: typeof playbackManager = playbackManager;
  let audio: typeof MeditationAudio = MeditationAudio;
  jest.isolateModules(() => {
    manager = (require('./manager') as typeof import('./manager')).playbackManager;
    audio = (require('@feelingmindful/meditation-audio') as typeof import('@feelingmindful/meditation-audio'))
      .MeditationAudio;
  });
  jest.mocked(audio.requestHealthKitAuthorization).mockClear();
  mockState = { hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0 };
  await manager.loadSession({
    lessonId: 'med-b',
    snapshot: { lessonId: 'med-b', title: 'B', meta: '', coverKind: 'grounding', totalSeconds: 600 },
    chunks: [{ id: 'c1', url: 'https://example.com/b.mp3', durationMs: 600_000, function: 'body' }],
    targetDurationMs: 600_000,
    metadata: { title: 'B', artist: 'B' },
    autoplay: true,
  });
  mockStateCb?.({ state: 'playing' });
  mockFinishedCb?.();
  await flush();
  expect(audio.requestHealthKitAuthorization).toHaveBeenCalledTimes(1);
  expect(mockStorage.has(HEALTH_PENDING_SESSIONS_KEY)).toBe(false);
});
