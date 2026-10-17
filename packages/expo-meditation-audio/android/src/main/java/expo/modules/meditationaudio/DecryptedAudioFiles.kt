package expo.modules.meditationaudio

import java.io.File

/**
 * Where decrypted chunks live while they play (BOI-26). Mirrors iOS `DecryptedAudioFiles`.
 *
 * They sit in their own directory under the app's cache dir, never loose in it, so a new process
 * can delete what an earlier one left behind (a crash or a kill skips `release()`, and
 * `deleteOnExit` never runs on Android) without touching anything else in the cache.
 */
object DecryptedAudioFiles {
  const val DIRECTORY_NAME = "DecryptedAudio"

  /** The directory for decrypted chunks under [cacheRoot], created if missing. */
  fun directory(cacheRoot: File): File = File(cacheRoot, DIRECTORY_NAME).apply { mkdirs() }

  /**
   * A fresh, unguessable empty file in [directory]. The directory is recreated first if the OS
   * cleared the cache under storage pressure while the module stayed alive; nothing is swept here,
   * so files that are playing are left alone.
   */
  fun newFile(directory: File): File {
    directory.mkdirs()
    return File.createTempFile("audio", ".tmp", directory)
  }

  /**
   * Deletes every file in [directory] and returns how many went. Run once per process, before the
   * first decrypt, when no player can hold one of them. A missing directory is fine.
   */
  fun sweep(directory: File): Int =
    directory.listFiles()?.count { it.isFile && it.delete() } ?: 0
}
