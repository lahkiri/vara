package io.github.lahkiri.vara.mobile.term

import java.util.concurrent.LinkedBlockingQueue

/**
 * One open terminal: the program, its screen, and what is typed. It lives with the app, not with the screen that shows
 * it, so leaving the screen does not stop a running command. When the program ends, the next key starts a new one.
 *
 * [start] gives the command and its environment; it is asked again for each new program.
 */
class TermSession(private val start: () -> Pair<List<String>, Map<String, String>>, private val ended: (Int) -> String = { "" }) {
    private val out = LinkedBlockingQueue<ByteArray>()
    val terminal = Terminal(80, 24) { answer -> send(answer) }
    /** Called from any thread when the screen has changed. */
    @Volatile var changed: () -> Unit = {}
    @Volatile var alive = false; private set
    private var fd = -1
    private var pid = 0

    @Synchronized
    fun open() {
        if (alive) return
        val (command, vars) = start()
        val id = IntArray(1)
        val f = try {
            Pty.open(command.toTypedArray(), vars.map { (k, v) -> "$k=$v" }.toTypedArray(), terminal.cols, terminal.rows, id)
        } catch (e: java.io.IOException) {
            terminal.feed("\r\n${e.message}\r\n"); changed(); return
        }
        fd = f; pid = id[0]; alive = true
        out.clear()
        Thread({
            val b = ByteArray(16384)
            while (true) {
                val n = Pty.read(f, b)
                if (n < 0) break
                terminal.feed(b, 0, n)
                changed()
            }
            val code = Pty.wait(id[0])
            synchronized(this) { alive = false; fd = -1; out.offer(STOP) }
            terminal.feed("\u001b[0m\u001b[?1049l\u001b[?25h\u001b[?1000l\u001b[?2004l\u001b[?1l" + ended(code))
            changed()
        }, "vara-term").start()
        // Writing waits when the program does not read (a big paste): never on the thread that draws. This thread also
        // closes the terminal, last of all: its number may belong to another file a moment later.
        Thread({
            var open = true
            while (true) {
                val data = out.take()
                if (data === STOP) break
                if (open) open = Pty.write(f, data)
            }
            Pty.close(f)
        }, "vara-term-keys").start()
    }

    fun send(text: String) {
        if (text.isEmpty()) return
        if (!alive) open()
        out.offer(text.toByteArray(Charsets.UTF_8))
    }

    fun resize(cols: Int, rows: Int) {
        if (cols < 2 || rows < 2 || (cols == terminal.cols && rows == terminal.rows)) return
        terminal.resize(cols, rows)
        synchronized(this) { if (fd >= 0) Pty.size(fd, cols, rows) }
        changed()
    }

    /** Close it for good: the program is told that its window went away. */
    @Synchronized
    fun close() { if (alive) Pty.hangup(pid) }

    private companion object { val STOP = ByteArray(0) }
}
