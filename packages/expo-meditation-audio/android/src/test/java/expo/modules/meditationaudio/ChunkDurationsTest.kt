package expo.modules.meditationaudio

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The DB stores chunk durations rounded; ExoPlayer plays the real files. Fades and seeks have to
 * use the real lengths, or the 0.5 s dip lands mid-speech and seeks drift a little per chunk.
 */
class ChunkDurationsTest {
  @Test fun resolvePrefersMeasuredDurations() {
    val resolved = ChunkDurations.resolve(
      declaredMs = listOf(60_000.0, 45_000.0),
      measuredMs = listOf(60_412.5, 44_587.0),
    )
    assertEquals(listOf(60_412.5, 44_587.0), resolved)
  }

  @Test fun resolveFallsBackToDeclaredWhenMeasurementIsMissingOrInvalid() {
    val resolved = ChunkDurations.resolve(
      declaredMs = listOf(1_000.0, 2_000.0, 3_000.0, 4_000.0, 5_000.0, 6_000.0),
      measuredMs = listOf(null, 0.0, -5.0, Double.NaN, Double.POSITIVE_INFINITY, 6_100.0),
    )
    assertEquals(listOf(1_000.0, 2_000.0, 3_000.0, 4_000.0, 5_000.0, 6_100.0), resolved)
  }

  @Test fun resolveKeepsDeclaredWhenListsDisagreeInLength() {
    val declared = listOf(1_000.0, 2_000.0)
    assertEquals(declared, ChunkDurations.resolve(declared, listOf(1_100.0)))
  }

  @Test fun fromPeriodsSkipsSilenceGapPeriods() {
    // chunk, gap, chunk, gap, chunk
    val periods = listOf(60_412.0, 30_000.0, 59_700.0, 30_000.0, 61_001.0)
    assertEquals(
      listOf(60_412.0, 59_700.0, 61_001.0),
      ChunkDurations.fromPeriods(periods, chunkCount = 3, hasSilenceGaps = true),
    )
  }

  @Test fun fromPeriodsWithoutGapsMapsOneToOne() {
    assertEquals(
      listOf(60_412.0, null),
      ChunkDurations.fromPeriods(listOf(60_412.0, null), chunkCount = 2, hasSilenceGaps = false),
    )
  }

  @Test fun fromPeriodsReturnsUnknownWhenThePeriodCountDoesNotMatch() {
    assertEquals(
      listOf(null, null),
      ChunkDurations.fromPeriods(listOf(1.0, 2.0, 3.0, 4.0), chunkCount = 2, hasSilenceGaps = true),
    )
  }

  @Test fun measuredDurationsMoveTheGapAndChunkOffsets() {
    // Declared 60 s each (rounded); the files are really 60.4 s and 59.6 s. Target 180 s.
    val real = ChunkDurations.resolve(listOf(60_000.0, 60_000.0), listOf(60_400.0, 59_600.0))
    val silence = WireFormat.computeSilenceMs(real, 180_000.0)
    val tl = ComposedTimeline(real, silence)
    assertEquals(60_000.0, silence, 1e-9)
    assertEquals(120_400.0, tl.chunkStartMs(1), 1e-9)
    // The fade window of chunk 0 ends where ExoPlayer's real audio ends, not at the rounded 60 s.
    assertEquals(60_400.0, tl.chunkEndMs(0), 1e-9)
    assertEquals(180_000.0, tl.totalMs, 1e-9)
  }

  // SAT-153: a padded single-chunk session is chunk, trailing silence.
  @Test fun fromPeriodsSkipsTheTrailingSilencePeriod() {
    assertEquals(
      listOf(60_412.0),
      ChunkDurations.fromPeriods(listOf(60_412.0, 300_000.0), chunkCount = 1, hasSilenceGaps = false,
        hasTrailingSilence = true),
    )
    assertEquals(
      listOf<Double?>(null),
      ChunkDurations.fromPeriods(listOf(60_412.0), chunkCount = 1, hasSilenceGaps = false, hasTrailingSilence = true),
    )
  }

  @Test fun measuredSingleChunkIsPaddedToTheTarget() {
    // Declared 60 s (rounded); the file is really 60.4 s. Target 10 min.
    val real = ChunkDurations.resolve(listOf(60_000.0), listOf(60_400.0))
    val trailing = WireFormat.computeTrailingSilenceMs(real, 600_000.0)
    val tl = ComposedTimeline(real, WireFormat.computeSilenceMs(real, 600_000.0), trailing)
    assertEquals(539_600.0, trailing, 1e-9)
    assertEquals(600_000.0, tl.totalMs, 1e-9)
  }
}
