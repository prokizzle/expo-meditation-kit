package expo.modules.meditationaudio

import java.net.URI
import java.net.URISyntaxException
import java.security.MessageDigest

/**
 * Cache identity for remote audio, shared by [EncryptedAudioCache] and [AmbientPlayer].
 * Mirrors iOS `AudioCacheKey.swift` (SAT-128). Pure JVM (no android.net.Uri) so it runs
 * under the JUnit tests in `android/src/test/`.
 */
object AudioCacheKey {
  /** Path segment of a Supabase Storage signed URL; its `token` changes on every signing. */
  private const val SUPABASE_SIGNED_PATH = "/storage/v1/object/sign/"

  /**
   * The part of [url] that names the audio object. A Supabase signed URL drops its query
   * string, so re-signing the same object hits the same cache entry. Every other URL keeps
   * its query: a Firebase download URL's token identifies the object.
   */
  fun identity(url: String): String {
    val uri = try {
      URI(url)
    } catch (e: URISyntaxException) {
      return url
    }
    val path = uri.rawPath ?: return url
    if (!path.contains(SUPABASE_SIGNED_PATH)) return url
    return URI(uri.scheme, uri.rawAuthority, null, null, null).toString() + path
  }

  /** SHA-256 hex of [identity], used as the on-disk file name. */
  fun key(url: String): String =
    MessageDigest.getInstance("SHA-256")
      .digest(identity(url).toByteArray(Charsets.UTF_8))
      .joinToString("") { "%02x".format(it) }
}
