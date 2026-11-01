package expo.modules.meditationaudio

/**
 * Mirrors the Swift `PlaybackState`. `wire` is the exact string sent to JS in
 * the `state` event (the error case serialises as `"error"` with its message, matching
 * MeditationAudioWireFormat.swift).
 */
sealed class PlaybackState(val wire: String) {
  object Idle : PlaybackState("idle")
  object Loading : PlaybackState("loading")
  object Ready : PlaybackState("ready")
  object Playing : PlaybackState("playing")
  object Paused : PlaybackState("paused")
  object Finished : PlaybackState("finished")
  data class Error(val message: String) : PlaybackState("error")

  val isPlaying: Boolean get() = this is Playing
  val isInteractable: Boolean get() = this is Ready || this is Playing || this is Paused
  val needsPreparation: Boolean get() = this is Idle || this is Finished || this is Error

  /**
   * A playing meditation that will no longer play when ready, and has not ended, is paused.
   * A suppression or a rebuffer stops playback but keeps playWhenReady, so neither counts.
   */
  fun reportsPause(playWhenReady: Boolean, ended: Boolean): Boolean =
    this is Playing && !playWhenReady && !ended
}
