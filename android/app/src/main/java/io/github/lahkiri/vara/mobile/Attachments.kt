package io.github.lahkiri.vara.mobile

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import java.io.File
import java.io.IOException
import java.util.UUID

/**
 * Files picked in the native composer, for every kind of session: this phone
 * (light engine), the Linux VARA on this phone, and the paired computer.
 * The same limits everywhere, matching the server: 500 MB per file, 20 per message. A file travels from the picker to
 * its place piece by piece, never whole in memory. An image over 5 MB is kept as a file. A stored file (video, zip, binary…) is
 * never sent to the model as media; the agent's tools get its path.
 */
data class PickedFile(val uri: String, val name: String, val size: Long, val mime: String?)

object Attachments {
    const val MAX_BYTES = 500L * 1024 * 1024
    /** Up to here a file is looked at whole (its text, its picture). */
    const val READ_WHOLE = 8L * 1024 * 1024
    const val MAX_IMAGE_BYTES = 5L * 1024 * 1024
    const val MAX_COUNT = 20
    const val MAX_TEXT_CHARS = 120_000

    /** Why these picks cannot go, in a code the UI turns into the user's language; null when they can. */
    fun refusal(picks: List<PickedFile>): String? = when {
        picks.size > MAX_COUNT -> "too_many"
        picks.any { it.size > MAX_BYTES } -> "too_big"
        picks.any { it.size == 0L } -> "empty"
        else -> null
    }

    fun safeName(name: String): String {
        val base = name.replace('\\', '/').substringAfterLast('/')
            .replace(Regex("[^\\p{L}\\p{N}._ -]"), "_").take(80)
        return base.ifBlank { "file" }
    }

    /** The real image type from the first bytes, or null. The picker's claim is never trusted. */
    fun sniffImage(b: ByteArray): String? = when {
        b.size >= 4 && b[0] == 0x89.toByte() && b[1] == 0x50.toByte() && b[2] == 0x4e.toByte() && b[3] == 0x47.toByte() -> "image/png"
        b.size >= 3 && b[0] == 0xff.toByte() && b[1] == 0xd8.toByte() && b[2] == 0xff.toByte() -> "image/jpeg"
        b.size >= 6 && String(b, 0, 4, Charsets.US_ASCII) == "GIF8" -> "image/gif"
        b.size >= 12 && String(b, 0, 4, Charsets.US_ASCII) == "RIFF" && String(b, 8, 4, Charsets.US_ASCII) == "WEBP" -> "image/webp"
        else -> null
    }

    fun sniffBinary(b: ByteArray): String {
        fun at(off: Int, txt: String) = b.size >= off + txt.length && String(b, off, txt.length, Charsets.US_ASCII) == txt
        return when {
            b.size >= 4 && b[0] == 0x50.toByte() && b[1] == 0x4b.toByte() -> "application/zip"
            at(0, "%PDF") -> "application/pdf"
            at(4, "ftyp") -> if (at(8, "qt  ")) "video/quicktime" else "video/mp4"
            b.size >= 4 && b[0] == 0x1a.toByte() && b[1] == 0x45.toByte() && b[2] == 0xdf.toByte() && b[3] == 0xa3.toByte() -> "video/webm"
            at(0, "RIFF") && at(8, "AVI ") -> "video/x-msvideo"
            at(0, "RIFF") && at(8, "WAVE") -> "audio/wav"
            at(0, "OggS") -> "audio/ogg"
            at(0, "ID3") -> "audio/mpeg"
            b.size >= 2 && b[0] == 0x1f.toByte() && b[1] == 0x8b.toByte() -> "application/gzip"
            else -> "application/octet-stream"
        }
    }

    /** Models known to accept image input. Unknown models are not guessed at: the image is stored, not sent. */
    fun visionLikely(model: String): Boolean {
        val m = model.lowercase()
        return listOf("claude", "gpt-4o", "gpt-4.1", "gpt-5", "gpt-6", "gemini", "qwen2.5-vl", "qwen2-vl", "llama3.2-vision", "llava", "pixtral", "vision").any { it in m } &&
            !listOf("claude-3-haiku", "gpt-4o-mini-tts").any { it in m }
    }

