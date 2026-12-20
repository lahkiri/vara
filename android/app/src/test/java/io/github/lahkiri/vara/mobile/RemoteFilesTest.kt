package io.github.lahkiri.vara.mobile

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Test

/** The computer's folder entries (GET /api/sessions/:id/tree) as the Files screen's rows. */
class RemoteFilesTest {
    @Test fun entriesBecomeRowsFoldersKeepTheirCount() {
        val rows = RemoteFiles.entries(JSONArray("""[
            {"path":"src","name":"src","dir":true,"size":0,"modified":"2026-12-20T05:00:00.000Z","items":3},
            {"path":"src/cart.js","name":"cart.js","dir":false,"size":124,"modified":"2026-12-20T05:01:00.000Z","items":-1}
        ]"""))
        assertEquals(listOf("src", "src/cart.js"), rows.map { it.path })
        assertEquals(3, rows[0].items)
        assertEquals(true, rows[0].dir)
        assertEquals(124L, rows[1].size)
        assertEquals("cart.js", rows[1].name)
    }

    @Test fun aRowThatPointsOutsideOrIsMalformedIsDropped() {
        val rows = RemoteFiles.entries(JSONArray("""[
            {"path":"../etc/passwd","dir":false,"size":1},
            {"path":"/etc/passwd","dir":false,"size":1},
            {"path":"","dir":false},
            "not an object",
            {"path":".aws/credentials","dir":false,"size":1},
            {"path":"deploy/id_rsa","dir":false,"size":1},
            {"path":"ok.txt","dir":false,"size":2}
        ]"""))
        assertEquals(listOf("ok.txt"), rows.map { it.path })
        assertEquals(emptyList<Any>(), RemoteFiles.entries(null))
    }
}
