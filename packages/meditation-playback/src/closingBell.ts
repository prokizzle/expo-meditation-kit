import type { ChunkSpec } from '@feelingmindful/meditation-audio';

/**
 * A closing bell (SAT-146, Example): one more chunk after the last spoken one, so the native players
 * keep the same silence before it as between the spoken chunks, play it in the background or with
 * the screen locked, and finish the session only once it has rung. A talk never gets one.
 */
export interface ClosingBell {
  /** A URL the native players load: a bundled asset's file URL. */
  url: string;
  durationMs: number;
}

export const CLOSING_BELL_CHUNK_ID = 'closing-bell';

/** The bell to end this session with, or null. A bell that cannot be found never fails the session. */
export async function closingBellFor(
  kind: 'talk' | undefined,
  find: (() => Promise<ClosingBell | null>) | undefined,
): Promise<ClosingBell | null> {
  if (kind === 'talk' || !find) return null;
  try {
    const bell = await find();
    return bell && bell.url.length > 0 && Number.isFinite(bell.durationMs) && bell.durationMs > 0 ? bell : null;
  } catch {
    return null;
  }
}

/** The session's chunks with the bell last; a session with nothing to play gets no bell. */
export function withClosingBell(specs: readonly ChunkSpec[], bell: ClosingBell | null): ChunkSpec[] {
  if (!bell || specs.length === 0) return [...specs];
  return [...specs, { id: CLOSING_BELL_CHUNK_ID, url: bell.url, durationMs: bell.durationMs, function: 'closing' }];
}

/** The bell a session's chunks end with, or null. */
export function bellOf(chunks: readonly ChunkSpec[]): ClosingBell | null {
  const last = chunks.at(-1);
  return last?.id === CLOSING_BELL_CHUNK_ID ? { url: last.url, durationMs: last.durationMs } : null;
}

/**
 * The bell for a session: the one it loaded with while it is in progress (the engine keeps that
 * composition on a reopen), else the setting's, read now.
 */
export async function sessionBell(
  kind: 'talk' | undefined,
  find: (() => Promise<ClosingBell | null>) | undefined,
  loaded: readonly ChunkSpec[] | undefined,
): Promise<ClosingBell | null> {
  return loaded ? bellOf(loaded) : closingBellFor(kind, find);
}

/** How many of the session's chunks are spoken: every one but the bell. */
export function spokenChunkCount(specs: readonly ChunkSpec[]): number {
  return specs.filter((c) => c.id !== CLOSING_BELL_CHUNK_ID).length;
}
