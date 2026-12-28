package expo.modules.meditationplayer

import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android implementation of the `MeditationPlayer` native module. Mirrors the iOS
 * `MeditationPlayerModule` contract: `mount` (async) / `dismiss` / `open` /
 * `close` / `setProgress` (sync), and a single `state` event with values
 * `hidden` | `closed` | `open`. All UI work is marshalled to the main thread.
 */
class MeditationPlayerModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var host: PlayerHost? = null

  override fun definition() = ModuleDefinition {
    Name("MeditationPlayer")
    Events("state")

    AsyncFunction("mount") { barComponent: String, playerComponent: String, promise: Promise ->
      main.post {
        val activity = appContext.currentActivity
        if (activity == null) {
          promise.reject("ERR_NO_ACTIVITY", "No current Activity to host the player", null)
          return@post
        }
        // One host instance across calls; mount rebuilds against the current
        // Activity each time (handles changed components + a recreated Activity).
        val h = hostOrNew()
        if (h.mount(activity, barComponent, playerComponent)) {
          promise.resolve(null)
        } else {
          promise.reject("ERR_MOUNT", "Could not resolve content root", null)
        }
      }
    }

    Function("dismiss") { main.post { host?.dismiss() } }

    Function("open") { main.post { host?.open() } }

    Function("close") { main.post { host?.close() } }

    // Android only: the space to keep below the collapsed bar (the app's tab bar), in dp.
    Function("setBottomOffset") { dp: Double -> main.post { hostOrNew().setBottomOffset(dp) } }

    Function("setProgress") { fraction: Double -> main.post { host?.setProgress(fraction.toFloat()) } }

    // Tear down WITHOUT emitting state — the module is going away, so sendEvent
    // would fire on a destroyed module.
    OnDestroy { main.post { host?.release() } }
  }

  private fun hostOrNew(): PlayerHost =
    host ?: PlayerHost { state -> sendEvent("state", mapOf("state" to state)) }.also { host = it }
}
