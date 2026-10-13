// The finish event carries the finished session's own snapshot (SAT-130, Copilot on #1034).
// loadSession replaces the global nowPlaying before the outgoing session stops, so a listener
// reading the store would classify an outgoing talk that finishes in that window as the incoming
// meditation, and record it under the incoming session's clientSessionId.
import { playbackManager } from './manager';

let mockFinishedCb: (() => void) | null = null;
let mockReleaseStop: (() => void) | null = null;
let mockState: Record<string, unknown>;
let mockUuid = 0;

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => `client-${++mockUuid}` }));
jest.mock('@feelingmindful/meditation-audio', () => ({
  MeditationAudio: {
    addStateListener: jest.fn(),
    addProgressListener: jest.fn(),
    addFinishedListener: (cb: () => void) => {
      mockFinishedCb = cb;
    },
    prepare: jest.fn(async () => undefined),
    play: jest.fn(async () => undefined),
    stop: jest.fn(
      () =>
        new Promise<void>((resolve) => {
          mockReleaseStop = resolve;
        }),
    ),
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

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function load(lessonId: string, kind?: 'talk') {
  return playbackManager.loadSession({
    lessonId,
    snapshot: { lessonId, title: lessonId, meta: '', coverKind: 'grounding', totalSeconds: 60, ...(kind ? { kind } : {}) },
    chunks: [{ url: 'https://example.com/a.mp3', durationMs: 60_000, function: 'body' } as never],
    targetDurationMs: 60_000,
    metadata: { title: lessonId, artist: 'A' },
  });
}

beforeEach(() => {
  mockState = { hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0 };
});

test('an outgoing talk finishing while the next meditation loads is delivered as the talk', async () => {
  const finished: unknown[] = [];
  playbackManager.addFinishedListener((lessonId, session) => finished.push([lessonId, session]));

  await load('example-talk-1', 'talk');
  // The meditation starts loading: nowPlaying is replaced, then the talk's stop is awaited.
  const switching = load('example-med-1');
  await flush();
  expect((mockState.nowPlaying as { lessonId: string }).lessonId).toBe('example-med-1');

  mockFinishedCb?.();
  expect(finished).toEqual([
    [
      'example-talk-1',
      expect.objectContaining({ lessonId: 'example-talk-1', kind: 'talk', clientSessionId: 'client-1' }),
    ],
  ]);

  mockReleaseStop?.();
  await switching;
  finished.length = 0;
  mockFinishedCb?.();
  expect(finished).toEqual([
    ['example-med-1', expect.objectContaining({ lessonId: 'example-med-1', clientSessionId: 'client-2' })],
  ]);
  expect((finished[0] as [string, { kind?: string }])[1].kind).toBeUndefined();
});

test('after a stop, a late finish carries no session', async () => {
  const finished: unknown[] = [];
  playbackManager.addFinishedListener((lessonId, session) => finished.push([lessonId, session]));
  const stopping = playbackManager.stop();
  mockReleaseStop?.();
  await stopping;
  mockFinishedCb?.();
  expect(finished).toEqual([[null, null]]);
});
