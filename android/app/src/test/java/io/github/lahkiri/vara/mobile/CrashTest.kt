package io.github.lahkiri.vara.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/**
 * The crash file is what the app leaves behind when it closes by itself, for a phone that has no adb:
 * writing must never fail the crash itself, only the newest few are kept, and the summary names the thrower.
 */
class CrashTest {
    private fun dir(): File = Files.createTempDirectory("vara-crash").toFile()

    @Test fun `an uncaught exception is written with its stack, thread and readable summary`() {
        val d = dir(); Crash.useDir(d)
        val f = Crash.write(IllegalStateException("no model key on this phone"), "main")
        assertNotNull(f)
        val body = f!!.readText()
        assertTrue(body.contains("thread: main"))
        assertTrue(body.contains("IllegalStateException"))
        assertTrue(body.contains("no model key on this phone"))
        assertTrue(body.contains("\tat ")) // the stack frames are there
        assertEquals(1, Crash.all().size)
        val s = Crash.summary()
        assertNotNull(s)
        assertTrue(s!!.contains("IllegalStateException"))
    }

    @Test fun `only the newest five crashes are kept, newest first`() {
        val d = dir(); Crash.useDir(d)
        repeat(8) { Crash.write(RuntimeException("crash n=$it")); Thread.sleep(3) }
        assertEquals(5, d.listFiles { _, n -> n.startsWith("crash-") }!!.size)
        assertEquals(5, Crash.all().size)
        assertTrue(Crash.all().first().second.contains("crash n=7"))
        assertTrue(Crash.all().last().second.contains("crash n=3"))
    }

    @Test fun `clear empties the folder and the summary becomes null`() {
        val d = dir(); Crash.useDir(d)
        Crash.write(RuntimeException("boom"))
        assertNotNull(Crash.summary())
        Crash.clear()
        assertEquals(0, Crash.all().size)
        assertNull(Crash.summary())
        // The folder still accepts a new crash afterwards.
        assertNotNull(Crash.write(RuntimeException("again")))
        assertEquals(1, Crash.all().size)
    }

    @Test fun `a crash written without a directory writes nothing and does not throw`() {
        // Not armed yet: the writer must stay silent, this is the state before App.onCreate.
        Crash.useDir(null)
        assertNull(Crash.write(RuntimeException("too early")))
        assertNull(Crash.summary())
    }

    @Test fun `a report from before an update says which version it came from`() {
        val d = dir()
        java.io.File(d.apply { mkdirs() }, "crash-1.txt").writeText("at: 2026-12-22T14:47:04Z\nthread: vara-linux-log\nbuild: VARA 0.8.2-beta.54 (8020054) \u00b7 Android 15\njava.io.InterruptedIOException: read interrupted\n")
        Crash.useDir(d)
        assertEquals("0.8.2-beta.54", Crash.older("0.8.2-beta.55"))
        assertNull(Crash.older("0.8.2-beta.54"))
        assertTrue(Crash.summary()!!.startsWith("java.io.InterruptedIOException"))
    }
}
