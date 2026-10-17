package expo.modules.meditationaudio

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** BOI-26: a decrypted chunk lives on disk only while the engine plays it. */
class DecryptedAudioFilesTest {
  private lateinit var root: File

  @Before
  fun setUp() {
    root = Files.createTempDirectory("decrypted-audio-test").toFile()
  }

  @After
  fun tearDown() {
    root.deleteRecursively()
  }

  @Test
  fun decryptedFilesLiveInTheirOwnDirectory() {
    val dir = DecryptedAudioFiles.directory(root)
    assertEquals("DecryptedAudio", dir.name)
    assertEquals(root, dir.parentFile)
    assertTrue(dir.isDirectory)
  }

  @Test
  fun eachFileIsFreshAndInsideTheDirectory() {
    val dir = DecryptedAudioFiles.directory(root)
    val first = DecryptedAudioFiles.newFile(dir)
    val second = DecryptedAudioFiles.newFile(dir)
    assertNotEquals(first, second)
    assertEquals(dir, first.parentFile)
    assertTrue(first.name.endsWith(".tmp"))
  }

  @Test
  fun newFileRecreatesADirectoryRemovedAtRuntime() {
    val dir = DecryptedAudioFiles.directory(root)
    val playing = DecryptedAudioFiles.newFile(dir).apply { writeText("synthetic audio") }
    dir.deleteRecursively()

    val next = DecryptedAudioFiles.newFile(dir)

    assertTrue(dir.isDirectory)
    assertEquals(dir, next.parentFile)
    assertFalse(playing.exists())
  }

  @Test
  fun sweepRemovesEveryLeftoverAndKeepsTheDirectory() {
    val dir = DecryptedAudioFiles.directory(root)
    repeat(3) { DecryptedAudioFiles.newFile(dir).writeText("synthetic audio") }

    assertEquals(3, DecryptedAudioFiles.sweep(dir))

    assertEquals(0, dir.listFiles()!!.size)
    assertTrue(dir.isDirectory)
  }

  @Test
  fun sweepLeavesFilesOutsideItsDirectoryAlone() {
    val dir = DecryptedAudioFiles.directory(root)
    val neighbour = File(root, "audio123.tmp").apply { writeText("not ours") }
    val cacheEntry = File(root, "EncryptedAudio/key.enc").apply {
      parentFile!!.mkdirs()
      writeText("sealed")
    }

    DecryptedAudioFiles.sweep(dir)

    assertTrue(neighbour.exists())
    assertTrue(cacheEntry.exists())
  }

  @Test
  fun sweepOfAMissingDirectoryIsANoOp() {
    assertEquals(0, DecryptedAudioFiles.sweep(File(root, "absent")))
    assertFalse(File(root, "absent").exists())
  }
}
