import type { ChunkSpec } from '@feelingmindful/meditation-audio';
import type { Chunk } from '../firebase';

/** A chunk whose audio could not be resolved even after signing it again. */
export class ChunkResolveError extends Error {
  readonly chunkId: string;

  constructor(chunkId: string, cause: unknown) {
    super(`Chunk ${chunkId} could not be resolved: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'ChunkResolveError';
    this.chunkId = chunkId;
  }
}

export interface ResolveChunkDeps {
  /** The playable URL for a chunk's stored audio value (signs catalog refs). */
  resolve: (audioUrl: string) => Promise<string>;
  /** Drops cached signed URLs, so the retry signs again. */
  forget: (audioUrls: readonly string[]) => void;
  /** Told once per chunk that failed twice, before the session load fails. */
  report: (err: unknown, chunk: Chunk) => void;
  /**
   * Told once per load, with the chunks that have no audio at all (a malformed chunk doc). They
   * are skipped and the engine pads the session with silence, so this is the only trace of them.
   */
  reportMissing: (chunks: readonly Chunk[]) => void;
}

function hasAudio(c: Chunk): boolean {
  return typeof c.audioUrl === 'string' && c.audioUrl.length > 0;
}

async function resolveWithRetry(c: Chunk, deps: ResolveChunkDeps): Promise<ChunkSpec> {
  let url: string;
  try {
    url = await deps.resolve(c.audioUrl);
  } catch {
    deps.forget([c.audioUrl]);
    try {
      url = await deps.resolve(c.audioUrl);
    } catch (err) {
      deps.report(err, c);
      throw new ChunkResolveError(c.id, err);
    }
  }
  return { id: c.id, url, durationMs: Math.round(c.duration * 1000), function: c.function };
}

/**
 * The session's chunks as native specs. A chunk that fails to resolve is signed again once; if it
 * still fails, the whole load fails with a ChunkResolveError naming it. Turning it into silence
 * would drop its words (often the closing grounding) without anyone noticing. A chunk with no
 * audio at all is skipped (there is nothing to sign) but reported through `reportMissing`.
 */
export async function resolveChunkSpecs(chunks: readonly Chunk[], deps: ResolveChunkDeps): Promise<ChunkSpec[]> {
  const missing = chunks.filter((c) => !hasAudio(c));
  if (missing.length > 0) deps.reportMissing(missing);
  return Promise.all(chunks.filter(hasAudio).map((c) => resolveWithRetry(c, deps)));
}
