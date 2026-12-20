package io.github.lahkiri.vara.mobile

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Skills by slash in the app's chat, the same words the web page sends. */
class SlashTest {
    private val skills = Slash.parse(JSONArray("""[
        {"name":"review","description":"Review the diff","enabled":true},
        {"name":"release-notes","description":"Write release notes","enabled":true},
        {"name":"off-one","description":"Disabled","enabled":false}
    ]"""))

    @Test fun onlyEnabledSkillsAreListed() {
        assertEquals(listOf("release-notes", "review"), skills.map { it.name })
    }

    @Test fun slashListsAndNarrows() {
        assertEquals(2, Slash.suggestions("/", skills).size)
        assertEquals(listOf("review"), Slash.suggestions("/rev", skills).map { it.name })
        assertEquals(listOf("release-notes"), Slash.suggestions("/REL", skills).map { it.name })
        // Once a space is typed (the request follows) or the text is not a slash, nothing is suggested.
        assertTrue(Slash.suggestions("/review ", skills).isEmpty())
        assertTrue(Slash.suggestions("hello /re", skills).isEmpty())
        assertTrue(Slash.suggestions("/off", skills).isEmpty())
    }

    @Test fun sendingAKnownSkillAsksTheAgentToUseIt() {
        assertEquals("Use the \"review\" skill: the login change", Slash.expand("/review the login change", skills))
        assertEquals("Use the \"review\" skill on the current work.", Slash.expand("/review", skills))
        // Unknown names and ordinary text go as typed.
        assertEquals("/deploy now", Slash.expand("/deploy now", skills))
        assertEquals("fix the /review page", Slash.expand("fix the /review page", skills))
    }
}
