import { useEffect, useRef, useState } from 'react';
import type { Chunk } from '../firebase';
import { catalogAudio } from '../supabase/catalogAudioClient';
import { playbackLog } from './log';
import { selectNowPlaying, selectPlaybackState } from './selectors';
import { usePlaybackStore } from './store';
import { shouldResignAfterFailure } from './resignOnFailure';

/**
 * When this lesson's session fails and its audio is signed per session, forget the signed URLs,
 * `prepare` the chunks again once and hand the result to `apply`, which starts a new session (a
 * failed session is never reused) that resumes from the saved position. Returns true while that
 * retry is due or under way, so the screen keeps showing "loading" instead of the error.
 *
 * The retry stays pending after `apply` until the new session reports its own state; only a
 * `prepare` that rejects lets the error show at once. A result that arrives after the reader has
 * moved to another lesson is dropped, and each opened lesson gets its own single retry.
 */
export function useResignOnFailure<T>(
  lessonId: string | undefined,
  chunks: readonly Chunk[] | null,
  prepare: (chunks: readonly Chunk[]) => Promise<T>,
  apply: (result: T) => void,
): boolean {
  const playbackState = usePlaybackStore(selectPlaybackState);
  const loadedLessonId = usePlaybackStore(selectNowPlaying)?.lessonId;
  const retriedLessonRef = useRef<string | null>(null);
  // Bumped on every lesson change; a retry started under an older generation is stale.
  const generationRef = useRef(0);
  const [pendingGeneration, setPendingGeneration] = useState<number | null>(null);
  const prepareRef = useRef(prepare);
  prepareRef.current = prepare;
  const applyRef = useRef(apply);
  applyRef.current = apply;

  // Declared before the retry effect so a retry on first mount runs under the new generation.
  useEffect(() => {
    generationRef.current += 1;
    retriedLessonRef.current = null;
    setPendingGeneration(null);
  }, [lessonId]);

  const willResign =
    !!lessonId &&
    chunks !== null &&
    loadedLessonId === lessonId &&
    shouldResignAfterFailure({
      playbackState,
      alreadyRetried: retriedLessonRef.current === lessonId,
      audioValues: chunks.map(c => c.audioUrl),
    });

  useEffect(() => {
    if (!willResign || !chunks || !lessonId) return;
    const generation = generationRef.current;
    retriedLessonRef.current = lessonId;
    catalogAudio.forget(chunks.map(c => c.audioUrl));
    playbackLog('info', 'resign: failed session, signing again');
    setPendingGeneration(generation);
    prepareRef.current(chunks).then(
      result => {
        if (generationRef.current !== generation) {
          playbackLog('info', 'resign: lesson changed, dropping the result');
          return;
        }
        applyRef.current(result);
      },
      (err: unknown) => {
        playbackLog('error', 'resign: failed', { error: err instanceof Error ? err.message : String(err) });
        setPendingGeneration(current => (current === generation ? null : current));
      },
    );
  }, [willResign, chunks, lessonId]);

  // The new session reports 'loading' itself; once the state leaves 'failed', the retry is over.
  useEffect(() => {
    if (pendingGeneration !== null && playbackState !== 'failed') setPendingGeneration(null);
  }, [pendingGeneration, playbackState]);

  const pending = pendingGeneration !== null && pendingGeneration === generationRef.current;
  return willResign || (pending && playbackState === 'failed');
}
