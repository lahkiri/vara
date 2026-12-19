package io.github.lahkiri.vara.mobile.linux

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files
import java.nio.file.Paths
import java.nio.file.attribute.PosixFilePermission

/**
 * Unpacks a tar stream (already un-gzipped) into a folder: what a Linux distribution's root file system and Node.js
 * come in. Plain Kotlin, no `tar` program (Android 8 has none to rely on), and safe against a hostile archive:
 *
 * - no entry is written outside [dest]: absolute names, `..` and names that would pass through a symbolic link
 *   (a link to `/` inside the archive, then `link/etc/passwd`) are refused;
 * - symbolic links are created as they are (inside the environment proot reads them relative to its root);
 * - hard links become copies when the platform refuses them;
 * - permissions keep the owner's read/write/execute bits; owners and devices are ignored (proot fakes root).
 */
object Tar {
    class Refused(message: String) : IOException(message)

    data class Stats(var files: Int = 0, var dirs: Int = 0, var links: Int = 0, var bytes: Long = 0)

    /** [strip]: leading folders dropped from every name, like `tar --strip-components` (Node.js's archive has one). */
    fun extract(input: InputStream, dest: File, strip: Int = 0, onProgress: (Stats) -> Unit = {}): Stats {
        dest.mkdirs()
        val root = dest.canonicalFile
        val stats = Stats()
        val header = ByteArray(512)
        var longName: String? = null
        var longLink: String? = null
        var paxPath: String? = null
        var paxLink: String? = null
        val hardLinks = ArrayList<Pair<File, String>>()
        while (true) {
            if (!readFully(input, header)) break
            if (header.all { it == 0.toByte() }) break
            val type = header[156].toInt().toChar()
            val size = octal(header, 124, 12)
            val mode = octal(header, 100, 8).toInt()
            val rawName = paxPath ?: longName ?: name(header)
            val rawLink = paxLink ?: longLink ?: cstr(header, 157, 100)
            if (type == 'L' || type == 'K' || type == 'x' || type == 'g') {
                val data = readData(input, size)
                when (type) {
                    'L' -> longName = String(data, Charsets.UTF_8).trimEnd('\u0000')
                    'K' -> longLink = String(data, Charsets.UTF_8).trimEnd('\u0000')
                    'x' -> pax(data).let { paxPath = it["path"]; paxLink = it["linkpath"] }
                }
                continue
            }
            longName = null; longLink = null; paxPath = null; paxLink = null
            val rel = clean(rawName)?.let { dropLeading(it, strip) }
            if (rel == null) { skip(input, size); continue }
            val target = File(root, rel)
            inside(root, target.parentFile ?: root)
            when (type) {
                '5' -> { target.mkdirs(); perms(target, mode or 0b111_000_000); stats.dirs++ }
                '2' -> {
                    target.parentFile?.mkdirs()
                    if (target.exists() || Files.isSymbolicLink(target.toPath())) target.delete()
                    Files.createSymbolicLink(target.toPath(), Paths.get(rawLink))
                    stats.links++
                }
                '1' -> {
                    val from = clean(rawLink)?.let { dropLeading(it, strip) } ?: throw Refused("hard link to an unsafe path: $rawLink")
                    hardLinks += target to from
                }
                '0', '\u0000', '7' -> {
                    target.parentFile?.mkdirs()
                    if (Files.isSymbolicLink(target.toPath())) target.delete()
                    FileOutputStream(target).use { out -> copy(input, out, size) }
                    padding(input, size)
                    perms(target, mode)
                    stats.files++; stats.bytes += size
                    if (stats.files % 200 == 0) onProgress(stats)
                    continue
                }
                else -> {} // devices, fifos: not needed inside proot
            }
            skip(input, size)
        }
        for ((target, from) in hardLinks) {
            val src = File(root, from)
            inside(root, src.parentFile ?: root)
            target.parentFile?.mkdirs()
            if (target.exists()) target.delete()
            try {
                Files.createLink(target.toPath(), src.toPath())
            } catch (_: Exception) {
                if (src.isFile) src.copyTo(target, overwrite = true).also { if (src.canExecute()) it.setExecutable(true, true) }
            }
            stats.links++
        }
        onProgress(stats)
        return stats
    }

    private fun dropLeading(rel: String, n: Int): String? = if (n == 0) rel else rel.split('/').drop(n).joinToString("/").ifEmpty { null }

