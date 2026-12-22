package io.github.lahkiri.vara.mobile.linux

import java.io.OutputStreamWriter
import java.util.concurrent.CopyOnWriteArrayList

/**
 * The app's simple terminal: one long-lived shell inside the Linux system (bash when installed, else sh), fed one
 * line at a time, its output shown as text. There is no pseudo-terminal, so programs that draw the whole screen
 * (vim, htop, top) or ask for a password do not work here; everything that prints lines does (apk/apt, npm, git,
 * node, python…). The working folder is /root/work, the same one the agent uses.
 */
class Shell(private val env: LinuxEnv, private val distro: Distro) {
    private val lines = ArrayDeque<String>()
    private val listeners = CopyOnWriteArrayList<() -> Unit>()
    @Volatile private var proc: Process? = null
    private var input: OutputStreamWriter? = null

    fun listen(l: () -> Unit) { listeners += l }
    fun unlisten(l: () -> Unit) { listeners -= l }
    fun lines(): List<String> = synchronized(lines) { lines.toList() }
    val alive: Boolean get() = proc?.isAlive == true

    private fun add(s: String) {
        synchronized(lines) { lines.addLast(s.take(4000)); while (lines.size > 2000) lines.removeFirst() }
        listeners.forEach { it() }
    }

    @Synchronized
    fun open() {
        if (alive) return
        val p = env.process(distro, "cd /root/work 2>/dev/null; if command -v bash >/dev/null 2>&1; then exec bash 2>&1; else exec sh 2>&1; fi", cwd = "/root")
        proc = p
        input = OutputStreamWriter(p.outputStream, Charsets.UTF_8)
        Thread({
            readLines(p.inputStream) { add(it) }
            add("[shell ended: exit ${runCatching { p.waitFor() }.getOrNull()}]")
        }, "vara-shell").start()
    }

    /** Send one line. Starts the shell first if it ended (after `exit`, or a crash). */
    @Synchronized
    fun send(line: String) {
        if (!alive) open()
        add("$ $line")
        // The shell can end between the check above and this write.
        try { input?.apply { write(line.replace("\r", "") + "\n"); flush() } } catch (_: java.io.IOException) { add("[the shell ended: send it again]") }
    }

    /** Stop what runs now: the shell is ended and a fresh one starts with the next line (no Ctrl+C without a terminal). */
    @Synchronized
    fun interrupt() {
        proc?.destroy()
        proc = null
        add("[stopped]")
    }

    fun clear() { synchronized(lines) { lines.clear() }; listeners.forEach { it() } }

    fun close() { proc?.destroy(); proc = null }
}
