import type { Chunk, Meditation } from '@prokizzle/meditation-catalog';

/** Standalone recordings use the same native composition path as chunked lessons. */
export function sessionChunks(meditation: Meditation, chunks: readonly Chunk[]): readonly Chunk[] {
  if (meditation.hasChunks || chunks.length > 0) return chunks;
  if (!meditation.audioUrl || !Number.isFinite(meditation.duration) || meditation.duration <= 0) return [];
  return [{ id: meditation.id, meditationId: meditation.id, order: 0, function: 'body', text: '', audioUrl: meditation.audioUrl, duration: meditation.duration }];
}
