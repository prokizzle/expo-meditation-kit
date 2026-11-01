package expo.modules.meditationaudio

import androidx.media3.common.Player
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The bed pauses with the meditation on a system interruption, as on iOS (SAT-145). */
class AmbientInterruptionsTest {
  @Test fun aFocusLossPausesTheBedAndItsEndResumesIt() {
    val bed = AmbientInterruptions()
    assertEquals(BedAction.PAUSE, bed.handle(AudioInterruption.Began))
    assertTrue(bed.isPausedBySystem)
    assertEquals(BedAction.RESUME, bed.handle(AudioInterruption.Ended(shouldResume = true)))
    assertFalse(bed.isPausedBySystem)
  }

  @Test fun anEndThatDoesNotResumeLeavesTheBedPausedUntilTheMeditationPlays() {
    val bed = AmbientInterruptions()
    bed.handle(AudioInterruption.Began)
    assertEquals(BedAction.NONE, bed.handle(AudioInterruption.Ended(shouldResume = false)))
    assertTrue(bed.isPausedBySystem)
    assertEquals(BedAction.RESUME, bed.onMainPlaying())
  }

  @Test fun anUnpluggedOutputWaitsForTheMeditationToPlayAgain() {
    val bed = AmbientInterruptions()
    assertEquals(BedAction.PAUSE, bed.handle(AudioInterruption.OutputLost))
    assertEquals(BedAction.NONE, bed.handle(AudioInterruption.Ended(shouldResume = true)))
    assertEquals(BedAction.RESUME, bed.onMainPlaying())
  }

  @Test fun aLostOutputSticksThroughAnInterruptionThatFollowsIt() {
    val bed = AmbientInterruptions()
    bed.handle(AudioInterruption.OutputLost)
    bed.handle(AudioInterruption.Began)
    assertEquals(BedAction.NONE, bed.handle(AudioInterruption.Ended(shouldResume = true)))
    assertTrue(bed.isPausedBySystem)
  }

  @Test fun anInterruptionBeforeAnUnplugDoesNotMakeTheLossStick() {
    val bed = AmbientInterruptions()
    bed.handle(AudioInterruption.Began)
    bed.handle(AudioInterruption.Ended(shouldResume = true))
    bed.handle(AudioInterruption.Began)
    assertEquals(BedAction.RESUME, bed.handle(AudioInterruption.Ended(shouldResume = true)))
  }

  @Test fun theMeditationPlayingResumesNothingWhenTheBedWasNotPaused() {
    val bed = AmbientInterruptions()
    assertEquals(BedAction.NONE, bed.onMainPlaying())
  }

  @Test fun startingOrStoppingTheBedClearsAPendingPause() {
    val bed = AmbientInterruptions()
    bed.handle(AudioInterruption.OutputLost)
    bed.clear()
    assertFalse(bed.isPausedBySystem)
    assertEquals(BedAction.NONE, bed.onMainPlaying())
  }

  @Test fun anInterruptionDuringTheDownloadKeepsTheBedFromStarting() {
    // Review of #1223: the player is still downloading, so the pause has nothing to act on yet.
    val bed = AmbientInterruptions()
    bed.clear()
    assertTrue(bed.startsPlaying)
    bed.handle(AudioInterruption.OutputLost)
    assertFalse(bed.startsPlaying)
    assertEquals(BedAction.RESUME, bed.onMainPlaying())
    assertTrue(bed.startsPlaying)
  }

  @Test fun anUnplugWhileTheVoiceIsPausedPausesTheBedUntilTheMeditationPlays() {
    // The voice is already paused, so only the bed's own noisy event reports the unplug.
    val bed = AmbientInterruptions()
    assertEquals(BedAction.PAUSE, bed.handle(AudioInterruption.OutputLost))
    assertEquals(BedAction.NONE, bed.handle(AudioInterruption.Ended(shouldResume = true)))
    assertEquals(BedAction.RESUME, bed.onMainPlaying())
  }

  @Test fun theVoiceAndTheBedBothReportingAnUnplugLeaveOneResume() {
    val bed = AmbientInterruptions()
    bed.handle(AudioInterruption.OutputLost)
    bed.handle(AudioInterruption.OutputLost)
    assertEquals(BedAction.RESUME, bed.onMainPlaying())
    assertEquals(BedAction.NONE, bed.onMainPlaying())
  }

  @Test fun aPlayWhenReadyChangeMapsToAnInterruptionOnlyForTheSystem() {
    assertEquals(
      AudioInterruption.OutputLost,
      AudioInterruption.ofPlayWhenReadyChange(false, Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY),
    )
    assertEquals(
      AudioInterruption.Began,
      AudioInterruption.ofPlayWhenReadyChange(false, Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS),
    )
    assertNull(AudioInterruption.ofPlayWhenReadyChange(false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST))
    assertNull(AudioInterruption.ofPlayWhenReadyChange(true, Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY))
  }
}
