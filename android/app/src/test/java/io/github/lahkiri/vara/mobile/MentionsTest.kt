package io.github.lahkiri.vara.mobile

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Your agents by "@" in the app's chat: the same names and matching as the web page and the host. */
class MentionsTest {
    private val agents = Mentions.parse(JSONArray("""[
        {"name":"Audit","color":"blue","description":"Logs every change","kind":"explore","scope":"kept"},
        {"name":"Scribe","color":"pink","description":"","kind":"work","scope":"chat"},
        {"name":"","color":"red"}
    ]"""))

    @Test fun parsesTheSessionViewsAgents() {
        assertEquals(listOf("Audit", "Scribe"), agents.map { it.name })
        assertEquals(listOf(false, true), agents.map { it.chatOnly })
        assertTrue(Mentions.parse(null).isEmpty())
    }

    @Test fun atListsAndNarrowsAtAWordStartOnly() {
        assertEquals(2, Mentions.suggestions("@", agents).size)
        assertEquals(listOf("Audit"), Mentions.suggestions("check this @au", agents).map { it.name })
        assertEquals(listOf("Scribe"), Mentions.suggestions("اكتب @S", agents).map { it.name })
        // An e-mail address, a finished name (space typed) or no agents: nothing.
        assertTrue(Mentions.suggestions("mail a@b", agents).isEmpty())
        assertTrue(Mentions.suggestions("@Audit ", agents).isEmpty())
        assertTrue(Mentions.suggestions("@", emptyList()).isEmpty())
    }

    @Test fun pickingReplacesThePartialName() {
        assertEquals("check this @Audit ", Mentions.pick("check this @au", agents[0]))
        assertEquals("@Scribe ", Mentions.pick("@", agents[1]))
    }

    @Test fun spansCoverKnownNamesOnlyWhateverTheCase() {
        val text = "@audit look, then @Scribe. mail a@b.com and @Nobody"
        val s = Mentions.spans(text, agents)
        assertEquals(listOf("Audit", "Scribe"), s.map { it.second.name })
        assertEquals(listOf("@audit", "@Scribe"), s.map { text.substring(it.first.first, it.first.last + 1) })
        // Inside an isolated left-to-right run (as Arabic text shows it) the tag is still found.
        val iso = "اكتب ${'⁦'}@Scribe${'⁩'} الآن"
        assertEquals("@Scribe", Mentions.spans(iso, agents).single().first.let { iso.substring(it.first, it.last + 1) })
        assertTrue(Mentions.spans("no mention", agents).isEmpty())
    }

    @Test fun everyColourTheHostAllowsHasAHue() {
        for (c in listOf("blue", "green", "purple", "orange", "red", "teal", "pink", "yellow", "gray")) assertTrue(c, Mentions.COLORS.containsKey(c))
        assertEquals(Mentions.argb("purple"), Mentions.argb("chartreuse"))
    }
}
