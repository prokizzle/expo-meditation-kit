package expo.modules.meditationaudio

/**
 * Pure duration reconciliation for the composed timeline (no Android / Media3 dependency).
 *
 * The chunk durations JS passes come from the DB, which stores them rounded. ExoPlayer plays
 * the real files, so its composed position drifts away from a timeline built on the rounded
 * values: each chunk's 0.5 s fade dips early or late (mid-speech), and a seek lands a little
 * further off with every chunk before it. The engine therefore measures each decoded file and,
 * once ExoPlayer knows them, takes the durations from its own timeline periods.
 */
object ChunkDurations {
  /**
   * Per chunk, the measured duration when it is a usable positive number, else the declared
   * one. Lists of different lengths keep the declared durations unchanged.
   */
  fun resolve(declaredMs: List<Double>, measuredMs: List<Double?>): List<Double> {
    if (declaredMs.size != measuredMs.size) return declaredMs
    return declaredMs.mapIndexed { i, declared -> measuredMs[i]?.takeIf(::isUsable) ?: declared }
  }

  /**
   * Chunk durations read from the composed source's periods: chunk, gap, chunk, ... when the
   * session has silence gaps, one period per chunk otherwise, plus one silence period at the end
   * when it has trailing silence. An unknown period stays null; a period count that does not
   * match the session's shape makes every chunk unknown.
   */
  fun fromPeriods(
    periodDurationsMs: List<Double?>,
    chunkCount: Int,
    hasSilenceGaps: Boolean,
    hasTrailingSilence: Boolean = false,
  ): List<Double?> {
    val chunksAndGaps = if (hasSilenceGaps) maxOf(0, 2 * chunkCount - 1) else chunkCount
    val expected = chunksAndGaps + if (hasTrailingSilence && chunkCount > 0) 1 else 0
    if (periodDurationsMs.size != expected) return List(chunkCount) { null }
    val stride = if (hasSilenceGaps) 2 else 1
    return List(chunkCount) { i -> periodDurationsMs[i * stride] }
  }

  private fun isUsable(ms: Double): Boolean = ms.isFinite() && ms > 0.0
}
