package expo.modules.meditationaudio

/**
 * Pure JS-bridge wire logic, shared with unit tests (no Android / Media3
 * dependency) so it exercises the same code path production does — the Android
 * analogue of the Swift `MeditationAudioWireFormat` + Tuist pure-helper split.
 */
object WireFormat {
  /**
   * Silence (ms) to insert between each adjacent pair of chunks so the composed
   * session reaches [targetDurationMs]. Returns 0 for fewer than 2 chunks, or
   * when the audio already meets/exceeds the target. Mirrors the Swift
   * `computeSilenceMs` exactly: `(target - totalAudio) / (count - 1)`.
   */
  fun computeSilenceMs(audioDurationsMs: List<Double>, targetDurationMs: Double): Double {
    val count = audioDurationsMs.size
    if (count < 2) return 0.0
    val totalAudio = audioDurationsMs.sum()
    val gap = (targetDurationMs - totalAudio) / (count - 1).toDouble()
    return if (gap > 0.0) gap else 0.0
  }

  /**
   * Silence (ms) after the last chunk so a single-chunk session lasts [targetDurationMs]: with
   * one chunk there is no gap to pad. Zero with several chunks (the gaps carry the padding) or
   * when the audio already reaches the target. Mirrors the Swift `computeTrailingSilenceMs`.
   */
  fun computeTrailingSilenceMs(audioDurationsMs: List<Double>, targetDurationMs: Double): Double {
    if (audioDurationsMs.size != 1) return 0.0
    val pad = targetDurationMs - audioDurationsMs[0]
    return if (pad > 0.0) pad else 0.0
  }

  /**
   * Whether a prepare keeps the loaded session's start for its mindful record: only a prepare JS
   * marks `resume` (the re-signed recovery of a failed session) of the very same chunks. Mirrors
   * the Swift `keepsSessionStart`.
   */
  fun keepsSessionStart(resume: Boolean, chunkIds: List<String>, preparedChunkIds: List<String>): Boolean =
    resume && chunkIds.isNotEmpty() && chunkIds == preparedChunkIds

  /** JS payload for a state, matching the Swift `wireState` mapping. */
  fun wireState(state: PlaybackState): Map<String, Any> =
    when (state) {
      is PlaybackState.Error -> mapOf("state" to "error", "message" to state.message)
      else -> mapOf("state" to state.wire)
    }
}
