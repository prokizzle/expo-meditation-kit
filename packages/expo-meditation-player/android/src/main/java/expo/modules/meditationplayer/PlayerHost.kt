package expo.modules.meditationplayer

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.graphics.Rect
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.coordinatorlayout.widget.CoordinatorLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.interfaces.fabric.ReactSurface
import com.google.android.material.bottomsheet.BottomSheetBehavior
import com.google.android.material.progressindicator.LinearProgressIndicator

/**
 * Android equivalent of the iOS `PlayerHost` (LNPopupController). Docks a bar at
 * the bottom of the host Activity's content view that expands into a full sheet
 * via [BottomSheetBehavior] — the closest native analogue to LNPopupController's
 * bar→sheet. The bar and sheet each host a registered RN component as a surface,
 * matching iOS's two `RCTRootViewFactory` view controllers.
 *
 * State ↔ behavior mapping: COLLAPSED = "closed", EXPANDED = "open",
 * HIDDEN = "hidden". All methods must be called on the UI thread. The host
 * Activity is supplied per [mount] (it can change across the app's lifetime),
 * and every [mount] rebuilds fresh — matching iOS, which builds new root views
 * on each present.
 *
 * Docking: the collapsed bar sits at the bottom of the content view and pads for the system
 * navigation bar, or, when the app sets a bottom offset (its tab bar's height), sits that far
 * above the bottom with no padding. Either way only the bar region of the collapsed sheet draws
 * and takes touches, so neither the player below the bar nor a lifted sheet covers the app.
 * The open sheet covers the whole content view.
 */
