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

const IN_PROGRESS = new Set(['loading', 'ready', 'playing', 'paused']);

/**
 * The length a player opened for `lessonId` starts at when that lesson is already in progress: the
 * length it plays at, which a reopen never changes (the engine is reused, not prepared again). A
 * page that pushed its own, older choice in the route cannot override it. Undefined defers to the
 * route; null plays as recorded.
 */
export function sessionMinutesOnOpen(
  store: { nowPlaying: { lessonId: string; sessionMinutes?: number } | null; playbackState: string },
  lessonId: string,
): number | null | undefined {
  if (store.nowPlaying?.lessonId !== lessonId || !IN_PROGRESS.has(store.playbackState)) return undefined;
  return store.nowPlaying.sessionMinutes ?? null;
}

/**
 * How far before a chunk's computed start a length change resumes (SAT-144). Native lays chunks
 * out from the durations it decodes, which can differ a little from the catalog's `durationMs`;
 * starting this much early lands in the silence before the chunk rather than clipping its first
 * word. With no silence between chunks it replays at most this much of the previous one.
 */
export const RESUME_LEAD_MS = 500;

/** Where each chunk starts and ends (ms) when the native player pads to `targetMs`. */
function chunkLayout(durationsMs: readonly number[], targetMs: number) {
  const audioMs = durationsMs.reduce((sum, d) => sum + d, 0);
  const totalMs = Math.max(targetMs, audioMs);
  // Equal silences between chunks (computeSilenceMs); a lone chunk pads after itself instead.
  const gapMs = durationsMs.length > 1 ? (totalMs - audioMs) / (durationsMs.length - 1) : 0;
  let at = 0;
  const spans = durationsMs.map((d) => {
    const span = { start: at, end: at + d };
    at += d + gapMs;
    return span;
  });
  return { spans, totalMs };
}

/**
 * The fraction a session resumes at after its length changes mid-session (SAT-144, Nick: reload
 * and resume at the start of the current chunk). The current chunk is the one playing, or, in the
 * silence after a chunk, the next one, so no word is cut and none heard is repeated. Past the last
 * chunk's speech it resumes at the end of that speech.
 */
export function chunkStartFraction(
  durationsMs: readonly number[],
  fromTargetMs: number,
  toTargetMs: number,
  progress: number,
): number {
  if (durationsMs.length === 0) return 0;
  const from = chunkLayout(durationsMs, fromTargetMs);
  const to = chunkLayout(durationsMs, toTargetMs);
  if (to.totalMs <= 0) return 0;
  const atMs = Math.min(1, Math.max(0, progress)) * from.totalMs;
  const index = from.spans.findIndex((span) => atMs < span.end);
  const last = to.spans.at(-1);
  const resumeMs =
    index === -1 ? (last?.end ?? 0) : Math.max(0, to.spans[index].start - RESUME_LEAD_MS);
  return Math.min(1, resumeMs / to.totalMs);
}
