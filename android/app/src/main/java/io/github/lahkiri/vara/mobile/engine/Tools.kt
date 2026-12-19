package io.github.lahkiri.vara.mobile.engine

import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URI
import java.nio.file.Files

/**
 * The closed tool list of the phone's agent (spec §6.4). Each tool says what kind of act it is; the engine
 * decides what may run (plan mode, approvals) and enforces it here, where the act happens — not in the UI.
 * Not here, on purpose: running code, a shell, git/npm, the local network, anything outside the session folder.
 */
enum class Kind { READ, WRITE, NETWORK, MEMORY, ASK }

class ToolError(message: String) : Exception(message)

/** A session's folder. Every path the model gives is resolved inside it or refused. */
class Workspace(root: File) {
    val root: File = root.also { it.mkdirs() }.canonicalFile

    fun resolve(path: String): File {
        val p = path.trim().replace('\\', '/')
        if (p.isEmpty()) throw ToolError("empty path")
        if (p.startsWith("/") || p.startsWith("~") || Regex("^[A-Za-z]:").containsMatchIn(p)) throw ToolError("use a path inside the session folder, not an absolute one: $path")
        if (p.split('/').any { it == ".." }) throw ToolError("“..” is not allowed in paths: $path")
        if (p.contains('\u0000')) throw ToolError("bad path")
        val f = File(root, p)
        // A link inside the folder could point anywhere: no part of the path may be one.
        var cur: File? = f
        while (cur != null && cur != root) {
            if (Files.isSymbolicLink(cur.toPath())) throw ToolError("links are not followed: $path")
            cur = cur.parentFile
        }
        val canon = f.canonicalFile
        if (canon != root && !canon.path.startsWith(root.path + File.separator)) throw ToolError("outside the session folder: $path")
        return canon
    }

    fun rel(f: File): String = f.canonicalFile.path.removePrefix(root.path).trimStart(File.separatorChar).replace(File.separatorChar, '/')

    fun list(): List<File> = root.walkTopDown().onEnter { !Files.isSymbolicLink(it.toPath()) }.filter { it != root && !Files.isSymbolicLink(it.toPath()) }.sortedBy { rel(it) }.toList()
}

/** Who may be fetched: public HTTPS/HTTP hosts only. Loopback, LAN, link-local and carrier-NAT ranges are refused. */
object WebPolicy {
    fun isPublic(a: InetAddress): Boolean {
        if (a.isLoopbackAddress || a.isAnyLocalAddress || a.isLinkLocalAddress || a.isSiteLocalAddress || a.isMulticastAddress) return false
        val b = a.address
        if (a is Inet4Address) {
            val x = b[0].toInt() and 0xff
            val y = b[1].toInt() and 0xff
            if (x == 0 || x == 10 || x == 127) return false
            if (x == 100 && y in 64..127) return false // carrier-grade NAT
            if (x == 169 && y == 254) return false
            if (x == 172 && y in 16..31) return false
            if (x == 192 && y == 168) return false
            if (x >= 224) return false
        }
        if (a is Inet6Address) {
            val x = b[0].toInt() and 0xff
            if (x and 0xfe == 0xfc) return false // unique local fc00::/7
            if (a.isIPv4CompatibleAddress) return false
            // IPv4-mapped (::ffff:a.b.c.d): judge the IPv4 address.
            if (b.take(10).all { it.toInt() == 0 } && (b[10].toInt() and 0xff) == 0xff && (b[11].toInt() and 0xff) == 0xff) {
                return isPublic(InetAddress.getByAddress(b.copyOfRange(12, 16)))
            }
        }
        return true
    }

    /** Returns the host if the URL may be fetched; throws with the reason otherwise. */
    fun check(url: String, resolve: (String) -> Array<InetAddress> = { InetAddress.getAllByName(it) }): String {
        val u = try { URI(url) } catch (_: Exception) { throw ToolError("not a valid address: $url") }
        val scheme = u.scheme?.lowercase()
        if (scheme != "https" && scheme != "http") throw ToolError("only http and https addresses can be fetched")
        if (u.userInfo != null) throw ToolError("addresses with a user name or password are not fetched")
        val host = u.host?.lowercase()?.trimEnd('.') ?: throw ToolError("no host in $url")
        if (host == "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan") || !host.contains('.') && !host.contains(':')) throw ToolError("local network addresses are not fetched from the phone: $host")
        val addrs = try { resolve(host) } catch (_: Exception) { throw ToolError("cannot find $host") }
        if (addrs.isEmpty() || addrs.any { !isPublic(it) }) throw ToolError("$host points to a private or local network address; the phone agent only fetches public sites")
        return host
    }
}

