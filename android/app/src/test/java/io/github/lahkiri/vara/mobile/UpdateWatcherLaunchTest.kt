package io.github.lahkiri.vara.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * beta.51 closed on every launch on Android 14 and newer: the update watcher arms a job with a network constraint
 * from App.onCreate, and an app that targets 34 without ACCESS_NETWORK_STATE gets a SecurityException for that.
 * JVM tests and screenshots never run the real JobScheduler, so the two halves are checked here.
 */
class UpdateWatcherLaunchTest {
    private val manifest = File("src/main/AndroidManifest.xml").readText()
    private fun declares(p: String) = Regex("<uses-permission\\s+android:name=\"android\\.permission\\.$p\"").containsMatchIn(manifest)

    @Test fun theManifestHoldsWhatTheUpdateJobNeeds() {
        assertTrue("a job that requires a network needs ACCESS_NETWORK_STATE on Android 14+", declares("ACCESS_NETWORK_STATE"))
        assertTrue("a persisted job needs RECEIVE_BOOT_COMPLETED", declares("RECEIVE_BOOT_COMPLETED"))
    }

    @Test fun aRefusedJobNeverClosesTheApp() {
        val refusals = mutableListOf<String>()
        val note = { e: RuntimeException -> refusals += e.javaClass.simpleName; Unit }
        assertFalse(UpdateWatcher.armed(note) { throw SecurityException("ACCESS_NETWORK_STATE required for jobs with a connectivity constraint") })
        assertFalse(UpdateWatcher.armed(note) { throw IllegalArgumentException("Requested job cannot be persisted") })
        assertEquals(listOf("SecurityException", "IllegalArgumentException"), refusals)
        assertTrue(UpdateWatcher.armed(note) { })
    }
}
