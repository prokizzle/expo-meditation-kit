package expo.modules.meditationplayer

import android.app.Activity
import android.view.ViewGroup

/**
 * Pure-ish helpers for resolving the host content view and bar geometry,
 * mirroring the Swift `PlayerRootResolver` (and its Tuist tests). The geometry
 * helpers are pure arithmetic; `resolveContentRoot` is a thin Android lookup.
 */
object PlayerRootResolver {
  /**
   * Total collapsed bar height = visible band + bottom inset. Mirrors the Swift
   * `barHeight(visibleBand:bottomInset:)` exactly (default band 56, linear sum,
   * no clamping). Units are whatever the caller passes (the production caller
   * passes pixels; tests pass the iOS dp values for parity).
   */
  fun barHeight(visibleBand: Int = 56, bottomInset: Int): Int = visibleBand + bottomInset

  /**
   * The inset the bar itself pads at its bottom. A bar at the bottom of the screen pads for the
   * system navigation bar. A bar lifted by [bottomOffset] (the app's tab bar, which already
   * pads for the navigation bar) pads nothing.
   */
  fun barBottomPadding(systemBottomInset: Int, bottomOffset: Int): Int =
    if (bottomOffset > 0) 0 else maxOf(systemBottomInset, 0)

  /**
   * How far up the sheet is moved so the collapsed bar sits [bottomOffset] above the bottom.
   * Collapsed (slide 0) and hiding (slide below 0) keep the full lift; the lift shrinks to 0 as
   * the sheet opens (slide 1), so the open player covers the whole screen.
   */
  fun sheetLift(bottomOffset: Int, slideOffset: Float): Float {
    val open = slideOffset.coerceIn(0f, 1f)
    return -maxOf(bottomOffset, 0) * (1f - open)
  }

  /**
   * The part of the sheet that may draw, measured from the sheet's top: what lies between its
   * top and the bottom of its parent. Everything below (the player under a collapsed bar,
   * which a lift would otherwise move over the tab bar) is clipped.
   */
  fun visibleSheetHeight(parentHeight: Int, sheetTop: Int): Int = maxOf(parentHeight - sheetTop, 0)

  /** The Activity content view (android.R.id.content) that hosts the overlay. */
  fun resolveContentRoot(activity: Activity?): ViewGroup? =
    activity?.findViewById(android.R.id.content)
}
