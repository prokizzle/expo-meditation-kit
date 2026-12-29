import { CLOSING_BELL_MS } from '@prokizzle/meditation-catalog';
import type { ClosingBell } from './closingBell';
import type { KeyValueStorage } from './deps';
import { MAX_SESSION_MINUTES } from './sessionLength';

/**
 * Two listener settings kept on this device: the default session length and the closing-bell
 * switch. Each is stored per id (a device-local id, or an account id) under `<key>:<id>`, so one
 * person's choice never shows for another. They are conveniences, not data: an unreadable value
 * loads as the default, while a failed save rejects so the app can say so.
 */
export type PreferenceStorage = Pick<KeyValueStorage, 'getItem' | 'setItem'>;

export const DEFAULT_SESSION_LENGTH_KEY = 'meditation-playback:session-length:v1';
export const DEFAULT_CLOSING_BELL_KEY = 'meditation-playback:closing-bell:v1';

/** Whether the closing bell rings when the listener has not chosen. */
export const CLOSING_BELL_DEFAULT_ON = true;

const RECORDED = 'recorded';
const ON = 'on';
const OFF = 'off';

const keyFor = (key: string, id: string): string => `${key}:${id}`;

/**
 * A stored length, or null (as recorded) for anything else. With `allowed`, only a length in it;
 * without, any whole length from 1 to MAX_SESSION_MINUTES.
 */
export function parseStoredSessionMinutes(raw: string | null, allowed?: readonly number[]): number | null {
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const minutes = Number(raw);
  if (allowed) return allowed.includes(minutes) ? minutes : null;
  return minutes >= 1 && minutes <= MAX_SESSION_MINUTES ? minutes : null;
}

/**
 * The length a session opens at: the stored one when the picker would offer it for this recording
 * (it is longer), else as recorded. `recordedMinutes` may be fractional.
 */
export function initialSessionMinutes(stored: number | null, recordedMinutes: number): number | null {
  return stored !== null && stored > recordedMinutes ? stored : null;
}

export interface SessionLengthPreferenceOptions {
  /** Storage key prefix. Default DEFAULT_SESSION_LENGTH_KEY. */
  key?: string;
  /** The lengths a stored value must be one of; see parseStoredSessionMinutes. */
  minutes?: readonly number[];
}

export interface SessionLengthPreference {
  /** The stored default length, or null (as recorded) when none is stored or it cannot be read. */
  load(id: string): Promise<number | null>;
  save(id: string, minutes: number | null): Promise<void>;
}

export function createSessionLengthPreference(
  storage: PreferenceStorage,
  options: SessionLengthPreferenceOptions = {},
): SessionLengthPreference {
  const { key = DEFAULT_SESSION_LENGTH_KEY, minutes: allowed } = options;
  return {
    async load(id) {
      try {
        return parseStoredSessionMinutes(await storage.getItem(keyFor(key, id)), allowed);
      } catch {
        return null;
      }
    },
    save(id, minutes) {
      return storage.setItem(keyFor(key, id), minutes === null ? RECORDED : String(minutes));
    },
  };
}

/** Only "on" or "off" is a choice; anything else, missing or unreadable, is the default. */
export function parseStoredClosingBell(raw: string | null, defaultOn: boolean = CLOSING_BELL_DEFAULT_ON): boolean {
  if (raw === OFF) return false;
  if (raw === ON) return true;
  return defaultOn;
}

export interface ClosingBellPreferenceOptions {
  /** Storage key prefix. Default DEFAULT_CLOSING_BELL_KEY. */
  key?: string;
  /** Default CLOSING_BELL_DEFAULT_ON. */
  defaultOn?: boolean;
}

export interface ClosingBellPreference {
  load(id: string): Promise<boolean>;
  save(id: string, on: boolean): Promise<void>;
}

export function createClosingBellPreference(
  storage: PreferenceStorage,
  options: ClosingBellPreferenceOptions = {},
): ClosingBellPreference {
  const { key = DEFAULT_CLOSING_BELL_KEY, defaultOn = CLOSING_BELL_DEFAULT_ON } = options;
  return {
    async load(id) {
      try {
        return parseStoredClosingBell(await storage.getItem(keyFor(key, id)), defaultOn);
      } catch {
        return defaultOn;
      }
    },
    save(id, on) {
      return storage.setItem(keyFor(key, id), on ? ON : OFF);
    },
  };
}

export interface FindClosingBellDeps {
  /** Whose switch to read; null before it is known, which reads as the default. */
  id: string | null;
  isOn: (id: string) => Promise<boolean>;
  /** The bell sound as a URL the native players open, such as a bundled asset's file URL. */
  localUri: () => Promise<string | null>;
  /** The sound's length. Default CLOSING_BELL_MS, the room the chunk floor keeps for it. */
  durationMs?: number;
  /** Default CLOSING_BELL_DEFAULT_ON. */
  defaultOn?: boolean;
}

/**
 * The bell for the session about to load, or null when the switch is off or the sound will not
 * load. The sound is loaded only when the switch is on. Pass it as the `find` of closingBellFor.
 */
export async function findClosingBell(deps: FindClosingBellDeps): Promise<ClosingBell | null> {
  const { id, isOn, localUri, durationMs = CLOSING_BELL_MS, defaultOn = CLOSING_BELL_DEFAULT_ON } = deps;
  const on = id === null ? defaultOn : await isOn(id).catch(() => defaultOn);
  if (!on) return null;
  const url = await localUri().catch(() => null);
  return url ? { url, durationMs } : null;
}