interface Fetcher {
    /** status, content type, body (already limited). */
    fun get(url: String): Triple<Int, String, String>
}

/** Plain GET, redirects followed by hand (at most 3) so every hop passes the policy again. */
class HttpFetcher(private val maxBytes: Int = 1_000_000) : Fetcher {
    override fun get(url: String): Triple<Int, String, String> {
        var at = url
        repeat(4) {
            WebPolicy.check(at)
            val c = URI(at).toURL().openConnection() as HttpURLConnection
            try {
                c.instanceFollowRedirects = false
                c.connectTimeout = 10_000
                c.readTimeout = 20_000
                c.setRequestProperty("user-agent", "VARA-mobile")
                val st = c.responseCode
                if (st in 300..399) {
                    val loc = c.getHeaderField("location") ?: throw ToolError("redirect without a location")
                    at = URI(at).resolve(loc).toString()
                    return@repeat
                }
                val stream = if (st >= 400) c.errorStream else c.inputStream
                val bytes = stream?.use { s ->
                    val out = java.io.ByteArrayOutputStream()
                    val buf = ByteArray(8192)
                    while (out.size() < maxBytes) {
                        val n = s.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, minOf(n, maxBytes - out.size()))
                    }
                    out.toByteArray()
                } ?: ByteArray(0)
                return Triple(st, c.contentType ?: "", String(bytes, Charsets.UTF_8))
            } finally {
                c.disconnect()
            }
        }
        throw ToolError("too many redirects")
    }
}

/** What a tool needs from the session it runs in. */
class ToolContext(val ws: Workspace, val memory: File, val fetcher: Fetcher)

abstract class Tool(val name: String, val kind: Kind, val description: String, val schema: JSONObject) {
    fun spec() = ToolSpec(name, description, schema)
    /** Short line for the UI and the approval title. */
    abstract fun summary(input: JSONObject): String
    /** The exact thing to approve: the content, the change, the URL. */
    open fun detail(ctx: ToolContext, input: JSONObject): String = summary(input)
    abstract fun run(ctx: ToolContext, input: JSONObject): String
}

private fun schema(required: List<String>, vararg props: Pair<String, String>): JSONObject {
    val p = JSONObject()
    for ((k, desc) in props) {
        val type = when {
            desc.startsWith("int:") -> "integer"
            desc.startsWith("bool:") -> "boolean"
            else -> "string"
        }
        p.put(k, Json.obj("type" to type, "description" to desc.substringAfter(':')))
    }
    return Json.obj("type" to "object", "properties" to p, "required" to Json.arr(required), "additionalProperties" to false)
}

private fun JSONObject.str(k: String): String {
    if (!has(k) || isNull(k)) throw ToolError("missing “$k”")
    val v = get(k)
    if (v !is String) throw ToolError("“$k” must be text")
    return v
}

object Tools {
    const val MAX_WRITE = 1_000_000
    const val MAX_READ = 200_000

    val listFiles = object : Tool("list_files", Kind.READ, "List the files in the session folder (or a sub-folder), with sizes.", schema(emptyList(), "path" to "s:sub-folder, relative; empty for all")) {
        override fun summary(input: JSONObject) = input.optString("path").ifEmpty { "." }
        override fun run(ctx: ToolContext, input: JSONObject): String {
            val base = input.optString("path").takeIf { it.isNotBlank() && it != "." }?.let { ctx.ws.resolve(it) } ?: ctx.ws.root
            if (!base.isDirectory) throw ToolError("no such folder: ${input.optString("path")}")
            val files = base.walkTopDown().onEnter { !Files.isSymbolicLink(it.toPath()) }.filter { it.isFile }.take(500).toList()
            if (files.isEmpty()) return "(no files)"
            return files.joinToString("\n") { "${ctx.ws.rel(it)}  ${it.length()} B" } + if (files.size == 500) "\n… (first 500 shown)" else ""
        }
    }

