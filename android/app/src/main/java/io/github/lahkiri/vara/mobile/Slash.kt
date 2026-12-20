package io.github.lahkiri.vara.mobile

import org.json.JSONArray

/** A skill the agent can be asked to use, as the host lists it (enabled ones only). */
data class SkillHint(val name: String, val description: String)

/**
 * Skills by slash, the same as the web page: typing "/" lists the skills, "/name what about" asks the agent to use
 * that skill. Only known skill names are expanded; any other "/text" is sent as typed.
 */
object Slash {
    private val draftRe = Regex("^/([\\w-]*)$")
    private val sendRe = Regex("^/([\\w-]+)(?:\\s+([\\s\\S]*))?$")

    /** The host's GET /api/manage/skills answer → the enabled skills, by name. */
    fun parse(arr: JSONArray?): List<SkillHint> {
        if (arr == null) return emptyList()
        val out = ArrayList<SkillHint>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            if (!o.optBoolean("enabled", true)) continue
            val name = o.optString("name").trim()
            if (name.isNotEmpty()) out += SkillHint(name, o.optString("description").trim())
        }
        return out.sortedBy { it.name }
    }

    /** What to suggest while the box holds only "/" and part of a name (nothing once a space is typed). */
    fun suggestions(draft: String, skills: List<SkillHint>): List<SkillHint> {
        val q = draftRe.matchEntire(draft)?.groupValues?.get(1)?.lowercase() ?: return emptyList()
        return skills.filter { it.name.lowercase().startsWith(q) }.take(6)
    }

    /** "/name rest" for a known skill → the words the agent gets; anything else unchanged. */
    fun expand(text: String, skills: List<SkillHint>): String {
        val m = sendRe.matchEntire(text.trim()) ?: return text
        val name = m.groupValues[1]
        val skill = skills.firstOrNull { it.name.equals(name, ignoreCase = true) } ?: return text
        val about = m.groupValues.getOrNull(2)?.trim().orEmpty()
        return if (about.isNotEmpty()) "Use the \"${skill.name}\" skill: $about" else "Use the \"${skill.name}\" skill on the current work."
    }
}
