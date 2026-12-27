package expo.modules.meditationaudio

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class CacheException(message: String) : Exception(message)

/**
 * Downloads remote audio, caches it AES-256-GCM-encrypted on disk, and decrypts
 * to a short-lived temp file only for playback. Mirrors iOS `EncryptedAudioCache`:
 * the key is a per-device random key (AndroidKeyStore here, Keychain there) — so
 * this is local at-rest protection, NOT a shared server key, and Android is free
 * to use its own scheme. Cache key = [AudioCacheKey.key], matching the iOS layout:
 * a re-signed Supabase URL maps to the entry its earlier signing wrote (SAT-128).
 *
 * On-disk format per `.enc` file: 12-byte GCM IV ‖ ciphertext ‖ 16-byte tag.
 */
class EncryptedAudioCache(context: Context) {
  private val appContext = context.applicationContext
  private val cacheDir: File = File(appContext.cacheDir, "EncryptedAudio").apply { mkdirs() }

  /**
   * Decrypted chunks, kept apart from the encrypted entries (BOI-26). One cache is made per module
   * instance, before its engine prepares anything, so the sweep here can only remove what an
   * earlier process (or a module the host has already destroyed) left behind.
   */
  private val decryptedDir: File = DecryptedAudioFiles.directory(appContext.cacheDir).also {
    DecryptedAudioFiles.sweep(it)
  }

  companion object {
    private const val KEY_ALIAS = "expo.modules.meditationaudio.cache"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val GCM_TAG_BITS = 128
    private const val GCM_IV_BYTES = 12
    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
  }

  /** Decrypted, playable local file for [remoteUrl] — downloads + encrypts into the cache on first use. */
  fun getPlayableFile(remoteUrl: String): File {
    val encrypted = ensureCached(remoteUrl)
    return try {
      decryptToTempFile(encrypted)
    } catch (e: Exception) {
      // A truncated or undecryptable entry would fail every later attempt the same way. Drop
      // it so the engine's one retry downloads the chunk afresh instead of rereading it.
      encrypted.delete()
      throw e
    }
  }

  /** Download + encrypt + cache without producing a playable file. */
  fun prefetch(remoteUrl: String) {
    ensureCached(remoteUrl)
  }

  fun clearCache() {
    cacheDir.listFiles()?.forEach { it.delete() }
  }

  private fun ensureCached(remoteUrl: String): File {
    val key = AudioCacheKey.key(remoteUrl)
    val encrypted = File(cacheDir, "$key.enc")
    if (encrypted.exists()) return encrypted
    val plaintext = download(remoteUrl)
    val sealed = encrypt(plaintext)
    // A unique temp file per attempt: two concurrent prepares of the same chunk must not
    // write into one shared "$key.enc.tmp" and corrupt each other's bytes.
    val tmp = File.createTempFile("$key.", ".enc.tmp", cacheDir)
    try {
      tmp.writeBytes(sealed)
      if (tmp.renameTo(encrypted)) return encrypted
      // Lost the rename to a concurrent download that already persisted this entry.
      if (encrypted.exists()) return encrypted
      // Name the entry by its hash key, never the URL: a signed URL carries its access
      // token, and this message reaches the JS error path and Sentry.
      throw CacheException("Failed to persist cache entry $key")
    } finally {
      // Gone already if the rename succeeded; otherwise this attempt's temp is orphaned.
      tmp.delete()
    }
  }

  private fun download(remoteUrl: String): ByteArray {
    val conn = (URL(remoteUrl).openConnection() as HttpURLConnection).apply {
      connectTimeout = 30_000
      readTimeout = 30_000
      requestMethod = "GET"
      instanceFollowRedirects = true
    }
    try {
      val code = conn.responseCode
      if (code !in 200..299) throw CacheException("Download failed: HTTP $code")
      return conn.inputStream.use { it.readBytes() }
    } finally {
      conn.disconnect()
    }
  }

  private fun encrypt(plaintext: ByteArray): ByteArray {
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
    val iv = cipher.iv // AndroidKeyStore generates a 12-byte GCM IV.
    val ciphertext = cipher.doFinal(plaintext) // ciphertext ‖ 16-byte tag
    return iv + ciphertext
  }

  private fun decryptToTempFile(encryptedFile: File): File {
    val sealed = encryptedFile.readBytes()
    if (sealed.size <= GCM_IV_BYTES) throw CacheException("Corrupt cache entry: ${encryptedFile.name}")
    val iv = sealed.copyOfRange(0, GCM_IV_BYTES)
    val ciphertext = sealed.copyOfRange(GCM_IV_BYTES, sealed.size)
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
    val plaintext = cipher.doFinal(ciphertext)
    val tmp = DecryptedAudioFiles.newFile(decryptedDir)
    try {
      tmp.writeBytes(plaintext)
    } catch (e: Exception) {
      tmp.delete()
      throw e
    }
    // The engine deletes it on re-prepare, stop and release; the sweep above covers a killed process.
    return tmp
  }

  private fun getOrCreateKey(): SecretKey {
    val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
    (ks.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
    generator.init(
      KeyGenParameterSpec.Builder(
        KEY_ALIAS,
        KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
      )
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build(),
    )
    return generator.generateKey()
  }
}
