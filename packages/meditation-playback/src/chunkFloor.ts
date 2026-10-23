import type { Meditation } from '../firebase/firestore';

/**
 * A meditation the chunk algorithm builds runs at least ten minutes, spoken chunks plus the
 * silences between them (SAT-143, Nick 2026-10-14). The native players spread the time past the
 * speech as equal silences between chunks (`computeSilenceMs`), so raising a session's target is
 * all the floor needs: no voice is ever synthesized to fill it (decision 013, SAT-127).
 * Uploaded whole-audio meditations and talks play as recorded, at any length.
 */
export const CHUNK_SESSION_FLOOR_MS = 10 * 60_000;

/**
 * The least silence between two chunks. SAT-142 is still open on its value (Nick); 0 is today's
 * behaviour, where a gap is only what the session's padding spreads between the chunks. Change
 * it here and nowhere else.
 */
export const MIN_CHUNK_GAP_MS = 0;

/**
 * The fewest chunks the floor needs. Android builds before SAT-153 add silence only between chunks
 * (`WireFormat.computeSilenceMs`), so a lone chunk ends with its speech; flooring it would promise a
 * length the player cannot play. tools/meditation-pipeline/publish.py applies the same rule. Once
 * every supported store build pads a lone chunk (`computeTrailingSilenceMs`), both can drop to 1.
 */
export const MIN_FLOORED_CHUNKS = 2;

/**
 * A chunk-built meditation lifted to `floorMs`, so every screen and the player show one length.
 * `chunkCount` is how many chunks it plays; below MIN_FLOORED_CHUNKS it keeps its recorded length.
 */
export function flooredMeditation(meditation: Meditation, floorMs: number | null, chunkCount: number): Meditation {
  if (floorMs === null || !meditation.hasChunks || chunkCount < MIN_FLOORED_CHUNKS) return meditation;
  const floorSeconds = floorMs / 1000;
  const duration = Number.isFinite(meditation.duration) ? meditation.duration : 0;
  return duration >= floorSeconds ? meditation : { ...meditation, duration: floorSeconds };
}

/**
 * The session length before any chosen length: the recorded length, grown when the chunks need
 * more room to keep `minGapMs` of silence between each pair. A lone chunk has no gap to spread
 * silence into, so its session never runs past its speech, whatever its row says.
 */
export function chunkedRecordedMs(
  recordedMs: number,
  chunkDurationsSeconds: readonly number[],
  minGapMs: number = MIN_CHUNK_GAP_MS,
): number {
  const usable = chunkDurationsSeconds.filter((s) => Number.isFinite(s) && s > 0);
  const speechMs = usable.reduce((sum, s) => sum + s * 1000, 0);
  if (usable.length === 1) return Math.min(recordedMs, Math.round(speechMs));
  if (usable.length === 0) return recordedMs;
  return Math.max(recordedMs, Math.round(speechMs + minGapMs * (usable.length - 1)));
}
