package expo.modules.meditationaudio

import kotlin.coroutines.cancellation.CancellationException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.fail
import org.junit.Test

/** The contract allows exactly one internal retry before the engine reports `error`. */
class RetryTest {
  @Test fun returnsTheFirstSuccessWithoutRetrying() {
    var calls = 0
    val result = Retry.once {
      calls++
      "ok"
    }
    assertEquals("ok", result)
    assertEquals(1, calls)
  }

  @Test fun retriesOnceAfterAFailure() {
    var calls = 0
    val result = Retry.once {
      calls++
      if (calls == 1) throw IllegalStateException("transient")
      "ok"
    }
    assertEquals("ok", result)
    assertEquals(2, calls)
  }

  @Test fun rethrowsTheSecondFailure() {
    var calls = 0
    val second = IllegalStateException("still failing")
    try {
      Retry.once {
        calls++
        throw if (calls == 1) IllegalStateException("first") else second
      }
      fail("expected the second failure")
    } catch (e: IllegalStateException) {
      assertSame(second, e)
    }
    assertEquals(2, calls)
  }

  @Test fun doesNotRetryCancellation() {
    var calls = 0
    try {
      Retry.once<Unit> {
        calls++
        throw CancellationException("superseded")
      }
      fail("expected cancellation")
    } catch (_: CancellationException) {
      // expected
    }
    assertEquals(1, calls)
  }
}
