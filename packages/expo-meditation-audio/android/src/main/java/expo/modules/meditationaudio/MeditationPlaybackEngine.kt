package expo.modules.meditationaudio

import android.content.Context
import android.content.Intent
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.FileDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.ConcatenatingMediaSource2
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.source.SilenceMediaSource
import java.io.File
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Engine → Module event sink. */
interface EngineListener {
  fun onState(state: PlaybackState)
  fun onProgress(fraction: Double)
  fun onFinished(sessionStart: Instant?, writeHealthKit: Boolean, sessionId: String?)

  /** The player was interrupted by the system, or that ended (SAT-145): the ambient bed follows. */
  fun onInterruption(event: AudioInterruption) {}
}

/**
 * Owns the single ExoPlayer that plays a composed meditation session.
 *
 * Implementation note (differs from iOS, same contract): the whole session is a
 * `ConcatenatingMediaSource2` of decrypted chunk files interleaved with
 * `SilenceMediaSource` gaps → ONE composed window. So `player.currentPosition`
 * is the composed position, silence advances in real (wall-clock) time because
 * it is real silent audio, and a `MediaSession` wrapping this player gets a
 * correct whole-session timeline for lock-screen seek/scrub for free.
 *
 * All ExoPlayer access is on the main thread.
 */
@UnstableApi
class MeditationPlaybackEngine(
  context: Context,
  private val cache: EncryptedAudioCache,
  private val listener: EngineListener,
) {
  private val appContext = context.applicationContext
  private val main = Handler(Looper.getMainLooper())
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  // Temp-file deletion lives on its own IO scope so release() cancelling [scope]
  // can't kill an in-flight stop() cleanup (which would leak decrypted temps).
  private val cleanupScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

  private var player: ExoPlayer? = null
  private var timeline: ComposedTimeline? = null
  private var writeHealthKit = true
  private var sessionStart: Instant? = null
  private var sessionId: String? = null
  /** The chunk ids last prepared: a `resume` prepare of the same chunks keeps [sessionStart]. */
  private var preparedChunkIds: List<String> = emptyList()
  private var tempFiles: List<File> = emptyList()

  private var prepareJob: Job? = null
  // Atomic: prepare() bumps it on the module's background AsyncFunction thread, while
  // stop() and release() bump it and the prepare body compares it on the main thread.
  private val prepareGeneration = AtomicInteger(0)

  private var state: PlaybackState = PlaybackState.Idle
  private var preparePromiseResolved = true
  private var onPrepared: ((Throwable?) -> Unit)? = null
  // Callbacks of prepares whose coroutine body has not started, keyed by generation.
  // release() cancels the scope, and a cancelled job whose body never ran would never
  // settle its callback. All of them, not just the newest: two prepares can be queued
  // on the main dispatcher before either body runs.
  private val unstartedCallbacks = ConcurrentHashMap<Int, (Throwable?) -> Unit>()
  private var finishedEmitted = false
  // The contract's one internal retry for a decode or load failure, granted per incident:
  // it comes back once playback has moved clear of the spot where it was spent.
  private val playerRetry = PlayerRetryBudget()

  companion object {
    private const val FADE_MS = 500.0
    private const val PROGRESS_INTERVAL_MS = 100L
    private const val TAG = "MeditationPlayback"
    private const val US_PER_MS = 1000.0

    /** Process-wide handle the foreground [PlaybackService] reads in onCreate. */
    @Volatile
    internal var sharedPlayer: Player? = null

    /** Invoked by [PlaybackService] when the OS tears the service down (task swiped). */
    @Volatile
    internal var onServiceStopRequested: (() -> Unit)? = null

    /** Pairs each startForegroundService() with the service's startForeground(). Main thread only. */
    internal val foregroundGate = ForegroundServiceGate()
  }

  // ── progress polling ────────────────────────────────────────────────────
  private val progressTick = object : Runnable {
    override fun run() {
      val p = player ?: return
      val tl = timeline ?: return
      val pos = p.currentPosition.toDouble()
      playerRetry.onProgress(p.currentPosition)
      val durMs = if (p.duration > 0) p.duration.toDouble() else tl.totalMs
      val fraction = if (durMs > 0) (pos / durMs).coerceIn(0.0, 1.0) else 0.0
      listener.onProgress(fraction)
      applyFade(p, tl, pos)
      main.postDelayed(this, PROGRESS_INTERVAL_MS)
    }
  }

  private fun startProgress() {
    main.removeCallbacks(progressTick)
    main.post(progressTick)
  }

  private fun stopProgress() = main.removeCallbacks(progressTick)

  /** Per-chunk 0.5 s fade-out, ramped at timeline boundaries (matches iOS). */
  private fun applyFade(p: ExoPlayer, tl: ComposedTimeline, pos: Double) {
    val hit = tl.findChunkForTime(pos)
    if (hit.inSilence) {
      p.volume = 1f
      return
    }
    val chunkDur = tl.chunkDurationsMs[hit.chunkIndex]
    val fadeStart = chunkDur - FADE_MS
    val vol = if (chunkDur > FADE_MS && hit.timeInChunkMs >= fadeStart) {
      (1.0 - (hit.timeInChunkMs - fadeStart) / FADE_MS).coerceIn(0.0, 1.0)
    } else {
      1.0
    }
    p.volume = vol.toFloat()
  }

  // ── public API (mirrors the JS contract) ─────────────────────────────────

  fun prepare(
    chunks: List<ChunkRecord>,
    targetDurationMs: Double,
    metadata: MetadataRecord,
    onDone: (Throwable?) -> Unit,
  ) {
    // Supersede any in-flight prepare by bumping the generation, so a straggler can't
    // mutate shared state or delete the new session's temp files (concurrent-prepare
    // race). Deliberately NOT prepareJob.cancel(): a job cancelled before its body
    // starts never runs, so its onDone would never be called and the JS promise would
    // hang. Every superseded body now settles its own callback instead.
    val generation = prepareGeneration.incrementAndGet()
    unstartedCallbacks[generation] = onDone
    prepareJob = scope.launch {
      // This body now owns onDone; release() no longer needs to settle it.
      unstartedCallbacks.remove(generation)
      // Superseded (by a newer prepare or by stop()) before this body even started.
      if (generation != prepareGeneration.get()) {
        onDone(IllegalStateException("prepare superseded before it started"))
        return@launch
      }
      // Settle any in-flight prepare so the previous caller's promise can't leak.
      // First, before any early return: an empty prepare below still supersedes it.
      if (!preparePromiseResolved) {
        onPrepared?.invoke(IllegalStateException("superseded by a new prepare"))
        onPrepared = null
      }
      // Reject an empty session, matching iOS ComposedStrategy `noChunks`. This
      // runs inside scope.launch (main thread) so setState()/sendEvent() are not
      // called from the background AsyncFunction thread.
      if (chunks.isEmpty()) {
        setState(PlaybackState.Error("no chunks"))
        onDone(IllegalArgumentException("no chunks provided"))
        return@launch
      }
      // Stop any current playback immediately — don't let the previous session keep
      // playing while the new one loads (iOS swaps the engine on prepare).
      stopProgress()
      player?.let {
        it.stop()
        it.clearMediaItems()
      }
      setState(PlaybackState.Loading)
      writeHealthKit = metadata.writeHealthKit
      sessionId = metadata.sessionId
      // A recovery prepare (JS marks it `resume`, same chunks) keeps the start, so the mindful
      // record covers the whole session; every other prepare starts a fresh one.
      val chunkIds = chunks.map { it.id }
      if (!WireFormat.keepsSessionStart(metadata.resume, chunkIds, preparedChunkIds)) sessionStart = null
      preparedChunkIds = chunkIds
      finishedEmitted = false
      playerRetry.reset()
      preparePromiseResolved = false
      onPrepared = onDone
      val newTemps = mutableListOf<File>()
      var adopted = false
      try {
        // One internal retry per chunk before the load counts as failed (the contract's retry).
        val files = withContext(Dispatchers.IO) {
          chunks.map { chunk -> Retry.once { resolveChunkFile(chunk.url, newTemps) } }
        }
        if (generation != prepareGeneration.get()) return@launch // superseded during download
        // The DB's durations are rounded; ExoPlayer plays the real files. Build the timeline
        // (gaps, fades, seek math) on the measured lengths so it matches the player's clock.
        val measured = withContext(Dispatchers.IO) { files.map(::measureDurationMs) }
        // Re-check after that suspension: a stop() or newer prepare during the measurement has
        // already cleaned the active temps, so adopting ours now would leave decrypted audio on
        // disk with nothing tracking it. Returning un-adopted lets the finally block delete them.
        if (generation != prepareGeneration.get()) return@launch
        val durations = ChunkDurations.resolve(chunks.map { it.durationMs }, measured)
        val silenceMs = WireFormat.computeSilenceMs(durations, targetDurationMs)
        // A single chunk has no gap to pad: a chosen session length becomes silence after it,
        // as on iOS (SAT-153).
        val trailingMs = WireFormat.computeTrailingSilenceMs(durations, targetDurationMs)
        val tl = ComposedTimeline(durations, silenceMs, trailingMs)

        // Now that the new set is decrypted, drop the previous session's temps.
        val previousTemps = tempFiles
        tempFiles = newTemps
        adopted = true // newTemps is now tracked; a future prepare/stop will clean it
        withContext(Dispatchers.IO) { previousTemps.forEach { runCatching { it.delete() } } }
        if (generation != prepareGeneration.get()) return@launch

        timeline = tl
        val p = ensurePlayer()
        p.setMediaSource(buildSource(files, durations, silenceMs, trailingMs, sessionMediaItem(metadata)))
        p.playWhenReady = false
        p.prepare()
        // STATE_READY (or an error) settles onPrepared via the player listener.
      } catch (t: Throwable) {
        if (t is CancellationException) throw t // let a superseded prepare cancel cleanly
        if (generation == prepareGeneration.get()) failPrepare(t)
      } finally {
        // Superseded/cancelled before its temps became the active set → delete
        // them here so partially-decrypted files don't leak to disk.
        if (!adopted && newTemps.isNotEmpty()) {
          cleanupScope.launch { newTemps.forEach { runCatching { it.delete() } } }
        }
      }
    }
  }

  fun play() {
    main.post {
      if (!state.isInteractable) return@post
      val p = player ?: return@post
      p.volume = 1f // start at full volume; applyFade re-shapes per tick (iOS resetVolume parity)
      startForegroundService()
      p.play()
    }
  }

  fun pause() = main.post { player?.pause() }.let {}

  fun stop() {
    main.post {
      // Invalidate any in-flight prepare and settle its promise. The player's STATE_IDLE
      // callback is a no-op, so nothing else would ever resolve a prepare this stop cut
      // short, and a straggler finishing its download returns at its generation check.
      prepareGeneration.incrementAndGet()
      if (!preparePromiseResolved) {
        preparePromiseResolved = true
        onPrepared?.invoke(IllegalStateException("stopped during prepare"))
        onPrepared = null
      }
      stopProgress()
      player?.let {
        it.stop()
        it.clearMediaItems()
      }
      stopForegroundService()
      setState(PlaybackState.Idle)
      listener.onProgress(0.0)
      cleanupTempFiles(synchronous = false)
    }
  }

  fun seek(fraction: Double) {
    main.post {
      if (!state.isInteractable) return@post
      val p = player ?: return@post
      val tl = timeline ?: return@post
      // Session-relative, including inside a silence gap: the gap is real silent audio in the
      // composed source, so the player lands there and the gap's remainder plays out (and a
      // pause inside it pauses the gap). The timeline mirrors the player's periods, so the
      // fraction maps onto the same clock ExoPlayer reports.
      p.seekTo(tl.msForFraction(fraction).toLong())
    }
  }

  fun release() {
    main.post {
      // Settle whatever prepare is outstanding before teardown. The listener that would
      // have resolved it is removed below and the scope is cancelled, so otherwise the
      // JS prepare() promise, and loadSession awaiting it, would hang for good.
      prepareGeneration.incrementAndGet()
      val released = IllegalStateException("playback engine released")
      if (!preparePromiseResolved) {
        preparePromiseResolved = true
        onPrepared?.invoke(released)
        onPrepared = null
      }
      unstartedCallbacks.keys.toList().forEach { key ->
        unstartedCallbacks.remove(key)?.invoke(released)
      }
      stopProgress()
      stopForegroundService()
      onServiceStopRequested = null
      player?.let {
        it.removeListener(playerListener) // detach first so no callback can sendEvent after destroy
        it.release()
      }
      player = null
      sharedPlayer = null
      cleanupTempFiles(synchronous = true)
      // Cancel the scope here — after teardown, on the main thread — so a player
      // event can't fire during the gap between cancellation and player release.
      scope.coroutineContext[Job]?.cancel()
    }
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private fun ensurePlayer(): ExoPlayer {
    player?.let { return it }
    val p = ExoPlayer.Builder(appContext)
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(C.USAGE_MEDIA)
          .setContentType(C.AUDIO_CONTENT_TYPE_SPEECH)
          .build(),
        /* handleAudioFocus = */ true,
      )
      .setHandleAudioBecomingNoisy(true) // pause on headphone unplug (iOS route-change parity)
      .build()
    p.addListener(playerListener)
    player = p
    sharedPlayer = p
    onServiceStopRequested = { stop() } // service tells us to fully tear down on task removal
    return p
  }

  /**
   * The one item the media session shows for the whole composed session: title, artist and the
   * session cover. Media3's session bitmap loader downloads `artworkUrl` for the notification and
   * lock screen; only https and file URLs are passed, and no cover leaves the app's default.
   */
  private fun sessionMediaItem(metadata: MetadataRecord): MediaItem {
    val artwork = metadata.artworkUrl?.takeIf { it.startsWith("https://") || it.startsWith("file://") }
    val meta = MediaMetadata.Builder()
      .setTitle(metadata.title)
      .setArtist(metadata.artist)
      .apply { if (artwork != null) setArtworkUri(Uri.parse(artwork)) }
      .build()
    return MediaItem.Builder().setMediaMetadata(meta).build()
  }

  @UnstableApi
  private fun buildSource(
    files: List<File>,
    durationsMs: List<Double>,
    silenceMs: Double,
    trailingSilenceMs: Double,
    sessionItem: MediaItem,
  ): ConcatenatingMediaSource2 {
    val builder = ConcatenatingMediaSource2.Builder().setMediaItem(sessionItem)
    val fileFactory = ProgressiveMediaSource.Factory(FileDataSource.Factory())
    for (i in files.indices) {
      val src = fileFactory.createMediaSource(MediaItem.fromUri(Uri.fromFile(files[i])))
      builder.add(src, durationsMs[i].toLong().coerceAtLeast(1L))
      if (i < files.size - 1 && silenceMs > 0.0) {
        builder.add(SilenceMediaSource((silenceMs * 1000).toLong()), silenceMs.toLong().coerceAtLeast(1L))
      }
    }
    if (files.isNotEmpty() && trailingSilenceMs > 0.0) {
      builder.add(
        SilenceMediaSource((trailingSilenceMs * 1000).toLong()),
        trailingSilenceMs.toLong().coerceAtLeast(1L),
      )
    }
    return builder.build()
  }

  /**
   * The decoded file's real length from its container (microsecond precision), or null when it
   * can't be read; [ChunkDurations.resolve] then keeps the DB's duration for that chunk.
   */
  private fun measureDurationMs(file: File): Double? {
    val extractor = MediaExtractor()
    return try {
      extractor.setDataSource(file.absolutePath)
      (0 until extractor.trackCount).firstNotNullOfOrNull { i ->
        val format = extractor.getTrackFormat(i)
        val isAudio = format.getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
        if (isAudio && format.containsKey(MediaFormat.KEY_DURATION)) {
          format.getLong(MediaFormat.KEY_DURATION) / US_PER_MS
        } else {
          null
        }
      }
    } catch (e: Exception) {
      Log.w(TAG, "could not measure chunk duration; using the declared one", e)
      null
    } finally {
      extractor.release()
    }
  }

  /**
   * Rebuilds the timeline from the chunk durations ExoPlayer's composed window now uses: a
   * chunk's real length replaces its placeholder once its source is prepared, which shifts
   * every later chunk. Fades and seeks then follow the player's own clock.
   */
  private fun syncTimelineWithPlayer(playerTimeline: Timeline) {
    val tl = timeline ?: return
    if (playerTimeline.isEmpty) return
    val period = Timeline.Period()
    val periodDurationsMs = (0 until playerTimeline.periodCount).map { i ->
      val us = playerTimeline.getPeriod(i, period).durationUs
      if (us == C.TIME_UNSET || us <= 0L) null else us / US_PER_MS
    }
    val fromPlayer = ChunkDurations.fromPeriods(
      periodDurationsMs, tl.chunkCount, tl.silenceMs > 0.0, tl.trailingSilenceMs > 0.0,
    )
    val synced = ChunkDurations.resolve(tl.chunkDurationsMs, fromPlayer)
    if (synced != tl.chunkDurationsMs) timeline = ComposedTimeline(synced, tl.silenceMs, tl.trailingSilenceMs)
  }

  /** Resolves a chunk URL to a local file, recording decrypted temp files in [temps]. */
  private fun resolveChunkFile(url: String, temps: MutableList<File>): File = when {
    url.startsWith("file://") -> File(Uri.parse(url).path ?: error("bad file url: $url"))
    url.startsWith("/") -> File(url)
    url.startsWith("http://") || url.startsWith("https://") ->
      cache.getPlayableFile(url).also { temps.add(it) }
    else -> File(url)
  }

  private val playerListener = object : Player.Listener {
    override fun onTimelineChanged(playerTimeline: Timeline, reason: Int) {
      syncTimelineWithPlayer(playerTimeline)
    }

    override fun onPlaybackStateChanged(playbackState: Int) {
      when (playbackState) {
        Player.STATE_BUFFERING -> {
          // Only the initial buffering counts as "loading"; mid-session rebuffers
          // (e.g. after a seek) must NOT re-emit loading (iOS never does).
          if (!preparePromiseResolved) setState(PlaybackState.Loading)
        }
        Player.STATE_READY -> {
          if (!preparePromiseResolved) {
            preparePromiseResolved = true
            setState(PlaybackState.Ready)
            listener.onProgress(0.0) // baseline 0 before first play (iOS parity)
            onPrepared?.invoke(null)
            onPrepared = null
          }
        }
        Player.STATE_ENDED -> handleEnded()
        Player.STATE_IDLE -> { /* stop() drives the idle state explicitly */ }
      }
    }

    // ExoPlayer pauses itself on a lost focus or unplugged headphones. The ambient bed takes no focus,
    // so it hears of these only here (SAT-145). A user's own pause or play is not an interruption.
    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      // A pause during a suppression fires no isPlaying change: playback had already stopped.
      // Report it here, or the state stays Playing and the next play emits nothing, so a bed
      // the system paused never resumes.
      reportPauseIfStopped()
      AudioInterruption.ofPlayWhenReadyChange(playWhenReady, reason)?.let(listener::onInterruption)
    }

    // A transient focus loss (a call, a navigation prompt) keeps playWhenReady and suppresses playback.
    override fun onPlaybackSuppressionReasonChanged(playbackSuppressionReason: Int) {
      when (playbackSuppressionReason) {
        Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS ->
          listener.onInterruption(AudioInterruption.Began)
        Player.PLAYBACK_SUPPRESSION_REASON_NONE ->
          listener.onInterruption(AudioInterruption.Ended(shouldResume = player?.playWhenReady == true))
      }
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) {
      if (isPlaying) {
        if (sessionStart == null) sessionStart = Instant.now()
        setState(PlaybackState.Playing)
        startProgress()
      } else {
        reportPauseIfStopped()
      }
    }

    override fun onPlayerError(error: PlaybackException) {
      val p = player
      // One internal retry before reporting `error`: re-preparing resumes from the current
      // position and keeps playWhenReady, so a transient decode or read failure recovers
      // without the listener ever seeing a state change. A missing or malformed file is not
      // retried in place, since re-preparing rereads the same bytes; `error` lets the JS
      // recovery run a fresh prepare, which decrypts the chunks again from the cache.
      if (
        p != null && p.mediaItemCount > 0 &&
        playerRetry.tryConsume(p.currentPosition, sameBytesWouldFail(error))
      ) {
        Log.w(TAG, "playback error; retrying once", error)
        p.prepare()
        return
      }
      stopProgress()
      stopForegroundService()
      val msg = error.message ?: "playback error"
      setState(PlaybackState.Error(msg))
      if (!preparePromiseResolved) {
        preparePromiseResolved = true
        onPrepared?.invoke(error)
        onPrepared = null
      }
    }
  }

  /** Errors where re-preparing the same decrypted files would fail the same way. */
  private fun sameBytesWouldFail(error: PlaybackException): Boolean = when (error.errorCode) {
    PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND,
    PlaybackException.ERROR_CODE_IO_NO_PERMISSION,
    PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE,
    PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED,
    PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED,
    PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED,
    -> true
    else -> false
  }

  private fun handleEnded() {
    if (finishedEmitted) return
    finishedEmitted = true
    stopProgress()
    listener.onProgress(1.0)
    setState(PlaybackState.Finished)
    listener.onFinished(sessionStart, writeHealthKit, sessionId)
    stopForegroundService()
    // Don't leave decrypted chunk audio on disk once the session is over. PlaybackManager
    // keeps a finished session loaded while the reflection screen shows, so waiting for
    // stop/release/next prepare could leave plaintext audio in temp storage for a while.
    // The media items point at those files, so clear them as well; a replay goes
    // through a fresh prepare (isLoadedSessionReusable treats `finished` as terminal).
    player?.clearMediaItems()
    cleanupTempFiles(synchronous = false)
  }

  private fun failPrepare(t: Throwable) {
    main.post {
      setState(PlaybackState.Error(t.message ?: "prepare failed"))
      if (!preparePromiseResolved) {
        preparePromiseResolved = true
        onPrepared?.invoke(t)
        onPrepared = null
      }
    }
  }

  /** Real pause: not an end, not a transient buffering stall or suppression. */
  private fun reportPauseIfStopped() {
    val p = player ?: return
    if (state.reportsPause(p.playWhenReady, ended = p.playbackState == Player.STATE_ENDED)) {
      setState(PlaybackState.Paused)
      stopProgress()
    }
  }

  private fun setState(next: PlaybackState) {
    if (next == state) return
    state = next
    listener.onState(next)
  }

  // Main thread only, like the gate. The intent's action tells the service this start came from
  // startForegroundService() and must be promoted at once.
  private fun startForegroundService() {
    val intent = Intent(appContext, PlaybackService::class.java)
      .setAction(ForegroundServiceGate.ACTION_ENGINE_START)
    runCatching { ContextCompat.startForegroundService(appContext, intent) }
      .onSuccess { foregroundGate.onStartRequested() }
      // Android 12+ refuses a foreground start from the background. Play on without the
      // service rather than crash; nothing is pending, so a later stop is safe.
      .onFailure { Log.w(TAG, "could not start the playback service", it) }
  }

  // Stopping while a start still waits for startForeground() crashes the app, so the gate may
  // defer the stop to the service, which stops itself once it has promoted itself.
  private fun stopForegroundService() {
    if (!foregroundGate.onStopRequested()) return
    runCatching { appContext.stopService(Intent(appContext, PlaybackService::class.java)) }
  }

  private fun cleanupTempFiles(synchronous: Boolean) {
    val temps = tempFiles
    tempFiles = emptyList()
    if (temps.isEmpty()) return
    if (synchronous) {
      temps.forEach { runCatching { it.delete() } }
    } else {
      // cleanupScope, not scope — survives a release() that cancels scope.
      cleanupScope.launch { temps.forEach { runCatching { it.delete() } } }
    }
  }
}
