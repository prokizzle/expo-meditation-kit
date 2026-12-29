// The manager and store take every app service through injection: it works without a reporter,
// and a corrupt or missing persisted slot starts the store empty instead of throwing.
import { createPlaybackManager } from './manager';
import { createPlaybackStore, type NowPlayingSnapshot, type PlaybackStore } from './store';
import { fakeDeps, fakeEngine, memoryStorage } from './testing/fakes';

const args = {
  lessonId: 'med-a',
  snapshot: { lessonId: 'med-a', title: 'A', meta: '', coverKey: null, totalSeconds: 60 },
  chunks: [{ id: 'c1', url: 'https://example.com/a.mp3', durationMs: 60_000, function: 'body' as const }],
  targetDurationMs: 60_000,
  metadata: { title: 'A', artist: 'A' },
  autoplay: true,
};

const snapshot: NowPlayingSnapshot = { ...args.snapshot, clientSessionId: 'client-1' };

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

function waitForHydration(store: PlaybackStore): Promise<void> {
  return new Promise((resolve) => {
    if (store.getState().hasHydrated) return resolve();
    const unsub = store.subscribe((s) => {
      if (s.hasHydrated) {
        unsub();
        resolve();
      }
    });
  });
}

test('works with no reporter', async () => {
  const engine = fakeEngine({ prepare: async () => Promise.reject(new Error('load failed')) });
  const deps = { ...fakeDeps({ engine }), reporter: undefined };
  const m = createPlaybackManager(deps);
  await expect(m.loadSession(args)).resolves.toBeUndefined();
  expect(deps.store.getState().playbackState).toBe('failed');
  engine.emitState({ state: 'error', message: 'late' });
  engine.emitFinished();
});

test('reports through the given reporter', async () => {
  const reporter = { captureException: jest.fn(), breadcrumb: jest.fn() };
  const engine = fakeEngine({ prepare: async () => Promise.reject(new Error('load failed')) });
  const m = createPlaybackManager(fakeDeps({ engine, reporter }));
  await m.loadSession(args);
  expect(reporter.captureException).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ tags: { area: 'playback', stage: 'prepare' } }));
  expect(reporter.breadcrumb).toHaveBeenCalledWith('info', 'loadSession', expect.objectContaining({ lessonId: 'med-a' }));
});

test('mints session ids with the injected randomId', async () => {
  const deps = fakeDeps({ randomId: () => 'minted-7' });
  const m = createPlaybackManager(deps);
  await m.loadSession(args);
  expect(deps.store.getState().nowPlaying?.clientSessionId).toBe('minted-7');
});

test('reads time from the injected clock', async () => {
  let now = 5_000;
  const engine = fakeEngine();
  const health = { afterSessionFinished: jest.fn(async () => false), request: jest.fn(async () => true) };
  const m = createPlaybackManager(fakeDeps({ engine, health, now: () => now }));
  await m.loadSession(args);
  engine.emitState({ state: 'playing' });
  now = 65_000;
  engine.emitFinished();
  expect(health.afterSessionFinished).toHaveBeenCalledWith(
    expect.objectContaining({ lessonId: 'med-a' }),
    { id: 'client-1', startMs: 5_000, endMs: 65_000 },
  );
});

test('an injected health prompt answers the explicit request', async () => {
  const health = { afterSessionFinished: jest.fn(async () => false), request: jest.fn(async () => true) };
  const engine = fakeEngine();
  const m = createPlaybackManager(fakeDeps({ engine, health }));
  await expect(m.requestHealthAuthorization()).resolves.toBe(true);
  expect(health.request).toHaveBeenCalledTimes(1);
  expect(engine.requestHealthAuthorization).not.toHaveBeenCalled();
});

test('without a health prompt, the default one asks the engine', async () => {
  const engine = fakeEngine();
  const m = createPlaybackManager(fakeDeps({ engine }));
  await expect(m.requestHealthAuthorization()).resolves.toBe(true);
  expect(engine.requestHealthAuthorization).toHaveBeenCalledTimes(1);
});

test('starts empty when persisted state is corrupt', async () => {
  const storage = memoryStorage({ 'meditation-playback': '{not json' });
  const store = createPlaybackStore(storage);
  await waitForHydration(store);
  expect(store.getState().nowPlaying).toBeNull();
  expect(store.getState().lastProgressByLesson).toEqual({});
});

test('migrates an old persisted snapshot, dropping its cover kind', async () => {
  const old = { state: { nowPlaying: { lessonId: 'L1', title: 'T', meta: 'M', coverKind: 'hero', totalSeconds: 60 }, lastProgress: 0.4 }, version: 4 };
  const storage = memoryStorage({ 'meditation-playback': JSON.stringify(old) });
  const store = createPlaybackStore(storage);
  await waitForHydration(store);
  expect(store.getState().nowPlaying).toEqual({ lessonId: 'L1', title: 'T', meta: 'M', coverKey: null, totalSeconds: 60, clientSessionId: '' });
  expect(store.getState().lastProgressByLesson).toEqual({ L1: 0.4 });
});

test('migrates a v5 slot that still carries a cover kind', async () => {
  const v5 = { state: { nowPlaying: { lessonId: 'L1', title: 'T', meta: 'M', coverKind: 'hero', totalSeconds: 60, clientSessionId: 's1' }, lastProgress: 0, lastProgressByLesson: { L1: 0.25 } }, version: 5 };
  const storage = memoryStorage({ 'meditation-playback': JSON.stringify(v5) });
  const store = createPlaybackStore(storage);
  await waitForHydration(store);
  expect(store.getState().nowPlaying).toEqual({ lessonId: 'L1', title: 'T', meta: 'M', coverKey: null, totalSeconds: 60, clientSessionId: 's1' });
  expect(store.getState().nowPlaying).not.toHaveProperty('coverKind');
  expect(store.getState().lastProgressByLesson).toEqual({ L1: 0.25 });
});

test('uses the default storage key', async () => {
  const storage = memoryStorage();
  const store = createPlaybackStore(storage);
  await waitForHydration(store);
  store.getState().setNowPlaying(snapshot);
  await flush();
  expect(await storage.getItem('meditation-playback')).not.toBeNull();
  expect(JSON.parse((await storage.getItem('meditation-playback')) ?? '{}')).toMatchObject({ version: 6, state: { nowPlaying: snapshot } });
});

test('persists under a custom key, so two apps never share one slot', async () => {
  const storage = memoryStorage();
  const store = createPlaybackStore(storage, { key: 'other-app-playback' });
  await waitForHydration(store);
  store.getState().setNowPlaying(snapshot);
  await flush();
  expect(await storage.getItem('other-app-playback')).not.toBeNull();
  expect(await storage.getItem('meditation-playback')).toBeNull();
});

test('a store over storage that throws still hydrates', async () => {
  const storage = { getItem: jest.fn(async () => { throw new Error('disk'); }), setItem: jest.fn(async () => undefined), removeItem: jest.fn(async () => undefined) };
  const store = createPlaybackStore(storage);
  await waitForHydration(store);
  expect(store.getState().nowPlaying).toBeNull();
});
