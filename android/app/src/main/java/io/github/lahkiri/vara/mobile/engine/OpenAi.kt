package io.github.lahkiri.vara.mobile.engine

import org.json.JSONArray
import org.json.JSONObject

/**
 * Any service that speaks the OpenAI chat-completions format (OpenAI, OpenRouter, Groq, DeepSeek, a local
 * server): `Authorization: Bearer`, `stream: true` with `stream_options.include_usage`, `choices[0].delta`
 * carrying `content` and `tool_calls` fragments (by index), `finish_reason`, and a final `usage` chunk.
 */
class OpenAiClient(
    override val model: String,
    private val key: () -> String,
    private val baseUrl: String = "https://api.openai.com/v1",
    override val provider: String = "openai",
    /** The longest answer to allow; null leaves it to the provider. */
    private val maxTokens: Int? = null,
    /** How hard to think ([Thinking]); null leaves it to the model. */
    private val thinking: String? = null,
    /** Whether the provider's own list says the model reasons. */
    private val reasons: Boolean? = null,
) : ModelClient {
    /**
     * Models behind these services that think (DeepSeek, Kimi, GLM, everything on OpenRouter) want their thinking back with
     * the conversation, in the field it came in; DeepSeek refuses the request without it. A service that knows no such field
     * says so once. The same rules as src/llm/openai.ts.
     */
    private enum class Back { AS_SENT, ALWAYS, NEVER }
    @Volatile private var back = Back.AS_SENT

    private fun thinkingOf(m: Msg.Assistant): Pair<String, Any>? {
        if (back == Back.NEVER) return null
        val t = m.raw?.takeIf { m.rawProvider == provider }?.optJSONObject(0)?.takeIf { it.optString("type") == THINKING && it.optString("model") == model }
        return when {
            t != null -> t.getString("field") to t.get("value")
            back == Back.ALWAYS -> "reasoning_content" to " "
            else -> null
        }
    }

    fun requestBody(system: String, history: List<Msg>, tools: List<ToolSpec>): JSONObject {
        val messages = JSONArray().put(Json.obj("role" to "system", "content" to system))
        for (m in history) when (m) {
            is Msg.User -> {
                val imgs = m.images.filter { it.data != null }
                if (imgs.isEmpty()) messages.put(Json.obj("role" to "user", "content" to m.text))
                else messages.put(Json.obj("role" to "user", "content" to Json.arr(
                    listOf(Json.obj("type" to "text", "text" to m.text)) +
                        imgs.map(::picture),
                )))
            }
            is Msg.Assistant -> messages.put(Json.obj("role" to "assistant", "content" to m.text.ifEmpty { null }).apply {
                if (m.calls.isNotEmpty()) put("tool_calls", Json.arr(m.calls.map {
                    Json.obj("id" to it.id, "type" to "function", "function" to Json.obj("name" to it.name, "arguments" to it.input.toString()))
                }))
                thinkingOf(m)?.let { (field, value) -> put(field, value) }
            })
            is Msg.Results -> {
                for (r in m.results) messages.put(Json.obj("role" to "tool", "tool_call_id" to r.id, "content" to (if (r.isError) "ERROR: " else "") + r.content))
                // A tool's answer is text only here: its pictures follow in a message of their own.
                val seen = m.results.flatMap { it.images }.filter { it.data != null }
                if (seen.isNotEmpty()) messages.put(Json.obj("role" to "user", "content" to Json.arr(listOf(Json.obj("type" to "text", "text" to "The picture the tool just took:")) + seen.map(::picture))))
            }
        }
        return Json.obj("model" to model, "stream" to true, "messages" to messages, "stream_options" to Json.obj("include_usage" to true)).apply {
            Thinking.apply(this, "openai", baseUrl, model, thinking, reasons)
            // OpenAI's own service names the limit differently for its reasoning models.
            if (maxTokens != null) put(if (baseUrl.contains("api.openai.com")) "max_completion_tokens" else "max_tokens", maxTokens)
            if (tools.isNotEmpty()) put("tools", Json.arr(tools.map {
                Json.obj("type" to "function", "function" to Json.obj("name" to it.name, "description" to it.description, "parameters" to it.schema))
            }))
        }
    }

    private fun picture(i: ImageRef) = Json.obj("type" to "image_url", "image_url" to Json.obj("url" to "data:${i.mime};base64,${i.data}"))

    override fun turn(system: String, history: List<Msg>, tools: List<ToolSpec>, onText: (String) -> Unit, cancelled: () -> Boolean): ModelTurn {
        val acc = StreamAccumulator(model, onText)
        fun send() = Http.streamPost(baseUrl.trimEnd('/') + "/chat/completions", mapOf("authorization" to "Bearer ${key()}"), requestBody(system, history, tools).toString(), cancelled) { _, data -> acc.feed(data) }
        try {
            send()
        } catch (e: ModelError) {
            val said = e.message.orEmpty()
            if (e.status !in listOf(400, 422) || back != Back.AS_SENT || !Regex("reasoning|thinking", RegexOption.IGNORE_CASE).containsMatchIn(said)) throw e
            back = if (Regex("must|missing|required|pass(ed)? back", RegexOption.IGNORE_CASE).containsMatchIn(said)) Back.ALWAYS else Back.NEVER
            send()
        }
        return acc.result()
    }

    private companion object { const val THINKING = "open_thinking" }

    class StreamAccumulator(private val model: String, private val onText: (String) -> Unit) {
        private val thought = StringBuilder()
        private var field = "reasoning_content"
        private val text = StringBuilder()
        private val ids = sortedMapOf<Int, String>()
        private val names = HashMap<Int, String>()
        private val args = HashMap<Int, StringBuilder>()
        private var finish = "stop"
        private var usage: Usage? = null

        fun feed(data: String) {
            if (data.trim() == "[DONE]") return
            val e = try { JSONObject(data) } catch (_: Exception) { return }
            e.optJSONObject("error")?.let { throw ModelError(0, "the provider stopped the answer: ${it.optString("message")}") }
            e.optJSONObject("usage")?.let { u -> usage = Usage(u.optLong("prompt_tokens"), u.optLong("completion_tokens"), u.optJSONObject("prompt_tokens_details")?.optLong("cached_tokens") ?: u.optLong("prompt_cache_hit_tokens")) }
            val ch = e.optJSONArray("choices")?.optJSONObject(0) ?: return
            if (!ch.isNull("finish_reason") && ch.optString("finish_reason").isNotEmpty()) finish = ch.getString("finish_reason")
            val d = ch.optJSONObject("delta") ?: return
            if (d.has("content") && !d.isNull("content")) {
                val t = d.getString("content")
                text.append(t)
                onText(t)
            }
            for (f in listOf("reasoning_content", "reasoning")) {
                val t = if (d.isNull(f)) "" else d.optString(f)
                if (t.isEmpty()) continue
                field = f
                thought.append(t)
                break
            }
            val tc = d.optJSONArray("tool_calls") ?: return
            for (k in 0 until tc.length()) {
                val c = tc.getJSONObject(k)
                val i = c.optInt("index", k)
                c.optString("id").takeIf { it.isNotEmpty() }?.let { ids[i] = it }
                c.optJSONObject("function")?.let { f ->
                    f.optString("name").takeIf { it.isNotEmpty() }?.let { names[i] = it }
                    if (f.has("arguments")) args.getOrPut(i) { StringBuilder() }.append(f.optString("arguments"))
                }
            }
        }

        fun result(): ModelTurn {
            val calls = ids.map { (i, id) ->
                val s = args[i]?.toString().orEmpty()
                val parsed = try { if (s.isBlank()) JSONObject() else JSONObject(s) } catch (_: Exception) { null }
                ToolCall(id, names[i] ?: "", parsed ?: JSONObject(), if (parsed == null) s.take(2000) else null)
            }
            val stop = when (finish) {
                "tool_calls" -> "tool_use"
                "length" -> "max_tokens"
                "content_filter" -> "refusal"
                else -> if (calls.isNotEmpty()) "tool_use" else "end_turn"
            }
            val raw = if (thought.isEmpty()) null else JSONArray().put(Json.obj("type" to THINKING, "model" to model, "field" to field, "value" to thought.toString()))
            return ModelTurn(text.toString(), calls, stop, usage, raw)
        }
    }
}
