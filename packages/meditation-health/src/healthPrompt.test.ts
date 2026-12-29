import {
  createHealthPrompt,
  HEALTH_PENDING_SESSIONS_KEY,
  HEALTH_PROMPT_KEY,
  type HealthPromptStorageKeys,
  type MindfulWindow,
} from './healthPrompt';

const WINDOW: MindfulWindow = { id: 'client-1', startMs: 1000, endMs: 601_000 };

function setup(
  opts: {
    stored?: string | null;
    granted?: boolean;
    active?: boolean;
    writeSession?: (w: MindfulWindow) => Promise<unknown>;
    nativeKeepsPending?: boolean;
    storageKeys?: HealthPromptStorageKeys;
  } = {},
) {
  const { stored = null, granted = true, active = true } = opts;
  const values = new Map<string, string>(stored ? [[HEALTH_PROMPT_KEY, stored]] : []);
  const storage = {
    getItem: jest.fn(async (k: string) => values.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      values.set(k, v);
    }),
    removeItem: jest.fn(async (k: string) => {
      values.delete(k);
    }),
  };
  const request = jest.fn(async () => granted);
  const foreground = { active, listeners: [] as (() => void)[] };
  const prompt = createHealthPrompt({
    storage,
    request,
    isActive: () => foreground.active,
    onceActive: (cb) => {
      foreground.listeners.push(cb);
    },
    writeSession: opts.writeSession,
    nativeKeepsPending: opts.nativeKeepsPending,
    storageKeys: opts.storageKeys,
  });
  const comeToForeground = () => {
    foreground.active = true;
    const pending = foreground.listeners.splice(0);
    pending.forEach((cb) => cb());
  };
  return { prompt, storage, request, values, foreground, comeToForeground };
}