    val readFile = object : Tool("read_file", Kind.READ, "Read a text file from the session folder.", schema(listOf("path"), "path" to "s:file path, relative to the session folder")) {
        override fun summary(input: JSONObject) = input.optString("path")
        override fun run(ctx: ToolContext, input: JSONObject): String {
            val f = ctx.ws.resolve(input.str("path"))
            if (!f.isFile) throw ToolError("no such file: ${input.str("path")}")
            val bytes = f.readBytes()
            val text = String(bytes, 0, minOf(bytes.size, MAX_READ), Charsets.UTF_8)
            return if (bytes.size > MAX_READ) "$text\n… (cut at $MAX_READ of ${bytes.size} bytes)" else text
        }
    }

    val writeFile = object : Tool("write_file", Kind.WRITE, "Create or replace a text file in the session folder.", schema(listOf("path", "content"), "path" to "s:file path, relative", "content" to "s:the whole new content")) {
        override fun summary(input: JSONObject) = input.optString("path")
        override fun detail(ctx: ToolContext, input: JSONObject): String {
            val path = input.optString("path")
            val existed = try { ctx.ws.resolve(path).isFile } catch (_: ToolError) { false }
            return (if (existed) "replace $path\n" else "create $path\n") + input.optString("content")
        }
        override fun run(ctx: ToolContext, input: JSONObject): String {
            val content = input.str("content")
            if (content.toByteArray().size > MAX_WRITE) throw ToolError("too large: files up to 1 MB")
            val f = ctx.ws.resolve(input.str("path"))
            if (f.isDirectory) throw ToolError("that is a folder")
            f.parentFile?.mkdirs()
            f.writeText(content)
            return "wrote ${ctx.ws.rel(f)} (${content.toByteArray().size} bytes)"
        }
    }

    val editFile = object : Tool("edit_file", Kind.WRITE, "Replace exact text in a file. old_text must appear exactly once unless replace_all is true.", schema(listOf("path", "old_text", "new_text"), "path" to "s:file path, relative", "old_text" to "s:text to find, exactly", "new_text" to "s:replacement", "replace_all" to "bool:replace every occurrence")) {
        override fun summary(input: JSONObject) = input.optString("path")
        override fun detail(ctx: ToolContext, input: JSONObject): String =
            input.optString("path") + "\n" + input.optString("old_text").lines().joinToString("\n") { "- $it" } + "\n" + input.optString("new_text").lines().joinToString("\n") { "+ $it" }
        override fun run(ctx: ToolContext, input: JSONObject): String {
            val f = ctx.ws.resolve(input.str("path"))
            if (!f.isFile) throw ToolError("no such file: ${input.str("path")}")
            val old = input.str("old_text")
            if (old.isEmpty()) throw ToolError("old_text is empty")
            val text = f.readText()
            val count = occurrences(text, old)
            if (count == 0) throw ToolError("old_text was not found in the file")
            val all = input.optBoolean("replace_all")
            if (count > 1 && !all) throw ToolError("old_text appears $count times; give more context or set replace_all")
            val out = if (all) text.replace(old, input.str("new_text")) else text.replaceFirst(old, input.str("new_text"))
            if (out.toByteArray().size > MAX_WRITE) throw ToolError("too large: files up to 1 MB")
            f.writeText(out)
            return "edited ${ctx.ws.rel(f)} ($count change${if (count > 1) "s" else ""})"
        }
    }

    val deleteFile = object : Tool("delete_file", Kind.WRITE, "Delete a file from the session folder.", schema(listOf("path"), "path" to "s:file path, relative")) {
        override fun summary(input: JSONObject) = input.optString("path")
        override fun detail(ctx: ToolContext, input: JSONObject) = "delete " + input.optString("path")
        override fun run(ctx: ToolContext, input: JSONObject): String {
            val f = ctx.ws.resolve(input.str("path"))
            if (!f.isFile) throw ToolError("no such file")
            f.delete()
            return "deleted ${input.str("path")}"
        }
    }

    val searchFiles = object : Tool("search_files", Kind.READ, "Search the text of files in the session folder. Plain text, case-insensitive. Returns path:line: text.", schema(listOf("query"), "query" to "s:text to look for", "path" to "s:sub-folder, optional")) {
        override fun summary(input: JSONObject) = "\"${input.optString("query")}\" ${input.optString("path")}".trim()
        override fun run(ctx: ToolContext, input: JSONObject): String {
            val q = input.str("query")
            if (q.isBlank()) throw ToolError("empty query")
            val base = input.optString("path").takeIf { it.isNotBlank() && it != "." }?.let { ctx.ws.resolve(it) } ?: ctx.ws.root
            val out = ArrayList<String>()
            for (f in base.walkTopDown().onEnter { !Files.isSymbolicLink(it.toPath()) }.filter { it.isFile && it.length() < 2_000_000 }) {
                f.useLines { lines -> lines.forEachIndexed { i, l -> if (out.size < 200 && l.contains(q, ignoreCase = true)) out += "${ctx.ws.rel(f)}:${i + 1}: ${l.take(240)}" } }
                if (out.size >= 200) break
            }
            return if (out.isEmpty()) "no matches" else out.joinToString("\n")
        }
    }