internal class PlayerHost(
  private val onState: (String) -> Unit,
) {
  private companion object {
    const val BAR_BAND_DP = 56
    const val PROGRESS_MAX = 1000
    const val PROGRESS_DP = 4
  }

  private var overlay: PassthroughCoordinatorLayout? = null
  private var sheet: LinearLayout? = null
  private var behavior: BottomSheetBehavior<View>? = null
  private var progress: LinearProgressIndicator? = null
  private var barContainer: FrameLayout? = null
  private var activity: Activity? = null

  /** Space below the collapsed bar in dp, kept across mounts. See [setBottomOffset]. */
  private var bottomOffsetDp = 0.0
  /** Latest system navigation bar inset in px; updated as window insets arrive. */
  private var systemBottomInset = 0
  /** Latest slide offset: 0 collapsed, 1 open, below 0 hiding. */
  private var slide = 0f
  /** Re-clips before each frame: the behavior moves the sheet after layout, without a layout. */
  private var preDraw: ViewTreeObserver.OnPreDrawListener? = null
  private var barSurface: ReactSurface? = null
  private var playerSurface: ReactSurface? = null

  /** Mounted only while the overlay is still attached to a live window — a stale
   *  overlay from a destroyed Activity reports false so a remount rebuilds. */
  val isMounted: Boolean get() = overlay?.isAttachedToWindow == true

  private fun dp(activity: Activity, value: Int): Int =
    (value * activity.resources.displayMetrics.density).toInt()

  fun mount(activity: Activity, barComponent: String, playerComponent: String): Boolean {
    // Always rebuild fresh: matches iOS (new root views per present), picks up
    // changed component names, and discards any overlay tied to an old Activity.
    if (overlay != null) teardown()

    val root = PlayerRootResolver.resolveContentRoot(activity) ?: return false

    this.activity = activity
    // May be null before the first layout (a mount at app start); the insets listener below
    // fills it in when the insets arrive.
    systemBottomInset = ViewCompat.getRootWindowInsets(root)
      ?.getInsets(WindowInsetsCompat.Type.systemBars())?.bottom ?: 0
    slide = 0f
    val barBandPx = dp(activity, BAR_BAND_DP)
    val progressPx = dp(activity, PROGRESS_DP)

    // Sheet = progress bar + bar surface (peek region) + player surface (revealed on expand).
    val sheetView = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(Color.WHITE)
    }
    val progressBar = LinearProgressIndicator(activity).apply {
      max = PROGRESS_MAX
      setProgressCompat(0, false)
      layoutParams = LinearLayout.LayoutParams(MATCH, progressPx)
    }
    // Height and bottom padding are set by applyGeometry(): the bar band plus any padding for
    // the navigation bar, so the peek shows only the bar and never the player below it.
    val barBox = FrameLayout(activity).apply {
      layoutParams = LinearLayout.LayoutParams(MATCH, barBandPx)
    }
    val playerContainer = FrameLayout(activity).apply {
      layoutParams = LinearLayout.LayoutParams(MATCH, 0, 1f)
    }
    sheetView.addView(progressBar)
    sheetView.addView(barBox)
    sheetView.addView(playerContainer)

    val coordinator = PassthroughCoordinatorLayout(activity).apply {
      layoutParams = ViewGroup.LayoutParams(MATCH, MATCH)
    }
    val lp = CoordinatorLayout.LayoutParams(MATCH, MATCH)
    val sheetBehavior = BottomSheetBehavior<View>().apply {
      isHideable = true
      peekHeight = barBandPx + progressPx
      state = BottomSheetBehavior.STATE_COLLAPSED
    }
    lp.behavior = sheetBehavior
    coordinator.addView(sheetView, lp)
    coordinator.sheet = sheetView

    sheetBehavior.addBottomSheetCallback(object : BottomSheetBehavior.BottomSheetCallback() {
      override fun onStateChanged(bottomSheet: View, newState: Int) {
        when (newState) {
          BottomSheetBehavior.STATE_EXPANDED -> {
            slide = 1f
            applyLift()
            onState("open")
          }
          BottomSheetBehavior.STATE_COLLAPSED -> {
            slide = 0f
            applyLift()
            onState("closed")
          }
          BottomSheetBehavior.STATE_HIDDEN -> {
            teardown()
            onState("hidden")
          }
        }
      }

      override fun onSlide(bottomSheet: View, slideOffset: Float) {
        slide = slideOffset
        applyLift()
      }
    })

    // Host the RN surfaces.
    barSurface = ReactSurfaceHost.createSurface(activity, barComponent)
    barSurface?.view?.let { barBox.addView(it, FrameLayout.LayoutParams(MATCH, MATCH)) }
    playerSurface = ReactSurfaceHost.createSurface(activity, playerComponent)
    playerSurface?.view?.let { playerContainer.addView(it, FrameLayout.LayoutParams(MATCH, MATCH)) }

    overlay = coordinator
    sheet = sheetView
    behavior = sheetBehavior
    progress = progressBar
    barContainer = barBox
    applyGeometry()

    // Re-dock when the navigation bar inset changes or first arrives.
    ViewCompat.setOnApplyWindowInsetsListener(coordinator) { _, insets ->
      val inset = insets.getInsets(WindowInsetsCompat.Type.systemBars()).bottom
      if (inset != systemBottomInset) {
        systemBottomInset = inset
        applyGeometry()
      }
      insets
    }
    // The clip follows the sheet's top. BottomSheetBehavior offsets the sheet after its layout
    // pass (and not through layout), so re-check before each frame; applyLift only touches the
    // view when something changed.
    val listener = ViewTreeObserver.OnPreDrawListener {
      applyLift()
      true
    }
    coordinator.viewTreeObserver.addOnPreDrawListener(listener)
    preDraw = listener

    root.addView(coordinator)
    ViewCompat.requestApplyInsets(coordinator)

    // Initial state is collapsed ("closed").
    onState("closed")
    return true
  }

  // Material's setState() skips the callback when already in the target state, so
  // echo the event directly in that case to match iOS (which always completes).
  fun open() {
    val b = behavior ?: return
    if (b.state == BottomSheetBehavior.STATE_EXPANDED) onState("open")
    else b.state = BottomSheetBehavior.STATE_EXPANDED
  }

  fun close() {
    val b = behavior ?: return
    if (b.state == BottomSheetBehavior.STATE_COLLAPSED) onState("closed")
    else b.state = BottomSheetBehavior.STATE_COLLAPSED
  }

  fun dismiss() {
    val b = behavior
    if (b == null) {
      // Not mounted (or already gone) — still report hidden for contract parity.
      onState("hidden")
      return
    }
    if (b.state == BottomSheetBehavior.STATE_HIDDEN) {
      teardown()
      onState("hidden")
      return
    }
    b.state = BottomSheetBehavior.STATE_HIDDEN // callback tears down + emits "hidden"
  }

  /**
   * Keeps [dp] free below the collapsed bar, for an app whose own tab bar sits at the bottom of
   * the screen. 0 docks the bar at the bottom, padded for the navigation bar. Applies at once
   * when mounted and to every later mount.
   */
  fun setBottomOffset(dp: Double) {
    bottomOffsetDp = if (dp.isFinite()) dp.coerceAtLeast(0.0) else 0.0
    applyGeometry()
  }

  private fun offsetPx(): Int {
    val a = activity ?: return 0
    return (bottomOffsetDp * a.resources.displayMetrics.density).toInt()
  }

  /** Sizes the bar for the current inset and offset, then re-lifts and re-clips the sheet. */
  private fun applyGeometry() {
    val a = activity ?: return
    val box = barContainer ?: return
    val b = behavior ?: return
    val padding = PlayerRootResolver.barBottomPadding(systemBottomInset, offsetPx())
    val boxHeight = PlayerRootResolver.barHeight(dp(a, BAR_BAND_DP), padding)
    box.setPadding(0, 0, 0, padding)
    box.layoutParams = box.layoutParams.apply { height = boxHeight }
    b.peekHeight = boxHeight + dp(a, PROGRESS_DP)
    applyLift()
  }

  private fun applyLift() {
    val s = sheet ?: return
    val parent = overlay ?: return
    val lift = PlayerRootResolver.sheetLift(offsetPx(), slide)
    if (s.translationY != lift) s.translationY = lift
    val clip = if (parent.height == 0) {
      null
    } else {
      Rect(0, 0, s.width, PlayerRootResolver.visibleSheetHeight(parent.height, s.top))
    }
    if (clip != s.clipBounds) s.clipBounds = clip
  }

  fun setProgress(fraction: Float) {
    val clamped = fraction.coerceIn(0f, 1f)
    progress?.setProgressCompat((clamped * PROGRESS_MAX).toInt(), true)
  }

  /** Tear down without emitting any state — used on module destroy so we never
   *  call sendEvent on an already-destroyed module. */
  fun release() = teardown()

  private fun teardown() {
    ReactSurfaceHost.destroy(barSurface)
    ReactSurfaceHost.destroy(playerSurface)
    barSurface = null
    playerSurface = null
    overlay?.let { o ->
      preDraw?.let { o.viewTreeObserver.removeOnPreDrawListener(it) }
      (o.parent as? ViewGroup)?.removeView(o)
    }
    preDraw = null
    overlay = null
    sheet = null
    behavior = null
    progress = null
    barContainer = null
    activity = null
  }

  /**
   * CoordinatorLayout that only takes touches on the drawn part of the sheet, so
   * when the bar is collapsed the app above it (and a tab bar below a lifted bar)
   * still gets its touches.
   */
  @SuppressLint("ClickableViewAccessibility")
  internal class PassthroughCoordinatorLayout(context: android.content.Context) :
    CoordinatorLayout(context) {
    var sheet: View? = null

    // Only the drawn part of the sheet takes touches: from its (lifted) top down to the bottom
    // of this layout, moved up by the same lift. Below a lifted bar, the app's tab bar gets them.
    private fun inSheet(ev: MotionEvent): Boolean {
      val s = sheet ?: return false
      val top = s.top + s.translationY
      val bottom = height + s.translationY
      return ev.y >= top && ev.y < bottom
    }

    /** Whether the current gesture started on the drawn sheet; decided on its DOWN. */
    private var gestureInSheet = false

    // Decide per gesture, before any child sees it: the lifted sheet's children extend below the
    // bar (clipped, not removed), so a plain dispatch would hand a tab bar tap to the player.
    // Returning false for the DOWN lets the parent FrameLayout forward it to the RN root below.
    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
      if (ev.actionMasked == MotionEvent.ACTION_DOWN) gestureInSheet = inSheet(ev)
      return if (gestureInSheet) super.dispatchTouchEvent(ev) else false
    }
  }
}

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