describe('Health prompt', () => {
  it('asks once, after the first meditation finishes', async () => {
    const { prompt, request, values } = setup();
    await prompt.afterSessionFinished({ kind: undefined });
    await prompt.afterSessionFinished({ kind: undefined });
    expect(request).toHaveBeenCalledTimes(1);
    expect(values.get(HEALTH_PROMPT_KEY)).toBe('asked');
  });

  it('never asks after a talk', async () => {
    const { prompt, request } = setup();
    await prompt.afterSessionFinished({ kind: 'talk' });
    expect(request).not.toHaveBeenCalled();
  });

  it('never asks after a finish with no session', async () => {
    const { prompt, request } = setup();
    await prompt.afterSessionFinished(null);
    expect(request).not.toHaveBeenCalled();
  });

  it('does not ask again on a later install launch once asked', async () => {
    const { prompt, request } = setup({ stored: 'asked' });
    await prompt.afterSessionFinished({ kind: undefined });
    expect(request).not.toHaveBeenCalled();
  });

  it('an explicit request (Settings) always asks, and marks the install as asked', async () => {
    const { prompt, request, values } = setup({ stored: 'asked', granted: false });
    await expect(prompt.request()).resolves.toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    expect(values.get(HEALTH_PROMPT_KEY)).toBe('asked');
    const fresh = setup();
    await fresh.prompt.request();
    await fresh.prompt.afterSessionFinished({ kind: undefined });
    expect(fresh.request).toHaveBeenCalledTimes(1);
  });

  it('a failed request or unreadable storage resolves false and never throws', async () => {
    const storage = {
      getItem: jest.fn(async () => { throw new Error('io'); }),
      setItem: jest.fn(async () => { throw new Error('io'); }),
      removeItem: jest.fn(async () => { throw new Error('io'); }),
    };
    const request = jest.fn(async () => { throw new Error('denied'); });
    const prompt = createHealthPrompt({ storage, request, isActive: () => true, onceActive: jest.fn() });
    await expect(prompt.afterSessionFinished({ kind: undefined })).resolves.toBe(false);
    await expect(prompt.request()).resolves.toBe(false);
    // Unreadable storage: asked at most once per app run.
    await prompt.afterSessionFinished({ kind: undefined });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('a dependency that throws synchronously is caught too', async () => {
    const storage = {
      getItem: () => { throw new Error('no native module'); },
      setItem: () => { throw new Error('no native module'); },
      removeItem: () => { throw new Error('no native module'); },
    };
    const prompt = createHealthPrompt({
      storage,
      request: () => { throw new Error('not a function'); },
      isActive: () => { throw new Error('no AppState'); },
      onceActive: () => { throw new Error('no AppState'); },
    });
    await expect(prompt.afterSessionFinished({ kind: undefined })).resolves.toBe(false);
  });

  describe('a finish while the app is in the background (screen locked)', () => {
    it('waits for the app to come to the foreground before asking', async () => {
      const { prompt, request, values, comeToForeground } = setup({ active: false });
      const asked = prompt.afterSessionFinished({ kind: undefined });
      await Promise.resolve();
      expect(request).not.toHaveBeenCalled();
      expect(values.has(HEALTH_PROMPT_KEY)).toBe(false);
      comeToForeground();
      await expect(asked).resolves.toBe(true);
      expect(request).toHaveBeenCalledTimes(1);
      expect(values.get(HEALTH_PROMPT_KEY)).toBe('asked');
    });

    it('a second background finish does not queue a second sheet', async () => {
      const { prompt, request, foreground, comeToForeground } = setup({ active: false });
      void prompt.afterSessionFinished({ kind: undefined });
      void prompt.afterSessionFinished({ kind: undefined });
      await new Promise((r) => setTimeout(r, 0));
      expect(foreground.listeners).toHaveLength(1);
      comeToForeground();
      await new Promise((r) => setTimeout(r, 0));
      expect(request).toHaveBeenCalledTimes(1);
    });
  });

  it('marks the install as asked only once the request settles', async () => {
    let settle: (granted: boolean) => void = () => {};
    const values = new Map<string, string>();
    const storage = {
      getItem: jest.fn(async (k: string) => values.get(k) ?? null),
      setItem: jest.fn(async (k: string, v: string) => {
        values.set(k, v);
      }),
      removeItem: jest.fn(async () => undefined),
    };
    const prompt = createHealthPrompt({
      storage,
      request: () => new Promise<boolean>((resolve) => { settle = resolve; }),
      isActive: () => true,
      onceActive: jest.fn(),
    });
    const asked = prompt.afterSessionFinished({ kind: undefined });
    await new Promise((r) => setTimeout(r, 0));
    // A request that never comes back (an Android sheet blocked from the background) leaves the
    // install unmarked, so the next launch asks again.
    expect(values.has(HEALTH_PROMPT_KEY)).toBe(false);
    settle(false);
    await asked;
    expect(values.get(HEALTH_PROMPT_KEY)).toBe('asked');
  });

  describe('the session that prompted the request', () => {
    it('is written once access is granted, when the build can write from JS', async () => {
      const writeSession = jest.fn(async () => true);
      const { prompt } = setup({ writeSession });
      await prompt.afterSessionFinished({ kind: undefined }, WINDOW);
      expect(writeSession).toHaveBeenCalledWith(WINDOW);
    });

    it('is not written when access is denied', async () => {
      const writeSession = jest.fn(async () => true);
      const { prompt, values } = setup({ writeSession, granted: false });
      await prompt.afterSessionFinished({ kind: undefined }, WINDOW);
      expect(writeSession).not.toHaveBeenCalled();
      expect(values.has(HEALTH_PENDING_SESSIONS_KEY)).toBe(false);
    });

    it('is kept for a later write when the build has no JS writer yet', async () => {
      const { prompt, values } = setup();
      await prompt.afterSessionFinished({ kind: undefined }, WINDOW);
      expect(JSON.parse(values.get(HEALTH_PENDING_SESSIONS_KEY) ?? '[]')).toEqual([WINDOW]);
    });

    it('a kept session is written and cleared after a later grant from a build that can write', async () => {
      const first = setup();
      await first.prompt.afterSessionFinished({ kind: undefined }, WINDOW);
      const writeSession = jest.fn(async () => true);
      const later = createHealthPrompt({
        storage: first.storage,
        request: async () => true,
        isActive: () => true,
        onceActive: jest.fn(),
        writeSession,
      });
      await later.request();
      expect(writeSession).toHaveBeenCalledWith(WINDOW);
      expect(first.values.has(HEALTH_PENDING_SESSIONS_KEY)).toBe(false);
    });

    it('a failed write keeps the session for the next grant', async () => {
      const writeSession = jest.fn(async () => { throw new Error('HK busy'); });
      const { prompt, values } = setup({ writeSession });
      await prompt.afterSessionFinished({ kind: undefined }, WINDOW);
      expect(JSON.parse(values.get(HEALTH_PENDING_SESSIONS_KEY) ?? '[]')).toEqual([WINDOW]);
    });

    it('a meditation that finished while the prompt waited is written with it', async () => {
      const writeSession = jest.fn(async () => true);
      const { prompt, comeToForeground } = setup({ active: false, writeSession });
      const asked = prompt.afterSessionFinished({ kind: undefined }, WINDOW);
      const second = { id: 'client-2', startMs: 700_000, endMs: 900_000 };
      await prompt.afterSessionFinished({ kind: undefined }, second);
      comeToForeground();
      await asked;
      expect(writeSession.mock.calls).toEqual([[WINDOW], [second]]);
    });

    it('is left to native where native keeps it (iOS): no backlog, no JS write', async () => {
      const writeSession = jest.fn(async () => true);
      const { prompt, values, request } = setup({ writeSession, nativeKeepsPending: true });
      await prompt.afterSessionFinished({ kind: undefined }, WINDOW);
      expect(request).toHaveBeenCalledTimes(1);
      expect(writeSession).not.toHaveBeenCalled();
      expect(values.has(HEALTH_PENDING_SESSIONS_KEY)).toBe(false);
    });

    it('a Settings grant where native keeps sessions writes no JS backlog', async () => {
      const writeSession = jest.fn(async () => true);
      const { prompt, values } = setup({
        writeSession,
        nativeKeepsPending: true,
        stored: null,
      });
      values.set(HEALTH_PENDING_SESSIONS_KEY, JSON.stringify([WINDOW]));
      await prompt.request();
      expect(writeSession).not.toHaveBeenCalled();
    });

    it('ignores a window with no real length', async () => {
      const writeSession = jest.fn(async () => true);
      const { prompt } = setup({ writeSession });
      await prompt.afterSessionFinished({ kind: undefined }, { id: 'x', startMs: 5, endMs: 5 });
      expect(writeSession).not.toHaveBeenCalled();
    });
  });

  describe('storage keys', () => {
    const storageKeys = { asked: 'my-app:health-asked', pendingSessions: 'my-app:health-pending' };

    it('marks the install as asked under an overridden key, not the default', async () => {
      const { prompt, values } = setup({ storageKeys });
      await prompt.afterSessionFinished({ kind: undefined });
      expect(values.get('my-app:health-asked')).toBe('asked');
      expect(values.has(HEALTH_PROMPT_KEY)).toBe(false);
    });

    it('reads the asked flag from an overridden key', async () => {
      const { prompt, request, values } = setup({ storageKeys });
      values.set('my-app:health-asked', 'asked');
      expect(await prompt.afterSessionFinished({ kind: undefined })).toBe(false);
      expect(request).not.toHaveBeenCalled();
    });

    it('ignores the default asked key when the key is overridden', async () => {
      const { prompt, request } = setup({ storageKeys, stored: 'asked' });
      await prompt.afterSessionFinished({ kind: undefined });
      expect(request).toHaveBeenCalledTimes(1);
    });

    it('keeps pending sessions under an overridden key', async () => {
      const { prompt, values } = setup({ storageKeys });
      await prompt.afterSessionFinished({ kind: undefined }, WINDOW);
      expect(JSON.parse(values.get('my-app:health-pending') ?? '[]')).toEqual([WINDOW]);
      expect(values.has(HEALTH_PENDING_SESSIONS_KEY)).toBe(false);
    });

    it('overrides one key and keeps the default for the other', async () => {
      const { prompt, values } = setup({ storageKeys: { pendingSessions: 'my-app:health-pending' } });
      await prompt.afterSessionFinished({ kind: undefined }, WINDOW);
      expect(values.get(HEALTH_PROMPT_KEY)).toBe('asked');
      expect(values.has('my-app:health-pending')).toBe(true);
    });
  });
});
