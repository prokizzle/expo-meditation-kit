package expo.modules.meditationaudio

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** One in-place player retry per incident, not one per session. */
class PlayerRetryBudgetTest {
  @Test fun allowsTheFirstRetry() {
    val budget = PlayerRetryBudget(recoveredAfterMs = 10_000)
    assertTrue(budget.tryConsume(positionMs = 5_000, sameBytesWouldFail = false))
  }

  @Test fun refusesASecondRetryAtTheSameSpot() {
    val budget = PlayerRetryBudget(recoveredAfterMs = 10_000)
    budget.tryConsume(positionMs = 5_000, sameBytesWouldFail = false)
    budget.onProgress(positionMs = 6_000)
    assertFalse(budget.tryConsume(positionMs = 6_000, sameBytesWouldFail = false))
  }

  @Test fun returnsTheRetryOncePlaybackHasRecoveredPastTheIncident() {
    val budget = PlayerRetryBudget(recoveredAfterMs = 10_000)
    budget.tryConsume(positionMs = 5_000, sameBytesWouldFail = false)
    budget.onProgress(positionMs = 15_000)
    assertTrue(budget.tryConsume(positionMs = 600_000, sameBytesWouldFail = false))
  }

  @Test fun aSeekBackBeforeTheIncidentDoesNotReturnTheRetry() {
    val budget = PlayerRetryBudget(recoveredAfterMs = 10_000)
    budget.tryConsume(positionMs = 50_000, sameBytesWouldFail = false)
    budget.onProgress(positionMs = 1_000)
    assertFalse(budget.tryConsume(positionMs = 1_000, sameBytesWouldFail = false))
  }

  @Test fun neverRetriesInPlaceWhenTheSameBytesWouldFailAgain() {
    val budget = PlayerRetryBudget(recoveredAfterMs = 10_000)
    assertFalse(budget.tryConsume(positionMs = 5_000, sameBytesWouldFail = true))
    // ...and that refusal leaves the budget for a later transient error.
    assertTrue(budget.tryConsume(positionMs = 5_000, sameBytesWouldFail = false))
  }

  @Test fun resetRestoresTheRetryForANewSession() {
    val budget = PlayerRetryBudget(recoveredAfterMs = 10_000)
    budget.tryConsume(positionMs = 5_000, sameBytesWouldFail = false)
    budget.reset()
    assertTrue(budget.tryConsume(positionMs = 0, sameBytesWouldFail = false))
  }
}
