package io.github.lahkiri.vara.mobile.engine

import org.json.JSONObject

/**
 * How hard a model thinks, and how each provider wants to be told: the phone's reading of the host's rules
 * (src/llm/capabilities.ts). A model that is not recognised gets no field at all, so nothing unknown is ever sent.
 */
object Thinking {
    private val FULL = listOf("off", "low", "medium", "high")
    private val ON = listOf("low", "medium", "high")
    private val BUDGET = mapOf("low" to 2_048, "medium" to 8_192, "high" to 24_000)
    private val CLAUDE = Regex("""claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:[-.](\d+))?""")

    /** budget | opt-in | default-on | always-on, or null for a model that takes none of them. */
    fun claudeStyle(model: String): String? {
        val m = CLAUDE.find(model.lowercase()) ?: return null
        val (family, major, last) = m.destructured
        // A trailing date (claude-sonnet-4-20250514) is not a minor version.
        val minor = last.takeIf { it.length in 1..2 }?.toInt() ?: 0
        return when (major.toIntOrNull() ?: return null) {
            in 6..99 -> "always-on"
            5 -> if (family == "fable" || family == "mythos" || family == "haiku" || minor >= 5) "always-on" else "default-on"
            4 -> if ((family == "opus" || family == "sonnet") && minor >= 6) "opt-in" else "budget"
            else -> null
        }
    }

    private fun openRouter(base: String) = base.contains("openrouter.ai")
    private fun gemini(base: String) = base.contains("generativelanguage.googleapis.com")

    /** The levels a person may choose, or none when the model has no such control. */
    fun levels(type: String, baseUrl: String, model: String, reasons: Boolean? = null): List<String> {
        val id = model.lowercase()
        if (type == "anthropic") return when (claudeStyle(id)) { null -> emptyList(); "always-on" -> ON; else -> FULL }
        if (openRouter(baseUrl)) return when {
            reasons == false -> emptyList()
            reasons == true || Regex("""(o[134](-|$)|gpt-[5-9]|claude-(3[-.]7|(sonnet|opus|haiku)-[4-9])|gemini-2\.5|deepseek-r1|qwen3|grok-[34]|reasoner|thinking)""").containsMatchIn(id) -> FULL
            else -> emptyList()
        }
        if (Regex("""(^|/)(o[134](-|$)|gpt-[5-9])""").containsMatchIn(id)) return ON
        if (gemini(baseUrl) && id.contains("gemini-2.5")) return FULL
        return emptyList()
    }

    /** Adds to [body] what makes the model think at [level]; nothing when none was chosen. */
    fun apply(body: JSONObject, type: String, baseUrl: String, model: String, level: String?, reasons: Boolean? = null) {
        if (level == null || level !in levels(type, baseUrl, model, reasons)) return
        if (type == "anthropic") {
            when (claudeStyle(model)) {
                "budget" -> BUDGET[level]?.let { body.put("thinking", Json.obj("type" to "enabled", "budget_tokens" to it)) }
                "default-on" -> if (level == "off") body.put("thinking", Json.obj("type" to "disabled")) else effort(body, level)
                "opt-in", "always-on" -> if (level != "off") effort(body, level)
            }
            return
        }
        if (openRouter(baseUrl)) body.put("reasoning", if (level == "off") Json.obj("effort" to "low", "exclude" to true) else Json.obj("effort" to level))
        else if (level != "off") body.put("reasoning_effort", level)
        else if (gemini(baseUrl)) body.put("reasoning_effort", "none")
    }

    private fun effort(body: JSONObject, level: String) {
        body.put("thinking", Json.obj("type" to "adaptive"))
        body.put("output_config", Json.obj("effort" to level))
    }
}