    /** A safe relative name, or null for "." itself; throws on anything that leaves the folder. */
    fun clean(name: String): String? {
        var n = name.replace('\\', '/')
        while (n.startsWith("./")) n = n.substring(2)
        if (n.isEmpty() || n == "." || n == "./") return null
        if (n.startsWith("/")) throw Refused("absolute path in archive: $name")
        val parts = n.split('/').filter { it.isNotEmpty() && it != "." }
        if (parts.any { it == ".." }) throw Refused("path leaves the folder: $name")
        return parts.joinToString("/").ifEmpty { null }
    }

    /** The real (link-resolved) folder an entry would be written into must still be inside [root]. */
    private fun inside(root: File, dir: File) {
        val real = dir.canonicalFile
        if (real != root && !real.path.startsWith(root.path + File.separator)) throw Refused("path passes through a link out of the folder: $dir")
    }

    private fun perms(f: File, mode: Int) {
        try {
            val p = HashSet<PosixFilePermission>()
            if (mode and 0b100_000_000 != 0) p += PosixFilePermission.OWNER_READ
            if (mode and 0b010_000_000 != 0) p += PosixFilePermission.OWNER_WRITE
            if (mode and 0b001_000_000 != 0) p += PosixFilePermission.OWNER_EXECUTE
            p += PosixFilePermission.OWNER_READ
            p += PosixFilePermission.OWNER_WRITE // the app must be able to update and remove what it unpacked
            Files.setPosixFilePermissions(f.toPath(), p)
        } catch (_: Exception) {
            if (mode and 0b001_001_001 != 0) f.setExecutable(true, true)
        }
    }

    private fun name(h: ByteArray): String {
        val n = cstr(h, 0, 100)
        val magic = cstr(h, 257, 6)
        val prefix = if (magic.startsWith("ustar")) cstr(h, 345, 155) else ""
        return if (prefix.isNotEmpty()) "$prefix/$n" else n
    }

    private fun cstr(b: ByteArray, off: Int, len: Int): String {
        var end = off
        while (end < off + len && b[end] != 0.toByte()) end++
        return String(b, off, end - off, Charsets.UTF_8)
    }

    private fun octal(b: ByteArray, off: Int, len: Int): Long {
        // GNU base-256 for sizes over 8 GB.
        if (b[off].toInt() and 0x80 != 0) {
            var v = 0L
            for (i in off + 1 until off + len) v = (v shl 8) or (b[i].toLong() and 0xff)
            return v
        }
        val s = cstr(b, off, len).trim()
        return if (s.isEmpty()) 0 else s.toLong(8)
    }

    private fun pax(data: ByteArray): Map<String, String> {
        val out = HashMap<String, String>()
        var i = 0
        val text = String(data, Charsets.UTF_8)
        while (i < text.length) {
            val sp = text.indexOf(' ', i)
            if (sp < 0) break
            val len = text.substring(i, sp).toIntOrNull() ?: break
            val rec = text.substring(sp + 1, minOf(text.length, i + len)).trimEnd('\n')
            val eq = rec.indexOf('=')
            if (eq > 0) out[rec.substring(0, eq)] = rec.substring(eq + 1)
            i += len
        }
        return out
    }

    private fun readFully(input: InputStream, buf: ByteArray): Boolean {
        var n = 0
        while (n < buf.size) {
            val r = input.read(buf, n, buf.size - n)
            if (r < 0) return if (n == 0) false else throw IOException("truncated archive")
            n += r
        }
        return true
    }

    private fun readData(input: InputStream, size: Long): ByteArray {
        if (size > 1_000_000) throw Refused("header record too large")
        val b = ByteArray(size.toInt())
        if (size > 0 && !readFully(input, b)) throw IOException("truncated archive")
        padding(input, size)
        return b
    }

    private fun copy(input: InputStream, out: java.io.OutputStream, size: Long) {
        val buf = ByteArray(64 * 1024)
        var left = size
        while (left > 0) {
            val r = input.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
            if (r < 0) throw IOException("truncated archive")
            out.write(buf, 0, r)
            left -= r
        }
    }

    private fun padding(input: InputStream, size: Long) {
        val pad = (512 - size % 512) % 512
        skipN(input, pad)
    }

    private fun skip(input: InputStream, size: Long) {
        skipN(input, size)
        padding(input, size)
    }

    private fun skipN(input: InputStream, n: Long) {
        var left = n
        val buf = ByteArray(8192)
        while (left > 0) {
            val r = input.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
            if (r < 0) throw IOException("truncated archive")
            left -= r
        }
    }
}
