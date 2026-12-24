package io.github.lahkiri.vara.mobile.engine

import org.json.JSONObject

/**
 * One setting of the app that the agent may change when the person asks, on a card. [name] and [say] are in the language
 * of the screen; [take] gives the value as it is kept, or null when it is not one of its values.
 */
class SelfSetting(
    val key: String,
    /** For the model: what it is and what it takes. */
    val means: String,
    val name: () -> String,
    val read: () -> String,
    val take: (String) -> String?,
    val write: (String) -> Unit,
    val say: (String) -> String = { it },
    /** Also for the VARA in this phone's Linux, which asks on a card of its own. Never where money or trust is at stake. */
    val shared: Boolean = true,
)

/** What the agent of this app knows about itself and may change: read from the running app each time, never from a description. */
interface AgentSelf {
    /** The state of the app, without anything about one session. */
    fun app(): JSONObject
    val settings: List<SelfSetting>
    /** Settings that stay in the person's hands, with the reason. */
    val byHand: Map<String, String>
    /** The words of the card: "Now: … / After your yes: …". */
    fun card(s: SelfSetting, now: String, next: String): Pair<String, String>
}

object SelfTools {
    /** The setting and its new value, or why there is nothing to ask the person. */
    fun plan(self: AgentSelf, key: String, value: String): Triple<SelfSetting, String, String> {
        val s = self.settings.firstOrNull { it.key == key } ?: self.settings.filter { it.key.endsWith(".$key") }.singleOrNull()
        if (s == null) {
            val why = self.byHand[key] ?: self.byHand["app.$key"]
            throw ToolError(if (why != null) "“$key” is changed by the user by hand: $why" else "“$key” is not a setting. These are: ${self.settings.joinToString { it.key }}. By hand only: ${self.byHand.keys.joinToString()}")
        }
        val next = s.take(value.trim()) ?: throw ToolError("${s.key}: “$value” is not one of its values; it takes ${s.means.substringAfter(": ")}")
        return Triple(s, s.read(), next)
    }

    val system = object : Tool(
        "vara_system", Kind.READ,
        "Look at yourself, live (read-only): your version, this session, the model and whether it sees pictures, every tool you have now and why others are missing, the browser, permissions, limits, attachments, the phone's Linux, a paired computer, and every setting with its value and whether you may change it. " +
            "Never answer from memory what you are, have or can do: ask this first.",
        schemaOf(emptyList()),
    ) {
        override fun summary(input: JSONObject) = ""
        override fun run(ctx: ToolContext, input: JSONObject): String {
            val self = ctx.self ?: throw ToolError("not available here")
            return JSONObject().put("note", "Read from the running app just now. Name nothing that is not here, and never say that a tool listed as \"now\" is missing.")
                .put("session", ctx.about()).put("app", self.app())
                .put("settings", JSONObject().apply { for (s in self.settings) put(s.key, Json.obj("now" to s.read(), "means" to s.means)) })
                .put("change", "setting_change with one of these keys, when the user asks: a card shows the value now and after, and nothing changes without their yes")
                .put("byHandOnly", JSONObject(self.byHand as Map<*, *>)).toString(1)
        }
    }

    val change = object : Tool(
        "setting_change", Kind.SELF,
        "Change one setting of the VARA app, when the user asks for it. They see a card with the value now and after, and nothing changes without their yes. vara_system lists the keys and what each takes.",
        schemaOf(listOf("key", "value"), "key" to "a key from vara_system", "value" to "the new value"),
    ) {
        override fun summary(input: JSONObject) = input.optString("key")
        override fun run(ctx: ToolContext, input: JSONObject): String {
            val self = ctx.self ?: throw ToolError("not available here")
            val (s, now, next) = plan(self, input.optString("key").trim(), input.optString("value"))
            if (now == next) return "${s.key} is “$now” already. Nothing was changed."
            val (title, detail) = self.card(s, now, next)
            if (!ctx.ask(Ask("setting_change", title, detail, s.key, always = true))) throw ToolError("the user declined; ${s.key} stays “$now”. Do not retry unless they ask")
            s.write(next)
            val is_ = s.read()
            if (is_ != next) throw ToolError("${s.key} could not be changed; it is “$is_”")
            return "${s.key} is now “$next” (it was “$now”). To take it back, set it to “$now” again."
        }
    }

    private fun schemaOf(required: List<String>, vararg props: Pair<String, String>): JSONObject = Json.obj(
        "type" to "object", "properties" to JSONObject().apply { for ((k, d) in props) put(k, Json.obj("type" to "string", "description" to d)) },
        "required" to Json.arr(required), "additionalProperties" to false,
    )
}
