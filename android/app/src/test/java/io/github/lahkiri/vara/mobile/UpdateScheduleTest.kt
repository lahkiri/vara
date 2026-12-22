package io.github.lahkiri.vara.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The update watcher's interval rules: the person's choice, Android's 15-minute floor, and off. */
class UpdateScheduleTest {
    @Test fun choicesStartAtAndroidsFloorAndEndAtOff() {
        assertEquals(15, UpdateSchedule.CHOICES.first())
        assertEquals(0, UpdateSchedule.CHOICES.last())
        assertTrue(UpdateSchedule.DEFAULT_MINUTES in UpdateSchedule.CHOICES)
    }

    @Test fun normalizeKeepsOfferedValuesAndSnapsOthers() {
        for (c in UpdateSchedule.CHOICES) assertEquals(c, UpdateSchedule.normalize(c))
        assertEquals(0, UpdateSchedule.normalize(-5))
        assertEquals(15, UpdateSchedule.normalize(1)) // never faster than Android allows in the background
        assertEquals(60, UpdateSchedule.normalize(50))
        assertEquals(1440, UpdateSchedule.normalize(5000))
    }

    @Test fun dueRespectsTheInterval() {
        val t0 = 1_000_000L
        assertTrue(UpdateSchedule.due(t0, 0, 15)) // never checked
        assertFalse(UpdateSchedule.due(t0 + 14 * 60_000L, t0, 15))
        assertTrue(UpdateSchedule.due(t0 + 15 * 60_000L, t0, 15))
        assertFalse(UpdateSchedule.due(t0 + 23 * 3_600_000L, t0, 1440))
        assertTrue(UpdateSchedule.due(t0 + 24 * 3_600_000L, t0, 1440))
    }

    @Test fun offIsNeverDue() {
        assertFalse(UpdateSchedule.due(Long.MAX_VALUE / 2, 0, 0))
        assertFalse(UpdateSchedule.due(Long.MAX_VALUE / 2, 1, 0))
    }

    @Test fun backgroundPeriodNeverBelowTheFloor() {
        assertEquals(15 * 60_000L, UpdateSchedule.backgroundPeriodMs(15))
        assertEquals(15 * 60_000L, UpdateSchedule.backgroundPeriodMs(1))
        assertEquals(60 * 60_000L, UpdateSchedule.backgroundPeriodMs(60))
        assertEquals(1440 * 60_000L, UpdateSchedule.backgroundPeriodMs(1440))
    }

    /** After the update was installed its file was still offered as "ready to install". */
    @Test fun anInstalledUpdateIsNoLongerOffered() {
        assertTrue(AppUpdate.done("v0.8.2-beta.55", "0.8.2-beta.55"))
        assertTrue(AppUpdate.done("v0.8.2-beta.54", "0.8.2-beta.55"))
        assertTrue(AppUpdate.done("v0.8.2-beta.55", "0.8.2"))
        assertFalse(AppUpdate.done("v0.8.2-beta.56", "0.8.2-beta.55"))
        assertTrue("a file without a name of a release is nothing to offer", AppUpdate.done(null, "0.8.2"))
    }
}
