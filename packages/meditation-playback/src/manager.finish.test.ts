// The finish event carries the finished session's own snapshot.
// loadSession replaces the global nowPlaying before the outgoing session stops, so a listener
// reading the store would classify an outgoing talk that finishes in that window as the incoming
// meditation, and record it under the incoming session's clientSessionId.
import { createPlaybackManager } from './manager';
import { fakeEngine, fakeEnv, memoryStorage, variableStore } from './testing/fakes';

let mockReleaseStop: (() => void) | null = null;
let mockState: Record<string, unknown>;
let mockUuid = 0;

const engine = fakeEngine({
  stop: () =>
    new Promise<void>((resolve) => {
      mockReleaseStop = resolve;
    }),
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
  randomId: () => `client-${++mockUuid}`,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function load(lessonId: string, kind?: 'talk') {
  return playbackManager.loadSession({
    lessonId,
    snapshot: { lessonId, title: lessonId, meta: '', coverKey: null, totalSeconds: 60, ...(kind ? { kind } : {}) },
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

  await load('talk-1', 'talk');
  // The meditation starts loading: nowPlaying is replaced, then the talk's stop is awaited.
  const switching = load('med-1');
  await flush();
  expect((mockState.nowPlaying as { lessonId: string }).lessonId).toBe('med-1');

  engine.emitFinished();
  expect(finished).toEqual([
    [
      'talk-1',
      expect.objectContaining({ lessonId: 'talk-1', kind: 'talk', clientSessionId: 'client-1' }),
    ],
  ]);

  mockReleaseStop?.();
  await switching;
  finished.length = 0;
  engine.emitFinished();
  expect(finished).toEqual([
    ['med-1', expect.objectContaining({ lessonId: 'med-1', clientSessionId: 'client-2' })],
  ]);
  expect((finished[0] as [string, { kind?: string }])[1].kind).toBeUndefined();
});

test('after a stop, a late finish carries no session', async () => {
  const finished: unknown[] = [];
  playbackManager.addFinishedListener((lessonId, session) => finished.push([lessonId, session]));
  const stopping = playbackManager.stop();
  mockReleaseStop?.();
  await stopping;
  engine.emitFinished();
  expect(finished).toEqual([[null, null]]);
});
