package io.github.lahkiri.vara.mobile

import android.graphics.BitmapFactory
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import io.github.lahkiri.vara.mobile.ui.BrowserActions
import io.github.lahkiri.vara.mobile.ui.BrowserUi
import io.github.lahkiri.vara.mobile.web.BrowserDesk
import io.github.lahkiri.vara.mobile.web.BrowserState
import io.github.lahkiri.vara.mobile.web.PageSize
import io.github.lahkiri.vara.mobile.web.layout
import io.github.lahkiri.vara.mobile.web.o
import io.github.lahkiri.vara.mobile.web.room
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The browser of the open chat on this screen: its state and its live picture while somebody looks, and the person's
 * hands on the way back, in order. [BrowserDesk] is the browser itself, here or on a computer. What the person types
 * passes through and is kept nowhere.
 */
class BrowserWatch(private val desk: BrowserDesk, private val said: (Throwable) -> Said, private val copy: (String) -> Unit, private val show: (BrowserUi) -> Unit) {
    var picture by mutableStateOf<ImageBitmap?>(null)
        private set
    private var ui = BrowserUi(picture = { picture })
    private var shown = 0
    /** Counts the times somebody began or stopped to look: work of an earlier time ends by itself. */
    @Volatile private var looks = 0
    @Volatile private var looking = false
    private val line = Executors.newSingleThreadExecutor { r -> Thread(r, "vara-hands").apply { isDaemon = true } }
    private val waiting = ArrayList<JSONObject>()
    /** Giving back has a line of its own: it never stands behind a page that is slow to answer a key. */
    private val door = Executors.newSingleThreadExecutor { r -> Thread(r, "vara-give-back").apply { isDaemon = true } }

    private fun put(next: BrowserUi) { ui = next; show(next) }

    private fun got(s: BrowserState) {
        // An older answer that arrives later says nothing new.
        val had = ui.state
        if (had != null && s.rev < had.rev && had.rev - s.rev < 1000) return
        if (s.status != "open" || s.active != had?.active) { shown = 0; picture = null }
        put(ui.copy(state = s, held = s.person, ask = s.ask, unreachable = null))
    }

    /** One look, so the tab knows what it is about before it is opened. */
    fun peek() = App.io.execute { runCatching { desk.state(null) }.onSuccess { s -> App.main.post { got(s) } } }

    /** The chat's stream says that it changed. */
    fun news(e: JSONObject) {
        put(ui.copy(held = e.optString("holder") == "person", ask = if (e.isNull("ask")) null else e.optString("ask").ifEmpty { null }))
        if (!looking) peek()
    }

    private fun watch(on: Boolean) {
        if (looking == on) return
        looking = on
        val mine = ++looks
        if (!on) return
        fun here() = looks == mine
        Thread({
            var rev: Int? = null
            while (here()) try {
                val s = desk.state(rev)
                rev = s.rev
                App.main.post { if (here()) got(s) }
            } catch (e: Exception) {
                val why = said(e)
                App.main.post { if (here()) put(ui.copy(unreachable = why)) }
                rev = null
                nap(3000)
            }
        }, "vara-browser-state").apply { isDaemon = true }.start()
        // Two askers, so that the next picture is on its way while one is being drawn.
        repeat(2) { n ->
            Thread({
                nap(n * 60L)
                var after = 0
                while (here()) try {
                    val f = desk.frame(maxOf(after, shown))
                    if (f != null) {
                        after = f.n
                        val b = BitmapFactory.decodeByteArray(f.jpeg, 0, f.jpeg.size)?.asImageBitmap()
                        if (b != null) App.main.post { if (here() && f.n > shown) { shown = f.n; picture = b } }
                    }
                } catch (_: Exception) {
                    // No page now, or nobody there: the state says which.
                    after = 0
                    nap(700)
                }
            }, "vara-browser-picture").apply { isDaemon = true }.start()
        }
    }

    private fun nap(ms: Long) = try { Thread.sleep(ms) } catch (_: InterruptedException) { }

    /** Something with an answer: one after the other, the screen says that it is under way and what went wrong. */
    private fun does(busy: Boolean = true, on: java.util.concurrent.Executor = line, quiet: Boolean = false, job: () -> BrowserState) {
        if (busy) put(ui.copy(busy = true, error = null))
        on.execute {
            val r = runCatching(job)
            App.main.post {
                r.onSuccess { got(it) }
                if (busy || !quiet) put(ui.copy(busy = if (busy) false else ui.busy, error = if (quiet) ui.error else r.exceptionOrNull()?.let(said)))
            }
        }
    }

    private fun hands(events: List<JSONObject>) {
        if (events.isEmpty()) return
        val first = synchronized(waiting) { waiting.isEmpty().also { waiting += events } }
        if (first) line.execute {
            val now = synchronized(waiting) { gather(waiting).also { waiting.clear() } }
            if (now.isNotEmpty()) runCatching { desk.input(now) }
        }
    }

    fun actions(engine: (() -> Unit)?) = BrowserActions(
        watch = ::watch, take = { size -> does { desk.control(true, size) } }, give = { synchronized(waiting) { waiting.clear() }; does(on = door) { desk.control(false) } }, open = { url -> does { desk.open(url) } },
        hands = ::hands, resize = { size -> does(busy = false, quiet = true) { desk.act(room(size)).first } }, view = { v -> does { desk.act(layout(v)).first } }, fetch = { does { desk.fetch() } },
        act = { what -> does(busy = false) { val (s, text) = desk.act(what); if (what.optString("do") == "copy") App.main.post { copy(text.orEmpty()) }; s } },
        close = { does { desk.act(o("do" to "close")).first } }, updateEngine = engine, dismiss = { put(ui.copy(error = null)) },
    )

    fun end() { watch(false); line.shutdown(); door.shutdown() }

    companion object {
        /** A finger moves more often than a slow line can tell: of moves in a row the last one counts. */
        fun gather(events: List<JSONObject>): List<JSONObject> = events.filterIndexed { i, e ->
            val next = events.getOrNull(i + 1)
            !(e.optString("phase") == "move" && next?.optString("phase") == "move" || e.optString("t") == "move" && next?.optString("t") == "move")
        }
    }
}
