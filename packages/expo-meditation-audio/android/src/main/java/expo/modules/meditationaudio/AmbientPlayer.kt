package expo.modules.meditationaudio

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Looping ambient soundscape mixed under the meditation. Mirrors iOS
 * `AmbientPlayer`: infinite loop, default volume 0.25, 1.0 s fade-out on stop,
 * `file://` passthrough, plain (unencrypted) file cache for remote URLs. It does
 * NOT take audio focus — it layers beneath the focus-owning main engine, and follows that engine's
 * interruptions instead (`handle`, SAT-145): it pauses on a lost focus or an unplugged output.
 *
 * All ExoPlayer access is confined to the main thread (ExoPlayer's app thread).
 */
class AmbientPlayer(context: Context) {
  private val appContext = context.applicationContext
  private val main = Handler(Looper.getMainLooper())
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private var player: ExoPlayer? = null
  /** System pauses of the bed, tracked as iOS does (SAT-145). Main thread only. */
  private val interruptions = AmbientInterruptions()
  // Settles the current play() once its player reports READY or an error. Main thread only.
  private var pendingStart: ((Throwable?) -> Unit)? = null
  // Atomic: play() and release() bump it on the caller's thread (the module's
  // background AsyncFunction thread), while stop() and the start check read and
  // bump it on the main thread. A plain Int gave neither atomicity nor visibility.
  private val fadeToken = AtomicInteger(0)
  private val cacheDir = File(appContext.cacheDir, "ambient").apply { mkdirs() }

  var volume: Float = 0.25f
    set(value) {
      val v = value.coerceIn(0f, 1f)
      field = v
      main.post { player?.volume = v }
    }

  /**
   * Starts looping `url`. [onResult] is called exactly once: with null once playback has
   * been started, or with an error if the download failed, a newer play()/stop() superseded
   * this start, or release() cancelled it before it ran. The module resolves or rejects the
   * JS startAmbient promise from it, so the UI never shows ambient on while it is silent.
   */
  fun play(url: String, onResult: (Throwable?) -> Unit = {}) {
    val token = fadeToken.incrementAndGet() // cancel any in-flight fade/build
    val settled = AtomicBoolean(false)
    val settle = { error: Throwable? -> if (settled.compareAndSet(false, true)) onResult(error) }
    scope.launch {
      interruptions.clear()
      releaseInternal() // stop any current ambient immediately (main thread)
      // Download/cache off the main thread — HttpURLConnection on the main looper
      // throws NetworkOnMainThreadException.
      val local = withContext(Dispatchers.IO) { resolveLocal(url) }
      if (local == null) {
        settle(CacheException("ambient audio could not be downloaded"))
        return@launch
      }
      if (token != fadeToken.get()) {
        settle(IllegalStateException("ambient start superseded"))
        return@launch
      }
      val p = ExoPlayer.Builder(appContext)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build(),
          /* handleAudioFocus = */ false,
        )
        // The bed holds no focus, so it hears an unplug only through its own noisy handling: with
        // the voice already paused, the voice's player reports nothing (review of #1223).
        .setHandleAudioBecomingNoisy(true)
        .build()
      p.repeatMode = Player.REPEAT_MODE_ONE
      p.volume = volume
      p.setMediaItem(MediaItem.fromUri(Uri.fromFile(local)))
      // prepare() is asynchronous: a corrupt or undecodable file fails AFTER this body returns.
      // Settle on the player's own outcome, READY or error, not on having called prepare().
      p.addListener(object : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) {
          if (playbackState == Player.STATE_READY) {
            if (pendingStart === settle) pendingStart = null
            settle(null)
          }
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
          // ExoPlayer has already paused the bed; record it, so the meditation playing resumes it.
          AudioInterruption.ofPlayWhenReadyChange(playWhenReady, reason)
            ?.let { if (player === p) apply(interruptions.handle(it)) }
        }

        override fun onPlayerError(error: PlaybackException) {
          if (pendingStart === settle) pendingStart = null
          settle(error)
          if (player === p) releaseInternal()
          // A cached file that will not decode is corrupt; drop it so the next start re-downloads.
          if (local.parentFile == cacheDir) local.delete()
        }
      })
      pendingStart = settle
      p.prepare()
      // An interruption during the download paused nothing; it still holds the bed.
      p.playWhenReady = interruptions.startsPlaying
      player = p
    }.invokeOnCompletion { cause ->
      // Cancelled by release() before or during the body: still settle, never hang JS. A normal
      // completion leaves settling to the player listener above.
      if (cause != null) settle(cause)
    }
  }

  /** 1.0 s linear fade then release, matching iOS. */
  fun stop() {
    main.post {
      // Bump the token BEFORE the null return. While play() is still downloading,
      // player is null; without the bump the in-flight start passes its token check
      // and begins playback after the user stopped ambient.
      val token = fadeToken.incrementAndGet()
      interruptions.clear()
      val p = player ?: return@post
      val start = p.volume
      val steps = 10
      for (i in 1..steps) {
        main.postDelayed({
          if (token == fadeToken.get()) p.volume = start * (1f - i / steps.toFloat())
        }, i * 100L)
      }
      main.postDelayed({ if (token == fadeToken.get()) releaseInternal() }, 1_000L)
    }
  }

  fun pause() = main.post { player?.pause() }.let {}
  fun resume() = main.post { player?.play() }.let {}

  /** Follows the meditation's interruptions (SAT-145), as iOS `AmbientPlayer.handle` does. */
  fun handle(event: AudioInterruption) = main.post { apply(interruptions.handle(event)) }.let {}

  /** Resumes a bed the system paused. Called when the meditation starts playing again. */
  fun resumeIfPausedBySystem() = main.post { apply(interruptions.onMainPlaying()) }.let {}

  private fun apply(action: BedAction) {
    when (action) {
      BedAction.PAUSE -> player?.pause()
      BedAction.RESUME -> player?.play()
      BedAction.NONE -> Unit
    }
  }

  fun release() {
    fadeToken.incrementAndGet()
    main.post { releaseInternal() }
    scope.coroutineContext[Job]?.cancel()
  }

  private fun releaseInternal() {
    // A start still waiting for READY will never get it once its player is released (stop(),
    // a newer play(), or release()); reject it instead of leaving startAmbient pending.
    pendingStart?.invoke(IllegalStateException("ambient stopped before playback started"))
    pendingStart = null
    player?.let {
      it.stop()
      it.release()
    }
    player = null
  }

  private fun resolveLocal(url: String): File? {
    if (url.startsWith("file://")) return File(Uri.parse(url).path ?: return null)
    if (url.startsWith("/")) return File(url)
    // Keep the source extension, as iOS does, so ExoPlayer picks the extractor from the
    // name instead of relying on content sniffing (less reliable for m4a and friends).
    val name = "${AudioCacheKey.key(url)}.${extensionOf(url)}"
    val cached = File(cacheDir, name)
    if (cached.exists()) return cached
    val tmp = File(cacheDir, "$name.tmp")
    return try {
      val bytes = download(url)
      tmp.writeBytes(bytes)
      when {
        tmp.renameTo(cached) -> cached
        cached.exists() -> cached.also { tmp.delete() } // a concurrent download won the rename
        else -> null.also { tmp.delete() }
      }
    } catch (e: Exception) {
      // The partial download lives in tmp; cached was never written by this attempt.
      tmp.delete()
      null
    }
  }

  /** The URL path's extension, lowercase and alphanumeric, or "mp3" when absent or odd. */
  private fun extensionOf(url: String): String {
    val ext = Uri.parse(url).lastPathSegment?.substringAfterLast('.', "")?.lowercase().orEmpty()
    return if (ext.length in 1..5 && ext.all { it.isLetterOrDigit() }) ext else "mp3"
  }

  private fun download(url: String): ByteArray {
    val conn = (URL(url).openConnection() as HttpURLConnection).apply {
      connectTimeout = 30_000
      readTimeout = 30_000
      requestMethod = "GET"
      instanceFollowRedirects = true
    }
    try {
      if (conn.responseCode !in 200..299) throw CacheException("ambient HTTP ${conn.responseCode}")
      return conn.inputStream.use { it.readBytes() }
    } finally {
      conn.disconnect()
    }
  }
}
