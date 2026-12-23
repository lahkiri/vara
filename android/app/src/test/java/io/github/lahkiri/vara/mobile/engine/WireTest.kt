package io.github.lahkiri.vara.mobile.engine

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The HTTP clients against a local fake provider: the request shape we send and the stream shape we parse, as
 * documented (Messages API; OpenAI chat-completions). No real provider and no real key are ever contacted.
 */
class WireTest {
    private val fakeKey = "sk-ant-api03-FAKEFAKEFAKEFAKEFAKE"

    private fun sse(vararg events: Pair<String, String>) = events.joinToString("") { (e, d) -> "event: $e\ndata: $d\n\n" }

    private val anthropicStream = sse(
        "message_start" to """{"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","content":[],"usage":{"input_tokens":1200,"output_tokens":1,"cache_read_input_tokens":300,"cache_creation_input_tokens":0}}}""",
        "content_block_start" to """{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}""",
        "content_block_delta" to """{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":""}}""",
        "content_block_delta" to """{"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"SIG123"}}""",
        "content_block_stop" to """{"type":"content_block_stop","index":0}""",
        "content_block_start" to """{"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}""",
        "content_block_delta" to """{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Let me "}}""",
        "content_block_delta" to """{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"look."}}""",
        "content_block_stop" to """{"type":"content_block_stop","index":1}""",
        "content_block_start" to """{"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_1","name":"read_file","input":{}}}""",
        "content_block_delta" to """{"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\"pa"}}""",
        "content_block_delta" to """{"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"th\": \"notes/a.md\"}"}}""",
        "content_block_stop" to """{"type":"content_block_stop","index":2}""",
        "message_delta" to """{"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":42}}""",
        "message_stop" to """{"type":"message_stop"}""",
    )

    @Test fun `anthropic request and stream follow the Messages API`() {
        FakeProvider(200, "text/event-stream", anthropicStream).use { p ->
            val c = AnthropicClient("claude-opus-5-5", { fakeKey }, p.url)
            val streamed = StringBuilder()
            val history = listOf(
                Msg.User("read it"),
                Msg.Assistant("", listOf(ToolCall("toolu_0", "list_files", JSONObject())), org.json.JSONArray().put(JSONObject().put("type", "thinking").put("thinking", "").put("signature", "S0")).put(JSONObject().put("type", "tool_use").put("id", "toolu_0").put("name", "list_files").put("input", JSONObject())), "anthropic"),
                Msg.Results(listOf(ToolOutcome("toolu_0", "list_files", "a.md", false), ToolOutcome("toolu_x", "x", "bad", true))),
            )
            val t = c.turn("sys", history, listOf(Tools.readFile.spec()), { streamed.append(it) }, { false })
            assertEquals("/v1/messages", p.lastPath)
            assertEquals(fakeKey, p.lastHeaders["x-api-key"])
            assertEquals("2026-10-21", p.lastHeaders["anthropic-version"])
            val body = JSONObject(p.lastBody)
            assertTrue(body.getBoolean("stream"))
            assertFalse(body.has("temperature"))
            assertFalse(body.has("thinking"))
            assertTrue(body.getJSONArray("tools").getJSONObject(0).getBoolean("eager_input_streaming"))
            val msgs = body.getJSONArray("messages")
            // The earlier assistant content is sent back exactly, thinking block and signature included.
            assertEquals("S0", msgs.getJSONObject(1).getJSONArray("content").getJSONObject(0).getString("signature"))
            // Both results in one user message, the failed one marked.
            val results = msgs.getJSONObject(2).getJSONArray("content")
            assertEquals(2, results.length())
            assertTrue(results.getJSONObject(1).getBoolean("is_error"))

            assertEquals("Let me look.", t.text)
            assertEquals("Let me look.", streamed.toString())
            assertEquals("tool_use", t.stop)
            assertEquals("notes/a.md", t.calls.single().input.getString("path"))
            assertNull(t.calls.single().badInput)
            assertEquals(1200L, t.usage!!.input)
            assertEquals(42L, t.usage!!.output)
            assertEquals(300L, t.usage!!.cacheRead)
            assertEquals("SIG123", t.raw!!.getJSONObject(0).getString("signature"))
        }
    }

    @Test fun `a cut tool input is flagged, a refusal is reported`() {
        val acc = AnthropicClient.StreamAccumulator {}
        acc.feed("""{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t","name":"write_file","input":{}}}""")
        acc.feed("""{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\"path\": \"a"}}""")
        acc.feed("""{"type":"content_block_stop","index":0}""")
        acc.feed("""{"type":"message_delta","delta":{"stop_reason":"max_tokens"},"usage":{"output_tokens":5}}""")
        val t = acc.result()
        assertEquals("{\"path\": \"a", t.calls.single().badInput)
        assertFalse(t.raw!!.getJSONObject(0).has("__bad_input"))

        val r = AnthropicClient.StreamAccumulator {}
        r.feed("""{"type":"message_delta","delta":{"stop_reason":"refusal","stop_details":{"type":"refusal","category":"cyber","explanation":"not allowed"}}}""")
        val rt = r.result()
        assertEquals("refusal", rt.stop)
        assertEquals("not allowed", rt.refusal)
    }

