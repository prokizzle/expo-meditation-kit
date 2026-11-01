package expo.modules.meditationaudio

import androidx.media3.common.Player

/**
 * An interruption of the meditation's audio, for the ambient bed to follow (iOS:
 * `AudioSessionEvent`). The main engine's ExoPlayer holds audio focus and pauses itself on a loss
 * or when headphones are unplugged. The bed takes no focus, so on its own it kept playing through
 * a call, and moved to the speaker after an unplug.
 */
sealed interface AudioInterruption {
  /** Audio focus lost, for a while or for good: a call, another app's audio. */
  data object Began : AudioInterruption

  /** The output went away: headphones unplugged, a Bluetooth output disconnected. */
  data object OutputLost : AudioInterruption

  /** A transient focus loss is over. `shouldResume` is false when the meditation stays paused. */
  data class Ended(val shouldResume: Boolean) : AudioInterruption

  companion object {
    /** The interruption an ExoPlayer pause reports, or null for a pause nobody but the user made. */
    fun ofPlayWhenReadyChange(playWhenReady: Boolean, reason: Int): AudioInterruption? = when {
      playWhenReady -> null
      reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS -> Began
      reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY -> OutputLost
      else -> null
    }
  }
}

/** What the bed does about an interruption. */
enum class BedAction { PAUSE, RESUME, NONE }

/**
 * The bed's side of an interruption, as iOS `AmbientPlayer` handles it. A system pause is tracked
 * until something resumes it: an interruption that ends with `shouldResume`, or the meditation
 * playing again. A lost output never resumes on its own, and it sticks through an interruption
 * that follows it. A user's pause of the meditation never reaches this class, so it never pauses
 * the bed. Pure, so the rules are unit-tested; [AmbientPlayer] applies the actions.
 */
class AmbientInterruptions {
  var isPausedBySystem = false
    private set
  private var pausedForLostOutput = false

  /** Whether a bed that has just been built starts playing: not while an interruption holds it. */
  val startsPlaying: Boolean get() = !isPausedBySystem

  fun handle(event: AudioInterruption): BedAction = when (event) {
    AudioInterruption.Began -> pause(lostOutput = false)
    AudioInterruption.OutputLost -> pause(lostOutput = true)
    is AudioInterruption.Ended ->
      if (event.shouldResume && !pausedForLostOutput) resumeIfPaused() else BedAction.NONE
  }

  /** The meditation is playing again. */
  fun onMainPlaying(): BedAction = resumeIfPaused()

  /** The bed was started or stopped, so no system pause is pending. */
  fun clear() {
    isPausedBySystem = false
    pausedForLostOutput = false
  }

  private fun pause(lostOutput: Boolean): BedAction {
    pausedForLostOutput = (isPausedBySystem && pausedForLostOutput) || lostOutput
    isPausedBySystem = true
    return BedAction.PAUSE
  }

  private fun resumeIfPaused(): BedAction {
    if (!isPausedBySystem) return BedAction.NONE
    clear()
    return BedAction.RESUME
  }
}
