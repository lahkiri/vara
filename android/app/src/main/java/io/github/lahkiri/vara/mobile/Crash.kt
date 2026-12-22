package io.github.lahkiri.vara.mobile

import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.time.Instant

/**
 * What the app writes when it dies by itself. Android shows no reason when an app closes on its own, and a
 * phone without adb (or its owner) has no way to see the stack: so the uncaught-exception handler writes one
 * small text file per crash into the app's own folder, the system then does its normal reporting, and
 * Settings → Diagnostics shows and clears the newest ones. Reading the file needs no special permission: it is
 * the app's own private folder, and it holds no user content — only the stack and the thread's name.
 */
object Crash {
    @Volatile private var dir: File? = null
    /** App version, Android version and phone model: without them a stack cannot be matched to a build. */
    @Volatile private var about: String = ""
    /** The newest files are kept; older ones are deleted so the folder stays small. */
    private const val KEEP = 5

    /** Arms the handler. Call once, before anything else that can fail, from [App.onCreate]. */
    fun install(d: File, about: String = "") {
        dir = d
        this.about = about
        val system = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            try { write(e, t?.name) } catch (_: Exception) { } // the recorder must never fail the crash itself
            system?.uncaughtException(t, e) // Android still does its own reporting and kills the process
        }
    }

    /** Only for tests: point the writer at another folder (null = not armed, nothing is written). */
    fun useDir(d: File?) { dir = d }

    /** Writes one crash file and keeps only the newest [KEEP]. Returns the file, or null when nothing was written. */
    fun write(e: Throwable, thread: String? = null): File? {
        val d = dir ?: return null
        return runCatching {
            d.mkdirs()
            val f = File(d, "crash-" + System.currentTimeMillis() + ".txt")
            val sw = StringWriter()
            e.printStackTrace(PrintWriter(sw))
            f.writeText(
                buildString {
                    append("at: ").append(Instant.now().toString()).append('\n')
                    append("thread: ").append(thread ?: "?").append('\n')
                    if (about.isNotEmpty()) append("build: ").append(about).append('\n')
                    append(sw)
                },
            )
            val files = d.listFiles { _, n -> n.startsWith("crash-") }?.sortedBy { it.name } ?: emptyList()
            // Delete only the files beyond the newest KEEP: the list is read-only, so a `while (size > KEEP)` loop
            // here would never end and the crashing thread would spin instead of dying.
            for (i in 0 until maxOf(0, files.size - KEEP)) files[i].delete()
            f
        }.getOrNull()
    }

    /** The stored crashes, newest first, as (name, full text) pairs; empty when the app closed cleanly. */
    fun all(): List<Pair<String, String>> {
        val d = dir ?: return emptyList()
        val files = d.listFiles { _, n -> n.startsWith("crash-") }?.sortedByDescending { it.name } ?: return emptyList()
        return files.mapNotNull { f -> runCatching { f.name.removePrefix("crash-").removeSuffix(".txt") to f.readText() }.getOrNull() }
    }

    /** The version of the app a report came from: "0.8.2-beta.54". */
    fun version(text: String): String? = Regex("^build: VARA (\\S+)", RegexOption.MULTILINE).find(text)?.groupValues?.get(1)

    /** Whether the newest report was written by a version of the app that is no longer installed. */
    fun older(current: String): String? = all().firstOrNull()?.second?.let(::version)?.takeIf { it != current }

    /** One short line for the Settings row: what threw, and when. */
    fun summary(): String? {
        val first = all().firstOrNull() ?: return null
        val what = first.second.lineSequence().firstOrNull { it.isNotBlank() && !it.startsWith("at:") && !it.startsWith("thread:") && !it.startsWith("build:") }?.trim()
        val whenMs = first.first.toLongOrNull()
        val whenText = whenMs?.let {
            java.time.Duration.between(java.time.Instant.ofEpochMilli(it), Instant.now()).let { d ->
                when {
                    d.toMinutes() < 1 -> "<1min"
                    d.toHours() < 1 -> "${d.toMinutes()}min"
                    d.toDays() < 1 -> "${d.toHours()}h"
                    else -> "${d.toDays()}d"
                }
            }
        } ?: ""
        return listOfNotNull(what, if (whenText.isEmpty()) null else "· $whenText").joinToString(" ")
    }

    fun clear() { dir?.listFiles { _, n -> n.startsWith("crash-") }?.forEach { it.delete() } }
}
