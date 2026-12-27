// Test doubles built from the injected interfaces. Test support only: excluded from the build.
import type { KeyValueStorage } from '@prokizzle/meditation-health';
import type { AppEnvironment, PlaybackManagerDeps, PlaybackReporter } from '../deps';
import type { AudioEngine, NativePlaybackState, Subscription } from '../engine';
import type { PlaybackStore, PlaybackStoreState } from '../store';

type StateEvent = { state: NativePlaybackState | string; message?: string };

/** An AudioEngine whose every method is a jest mock, with the listeners it was given. */
export type FakeEngine = { [K in Exclude<keyof AudioEngine, 'writeMindfulSession'>]: jest.Mock } & {
  /** Present only when the test passes one: no shipped engine has it yet. */
  writeMindfulSession?: jest.Mock;
  emitState(e: StateEvent): void;
  emitProgress(fraction: number): void;
  emitFinished(): void;
};

const subscription = (): Subscription => ({ remove: () => undefined });

export function fakeEngine(overrides: Partial<Record<keyof AudioEngine, (...args: never[]) => unknown>> = {}): FakeEngine {
  let onState: ((e: StateEvent) => void) | null = null;
  let onProgress: ((e: { fraction: number }) => void) | null = null;
  let onFinished: (() => void) | null = null;
  const base: Record<keyof AudioEngine, (...args: never[]) => unknown> = {
    prepare: async () => undefined,
    play: async () => undefined,
    pause: () => undefined,
    stop: async () => undefined,
    seek: () => undefined,
    startAmbient: async () => undefined,
    stopAmbient: async () => undefined,
    setAmbientVolume: () => undefined,
    addStateListener: (cb: (e: StateEvent) => void) => {
      onState = cb;
      return subscription();
    },
    addProgressListener: (cb: (e: { fraction: number }) => void) => {
      onProgress = cb;
      return subscription();
    },
    addFinishedListener: (cb: () => void) => {
      onFinished = cb;
      return subscription();
    },
    requestHealthAuthorization: async () => true,
    writeMindfulSession: async () => undefined,
  };
  const mocks = Object.fromEntries(
    Object.entries({ ...base, ...overrides }).map(([name, impl]) => [name, jest.fn(impl)]),
  ) as unknown as Omit<FakeEngine, 'emitState' | 'emitProgress' | 'emitFinished'>;
  if (!('writeMindfulSession' in overrides)) delete mocks.writeMindfulSession;
  return {
    ...mocks,
    emitState: (e) => onState?.(e),
    emitProgress: (fraction) => onProgress?.({ fraction }),
    emitFinished: () => onFinished?.(),
  };
}

/** A store over a plain variable, so a test can read and replace the state directly. */
export function variableStore(
  read: () => Record<string, unknown>,
  write: (next: Record<string, unknown>) => void,
): PlaybackStore {
  return {
    getState: read,
    setState: (update: unknown) => {
      const current = read();
      const patch = typeof update === 'function' ? (update as (s: unknown) => object)(current) : update;
      write({ ...current, ...(patch as object) });
    },
    subscribe: () => () => undefined,
  } as unknown as PlaybackStore;
}

/** In-memory KeyValueStorage, optionally seeded. */
export function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: jest.fn(async (k: string) => data.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      data.set(k, v);
    }),
    removeItem: jest.fn(async (k: string) => {
      data.delete(k);
    }),
  };
}

export function fakeEnv(overrides: Partial<AppEnvironment> = {}): AppEnvironment {
  return { isActive: () => true, onceActive: (cb) => cb(), nativeKeepsPendingSession: () => false, ...overrides };
}

export function fakeReporter(): { [K in keyof PlaybackReporter]: jest.Mock } {
  return { captureException: jest.fn(), breadcrumb: jest.fn() };
}

/** A full set of deps over a fake engine and a variable store. Health is already asked. */
export function fakeDeps(overrides: Partial<PlaybackManagerDeps> = {}): PlaybackManagerDeps {
  let state: Record<string, unknown> = {
    hasHydrated: true,
    nowPlaying: null,
    lastProgressByLesson: {},
    playbackState: 'idle',
    lastProgress: 0,
  } satisfies Partial<PlaybackStoreState>;
  return {
    engine: fakeEngine(),
    store: variableStore(
      () => state,
      (next) => {
        state = next;
      },
    ),
    storage: memoryStorage({ 'meditation-health:requested': 'asked' }),
    env: fakeEnv(),
    randomId: () => 'client-1',
    ...overrides,
  };
}
