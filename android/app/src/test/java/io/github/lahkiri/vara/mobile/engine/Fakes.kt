package io.github.lahkiri.vara.mobile.engine

import org.json.JSONObject
import java.io.File
import java.nio.file.Files

/** A model that answers from a script. It records what it was sent, so tests can check the history and tools. */
class ScriptedClient(override val model: String = "claude-haiku-5-5", private val script: MutableList<ModelTurn>) : ModelClient {
    override val provider = "anthropic"
    val seenHistories = ArrayList<List<Msg>>()
    val seenTools = ArrayList<List<String>>()
    val seenSystem = ArrayList<String>()

    override fun turn(system: String, history: List<Msg>, tools: List<ToolSpec>, onText: (String) -> Unit, cancelled: () -> Boolean): ModelTurn {
        seenHistories += history
        seenTools += tools.map { it.name }
        seenSystem += system
        val t = if (script.isEmpty()) ModelTurn("done", emptyList(), "end_turn", Usage(10, 5)) else script.removeAt(0)
        if (t.text.isNotEmpty()) onText(t.text)
        return t
    }
}

fun call(name: String, vararg kv: Pair<String, Any>) = ToolCall("tu_" + name + kv.hashCode(), name, JSONObject().apply { for ((k, v) in kv) put(k, v) })
fun calls(vararg c: ToolCall) = ModelTurn("", c.toList(), "tool_use", Usage(100, 20))
fun say(t: String) = ModelTurn(t, emptyList(), "end_turn", Usage(100, 20))

class FixedApprover(var answer: Boolean?, var decision: LocalApprovalDecision = LocalApprovalDecision()) : Approver {
    val asked = ArrayList<String>()
    override fun await(sessionId: String, approvalId: String, timeoutMs: Long, cancelled: () -> Boolean): LocalApprovalAnswer {
        asked += approvalId
        return LocalApprovalAnswer(answer, decision)
    }
}

class FakeFetcher(private val body: String = "<html><body><p>Hello <b>web</b></p><script>x()</script></body></html>") : Fetcher {
    val urls = ArrayList<String>()
    override fun get(url: String): Triple<Int, String, String> {
        urls += url
        return Triple(200, "text/html", body)
    }
}

fun tempDir(): File = Files.createTempDirectory("vara-engine").toFile()

/**
 * A local HTTP server answering every request with a canned body; records the last request for assertions.
 * Plain sockets: the Android unit-test classpath has no com.sun.net.httpserver.
 */
class FakeProvider(private val status: Int, private val contentType: String, private val body: String) : AutoCloseable {
    @Volatile var lastBody: String = ""
    @Volatile var lastHeaders: Map<String, String> = emptyMap()
    @Volatile var lastPath: String = ""
    private val server = java.net.ServerSocket(0, 50, java.net.InetAddress.getByName("127.0.0.1"))
    private val thread = Thread {
        while (!server.isClosed) {
            val s = try { server.accept() } catch (_: Exception) { break }
            s.use { sock ->
                val input = java.io.BufferedInputStream(sock.getInputStream())
                fun line(): String {
                    val b = java.io.ByteArrayOutputStream()
                    while (true) {
                        val c = input.read()
                        if (c < 0 || c == '\n'.code) break
                        if (c != '\r'.code) b.write(c)
                    }
                    return b.toString("UTF-8")
                }
                val request = line()
                lastPath = request.split(' ').getOrElse(1) { "" }.substringBefore('?')
                val headers = HashMap<String, String>()
                while (true) {
                    val l = line()
                    if (l.isEmpty()) break
                    headers[l.substringBefore(':').trim().lowercase()] = l.substringAfter(':').trim()
                }
                lastHeaders = headers
                val n = headers["content-length"]?.toIntOrNull() ?: 0
                val buf = ByteArray(n)
                var read = 0
                while (read < n) { val r = input.read(buf, read, n - read); if (r < 0) break; read += r }
                lastBody = String(buf, 0, read, Charsets.UTF_8)
                val bytes = body.toByteArray()
                val out = sock.getOutputStream()
                out.write("HTTP/1.1 $status X\r\ncontent-type: $contentType\r\ncontent-length: ${bytes.size}\r\nconnection: close\r\n\r\n".toByteArray())
                out.write(bytes)
                out.flush()
            }
        }
    }.apply { isDaemon = true; start() }
    val url get() = "http://127.0.0.1:${server.localPort}"
    override fun close() = server.close()
}
