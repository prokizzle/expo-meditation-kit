package expo.modules.meditationaudio

/**
 * The contract's one internal retry for a playback error, granted per incident rather than per
 * session. Once a retry is spent, it comes back only after playback has advanced
 * [recoveredAfterMs] past the position where it was spent, so a later transient error in a long
 * session still gets its retry, while an error that recurs at the same spot (or after a seek
 * back) goes straight to `error` instead of looping. Pure, so it is JVM-testable.
 */
class PlayerRetryBudget(private val recoveredAfterMs: Long = DEFAULT_RECOVERED_AFTER_MS) {
  /** Position where the outstanding retry was spent; null while the retry is available. */
  private var spentAtMs: Long? = null

  /**
   * Whether to retry in place at [positionMs]. Spends the retry when it says yes. When
   * [sameBytesWouldFail] (the file itself is missing or unreadable), re-preparing would read the
   * same bytes and fail the same way, so it says no and keeps the retry for a later incident.
   */
  fun tryConsume(positionMs: Long, sameBytesWouldFail: Boolean): Boolean {
    if (sameBytesWouldFail || spentAtMs != null) return false
    spentAtMs = positionMs
    return true
  }

  /** Feeds the player position; returns the retry once playback is clear of the incident. */
  fun onProgress(positionMs: Long) {
    val spent = spentAtMs ?: return
    if (positionMs - spent >= recoveredAfterMs) spentAtMs = null
  }

  /** A new session starts with its retry available. */
  fun reset() {
    spentAtMs = null
  }

  companion object {
    const val DEFAULT_RECOVERED_AFTER_MS = 10_000L
  }
}
