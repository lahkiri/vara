package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.engine.FileTree
import io.github.lahkiri.vara.mobile.ui.FileEntry
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URLEncoder

/**
 * Where the Files screen reads from: the session's folder on this phone (or in its Linux), or the working folder
 * of a computer session through the host (GET /api/sessions/:id/tree, owner only). Every call may block: run it
 * off the main thread.
 */
interface FileSource {
    fun list(dir: String): List<FileEntry>
    fun search(query: String): List<FileEntry>
    /** The start of a text file, or null when it is binary or gone. */
    fun text(path: String): FileTree.Text?
    /** A file on this phone holding the bytes: the file itself, or a copy fetched into [cache]. */
    fun file(path: String, cache: File): File?
}

class LocalFiles(private val tree: FileTree) : FileSource {
    override fun list(dir: String) = tree.list(dir)
    override fun search(query: String) = tree.search(query)
    override fun text(path: String) = tree.text(path)
    override fun file(path: String, cache: File): File? = tree.at(path)?.takeIf { it.isFile }
}

class RemoteFiles(private val client: HostClient, private val sessionId: String) : FileSource {
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")
    private val base get() = "/api/sessions/${enc(sessionId)}"

    override fun list(dir: String) = entries(JSONObject(client.call("GET", "$base/tree?path=${enc(dir)}")).optJSONArray("entries"))
    override fun search(query: String) = if (query.isBlank()) emptyList() else entries(JSONObject(client.call("GET", "$base/tree?q=${enc(query.trim())}")).optJSONArray("entries"))

    override fun text(path: String): FileTree.Text? {
        val j = JSONObject(client.call("GET", "$base/tree-file?path=${enc(path)}"))
        return if (j.optBoolean("binary")) null else FileTree.Text(j.optString("text"), j.optBoolean("truncated"))
    }

    override fun file(path: String, cache: File): File? {
        val name = path.substringAfterLast('/').replace(Regex("[^A-Za-z0-9._ -]"), "_").ifBlank { "file" }
        val dest = File(File(cache, "remote").apply { deleteRecursively(); mkdirs() }, name)
        client.download("$base/tree-file/raw?path=${enc(path)}", dest, MAX_BYTES)
        return dest
    }

    companion object {
        const val MAX_BYTES = 200L * 1024 * 1024

        /** The host's entries as the screen's rows; anything malformed is skipped, never shown half-read. */
        fun entries(a: JSONArray?): List<FileEntry> {
            if (a == null) return emptyList()
            return (0 until a.length()).mapNotNull { i ->
                val o = a.optJSONObject(i) ?: return@mapNotNull null
                val path = o.optString("path").takeIf { it.isNotBlank() && !it.startsWith("/") && it.split('/').none { p -> p == ".." || io.github.lahkiri.vara.mobile.engine.FileTree.hidden(p) } } ?: return@mapNotNull null
                FileEntry(path, o.optLong("size"), o.optString("modified"), o.optBoolean("dir"), o.optInt("items", -1))
            }
        }
    }
}
