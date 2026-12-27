// The app services the playback manager takes by injection. Nothing in this library imports a
// platform, storage, error-reporting or crypto SDK: the app passes them in here.
import type { HealthPrompt, KeyValueStorage } from '@prokizzle/meditation-health';
import type { AudioEngine } from './engine';
import type { PlaybackStore } from './store';

/** Error and breadcrumb sink (an error reporter such as Sentry, or none). */
export interface PlaybackReporter {
  captureException(err: unknown, ctx: { tags: Record<string, string>; extra?: Record<string, unknown> }): void;
  breadcrumb(level: 'debug' | 'info' | 'error', message: string, data?: Record<string, unknown>): void;
}

/** App lifecycle and platform. */
export interface AppEnvironment {
  /** Whether the app is in the foreground, where a system sheet can show. */
  isActive(): boolean;
  /** Calls `cb` once, the next time the app comes to the foreground. */
  onceActive(cb: () => void): void;
  /**
   * True where the native writer keeps a session that finished before health access was decided
   * and writes it on the grant (iOS). JS then keeps no backlog of its own.
   */
  nativeKeepsPendingSession(): boolean;
}

export interface PlaybackManagerDeps {
  engine: AudioEngine;
  store: PlaybackStore;
  /** Where the default health prompt keeps whether it asked, and its pending sessions. */
  storage: KeyValueStorage;
  env: AppEnvironment;
  /** Mints each session's clientSessionId (a UUID). */
  randomId(): string;
  /** Errors and breadcrumbs; omitted, they go nowhere. */
  reporter?: PlaybackReporter;
  /** The clock, epoch ms; defaults to Date.now. */
  now?(): number;
  /** The mindful-minutes prompt; omitted, one is built from engine, storage and env. */
  health?: HealthPrompt;
}

export type { AudioEngine, KeyValueStorage, HealthPrompt };
