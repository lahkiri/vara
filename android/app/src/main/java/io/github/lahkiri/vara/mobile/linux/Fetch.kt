package io.github.lahkiri.vara.mobile.linux

import java.io.File
import java.io.IOException
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Downloads over HTTPS only (redirects are followed only to HTTPS addresses), resumes a partial file, and keeps a
 * file only when its SHA-256 matches. A mismatch deletes the file: nothing unverified is ever unpacked or run.
 */
object Fetch {
    class BadHash(val expected: String, val actual: String) : IOException("the download's SHA-256 does not match: expected $expected, got $actual")

    fun text(url: String, max: Int = 2_000_000): String {
        val c = open(url, null)
        try {
            if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode} for $url")
            val s = InputStreamReader(c.inputStream, Charsets.UTF_8).use { it.readText() }
            if (s.length > max) throw IOException("answer too large from $url")
            return s
        } finally {
            c.disconnect()
        }
    }

    /** [dest] ends up complete and verified, or absent. [progress] gets (bytes so far, total or -1). */
    fun file(src: Source, dest: File, progress: (Long, Long) -> Unit = { _, _ -> }, cancelled: () -> Boolean = { false }) {
        if (dest.isFile && sha256(dest) == src.sha256.lowercase()) return
        dest.parentFile?.mkdirs()
        val part = File(dest.path + ".part")
        var have = if (part.isFile) part.length() else 0L
        val c = open(src.url, if (have > 0) "bytes=$have-" else null)
        try {
            val code = c.responseCode
            if (code == 200) have = 0 else if (code != 206) throw IOException("HTTP $code for ${src.url}")
            val total = c.getHeaderFieldLong("content-length", -1).let { if (it >= 0) it + have else -1 }
            java.io.FileOutputStream(part, have > 0).use { out ->
                c.inputStream.use { inp ->
                    val buf = ByteArray(64 * 1024)
                    var done = have
                    var last = 0L
                    while (true) {
                        if (cancelled()) throw IOException("cancelled")
                        val n = inp.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        done += n
                        if (done - last > 256 * 1024) { progress(done, total); last = done }
                    }
                    progress(done, total)
                }
            }
        } finally {
            c.disconnect()
        }
        val actual = sha256(part)
        if (actual != src.sha256.lowercase()) {
            part.delete()
            throw BadHash(src.sha256.lowercase(), actual)
        }
        if (dest.exists()) dest.delete()
        if (!part.renameTo(dest)) throw IOException("could not save ${dest.name}")
    }

    fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { inp ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = inp.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun open(url: String, range: String?): HttpURLConnection {
        var u = url
        repeat(6) {
            if (!u.startsWith("https://")) throw IOException("refusing a non-HTTPS address: $u")
            val c = URL(u).openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = 15_000
            c.readTimeout = 60_000
            c.setRequestProperty("user-agent", "vara-mobile")
            if (range != null) c.setRequestProperty("range", range)
            val code = c.responseCode
            if (code in 300..399) {
                val loc = c.getHeaderField("location") ?: throw IOException("redirect without a location from $u")
                c.disconnect()
                u = URL(URL(u), loc).toString()
                return@repeat
            }
            return c
        }
        throw IOException("too many redirects for $url")
    }
}
