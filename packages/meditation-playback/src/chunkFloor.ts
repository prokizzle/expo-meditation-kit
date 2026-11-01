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
 * The least silence between two chunks of a Example meditation: five seconds (SAT-142, Nick
 * 2026-10-24). A session too short to keep it is lengthened (chunkedRecordedMs), and its list row
 * shows that length too (flooredMeditation). Change it here and nowhere else;
 * tools/meditation-pipeline/publish.py mirrors it. BecomingOne keeps no minimum
 * (chunkMinGapMsFor in ../supabase/catalog.ts).
 */
export const MIN_CHUNK_GAP_MS = 5000;

/** The closing bell's length (SAT-146): the bundled closing-bell.mp3 runs 8.0 s. */
export const CLOSING_BELL_MS = 8000;

/**
 * The room a floored Example session keeps for its closing bell, rung or not: the gap before the bell
 * and the bell itself, 13 s. Nick chose to keep it with the switch off too (review of #1225,
 * 2026-11-01), so a session's row and its player always agree on one length, and that length never
 * depends on a setting. With the bell on, the bell and its gap fill the room; with it off, the room
 * is more silence, shared between the parts like the rest. Inside the 10:00 floor the room comes out
 * of the floor's silence, so only a speech-bound session grows. BecomingOne rings no bell and keeps
 * none (chunkBellReserveMsFor in ../supabase/catalog.ts); tools/meditation-pipeline/publish.py
 * mirrors it.
 */
export const CLOSING_BELL_RESERVE_MS = MIN_CHUNK_GAP_MS + CLOSING_BELL_MS;

/**
 * The fewest chunks the floor needs. Android builds before SAT-153 add silence only between chunks
 * (`WireFormat.computeSilenceMs`), so a lone chunk ends with its speech; flooring it would promise a
 * length the player cannot play. tools/meditation-pipeline/publish.py applies the same rule. Once
 * every supported store build pads a lone chunk (`computeTrailingSilenceMs`), both can drop to 1.
 */
export const MIN_FLOORED_CHUNKS = 2;

/**
 * A chunk-built meditation lifted to `floorMs`, and to its speech plus `minGapMs` between each pair
 * of chunks plus `bellReserveMs`, so every screen and the player show one length.
 * `chunkDurationsSeconds` holds one entry per spoken chunk; below MIN_FLOORED_CHUNKS it keeps its
 * recorded length.
 */
export function flooredMeditation(
  meditation: Meditation,
  floorMs: number | null,
  chunkDurationsSeconds: readonly number[],
  minGapMs: number,
  bellReserveMs = 0,
): Meditation {
  if (floorMs === null || !meditation.hasChunks || chunkDurationsSeconds.length < MIN_FLOORED_CHUNKS) return meditation;
  const durationMs = Number.isFinite(meditation.duration) ? meditation.duration * 1000 : 0;
  const lengthMs = chunkedRecordedMs(Math.max(durationMs, floorMs), chunkDurationsSeconds, minGapMs, bellReserveMs);
  return lengthMs <= durationMs ? meditation : { ...meditation, duration: lengthMs / 1000 };
}

/**
 * The session length before any chosen length: the recorded length, grown when the chunks need
 * more room to keep `minGapMs` of silence between each pair, and `bellReserveMs` after them
 * (CLOSING_BELL_RESERVE_MS). A lone chunk has no gap to spread silence into, so its session never
 * runs past its speech, whatever its row says, and keeps no room for a bell.
 */
export function chunkedRecordedMs(
  recordedMs: number,
  chunkDurationsSeconds: readonly number[],
  minGapMs: number,
  bellReserveMs = 0,
): number {
  const usable = chunkDurationsSeconds.filter((s) => Number.isFinite(s) && s > 0);
  const speechMs = usable.reduce((sum, s) => sum + s * 1000, 0);
  if (usable.length === 1) return Math.min(recordedMs, Math.round(speechMs));
  if (usable.length === 0) return recordedMs;
  return Math.max(recordedMs, Math.round(speechMs + minGapMs * (usable.length - 1) + bellReserveMs));
}
