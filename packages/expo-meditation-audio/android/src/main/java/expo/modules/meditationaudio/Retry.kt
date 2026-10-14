package expo.modules.meditationaudio

import kotlin.coroutines.cancellation.CancellationException

/** The playback contract's single internal retry, kept pure so it is JVM-testable. */
object Retry {
  /**
   * Runs [block]; if it throws, runs it exactly once more and returns or rethrows that second
   * outcome. Cancellation is never retried: a superseded prepare has to stop, not try again.
   */
  fun <T> once(block: () -> T): T =
    try {
      block()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      block()
    }
}
