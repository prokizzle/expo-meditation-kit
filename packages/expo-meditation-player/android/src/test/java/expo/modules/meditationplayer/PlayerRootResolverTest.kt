package expo.modules.meditationplayer

import org.junit.Assert.assertEquals
import org.junit.Test

/** Mirrors the Swift PlayerRootResolverTests barHeight cases for parity. */
class PlayerRootResolverTest {
  @Test fun sumsVisibleBandAndInset() {
    assertEquals(90, PlayerRootResolver.barHeight(56, 34))
  }

  @Test fun defaultsVisibleBandTo56() {
    assertEquals(56, PlayerRootResolver.barHeight(bottomInset = 0))
    assertEquals(90, PlayerRootResolver.barHeight(bottomInset = 34))
  }

  @Test fun customBand() {
    assertEquals(100, PlayerRootResolver.barHeight(visibleBand = 80, bottomInset = 20))
  }

  @Test fun negativeInsetSumsLinearly() {
    assertEquals(46, PlayerRootResolver.barHeight(visibleBand = 56, bottomInset = -10))
  }
}
