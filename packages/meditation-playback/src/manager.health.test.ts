// The mindful-minutes permission is asked after the first meditation finishes, never when the
// player opens (it would cover the session and race its prepare), and never after a talk.
import { createPlaybackManager } from './manager';
import { fakeEngine, fakeEnv, variableStore } from './testing/fakes';

let mockState: Record<string, unknown>;
const mockStorage = new Map<string, string>();

const engine = fakeEngine();
const store = variableStore(
  () => mockState,
  (next) => {
    mockState = next;
  },
);
const playbackManager = createPlaybackManager({
  engine,
  store,
  storage: {
    getItem: jest.fn(async (k: string) => mockStorage.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      mockStorage.set(k, v);
    }),
    removeItem: jest.fn(async (k: string) => {
      mockStorage.delete(k);
    }),
  },
  env: fakeEnv(),
  randomId: () => 'client-1',
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function load(lessonId: string, kind?: 'talk') {
  return playbackManager.loadSession({
    lessonId,
    snapshot: { lessonId, title: lessonId, meta: '', coverKey: null, totalSeconds: 60, ...(kind ? { kind } : {}) },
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
  expect(engine.requestHealthAuthorization).not.toHaveBeenCalled();
});

test('a finished talk never asks', async () => {
  engine.emitFinished();
  await flush();
  expect(engine.requestHealthAuthorization).not.toHaveBeenCalled();
});

test('the first finished meditation asks, once per install', async () => {
  await load('med-a');
  engine.emitFinished();
  await flush();
  await load('med-b');
  engine.emitFinished();
  await flush();
  expect(engine.requestHealthAuthorization).toHaveBeenCalledTimes(1);
});

test("Settings' Connect button asks whenever pressed", async () => {
  await expect(playbackManager.requestHealthAuthorization()).resolves.toBe(true);
  expect(engine.requestHealthAuthorization).toHaveBeenCalledTimes(2);
});
