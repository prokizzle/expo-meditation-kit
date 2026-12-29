/** Storage key that records this install has seen the HealthKit (Health Connect) request. */
export const HEALTH_PROMPT_KEY = 'meditation-health:requested';
/**
 * Storage key holding finished meditations that no mindful sample was written for, because
 * access was granted only after they finished (a JSON array of MindfulWindow). Used only where the
 * native writer keeps no pending session of its own (Android); on iOS native is the one keeper.
 */
export const HEALTH_PENDING_SESSIONS_KEY = 'meditation-health:pending-sessions';
const ASKED = 'asked';
/** Kept sessions are a backlog for one prompt, never a log: older ones are dropped past this. */
const MAX_PENDING = 5;

export interface KeyValueStorage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

/**
 * One finished meditation, for a mindful-minutes sample. `id` is the session's clientSessionId,
 * which a writer passes on as the sample's sync identifier (HKMetadataKeySyncIdentifier, Health
 * Connect's clientRecordId) so a session already written natively is never written twice.
 */
export interface MindfulWindow {
  id: string;
  startMs: number;
  endMs: number;
}

export interface HealthPrompt {
  /**
   * After a session finishes on its own: asks once per install, only after a meditation, and only
   * with the app in the foreground. `window` is that session, which the native finish path could
   * not write (access was not granted yet). Where native keeps it itself, JS leaves it to native;
   * otherwise it is written, or kept, once access is granted.
   */
  afterSessionFinished: (session: { kind?: 'talk' } | null, window?: MindfulWindow | null) => Promise<boolean>;
  /** An explicit request (Settings' Connect button): always asks. */
  request: () => Promise<boolean>;
}

/** Storage keys a HealthPrompt uses. Each one left out keeps its default. */
export interface HealthPromptStorageKeys {
  /** The asked-once flag; defaults to HEALTH_PROMPT_KEY. */
  asked?: string;
  /** The pending-sessions backlog; defaults to HEALTH_PENDING_SESSIONS_KEY. */
  pendingSessions?: string;
}

export interface HealthPromptDeps {
  storage: KeyValueStorage;
  /**
   * Overrides the storage keys, so apps that share a device keep apart, or an app keeps the keys
   * an earlier build wrote. Defaults: HEALTH_PROMPT_KEY and HEALTH_PENDING_SESSIONS_KEY.
   */
  storageKeys?: HealthPromptStorageKeys;
  request: () => Promise<boolean>;
  /** Whether the app is in the foreground, where the system sheet can show. */
  isActive: () => boolean;
  /** Calls `cb` once, the next time the app comes to the foreground. */
  onceActive: (cb: () => void) => void;
  /**
   * Writes one mindful sample. Present only in builds whose native module exposes a JS-callable
   * write; otherwise a granted session is kept under HEALTH_PENDING_SESSIONS_KEY for one that does.
   */
  writeSession?: (window: MindfulWindow) => Promise<unknown>;
  /**
   * True where the native writer keeps the session that finished before access was decided and
   * writes it on the grant (iOS). JS then keeps no backlog and writes nothing, so a session is
   * never written by both.
   */
  nativeKeepsPending?: boolean;
}

/** Runs `fn`, turning a synchronous throw or a rejection into `fallback`. */
function safely<T>(fn: () => Promise<T> | T, fallback: T): Promise<T> {
  return Promise.resolve()
    .then(fn)
    .catch(() => fallback);
}

function isUsableWindow(w: MindfulWindow | null | undefined): w is MindfulWindow {
  return !!w && Number.isFinite(w.startMs) && Number.isFinite(w.endMs) && w.endMs > w.startMs;
}

function parsePending(raw: string | null): MindfulWindow[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MindfulWindow[]).filter(isUsableWindow) : [];
  } catch {
    return [];
  }
}

/**
 * When the mindful-minutes permission is requested. Never on opening the player (the system sheet
 * would cover the session as it starts, and race its audio prepare), never after a talk (a talk
 * writes no mindful minutes), never from the background (a finish with the screen locked would use
 * up the one prompt with no sheet shown), and at most once per install unless the listener asks
 * from Settings. The install is marked as asked only once the request settles.
 */
export function createHealthPrompt(deps: HealthPromptDeps): HealthPrompt {
  let askedThisRun = false;
  /** True from a meditation's finish until its prompt settles, including a wait for the foreground. */
  let busy = false;
  /** Meditations that finished while a prompt was pending: written with it on a grant. */
  let queued: MindfulWindow[] = [];
  const askedKey = deps.storageKeys?.asked ?? HEALTH_PROMPT_KEY;
  const pendingKey = deps.storageKeys?.pendingSessions ?? HEALTH_PENDING_SESSIONS_KEY;

  const isActiveNow = (): boolean => {
    try {
      return deps.isActive();
    } catch {
      return true;
    }
  };

  const readPending = async () =>
    parsePending(await safely(() => deps.storage.getItem(pendingKey), null));

  const savePending = (windows: readonly MindfulWindow[]) =>
    safely(
      () =>
        windows.length === 0
          ? deps.storage.removeItem(pendingKey)
          : deps.storage.setItem(pendingKey, JSON.stringify(windows.slice(-MAX_PENDING))),
      undefined,
    );

  /** Writes every kept session plus `fresh`, keeping the ones that could not be written. */
  const writeGranted = async (fresh: readonly MindfulWindow[]): Promise<void> => {
    const kept = await readPending();
    const all = [...kept, ...fresh.filter((f) => !kept.some((k) => k.id === f.id))];
    if (all.length === 0) return;
    const write = deps.writeSession;
    if (!write) {
      await savePending(all);
      return;
    }
    const results = await Promise.all(
      all.map((w) =>
        safely(async () => {
          await write(w);
          return true;
        }, false),
      ),
    );
    await savePending(all.filter((_, i) => !results[i]));
  };

  const ask = async (fresh: readonly MindfulWindow[]): Promise<boolean> => {
    askedThisRun = true;
    let settled = false;
    const granted = await safely(async () => {
      const result = await deps.request();
      settled = true;
      return result;
    }, false);
    // Only a request that came back marks the install: one that never resumed (a sheet the OS
    // would not show) leaves it unmarked, so the next launch asks again.
    if (settled) await safely(() => deps.storage.setItem(askedKey, ASKED), undefined);
    if (granted && !deps.nativeKeepsPending) await writeGranted(fresh);
    return granted;
  };

  const alreadyAsked = async (): Promise<boolean> => {
    if (askedThisRun) return true;
    return (await safely(() => deps.storage.getItem(askedKey), null)) === ASKED;
  };

  /** Asks now in the foreground, or on the next return to it. */
  const askInForeground = (): Promise<boolean> => {
    const takeQueued = () => {
      const fresh = queued;
      queued = [];
      return fresh;
    };
    if (isActiveNow()) return ask(takeQueued());
    return new Promise<boolean>((resolve) => {
      const run = () => {
        void ask(takeQueued()).then(resolve);
      };
      try {
        deps.onceActive(run);
      } catch {
        run();
      }
    });
  };

  return {
    async afterSessionFinished(session, window) {
      if (!session || session.kind === 'talk') return false;
      if (isUsableWindow(window) && !askedThisRun && !deps.nativeKeepsPending) queued = [...queued, window];
      if (busy) return false;
      busy = true;
      try {
        if (await alreadyAsked()) {
          queued = [];
          return false;
        }
        return await askInForeground();
      } finally {
        busy = false;
      }
    },
    request: () => ask([]),
  };
}