    @Test fun `a provider error says what happened without echoing the key`() {
        FakeProvider(401, "application/json", """{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}""").use { p ->
            try {
                AnthropicClient("claude-opus-5-5", { fakeKey }, p.url).turn("s", listOf(Msg.User("x")), emptyList(), {}, { false })
                throw AssertionError()
            } catch (e: ModelError) {
                assertEquals(401, e.status)
                assertTrue(e.message!!.startsWith("the provider refused the key"))
                assertFalse(e.message!!.contains(fakeKey))
            }
        }
    }

    @Test fun `openai-compatible request and stream`() {
        val stream = listOf(
            """{"choices":[{"index":0,"delta":{"role":"assistant","content":"Hi "}}]}""",
            """{"choices":[{"index":0,"delta":{"content":"there"}}]}""",
            """{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read_file","arguments":"{\"path\":"}}]}}]}""",
            """{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\"a.md\"}"}}]}}]}""",
            """{"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}""",
            """{"choices":[],"usage":{"prompt_tokens":50,"completion_tokens":7}}""",
            "[DONE]",
        ).joinToString("") { "data: $it\n\n" }
        FakeProvider(200, "text/event-stream", stream).use { p ->
            val c = OpenAiClient("gpt-x", { "sk-test-FAKE" }, p.url + "/v1", "compatible")
            val history = listOf(Msg.User("q"), Msg.Assistant("", listOf(ToolCall("call_0", "list_files", JSONObject()))), Msg.Results(listOf(ToolOutcome("call_0", "list_files", "a.md", false))))
            val t = c.turn("sys", history, listOf(Tools.readFile.spec()), {}, { false })
            assertEquals("/v1/chat/completions", p.lastPath)
            assertEquals("Bearer sk-test-FAKE", p.lastHeaders["authorization"])
            val msgs = JSONObject(p.lastBody).getJSONArray("messages")
            assertEquals("system", msgs.getJSONObject(0).getString("role"))
            assertEquals("call_0", msgs.getJSONObject(2).getJSONArray("tool_calls").getJSONObject(0).getString("id"))
            assertEquals("tool", msgs.getJSONObject(3).getString("role"))
            assertEquals("Hi there", t.text)
            assertEquals("tool_use", t.stop)
            assertEquals("a.md", t.calls.single().input.getString("path"))
            assertEquals(50L, t.usage!!.input)
        }
    }

    @Test fun `the thinking of an openai-compatible model goes back to that model, in the field it came in`() {
        val stream = listOf(
            """{"choices":[{"delta":{"reasoning_content":"look "}}]}""",
            """{"choices":[{"delta":{"reasoning_content":"first"}}]}""",
            """{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_file","arguments":"{}"}}]}}]}""",
            """{"choices":[],"usage":{"prompt_tokens":50,"completion_tokens":7,"prompt_cache_hit_tokens":40}}""",
        ).joinToString("") { "data: $it\n\n" }
        FakeProvider(200, "text/event-stream", stream).use { p ->
            val c = OpenAiClient("think-1", { "sk-test-FAKE" }, p.url + "/v1", "compatible")
            val t = c.turn("sys", listOf(Msg.User("q")), emptyList(), {}, { false })
            assertEquals(40L, t.usage!!.cacheRead)
            val history = listOf(Msg.User("q"), Msg.Assistant("", t.calls, t.raw, "compatible"), Msg.Results(listOf(ToolOutcome("call_1", "read_file", "a", false))))
            fun sent(client: OpenAiClient) = client.requestBody("sys", history, emptyList()).getJSONArray("messages").getJSONObject(2)
            assertEquals("look first", sent(c).getString("reasoning_content"))
            assertFalse(sent(OpenAiClient("other", { "k" }, p.url, "compatible")).has("reasoning_content"))
            assertFalse(sent(OpenAiClient("think-1", { "k" }, p.url, "another")).has("reasoning_content"))
        }
        // A service that does not know the field, and one that insists on it: said once, then remembered.
        for ((text, has) in listOf("property reasoning_content is unsupported" to false, "The reasoning_content must be passed back" to true)) {
            FakeProvider(400, "application/json", """{"error":{"message":"$text"}}""").use { p ->
                val c = OpenAiClient("think-1", { "k" }, p.url + "/v1", "compatible")
                val history = listOf(Msg.User("q"), Msg.Assistant("", listOf(ToolCall("call_1", "read_file", JSONObject()))), Msg.Results(listOf(ToolOutcome("call_1", "read_file", "a", false))))
                try { c.turn("sys", history, emptyList(), {}, { false }) } catch (_: ModelError) {}
                assertEquals(has, JSONObject(p.lastBody).getJSONArray("messages").getJSONObject(2).has("reasoning_content"))
            }
        }
    }

    @Test fun `prices are known for listed models only`() {
        assertEquals(4.0 + 20.0, Pricing.cost("claude-opus-5-5", Usage(1_000_000, 1_000_000))!!, 1e-9)
        assertEquals(50_000 * 0.10 * 0.1 / 1e6, Pricing.cost("claude-haiku-5-5", Usage(0, 0, cacheRead = 50_000))!!, 1e-12)
        assertEquals(0.50, Pricing.cost("claude-haiku-5-5", Usage(1_000_000, 0))!!, 1e-9)
        assertNull(Pricing.cost("gpt-4o-mini", Usage(1, 1)))
        assertNull(Pricing.cost("claude-opus-5-5", null))
    }
}
