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

/** Where the Android bar docks: above the system navigation bar, or above the app's tab bar. */
class DockGeometryTest {
  @Test fun aBarAtTheBottomPadsForTheNavigationBar() {
    assertEquals(48, PlayerRootResolver.barBottomPadding(systemBottomInset = 48, bottomOffset = 0))
  }

  @Test fun aBarAboveATabBarPadsNothing() {
    assertEquals(0, PlayerRootResolver.barBottomPadding(systemBottomInset = 48, bottomOffset = 200))
  }

  @Test fun aNegativeInsetPadsNothing() {
    assertEquals(0, PlayerRootResolver.barBottomPadding(systemBottomInset = -5, bottomOffset = 0))
  }

  @Test fun theCollapsedSheetIsLiftedByTheOffset() {
    assertEquals(-200f, PlayerRootResolver.sheetLift(bottomOffset = 200, slideOffset = 0f), 0.001f)
  }

  @Test fun theLiftShrinksAsTheSheetOpens() {
    assertEquals(-100f, PlayerRootResolver.sheetLift(bottomOffset = 200, slideOffset = 0.5f), 0.001f)
    assertEquals(0f, PlayerRootResolver.sheetLift(bottomOffset = 200, slideOffset = 1f), 0.001f)
  }

  @Test fun aHidingSheetKeepsTheFullLift() {
    assertEquals(-200f, PlayerRootResolver.sheetLift(bottomOffset = 200, slideOffset = -0.5f), 0.001f)
  }

  @Test fun noOffsetMeansNoLift() {
    assertEquals(0f, PlayerRootResolver.sheetLift(bottomOffset = 0, slideOffset = 0f), 0.001f)
    assertEquals(0f, PlayerRootResolver.sheetLift(bottomOffset = -10, slideOffset = 0f), 0.001f)
  }

  @Test fun onlyThePeekOfACollapsedSheetDraws() {
    // Parent 2000 tall, collapsed peek 180: the player below the bar is clipped.
    assertEquals(180, PlayerRootResolver.visibleSheetHeight(parentHeight = 2000, sheetTop = 1820))
  }

  @Test fun anOpenSheetDrawsWhole() {
    assertEquals(2000, PlayerRootResolver.visibleSheetHeight(parentHeight = 2000, sheetTop = 0))
  }

  @Test fun aHiddenSheetDrawsNothing() {
    assertEquals(0, PlayerRootResolver.visibleSheetHeight(parentHeight = 2000, sheetTop = 2100))
  }
}
