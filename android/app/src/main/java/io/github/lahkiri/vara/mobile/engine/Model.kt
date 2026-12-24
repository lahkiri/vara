package io.github.lahkiri.vara.mobile.engine

import org.json.JSONArray
import org.json.JSONObject

/**
 * The phone's own agent (docs/MOBILE.md §9). Pure Kotlin and org.json, no Android types, so every part of it runs
 * in JVM tests against a scripted model and a local fake provider — never a real key or a live provider call.
 */

data class ToolCall(val id: String, val name: String, val input: JSONObject, val badInput: String? = null)

data class ToolOutcome(val id: String, val name: String, val content: String, val isError: Boolean, /** Pictures the tool made. */ val images: List<ImageRef> = emptyList())

/** One entry of the conversation the model sees, in a provider-neutral shape. */
/** An image attached to a user message: stored in the session folder; [data] (base64) is filled in only for the model call. */
data class ImageRef(val path: String, val mime: String, val name: String, val data: String? = null)

sealed interface Msg {
    data class User(val text: String, val images: List<ImageRef> = emptyList()) : Msg
    /** `raw` is the provider's own content array when it must be sent back unchanged (Anthropic thinking blocks). */
    data class Assistant(val text: String, val calls: List<ToolCall>, val raw: JSONArray? = null, val rawProvider: String? = null) : Msg
    data class Results(val results: List<ToolOutcome>) : Msg
}

data class Usage(val input: Long, val output: Long, val cacheRead: Long = 0, val cacheWrite: Long = 0)

/** stop: "end_turn", "tool_use", "max_tokens", "refusal", or what the provider said. */
data class ModelTurn(val text: String, val calls: List<ToolCall>, val stop: String, val usage: Usage?, val raw: JSONArray? = null, val refusal: String? = null)

data class ToolSpec(val name: String, val description: String, val schema: JSONObject)

class ModelError(val status: Int, message: String) : Exception(message)

interface ModelClient {
    val provider: String
    val model: String
    /** One model call, streamed: text arrives through [onText] as it is written. [cancelled] is polled while reading. */
    fun turn(system: String, history: List<Msg>, tools: List<ToolSpec>, onText: (String) -> Unit, cancelled: () -> Boolean): ModelTurn
}

object Json {
    fun obj(vararg kv: Pair<String, Any?>): JSONObject = JSONObject().apply { for ((k, v) in kv) put(k, v ?: JSONObject.NULL) }
    fun arr(items: Iterable<Any?>): JSONArray = JSONArray().apply { for (i in items) put(i) }
}