    val webFetch = object : Tool("web_fetch", Kind.NETWORK, "Fetch a public web page (http/https) and return its text. Private and local network addresses are refused.", schema(listOf("url"), "url" to "s:the full address")) {
        override fun summary(input: JSONObject) = input.optString("url")
        override fun detail(ctx: ToolContext, input: JSONObject) = "GET " + input.optString("url")
        override fun run(ctx: ToolContext, input: JSONObject): String {
            val url = input.str("url")
            WebPolicy.check(url)
            val (st, type, body) = ctx.fetcher.get(url)
            val text = if (type.contains("html", true) || body.trimStart().startsWith("<")) htmlText(body) else body
            return "HTTP $st\n" + text.take(40_000) + if (text.length > 40_000) "\n… (cut at 40000 characters)" else ""
        }
    }

    val remember = object : Tool("remember", Kind.MEMORY, "Save a short note that later phone sessions will see (preferences, facts about the user's projects).", schema(listOf("note"), "note" to "s:one short note")) {
        override fun summary(input: JSONObject) = input.optString("note").take(80)
        override fun run(ctx: ToolContext, input: JSONObject): String {
            val note = input.str("note").replace('\n', ' ').trim()
            if (note.isEmpty()) throw ToolError("empty note")
            if (note.length > 500) throw ToolError("keep notes under 500 characters")
            ctx.memory.parentFile?.mkdirs()
            val existing = if (ctx.memory.isFile) ctx.memory.readText() else ""
            if (existing.length > 20_000) throw ToolError("memory is full (20000 characters); the user can clear it in Settings")
            ctx.memory.appendText("- $note\n")
            return "saved"
        }
    }

    val askUser = object : Tool("ask_user", Kind.ASK, "Ask the user a question and stop until they answer. Use only when you cannot go on without them.", schema(listOf("question"), "question" to "s:the question")) {
        override fun summary(input: JSONObject) = input.optString("question")
        override fun run(ctx: ToolContext, input: JSONObject) = "The question is shown to the user. Their answer will arrive as their next message; end your turn now."
    }

    val all: List<Tool> = listOf(listFiles, readFile, searchFiles, writeFile, editFile, deleteFile, webFetch, remember, askUser)

    fun byName(n: String) = all.firstOrNull { it.name == n }

    /** Plan mode offers no tool that changes anything; build mode offers the whole closed list. */
    fun forMode(mode: String) = if (mode == "plan") all.filter { it.kind != Kind.WRITE } else all

    fun occurrences(text: String, needle: String): Int {
        var n = 0
        var i = text.indexOf(needle)
        while (i >= 0) {
            n++
            i = text.indexOf(needle, i + needle.length)
        }
        return n
    }

    fun htmlText(html: String): String = html
        .replace(Regex("(?is)<(script|style|noscript)[^>]*>.*?</\\1>"), " ")
        .replace(Regex("(?i)<br\\s*/?>|</p>|</div>|</li>|</h[1-6]>|</tr>"), "\n")
        .replace(Regex("<[^>]+>"), " ")
        .replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'")
        .replace(Regex("[ \\t]+"), " ")
        .replace(Regex("\\n\\s*\\n+"), "\n\n")
        .trim()
}

/** Secrets never reach the session log: the provider key itself, and anything shaped like a known key. */
class Scrubber(private val secrets: () -> List<String>) {
    private val shapes = listOf(
        Regex("sk-ant-[A-Za-z0-9_\\-]{16,}"),
        Regex("sk-(proj-)?[A-Za-z0-9_\\-]{20,}"),
        Regex("gh[pousr]_[A-Za-z0-9]{30,}"),
        Regex("AKIA[0-9A-Z]{16}"),
    )

    fun clean(s: String): String {
        var out = s
        for (k in secrets()) if (k.length >= 8) out = out.replace(k, "[secret]")
        for (r in shapes) out = r.replace(out, "[secret]")
        return out
    }
}
