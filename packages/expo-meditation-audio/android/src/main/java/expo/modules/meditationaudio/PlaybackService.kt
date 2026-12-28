package expo.modules.meditationaudio

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/**
 * Thin foreground host for the meditation player. The ExoPlayer is owned by
 * [MeditationPlaybackEngine]; this service only wraps it in a [MediaSession] so
 * the OS shows a media notification and routes lock-screen / Bluetooth transport
 * controls (play / pause / seek) to the composed timeline. Started by the engine
 * when playback begins, stopped when playback ends or is stopped.
 *
 * Every engine start is a `startForegroundService()`, so [onStartCommand] promotes the service
 * at once with a placeholder notification, then lets Media3 replace it with the media
 * notification. [ForegroundServiceGate] keeps the engine from stopping the service before that
 * promotion has happened.
 */
@UnstableApi
class PlaybackService : MediaSessionService() {
  private var mediaSession: MediaSession? = null

  override fun onCreate() {
    super.onCreate()
    val player: Player = MeditationPlaybackEngine.sharedPlayer ?: return
    val session = MediaSession.Builder(this, player).build()
    mediaSession = session
    // Add the session now. Media3 otherwise adds it only when a controller binds,
    // and until then it never posts the media notification or promotes us.
    addSession(session)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val result = super.onStartCommand(intent, flags, startId)
    if (!ForegroundServiceGate.requiresImmediateForeground(intent?.action)) return result
    // This start came from startForegroundService(), so it must reach startForeground() within
    // a few seconds even when the track ends or pauses first. Promote with a placeholder at
    // once. It shares Media3's notification id, so the media notification replaces it in place
    // and Media3's own cancel removes it.
    startForeground(NOTIFICATION_ID, placeholderNotification())
    val gate = MeditationPlaybackEngine.foregroundGate
    val session = mediaSession
    if (gate.onStartHandled() || session == null) {
      // A stop arrived before this start was handled (or there is no player to host): now
      // that the start is satisfied, leave the foreground and stop.
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
      return result
    }
    onUpdateNotification(session, /* startInForegroundRequired = */ true)
    return result
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = mediaSession

  override fun onTaskRemoved(rootIntent: Intent?) {
    // App swiped away — fully tear the engine down (releases audio focus, wakelock
    // and progress polling), not just the session. The engine's stop goes through the
    // gate, so it never stops us while an engine start still waits for its promotion.
    val stopEngine = MeditationPlaybackEngine.onServiceStopRequested
    if (stopEngine != null) {
      stopEngine()
    } else if (!MeditationPlaybackEngine.foregroundGate.hasPendingStart) {
      stopSelf()
    }
  }

  override fun onDestroy() {
    // The engine owns the Player lifecycle — release only the session here.
    mediaSession?.release()
    mediaSession = null
    super.onDestroy()
  }

  private fun placeholderNotification(): Notification {
    val nm = getSystemService(NotificationManager::class.java)
    nm?.createNotificationChannel(
      NotificationChannel(CHANNEL_ID, "Playback", NotificationManager.IMPORTANCE_LOW),
    )
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setContentTitle("")
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setSilent(true)
      .build()
  }

  private companion object {
    const val CHANNEL_ID = "meditation_playback"
    const val NOTIFICATION_ID = DefaultMediaNotificationProvider.DEFAULT_NOTIFICATION_ID
  }
}
