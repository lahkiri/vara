package io.github.lahkiri.vara.mobile.engine

import org.json.JSONArray
import org.json.JSONObject

/**
 * The Messages API over raw HTTPS (no SDK: the phone app ships no libraries). Request and stream shapes follow
 * the API reference: `x-api-key` + `anthropic-version` headers, `stream: true`, events `message_start`,
 * `content_block_start|delta|stop` (`text_delta`, `input_json_delta`, `thinking_delta`, `signature_delta`),
 * `message_delta` (stop_reason, usage) and `message_stop`. The assistant's content blocks are kept exactly as
 * received (thinking blocks included) and sent back unchanged on the next call.
 */
class AnthropicClient(
    override val model: String,
    private val key: () -> String,
    private val baseUrl: String = "https://api.anthropic.com",
    private val maxTokens: Int = 64_000,
    /** How hard to think ([Thinking]); null leaves it to the model. */
    private val thinking: String? = null,
) : ModelClient {
    override val provider = "anthropic"

    fun requestBody(system: String, history: List<Msg>, tools: List<ToolSpec>): JSONObject {
        val messages = JSONArray()
        for (m in history) when (m) {
            is Msg.User -> {
                val imgs = m.images.filter { it.data != null }
                if (imgs.isEmpty()) messages.put(Json.obj("role" to "user", "content" to m.text))
                else messages.put(Json.obj("role" to "user", "content" to Json.arr(
                    imgs.map(::picture) +
                        listOf(Json.obj("type" to "text", "text" to m.text)),
                )))
            }
            is Msg.Assistant -> messages.put(Json.obj("role" to "assistant", "content" to (if (m.rawProvider == provider && m.raw != null) m.raw else blocks(m))))
            // Every result of one assistant turn goes back in a single user message.
            is Msg.Results -> messages.put(Json.obj("role" to "user", "content" to Json.arr(m.results.map {
                Json.obj("type" to "tool_result", "tool_use_id" to it.id, "content" to it.images.filter { p -> p.data != null }.let { seen -> if (seen.isEmpty()) it.content else Json.arr(listOf(Json.obj("type" to "text", "text" to it.content)) + seen.map(::picture)) }).apply { if (it.isError) put("is_error", true) }
            })))
        }
        return Json.obj(
            "model" to model,
            "max_tokens" to maxTokens,
            "stream" to true,
            "system" to system,
            "messages" to messages,
        ).apply {
            Thinking.apply(this, "anthropic", baseUrl, model, thinking)
            if (tools.isNotEmpty()) put("tools", Json.arr(tools.map {
                // Large inputs (a file body) stream as written instead of after a long silent gap; the input is then
                // not validated by the API, so the engine checks it before running the tool.
                Json.obj("name" to it.name, "description" to it.description, "input_schema" to it.schema, "eager_input_streaming" to true)
            }))
        }
    }

    private fun picture(i: ImageRef) = Json.obj("type" to "image", "source" to Json.obj("type" to "base64", "media_type" to i.mime, "data" to i.data))

    private fun blocks(m: Msg.Assistant): JSONArray {
        val a = JSONArray()
        if (m.text.isNotEmpty()) a.put(Json.obj("type" to "text", "text" to m.text))
        for (c in m.calls) a.put(Json.obj("type" to "tool_use", "id" to c.id, "name" to c.name, "input" to c.input))
        return a
    }

    override fun turn(system: String, history: List<Msg>, tools: List<ToolSpec>, onText: (String) -> Unit, cancelled: () -> Boolean): ModelTurn {
        val body = requestBody(system, history, tools).toString()
        val headers = mapOf("x-api-key" to key(), "anthropic-version" to "2026-10-21")
        val acc = StreamAccumulator(onText)
        Http.streamPost(baseUrl.trimEnd('/') + "/v1/messages", headers, body, cancelled) { _, data -> acc.feed(data) }
        return acc.result()
    }

    /** Builds the assistant message from the stream events. Separate so tests can feed recorded events. */
    class StreamAccumulator(private val onText: (String) -> Unit) {
        private val blocks = sortedMapOf<Int, JSONObject>()
        private val partial = HashMap<Int, StringBuilder>()
        private var stop = "end_turn"
        private var input = 0L
        private var output = 0L
        private var cacheRead = 0L
        private var cacheWrite = 0L
        private var sawUsage = false
        private var error: String? = null
        private var refusal: String? = null

        fun feed(data: String) {
            val e = try { JSONObject(data) } catch (_: Exception) { return }
            when (e.optString("type")) {
                "message_start" -> e.optJSONObject("message")?.optJSONObject("usage")?.let { usage(it) }
                "content_block_start" -> {
                    val i = e.getInt("index")
                    val b = JSONObject(e.getJSONObject("content_block").toString())
                    if (b.optString("type") == "tool_use") b.put("input", JSONObject())
                    blocks[i] = b
                }
                "content_block_delta" -> {
                    val i = e.getInt("index")
                    val b = blocks[i] ?: return
                    val d = e.getJSONObject("delta")
                    when (d.optString("type")) {
                        "text_delta" -> {
                            val t = d.optString("text")
                            b.put("text", b.optString("text") + t)
                            onText(t)
                        }
                        "input_json_delta" -> partial.getOrPut(i) { StringBuilder() }.append(d.optString("partial_json"))
                        "thinking_delta" -> b.put("thinking", b.optString("thinking") + d.optString("thinking"))
                        "signature_delta" -> b.put("signature", b.optString("signature") + d.optString("signature"))
                    }
                }
                "content_block_stop" -> {
                    val i = e.getInt("index")
                    val b = blocks[i] ?: return
                    if (b.optString("type") == "tool_use") {
                        val s = partial.remove(i)?.toString().orEmpty()
                        try {
                            b.put("input", if (s.isBlank()) JSONObject() else JSONObject(s))
                        } catch (_: Exception) {
                            // Kept as typed so the engine can tell the model its input was not valid JSON.
                            b.put("input", JSONObject())
                            b.put("__bad_input", s.take(2000))
                        }
                    }
                }
                "message_delta" -> {
                    e.optJSONObject("delta")?.let { d ->
                        if (d.has("stop_reason") && !d.isNull("stop_reason")) stop = d.getString("stop_reason")
                        d.optJSONObject("stop_details")?.let { refusal = it.optString("explanation").ifEmpty { it.optString("category") } }
                    }
                    e.optJSONObject("usage")?.let { usage(it) }
                }
                "error" -> error = e.optJSONObject("error")?.optString("message") ?: "stream error"
            }
        }

        private fun usage(u: JSONObject) {
            sawUsage = true
            if (u.has("input_tokens")) input = u.optLong("input_tokens", input)
            if (u.has("output_tokens")) output = u.optLong("output_tokens", output)
            if (u.has("cache_read_input_tokens")) cacheRead = u.optLong("cache_read_input_tokens", cacheRead)
            if (u.has("cache_creation_input_tokens")) cacheWrite = u.optLong("cache_creation_input_tokens", cacheWrite)
        }

        fun result(): ModelTurn {
            error?.let { throw ModelError(0, "the provider stopped the answer: $it") }
            val raw = JSONArray()
            val text = StringBuilder()
            val calls = ArrayList<ToolCall>()
            for (b in blocks.values) {
                when (b.optString("type")) {
                    "text" -> text.append(b.optString("text"))
                    "tool_use" -> calls += ToolCall(b.getString("id"), b.getString("name"), b.getJSONObject("input"), b.optString("__bad_input").ifEmpty { null })
                }
                b.remove("__bad_input")
                raw.put(b)
            }
            return ModelTurn(text.toString(), calls, stop, if (sawUsage) Usage(input, output, cacheRead, cacheWrite) else null, raw, refusal)
        }
    }
}
