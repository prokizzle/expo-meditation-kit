package expo.modules.meditationaudio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Mirrors the Swift AudioCacheKeyTests for cross-platform parity (SAT-128). */
class AudioCacheKeyTest {
  private val signedA = "https://abc.supabase.co/storage/v1/object/sign/example-content/m1/0.mp3?token=aaa"
  private val signedB = "https://abc.supabase.co/storage/v1/object/sign/example-content/m1/0.mp3?token=bbb"

  @Test fun signedSupabaseUrlIdentityDropsTheQuery() {
    assertEquals(
      "https://abc.supabase.co/storage/v1/object/sign/example-content/m1/0.mp3",
      AudioCacheKey.identity(signedA),
    )
  }

  @Test fun sameObjectSignedTwiceSharesOneKey() {
    assertEquals(AudioCacheKey.key(signedA), AudioCacheKey.key(signedB))
  }

  @Test fun differentSignedObjectsKeepDifferentKeys() {
    val other = "https://abc.supabase.co/storage/v1/object/sign/example-content/m1/1.mp3?token=aaa"
    assertNotEquals(AudioCacheKey.key(signedA), AudioCacheKey.key(other))
  }

  @Test fun otherHostsKeepTheFullUrl() {
    // A Firebase download URL's token names the object, so it stays in the key.
    val a = "https://firebasestorage.googleapis.com/v0/b/x/o/a.mp3?alt=media&token=1"
    val b = "https://firebasestorage.googleapis.com/v0/b/x/o/a.mp3?alt=media&token=2"
    assertEquals(a, AudioCacheKey.identity(a))
    assertNotEquals(AudioCacheKey.key(a), AudioCacheKey.key(b))
  }

  @Test fun publicSupabaseObjectKeepsTheFullUrl() {
    val url = "https://abc.supabase.co/storage/v1/object/public/bucket/a.mp3?v=2"
    assertEquals(url, AudioCacheKey.identity(url))
  }

  @Test fun unparseableUrlKeepsTheFullString() {
    val url = "not a url /storage/v1/object/sign/x?token=1"
    assertEquals(url, AudioCacheKey.identity(url))
  }

  @Test fun keyIsSha256HexOfIdentity() {
    val key = AudioCacheKey.key(signedA)
    assertEquals(64, key.length)
    assertTrue(key.all { it in '0'..'9' || it in 'a'..'f' })
  }
}
