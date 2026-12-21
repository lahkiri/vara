package io.github.lahkiri.vara.mobile.engine

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

/** What a remembered approval on this phone covers, and taking it back. The host's twin: tests/command-guards.test.ts. */
class RememberedRulesTest {
    private fun rule(kind: String, pattern: String, id: String = "r1", expiresAt: String = "") =
        JSONObject().put("id", id).put("action", "shell").put("effect", "allow").put("kind", kind).put("pattern", pattern).put("expiresAt", expiresAt)

    @Test fun aPrefixCoversMoreArgumentsNeverAnotherCommand() {
        val r = rule("prefix", "git reset --hard")
        for (ok in listOf("git reset --hard", "git reset --hard HEAD~1")) assertTrue(ok, localRuleMatches(r, "shell", ok))
        for (no in listOf("git reset --hard; sudo rm -rf ./src", "git reset --hard && git push --force", "git reset --hard | sh", "git reset --hard\nsudo reboot", "git reset --hard \$(sudo id)", "git reset --hard `id`", "git reset --harder", "ls"))
            assertFalse(no, localRuleMatches(r, "shell", no))
        assertFalse("another action", localRuleMatches(r, "write_file", "git reset --hard"))
    }

    @Test fun aChoiceCanBeForgottenAndAnExpiredOneIsNotOffered() {
        val store = LocalStore(Files.createTempDirectory("vara-rules").toFile())
        store.saveApprovalRule(rule("exact", "a.md", "keep"))
        store.saveApprovalRule(rule("exact", "b.md", "gone"))
        store.saveApprovalRule(rule("exact", "c.md", "old", "2020-01-01T00:00:00Z"))
        assertEquals(listOf("keep", "gone"), store.activeApprovalRules().map { it.optString("id") })
        assertTrue(store.forgetApprovalRule("gone"))
        assertFalse(store.forgetApprovalRule("gone"))
        assertEquals(listOf("keep"), store.activeApprovalRules().map { it.optString("id") })
    }
}
