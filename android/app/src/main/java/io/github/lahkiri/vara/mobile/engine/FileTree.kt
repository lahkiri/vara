package io.github.lahkiri.vara.mobile.engine

import io.github.lahkiri.vara.mobile.ui.FileEntry
import java.io.File
import java.nio.file.Files
import java.time.Instant

/**
 * Browsing a session's folder one level at a time (the Files screen). Every path is relative to [root] and is
 * checked here: no absolute path, no "..", no link followed, nothing outside the folder. Pure file work, tested on
 * the computer.
 */
class FileTree(root: File) {
    val root: File = root.canonicalFile

    /** The file or folder at [rel] ("" is the folder itself), or null when it is outside, a link, or missing. */
    fun at(rel: String): File? {
        val p = rel.trim().replace('\\', '/').trim('/')
        if (p.isEmpty()) return root.takeIf { it.isDirectory }
        if (p.contains('\u0000') || p.split('/').any { it == ".." || it == "." || it.isEmpty() || hidden(it) }) return null
        val f = File(root, p)
        var cur: File? = f
        while (cur != null && cur != root) {
            if (Files.isSymbolicLink(cur.toPath())) return null
            cur = cur.parentFile
        }
        val canon = f.canonicalFile
        if (!canon.path.startsWith(root.path + File.separator) || !canon.exists()) return null
        return canon
    }

    private fun rel(f: File): String = f.path.removePrefix(root.path).trimStart(File.separatorChar).replace(File.separatorChar, '/')

    private fun entry(f: File): FileEntry = FileEntry(
        rel(f), if (f.isFile) f.length() else 0, Instant.ofEpochMilli(f.lastModified()).toString(), f.isDirectory,
        if (f.isDirectory) (f.list()?.size ?: 0) else -1,
    )

    /** What is directly inside the folder [rel]: folders first, then files, each by name. Links are left out. */
    fun list(rel: String): List<FileEntry> {
        val d = at(rel)?.takeIf { it.isDirectory } ?: return emptyList()
        return (d.listFiles() ?: return emptyList())
            .filter { !Files.isSymbolicLink(it.toPath()) && !hidden(it.name) }
            .sortedWith(compareBy<File>({ !it.isDirectory }, { it.name.lowercase() }))
            .map(::entry)
    }

    /** Files and folders whose name holds [query], anywhere below the folder (heavy build folders skipped). */
    fun search(query: String, limit: Int = 200): List<FileEntry> {
        val q = query.trim().lowercase()
        if (q.isEmpty()) return emptyList()
        val out = ArrayList<FileEntry>()
        root.walkTopDown().maxDepth(12)
            .onEnter { it == root || (!Files.isSymbolicLink(it.toPath()) && it.name !in HEAVY && !hidden(it.name)) }
            .forEach { f -> if (out.size < limit && f != root && !Files.isSymbolicLink(f.toPath()) && !hidden(f.name) && f.name.lowercase().contains(q)) out += entry(f) }
        return out.sortedWith(compareBy<FileEntry>({ !it.dir }, { it.path.lowercase() }))
    }

    /** The start of a text file (at most [max] bytes), or null when it looks binary. */
    fun text(rel: String, max: Int = 200_000): Text? {
        val f = at(rel)?.takeIf { it.isFile } ?: return null
        val buf = ByteArray(minOf(max.toLong(), f.length()).toInt())
        f.inputStream().use { input ->
            var n = 0
            while (n < buf.size) { val r = input.read(buf, n, buf.size - n); if (r < 0) break; n += r }
        }
        if (buf.take(8192).any { it == 0.toByte() }) return null
        return Text(String(buf, Charsets.UTF_8), f.length() > max)
    }

    data class Text(val text: String, val truncated: Boolean)

    companion object {
        /** Same rule as the computer's browser (src/server/file-tree.ts): dot-entries except project files, and key files. */
        private val DOT_ALLOWED = setOf(".github", ".gitignore", ".gitattributes", ".editorconfig", ".prettierrc", ".prettierignore", ".eslintrc", ".eslintrc.json", ".eslintrc.js", ".eslintrc.cjs", ".eslintignore", ".nvmrc", ".node-version", ".dockerignore", ".vscode", ".devcontainer", ".husky", ".changeset", ".storybook")
        private val SECRET_NAME = Regex("^(id_(rsa|dsa|ecdsa|ed25519)(\\.pub)?|.*\\.(pem|key|p12|pfx|jks|keystore|kdbx|ovpn)|credentials(\\.json)?|secrets?\\.(json|ya?ml|toml|env)|service[-_]account.*\\.json|known_hosts|authorized_keys|htpasswd|shadow)$", RegexOption.IGNORE_CASE)

        /** Never listed, searched, read, shared or saved from the Files screen. */
        fun hidden(name: String): Boolean = if (name.startsWith(".")) name.lowercase() !in DOT_ALLOWED else SECRET_NAME.matches(name)

        private val HEAVY = setOf("node_modules", ".git", "dist", "build", ".gradle", "__pycache__", "venv", ".venv", "target")
        private val IMAGE = setOf("png", "jpg", "jpeg", "gif", "webp", "bmp")
        private val VIDEO = setOf("mp4", "webm", "mkv", "mov", "3gp", "m4v")
        private val AUDIO = setOf("mp3", "m4a", "ogg", "wav", "flac", "aac", "opus")
        private val BINARY = setOf("pdf", "zip", "gz", "tgz", "xz", "7z", "rar", "apk", "jar", "so", "exe", "bin", "class", "dex", "woff", "woff2", "ttf", "otf", "ico", "sqlite", "db")

        /** image, video, audio, binary or text, from the name (a text file's content is still checked when opened). */
        fun kind(name: String): String {
            val ext = name.substringAfterLast('.', "").lowercase()
            return when (ext) {
                in IMAGE -> "image"
                in VIDEO -> "video"
                in AUDIO -> "audio"
                in BINARY -> "binary"
                else -> "text"
            }
        }

        /** 0 B, 812 B, 2.1 KB, 5.4 MB, 1.2 GB: Western digits, so sizes read the same in both languages. */
        fun size(bytes: Long): String = when {
            bytes < 1024 -> "$bytes B"
            bytes < 1024L * 1024 -> String.format(java.util.Locale.US, "%.1f KB", bytes / 1024.0)
            bytes < 1024L * 1024 * 1024 -> String.format(java.util.Locale.US, "%.1f MB", bytes / 1024.0 / 1024.0)
            else -> String.format(java.util.Locale.US, "%.1f GB", bytes / 1024.0 / 1024.0 / 1024.0)
        }

        /** The path as steps to tap back to: "" (the folder itself), then "src", "src/ui", ... */
        fun crumbs(rel: String): List<Pair<String, String>> {
            val parts = rel.trim('/').split('/').filter { it.isNotEmpty() }
            return parts.indices.map { i -> parts[i] to parts.take(i + 1).joinToString("/") }
        }

        /** The folder that holds [rel] ("" at the top). */
        fun parent(rel: String): String = rel.trim('/').substringBeforeLast('/', "")
    }
}