    /**
     * What the chat bubble shows for a message with attachments: the typed words plus one
     * line per attached file name — never the raw markers, file bodies or stored paths.
     */
    fun displayText(content: String): String {
        val names = ArrayList<String>()
        for (m in Regex("<image id=\"[a-f0-9]{16}\\.(?:png|jpg|gif|webp)\"(?: name=\"([^\"<>]{0,120})\")?/>").findAll(content)) names += m.groupValues[1].ifEmpty { "image" }
        for (m in Regex("<attachment id=\"[a-f0-9]{16}\\.[a-z0-9]{1,10}\"(?: name=\"([^\"<>]{0,120})\")?").findAll(content)) names += m.groupValues[1].ifEmpty { "file" }
        for (m in Regex("<file (?:name|path)=\"([^\"]{1,200})\"").findAll(content)) names += m.groupValues[1]
        for (m in Regex("\\[attached (?:image|file) \"([^\"]{1,120})\"").findAll(content)) names += m.groupValues[1]
        var text = content.substringBefore("\n\n[attached files]")
        text = text.replace(Regex("(?s)<file (?:name|path)=\"[^\"]*\"[^>]*>.*?</file>"), "").trim()
        text = text.replace(Regex("\\[attached (?:image|file) [^\\]]*\\]"), "").trim()
        text = text.replace(Regex("\\[the same file is saved at [^\\]]*\\]"), "").trim()
        // The host's own words for a message that was only files.
        if (names.isNotEmpty() && text == "(see the attached files)") text = ""
        val lines = names.distinct().map { "• $it" }
        return listOf(text).filter { it.isNotEmpty() }.plus(lines).joinToString("\n").ifEmpty { content }
    }

    /** A message as its writer sees it at once: the words, then a line for each file sent with it. Never an empty bubble. */
    fun withNames(text: String, names: List<String>): String = (listOf(text).filter { it.isNotBlank() } + names.map { "• $it" }).joinToString("\n")

    fun sizeLabel(bytes: Long): String = when {
        bytes < 1024 -> "$bytes B"
        bytes < 1024 * 1024 -> "${bytes / 1024} KB"
        else -> String.format(java.util.Locale.US, "%.1f MB", bytes / 1024.0 / 1024.0)
    }
}

/** A file on its way to a host: opened again for a second try, written piece by piece. */
class Upload(val name: String, val size: Long, val open: () -> java.io.InputStream) {
    /** Writes it as the body of [c] and stops at the limit, even when the provider lied about the size. */
    fun sendTo(c: java.net.HttpURLConnection) {
        if (size > 0) c.setFixedLengthStreamingMode(size) else c.setChunkedStreamingMode(64 * 1024)
        open().use { from -> c.outputStream.use { to -> copy(from, to, name) } }
    }

    companion object {
        fun copy(from: java.io.InputStream, to: java.io.OutputStream, name: String): Long {
            val buf = ByteArray(64 * 1024)
            var n = 0L
            while (true) {
                val k = from.read(buf)
                if (k < 0) break
                n += k
                if (n > Attachments.MAX_BYTES) throw IOException("$name: larger than ${Attachments.MAX_BYTES / 1024 / 1024} MB")
                to.write(buf, 0, k)
            }
            if (n == 0L) throw IOException("$name: the file is empty")
            return n
        }
    }
}

/** Reading a picked document through the content resolver. All calls belong on a background thread. */
object AttachmentIO {
    fun describe(ctx: Context, uri: Uri): PickedFile {
        var name = "file"
        var size = -1L
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val si = c.getColumnIndex(OpenableColumns.SIZE)
                if (ni >= 0 && !c.isNull(ni)) name = c.getString(ni) ?: name
                if (si >= 0 && !c.isNull(si)) size = c.getLong(si)
            }
        }
        return PickedFile(uri.toString(), Attachments.safeName(name), size, ctx.contentResolver.getType(uri))
    }

    /** The picked file, opened. [Upload.size] is -1 when the provider does not say. */
    fun open(ctx: Context, pick: PickedFile): Upload {
        if (pick.size > Attachments.MAX_BYTES) throw IOException("${pick.name}: larger than ${Attachments.MAX_BYTES / 1024 / 1024} MB")
        return Upload(pick.name, pick.size) { ctx.contentResolver.openInputStream(Uri.parse(pick.uri)) ?: throw IOException("${pick.name}: could not be opened") }
    }
}

