// SAT-144: changing a session's length mid-session prepares it again at the new length and
// resumes at the start of the current chunk. It stays one session: one finish, one recorded
// session id, one mindful-minutes window from the session's first play.
import { MeditationAudio } from '@feelingmindful/meditation-audio';
import { playbackManager } from './manager';
import { RESUME_LEAD_MS } from './sessionLength';

type StateEvent = { state: string; message?: string };
let mockStateCb: ((e: StateEvent) => void) | null = null;
let mockFinishedCb: (() => void) | null = null;
let mockState: Record<string, unknown>;
let mockNow = 1_000_000;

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
    addFinishedListener: (cb: () => void) => {
      mockFinishedCb = cb;
    },
    prepare: jest.fn(async () => undefined),
    play: jest.fn(async () => undefined),
    seek: jest.fn(),
    stop: jest.fn(async () => undefined),
    startAmbient: jest.fn(async () => undefined),
    stopAmbient: jest.fn(async () => undefined),
    setAmbientVolume: jest.fn(),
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

// Three one-minute chunks, as recorded (3 min), then lengthened to 5 min.
const CHUNKS = [1, 2, 3].map((n) => ({ id: `c${n}`, url: `https://example.com/${n}.mp3`, durationMs: 60_000, function: 'body' as const }));
const RECORDED_MS = 180_000;
const FIVE_MIN_MS = 300_000;

function load() {
  return playbackManager.loadSession({
    lessonId: 'med-a',
    snapshot: { lessonId: 'med-a', title: 'A', meta: '', coverKind: 'grounding', totalSeconds: 180 },
    chunks: CHUNKS,
    targetDurationMs: RECORDED_MS,
    metadata: { title: 'A', artist: 'A' },
    autoplay: true,
  });
}

const retarget = (targetDurationMs: number, sessionMinutes?: number) =>
  playbackManager.retargetSession({ lessonId: 'med-a', targetDurationMs, totalSeconds: targetDurationMs / 1000, sessionMinutes });

beforeEach(async () => {
  mockState = { hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0, progress: 0 };
  await playbackManager.stop();
  mockState = { hasHydrated: true, nowPlaying: null, lastProgressByLesson: {}, playbackState: 'idle', lastProgress: 0, progress: 0 };
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockImplementation(() => mockNow);
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('a new length mid-session re-prepares the same session and resumes at the chunk start, playing', async () => {
  await load();
  mockStateCb?.({ state: 'playing' });
  mockState = { ...mockState, progress: 0.5 }; // 1:30, inside chunk two
  await retarget(FIVE_MIN_MS, 5);

  expect(MeditationAudio.prepare).toHaveBeenCalledTimes(2);
  // Same chunks, marked `resume`, same session id: native keeps the session's start.
  expect(MeditationAudio.prepare).toHaveBeenLastCalledWith(CHUNKS, FIVE_MIN_MS, {
    title: 'A',
    artist: 'A',
    sessionId: 'client-1',
    resume: true,
  });
  const resumeAt = (120_000 - RESUME_LEAD_MS) / FIVE_MIN_MS;
  expect(MeditationAudio.seek).toHaveBeenLastCalledWith(resumeAt);
  expect(MeditationAudio.play).toHaveBeenCalledTimes(2);
  expect(mockState.nowPlaying).toMatchObject({ clientSessionId: 'client-1', totalSeconds: 300, sessionMinutes: 5 });
  expect((mockState.lastProgressByLesson as Record<string, number>)['med-a']).toBe(resumeAt);
});

test('a paused session stays paused at its new position', async () => {
  await load();
  mockStateCb?.({ state: 'playing' });
  mockStateCb?.({ state: 'paused' });
  mockState = { ...mockState, progress: 0.5 };
  await retarget(FIVE_MIN_MS, 5);
  expect(MeditationAudio.prepare).toHaveBeenCalledTimes(2);
  expect(MeditationAudio.play).toHaveBeenCalledTimes(1);
});

test('the session finishes once, with its first id and a mindful window from its first play', async () => {
  const finished = jest.fn();
  const unsubscribe = playbackManager.addFinishedListener(finished);
  await load();
  mockStateCb?.({ state: 'playing' });
  const startedAt = mockNow;
  mockNow += 90_000;
  mockState = { ...mockState, progress: 0.5 };
  await retarget(FIVE_MIN_MS, 5);
  mockStateCb?.({ state: 'playing' });
  mockNow += 60_000;
  await retarget(RECORDED_MS);
  mockStateCb?.({ state: 'playing' });
  mockNow += 60_000;
  mockFinishedCb?.();
  unsubscribe();

  expect(finished).toHaveBeenCalledTimes(1);
  const [lessonId, snap] = finished.mock.calls[0];
  expect(lessonId).toBe('med-a');
  expect(snap).toMatchObject({ clientSessionId: 'client-1', totalSeconds: 180 });
  expect(snap.sessionMinutes).toBeUndefined();
  // Every prepare after the first is a resume of the same session, never a fresh sample.
  const calls = (MeditationAudio.prepare as jest.Mock).mock.calls;
  expect(calls.map((c) => c[2].sessionId)).toEqual(['client-1', 'client-1', 'client-1']);
  expect(calls.map((c) => !!c[2].resume)).toEqual([false, true, true]);
  // The JS window starts at the first play, not at either re-prepare.
  expect((playbackManager as unknown as { sessionStartedAt: number }).sessionStartedAt).toBe(startedAt);
});

test('ignores the same length, another lesson, and a session not yet prepared', async () => {
  await retarget(FIVE_MIN_MS);
  expect(MeditationAudio.prepare).not.toHaveBeenCalled();
  await load();
  await retarget(RECORDED_MS);
  await playbackManager.retargetSession({ lessonId: 'other', targetDurationMs: FIVE_MIN_MS, totalSeconds: 300 });
  expect(MeditationAudio.prepare).toHaveBeenCalledTimes(1);
});

test('a stop during the re-prepare leaves the engine stopped', async () => {
  await load();
  mockStateCb?.({ state: 'playing' });
  let release!: () => void;
  (MeditationAudio.prepare as jest.Mock).mockImplementationOnce(() => new Promise<void>((done) => { release = done; }));
  const pending = retarget(FIVE_MIN_MS, 5);
  await playbackManager.stop();
  release();
  await pending;
  expect(MeditationAudio.play).toHaveBeenCalledTimes(1);
  expect(mockState.playbackState).toBe('idle');
});

test('names the chunks of the session in progress, so a reopen keeps its composition (review of #1225)', async () => {
  expect(playbackManager.loadedChunks('med-a')).toBeUndefined();
  await load();
  mockStateCb?.({ state: 'playing' });
  expect(playbackManager.loadedChunks('med-a')).toEqual(CHUNKS);
  expect(playbackManager.loadedChunks('med-b')).toBeUndefined();
  await playbackManager.stop();
  expect(playbackManager.loadedChunks('med-a')).toBeUndefined();
});
