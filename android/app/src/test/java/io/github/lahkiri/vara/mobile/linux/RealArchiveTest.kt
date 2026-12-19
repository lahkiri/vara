package io.github.lahkiri.vara.mobile.linux

import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.util.zip.GZIPInputStream

/**
 * Opt-in: unpacks the real downloads with the app's extractor, to compare with GNU tar by hand.
 * VARA_REAL_ARCHIVES=<dir with alp.tar.gz, ub.tar.gz, node.tar.gz, latest.yaml> ./gradlew :app:testDebugUnitTest --tests '*RealArchiveTest*'
 * Each is unpacked to <dir>/out-<name>. Skipped when the variable is not set (CI has no downloads).
 */
class RealArchiveTest {
    private val dir = System.getenv("VARA_REAL_ARCHIVES")?.let(::File)

    @Test fun unpacksTheRealSystems() {
        assumeTrue(dir != null && dir.isDirectory)
        for ((name, strip) in listOf("alp" to 0, "ub" to 0, "node" to 1)) {
            val f = File(dir, "$name.tar.gz")
            if (!f.isFile) continue
            val out = File(dir, "out-$name").apply { deleteRecursively() }
            val st = GZIPInputStream(f.inputStream().buffered()).use { Tar.extract(it, out, strip) }
            println("$name: $st")
        }
        File(dir, "latest.yaml").takeIf { it.isFile }?.let { y ->
            val (file, sha) = Sources.parseAlpine(y.readText())!!
            println("alpine index: $file $sha")
            assertEquals(64, sha.length)
        }
    }
}