/**
 * One attachment prepared for the phone's light engine: the file itself lives in the
 * session folder under `attachments/`, so list_files/read_file can reach it by that path.
 */
data class StoredAttachment(val name: String, val relPath: String, val mime: String, val size: Long, val image: Boolean)

object LightAttachments {
    /** Any size: a small file is looked at, a large one goes straight to its place in the session's folder. */
    fun store(workspaceRoot: File, up: Upload): Pair<StoredAttachment, String> {
        val clean = Attachments.safeName(up.name)
        val dir = File(workspaceRoot, "attachments").apply { mkdirs() }
        val part = File(dir, "${UUID.randomUUID()}.part")
        try {
            val size = up.open().use { from -> part.outputStream().use { to -> Upload.copy(from, to, clean) } }
            if (size <= Attachments.READ_WHOLE) return store(workspaceRoot, clean, part.readBytes())
            val head = part.inputStream().use { s -> ByteArray(64).also { s.read(it) } }
            val ext = clean.substringAfterLast('.', "").lowercase().takeIf { it.matches(Regex("[a-z0-9]{1,10}")) } ?: "bin"
            val file = File(dir, "${UUID.randomUUID().toString().replace("-", "").take(16)}.$ext")
            if (!part.renameTo(file)) throw IOException("$clean: could not be stored")
            val mime = Attachments.sniffImage(head) ?: Attachments.sniffBinary(head)
            val rel = "attachments/${file.name}"
            return StoredAttachment(clean, rel, mime, size, false) to "[attached file \"$clean\" ($mime, ${Attachments.sizeLabel(size)}) saved at $rel \u2014 it is too large to be shown to you. Do not claim to have seen or heard it.]"
        } finally {
            part.delete()
        }
    }

    /**
     * Store [bytes] in the session workspace and say, honestly, what the light agent can
     * do with it. Returns the stored record plus the note appended to the user's message.
     * Text is inlined (capped); an image is recorded for vision models; everything else
     * is a stored file only — no unzip, no video, no PDF extraction on the light engine.
     */
    fun store(workspaceRoot: File, name: String, bytes: ByteArray): Pair<StoredAttachment, String> {
        val clean = Attachments.safeName(name)
        val imageMime = Attachments.sniffImage(bytes)
        val dir = File(workspaceRoot, "attachments").apply { mkdirs() }
        val ext = clean.substringAfterLast('.', "").lowercase().takeIf { it.matches(Regex("[a-z0-9]{1,10}")) } ?: "bin"
        val file = File(dir, "${UUID.randomUUID().toString().replace("-", "").take(16)}.$ext")
        file.writeBytes(bytes)
        val rel = "attachments/${file.name}"
        if (imageMime != null && bytes.size <= Attachments.MAX_IMAGE_BYTES) {
            return StoredAttachment(clean, rel, imageMime, bytes.size.toLong(), true) to
                "[attached image \"$clean\" saved at $rel (${Attachments.sizeLabel(bytes.size.toLong())})]"
        }
        val isText = !bytes.contains(0) && Attachments.sniffBinary(bytes) == "application/octet-stream" &&
            !String(bytes.take(64).toByteArray(), Charsets.UTF_8).trimStart().let { it.startsWith("<svg", true) || it.startsWith("<?xml", true) }
        if (isText) {
            val text = String(bytes, Charsets.UTF_8)
            val clipped = text.take(Attachments.MAX_TEXT_CHARS)
            val note = if (text.length > clipped.length) " note=\"first ${Attachments.MAX_TEXT_CHARS} of ${text.length} characters\"" else ""
            val body = clipped.replace(Regex("(?i)</file>"), "<\\\\/file>")
            return StoredAttachment(clean, rel, "text/plain", bytes.size.toLong(), false) to
                "<file name=\"$clean\"$note>\n$body\n</file>\n[the same file is saved at $rel]"
        }
        val mime = Attachments.sniffBinary(bytes)
        return StoredAttachment(clean, rel, mime, bytes.size.toLong(), false) to
            "[attached file \"$clean\" ($mime, ${Attachments.sizeLabel(bytes.size.toLong())}) saved at $rel — it was not sent to you as media. " +
            "This light engine can only list and read text files, so it cannot unzip, play, watch or extract it; " +
            "say so plainly and suggest continuing on Linux or the computer for that. Do not claim to have seen or heard it.]"
    }
}
