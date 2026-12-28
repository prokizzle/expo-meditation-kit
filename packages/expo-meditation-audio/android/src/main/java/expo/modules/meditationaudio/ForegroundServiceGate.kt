package expo.modules.meditationaudio

/**
 * Keeps the engine's `startForegroundService()` calls and the [PlaybackService]'s
 * `startForeground()` calls paired. Pure, so it is JVM-testable.
 *
 * Android requires every `startForegroundService()` to reach `startForeground()` within a few
 * seconds. It also crashes the app with `ForegroundServiceDidNotStartInTimeException` when the
 * service is stopped while such a start is still waiting for `startForeground()`. The engine
 * starts the service on every play and stops it at the end of a session, on stop and on release,
 * so a short session, a quick stop or a play straight after a stop can all stop the service
 * before it has run `onStartCommand`.
 *
 * The rules:
 * - The service promotes itself (placeholder notification) in `onStartCommand` for each engine
 *   start ([requiresImmediateForeground]), whatever the player is doing.
 * - The engine may stop the service directly only when no engine start is still on its way to
 *   `onStartCommand`. Otherwise the stop is deferred, and the service stops itself right after it
 *   has promoted itself for the last outstanding start.
 * - A new start cancels a deferred stop: the latest request wins.
 *
 * All calls happen on the main thread (the engine posts to it, and services run on it).
 */
class ForegroundServiceGate {
  private var pendingStarts = 0
  private var stopDeferred = false

  /** True while an engine start has not yet reached the service's `onStartCommand`. */
  val hasPendingStart: Boolean get() = pendingStarts > 0

  /** True when a stop is waiting for the outstanding starts to promote the service first. */
  val isStopDeferred: Boolean get() = stopDeferred

  /** The engine called `startForegroundService()` and it did not throw. */
  fun onStartRequested() {
    pendingStarts++
    stopDeferred = false
  }

  /**
   * The engine wants the service gone. Returns true when it may call `stopService()` now, false
   * when the stop is deferred until the service has promoted itself.
   */
  fun onStopRequested(): Boolean {
    if (pendingStarts > 0) {
      stopDeferred = true
      return false
    }
    return true
  }

  /**
   * The service has called `startForeground()` for one engine start. Returns true when it must
   * now stop itself, because a stop arrived while this was the last outstanding start.
   */
  fun onStartHandled(): Boolean {
    if (pendingStarts > 0) pendingStarts--
    if (pendingStarts == 0 && stopDeferred) {
      stopDeferred = false
      return true
    }
    return false
  }

  companion object {
    /** Action on the engine's `startForegroundService()` intent. */
    const val ACTION_ENGINE_START = "expo.modules.meditationaudio.ENGINE_START"

    /**
     * Whether a start with this intent action must promote the service at once. Only the
     * engine's own start does. Media3 handles media button intents itself, and its own self-start
     * (a plain intent) is already followed by its own `startForeground()` call.
     */
    fun requiresImmediateForeground(action: String?): Boolean = action == ACTION_ENGINE_START
  }
}
