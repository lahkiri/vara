package io.github.lahkiri.vara.mobile

import org.json.JSONArray

/** One of your agents, as the host's session view lists it (name, colour, description; never its instructions). */
data class AgentHint(val name: String, val color: String, val description: String, val chatOnly: Boolean = false)

/**
 * Your agents by "@", the same as the web page: typing "@" lists them, and "@Name" in a message shows as a tag in the
 * agent's colour. The host decides what "@Name" does (it hands the request to that agent); the phone only helps write
 * it and shows it.
 */
object Mentions {
    /** The colours the host allows, as ARGB (the same hues as the web page). Unknown names fall back to purple. */
    val COLORS: Map<String, Long> = mapOf(
        "blue" to 0xFF3B82F6, "green" to 0xFF22A55B, "purple" to 0xFF8B5CF6, "orange" to 0xFFF97316, "red" to 0xFFEF4444,
        "teal" to 0xFF14B8A6, "pink" to 0xFFEC4899, "yellow" to 0xFFEAB308, "gray" to 0xFF8A8F98,
    )

    fun argb(color: String): Long = COLORS[color] ?: COLORS.getValue("purple")

    private val draftRe = Regex("(^|\\s)@([\\w-]*)$")
    // An "@" at a word start, the name not running on into more letters (so a@b.com is never a mention).
    private val mentionRe = Regex("(^|[^\\w@])@([A-Za-z][\\w-]{0,23})(?![\\w-])")

    /** The session view's "agents" → hints. Older hosts send none. */
    fun parse(arr: JSONArray?): List<AgentHint> {
        if (arr == null) return emptyList()
        val out = ArrayList<AgentHint>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val name = o.optString("name").trim()
            if (name.isEmpty()) continue
            out += AgentHint(name, o.optString("color", "purple"), o.optString("description").trim(), o.optString("scope") == "chat")
        }
        return out
    }

    /** What to suggest while the message ends with "@" and part of a name. */
    fun suggestions(draft: String, agents: List<AgentHint>): List<AgentHint> {
        if (agents.isEmpty()) return emptyList()
        val q = draftRe.find(draft)?.groupValues?.get(2)?.lowercase() ?: return emptyList()
        return agents.filter { it.name.lowercase().startsWith(q) }.take(6)
    }

    /** The draft with its trailing "@part" replaced by "@Name ". */
    fun pick(draft: String, agent: AgentHint): String {
        val m = draftRe.find(draft) ?: return "$draft@${agent.name} "
        return draft.substring(0, m.range.first) + m.groupValues[1] + "@${agent.name} "
    }

    /** Where each known "@Name" sits in [text] (the "@" included), with its agent. Case does not matter. */
    fun spans(text: String, agents: List<AgentHint>): List<Pair<IntRange, AgentHint>> {
        if (agents.isEmpty() || '@' !in text) return emptyList()
        val byLower = agents.associateBy { it.name.lowercase() }
        return mentionRe.findAll(text).mapNotNull { m ->
            val a = byLower[m.groupValues[2].lowercase()] ?: return@mapNotNull null
            val start = m.range.first + m.groupValues[1].length
            (start until start + 1 + m.groupValues[2].length) to a
        }.toList()
    }
}
