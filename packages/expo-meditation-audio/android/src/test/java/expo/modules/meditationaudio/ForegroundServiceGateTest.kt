package expo.modules.meditationaudio

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every startForegroundService() reaches startForeground(), and no stop lands before it. */
class ForegroundServiceGateTest {
  @Test fun aStopWithNoStartInFlightStopsAtOnce() {
    val gate = ForegroundServiceGate()
    assertTrue(gate.onStopRequested())
    assertFalse(gate.isStopDeferred)
  }

  @Test fun aStopAfterThePromotionStopsAtOnce() {
    // Play, the service promotes itself, then the session ends.
    val gate = ForegroundServiceGate()
    gate.onStartRequested()
    assertFalse(gate.onStartHandled())
    assertTrue(gate.onStopRequested())
  }

  @Test fun aStopBeforeThePromotionIsDeferredUntilTheServicePromotes() {
    // Start, then stop at once: stopService() now would crash the app.
    val gate = ForegroundServiceGate()
    gate.onStartRequested()
    assertFalse(gate.onStopRequested())
    assertTrue(gate.isStopDeferred)
    // The service promotes itself, then stops itself.
    assertTrue(gate.onStartHandled())
    assertFalse(gate.isStopDeferred)
    assertFalse(gate.hasPendingStart)
  }

  @Test fun aDeferredStopWaitsForEveryOutstandingStart() {
    // Pause and play quickly, then the session ends before either start reached the service.
    val gate = ForegroundServiceGate()
    gate.onStartRequested()
    gate.onStartRequested()
    assertFalse(gate.onStopRequested())
    assertFalse(gate.onStartHandled())
    assertTrue(gate.onStartHandled())
  }

  @Test fun aStartAfterADeferredStopCancelsIt() {
    // Stop then play again before the first start reached the service: keep playing.
    val gate = ForegroundServiceGate()
    gate.onStartRequested()
    assertFalse(gate.onStopRequested())
    gate.onStartRequested()
    assertFalse(gate.isStopDeferred)
    assertFalse(gate.onStartHandled())
    assertFalse(gate.onStartHandled())
    assertTrue(gate.onStopRequested())
  }

  @Test fun anUnexpectedHandledStartDoesNotGoNegative() {
    val gate = ForegroundServiceGate()
    assertFalse(gate.onStartHandled())
    gate.onStartRequested()
    assertFalse(gate.onStopRequested())
    assertTrue(gate.onStartHandled())
  }

  @Test fun pendingStartTracksTheStartsInFlight() {
    val gate = ForegroundServiceGate()
    assertFalse(gate.hasPendingStart)
    gate.onStartRequested()
    assertTrue(gate.hasPendingStart)
    gate.onStartHandled()
    assertFalse(gate.hasPendingStart)
  }

  @Test fun onlyTheEngineStartNeedsTheImmediatePromotion() {
    assertTrue(ForegroundServiceGate.requiresImmediateForeground(ForegroundServiceGate.ACTION_ENGINE_START))
    assertFalse(ForegroundServiceGate.requiresImmediateForeground(null))
    assertFalse(ForegroundServiceGate.requiresImmediateForeground("android.intent.action.MEDIA_BUTTON"))
  }
}
