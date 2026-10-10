/**
 * The listener's chosen session length (SAT-124). The native player spreads the extra time as equal
 * silences between chunks; the session is never shorter than the recording.
 */
export const MAX_SESSION_MINUTES = 180;

/** Minutes from the player route's `minutes` param, or null to play as recorded. */
export function parseSessionMinutes(param: string | string[] | undefined): number | null {
  const value = Array.isArray(param) ? param[0] : param;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const minutes = Number(value);
  return minutes >= 1 && minutes <= MAX_SESSION_MINUTES ? minutes : null;
}

export function sessionTargetMs(recordedMs: number, minutes: number | null): number {
  return minutes === null ? recordedMs : Math.max(recordedMs, minutes * 60_000);
}
