package io.github.lahkiri.vara.mobile.web

import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/**
 * The browser of one session of this phone: its pages, and who holds them. The agent or the person, never both. While
 * the person holds it, every call of the agent waits and nothing of the page is read for it. Pure JVM behind
 * [WebEngine], tested in PhoneDeskTest.
 */
class PhoneDesk(
    private val engine: WebEngine,
    private val reader: () -> String,
    /** The page's size while the agent works alone: this phone's own screen. */
    private val home: PageSize = PageSize(412, 800, 2.0),
    private val clock: () -> Long = System::currentTimeMillis,
    /** The person's choice of a phone's or a computer's pages, kept by the app. */
    private val chosen: () -> String = { "phone" },
    private val choose: (String) -> Unit = {},
    /** What the chat shows of it: open, who holds it, why the person is asked. Told only when one of these changed. */
    private val news: (JSONObject) -> Unit = {},
) : BrowserDesk {
    private class Page(val id: Int, var url: String = "", var title: String = "", /** Null: closed for the time being, its address is kept. */ var tab: WebTab? = null, var place: Int = 0)

    val sites = SitePolicy()
    /** While the agent acts: may the page go to this site? Nobody acting: nobody to ask, and the answer is no. */
    @Volatile var asker: ((String) -> Boolean)? = null
    /** The person took it: a card that asked them to is answered by that. */
    @Volatile var taken: () -> Unit = {}

    /** Guards what is told of the browser; never held while a page is asked something. */
    private val lock = Object()
    /** Held while a page is acted on or read, so that a change of hands never falls into the middle of it. */
    private val hands = ReentrantLock()
    private val later = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "vara-desk").apply { isDaemon = true } }
    private val pages = LinkedHashMap<Int, Page>()
    private var rev = 1
    private var last = 0
    private var active = 0
    @Volatile private var person = false
    private var ask: String? = null
    private var opening = false
    private var view = chosen()
    /** The room the person's screen has for the page, while they hold it. */
    private var room: PageSize? = null
    private var size = fitting()
    private var menu: BrowserMenu? = null
    /** A date or colour field the person chose from: the app shows what the engine cannot. */
    private var field: Pair<Int, PageDialog>? = null
    private var error: String? = null
    private var typing = false
    private var picture: BrowserFrame? = null
    private var shots = 0
    private var watched: WebTab? = null
    private var looking = 0
    @Volatile private var looked = 0L
    @Volatile private var used = clock()
    private var said = ""

    /** The size of a page of the chosen kind in this room: the room never turns one kind into the other. */
    private fun fitting(): PageSize {
        val r = room
        if (view != "computer") return r ?: home
        val high = if (r != null) Math.round(DESK_WIDTH.toDouble() * r.height / r.width).toInt() else 800
        return PageSize(DESK_WIDTH, high.coerceIn(480, 1600), 1.0, true)
    }

    private fun changed(alsoFrames: Boolean = false) {
        val n = synchronized(lock) {
            if (!alsoFrames) rev++
            lock.notifyAll()
            val p = pages[active]
            o("type" to "browser", "open" to (p?.tab != null), "holder" to if (person) "person" else "agent", "url" to (p?.url ?: ""), "title" to (p?.title ?: ""), "ask" to ask)
        }
        if (n.toString() == said) return
        said = n.toString()
        news(n)
    }

    private fun told(): BrowserState = synchronized(lock) {
        val lacks = if (pages.values.any { it.tab != null }) null else engine.lacks()
        val p = pages[active]
        BrowserState(
            rev, if (lacks != null) "missing" else if (opening) "opening" else if (p?.tab != null) "open" else "none", person, null, ask,
            pages.values.map { BrowserPage(it.id, it.title, it.url, it.tab?.loading == true) }, active, size, view, p?.tab?.dialog ?: field?.second, menu, error = lacks ?: error, typing = typing,
        )
    }

    override fun state(rev: Int?): BrowserState {
        synchronized(lock) {
            val end = System.currentTimeMillis() + 20_000
            while (rev == this.rev) { val left = end - System.currentTimeMillis(); if (left <= 0) break; lock.wait(left) }
        }
        return told()
    }

    /* ---------- pages ---------- */

    private fun hooks(p: Page) = object : WebTab.Hooks {
        override fun want(url: String): Boolean = asker?.invoke(url) == true
        override fun personHolds() = person
        override fun changed() {
            p.tab?.let { t -> if (t.url.startsWith("http")) p.url = t.url; p.title = t.title }
            this@PhoneDesk.changed()
        }
        override fun picture(jpeg: ByteArray) {
            if (pages[active] !== p) return
            // Nobody has asked for a picture for a while: none are made.
            if (looking == 0 && clock() - looked > LOOK_MS) return unwatch()
            synchronized(lock) { picture = BrowserFrame(++shots, jpeg) }
            changed(alsoFrames = true)
        }
        override fun gone() {
            synchronized(lock) {
                val place = p.place
                if (watched === p.tab) watched = null
                p.tab = null
                if (pages[active] === p) { error = BrowserState.GONE; menu = null; field = null; typing = false }
                later.execute { runCatching { engine.close(place) } }
            }
            this@PhoneDesk.changed()
        }
    }

    /** The page in front, there to be used: opened, or opened again at its address. True when it had to be brought back. */
    private fun wake(create: Boolean): Boolean {
        val p = synchronized(lock) {
            pages[active] ?: if (!create) throw NoPage() else Page(++last).also { pages[it.id] = it; active = it.id }
        }
        if (p.tab != null) return false
        engine.lacks()?.let { drop(p); throw Unfit(it) }
        synchronized(lock) { opening = true; error = null }
        changed()
        try {
            val place = engine.open(size)
            try {
                val t = WebTab(engine.door(place), sites, reader(), hooks(p), engine.fingers)
                t.open()
                p.place = place
                p.tab = t
            } catch (e: Exception) {
                engine.close(place)
                throw e
            }
        } catch (e: Exception) {
            if (p.url.isEmpty()) drop(p)
            val said = e.message.orEmpty()
            synchronized(lock) { opening = false; error = said }
            changed()
            // Without its gate the engine is of no use, whatever its number says.
            if ("Fetch" in said || said == BrowserService.NO_WAY_OUT) throw Unfit(WebEngine.OLD)
            throw e
        }
        synchronized(lock) { opening = false; picture = null }
        val back = p.url
        if (back.isNotEmpty()) runCatching { p.tab?.go(back, wait = !person) }
        changed()
        return back.isNotEmpty()
    }

    private fun drop(p: Page) = synchronized(lock) { pages.remove(p.id); if (active == p.id) active = pages.keys.lastOrNull() ?: 0 }

    private fun newPage() {
        synchronized(lock) {
            if (pages.size >= MAX_TABS) throw IOException("$MAX_TABS tabs are open; close one first")
            pages[++last] = Page(last)
            active = last
            menu = null
            field = null
        }
        unwatch()
        wake(false)
    }

    private fun show(id: Int) {
        synchronized(lock) {
            if (id !in pages) throw IOException("there is no tab $id")
            active = id
            menu = null
            field = null
            typing = false
            picture = null
        }
        unwatch()
        wake(false)
        changed()
    }

    private fun shut(id: Int) {
        val p = synchronized(lock) { pages[id] ?: throw IOException("there is no tab $id") }
        end(p)
        drop(p)
        unwatch()
        changed()
    }

    private fun end(p: Page) {
        val t = p.tab
        p.tab = null
        t?.close()
        if (t != null) engine.close(p.place)
    }

    /** Close everything. [keep]: the addresses stay, and open again when the browser is next used. */
    fun close(keep: Boolean = false) {
        for (p in synchronized(lock) { pages.values.toList() }) end(p)
        synchronized(lock) {
            if (!keep) { pages.clear(); active = 0 }
            if (pages[active]?.url?.isEmpty() == true) { pages.clear(); active = 0 }
            person = false
            menu = null
            field = null
            typing = false
            error = null
            picture = null
            watched = null
            room = null
            size = fitting()
        }
        changed()
    }

    /** Called now and then: nobody has worked in it or looked at it for a while. Longer when a person was asked for something. */
    fun sweep() {
        val limit = synchronized(lock) { if (pages.isEmpty() || asker != null && !person && ask == null) return; if (ask != null) ASKED_MS else IDLE_MS }
        if (clock() - used > limit) close(keep = true)
    }

    private fun resize(to: PageSize) {
        // The dots stay as they are: older engines keep the layout of the first ones.
        val next = PageSize(to.width.coerceIn(240, 1600), to.height.coerceIn(240, 2400), if (view == "computer") to.dpr else home.dpr, true)
        if (next == size) return
        size = next
        for (p in synchronized(lock) { pages.values.toList() }) p.tab?.let { t -> engine.size(p.place, next); t.resized() }
        unwatch()
        if (typing) later.schedule({ runCatching { pages[active]?.tab?.showField() } }, 300, TimeUnit.MILLISECONDS)
        changed()
    }

    /* ---------- the picture ---------- */

    private fun unwatch() { synchronized(lock) { watched.also { watched = null } }?.watch(false, size) }

    override fun frame(after: Int): BrowserFrame? {
        synchronized(lock) { looking++ }
        try {
            looked = clock()
            used = looked
            val end = System.currentTimeMillis() + 20_000
            while (true) {
                val t = synchronized(lock) { pages[active]?.tab } ?: throw BrowserDesk.NotOpen()
                if (synchronized(lock) { (watched !== t).also { if (it) watched = t } }) runCatching { t.watch(true, size) }
                synchronized(lock) {
                    picture?.let { if (it.n > after) return it }
                    val left = end - System.currentTimeMillis()
                    if (left <= 0) return null
                    if (watched === t) lock.wait(minOf(left, 1000))
                }
            }
        } finally {
            synchronized(lock) { looking-- }
            looked = clock()
        }
    }

    /* ---------- the person ---------- */

    private fun take() {
        engine.lacks()?.let { throw Unfit(it) }
        used = clock()
        if (person) return
        person = true
        // What the agent is in the middle of ends first; from here on it does nothing.
        hands.withLock { }
        taken()
        changed()
    }

    override fun open(url: String?): BrowserState {
        take()
        hands.withLock {
            wake(true)
            url?.takeIf { it.isNotBlank() }?.let { goPerson(it) }
        }
        return told()
    }

    private fun goPerson(typed: String) {
        val url = WebRules.address(typed)
        synchronized(lock) { error = null; pages[active]?.url = url }
        pages[active]?.tab?.go(url, wait = false)
    }

    override fun control(hold: Boolean, size: PageSize?): BrowserState {
        if (hold) {
            take()
            hands.withLock {
                size?.let { room = it; resize(fitting()) }
                wake(true)
            }
        } else if (person) {
            hands.withLock {
                // The agent's again before anything is asked of the page: a page that is stuck cannot keep it.
                synchronized(lock) { menu = null; field = null; typing = false; ask = null; person = false }
                pages[active]?.tab?.let { t -> if (t.dialog != null) runCatching { t.answer(false) } }
            }
            used = clock()
            changed()
        }
        return told()
    }

    private fun mine(): WebTab {
        if (!person) throw IOException("the agent holds the browser; take control first")
        used = clock()
        return synchronized(lock) { pages[active]?.tab } ?: throw BrowserDesk.NotOpen()
    }

    override fun input(events: List<JSONObject>) = hands.withLock {
        val t = mine()
        for (e in events) {
            if (menu != null || field != null) synchronized(lock) { menu = null; field = null }.also { changed() }
            val on = t.hand(e)
            if (on != null) {
                val f = t.chosen(on)
                val list = if (f == null) t.options(on) else null
                synchronized(lock) {
                    if (f != null) field = on to PageDialog(f.first, "", f.second)
                    else if (list != null) menu = BrowserMenu(on, 0.5, 0.5, list)
                }
                changed()
            }
        }
        // A tap may have put the cursor into a field, or taken it away.
        if (events.any { it.optString("t") == "touch" && it.optString("phase") == "end" || it.optString("t") == "up" || it.optString("t") == "key" }) later.schedule({ look(t) }, 180, TimeUnit.MILLISECONDS)
        Unit
    }

    private fun look(t: WebTab) {
        if (!person || t.closed || t.dialog != null) return
        val now = runCatching { t.typing() }.getOrDefault(false)
        if (synchronized(lock) { (now != typing).also { typing = now } }) changed()
    }

    override fun act(what: JSONObject): Pair<BrowserState, String?> {
        var text: String? = null
        when (val d = what.getString("do")) {
            "close" -> { close(); return told() to null }
            "tab" -> hands.withLock { show(what.getInt("tab")) }
            "view" -> hands.withLock { view = if (what.getString("view") == "computer") "computer" else "phone"; choose(view); resize(fitting()) }
            // Told late, after it was given back, it changes nothing and takes nothing.
            "room" -> if (person) hands.withLock { val z = what.getJSONObject("size"); room = PageSize(z.getInt("width"), z.getInt("height"), z.optDouble("dpr", 1.0), true); resize(fitting()) }
            else -> hands.withLock {
                if (d == "newTab") { if (!person) mine(); used = clock(); newPage(); return@withLock }
                if (d == "go" && person && pages[active]?.tab == null) wake(true)
                val t = mine()
                when (d) {
                    "go" -> goPerson(what.getString("url"))
                    "back" -> t.history(-1, wait = false)
                    "forward" -> t.history(1, wait = false)
                    "reload" -> t.reload()
                    "closeTab" -> shut(what.getInt("tab"))
                    "dialog" -> {
                        val f = synchronized(lock) { field.also { field = null } }
                        val typed = what.optString("text")
                        if (f != null) { if (what.optBoolean("accept") && !t.setChosen(f.first, typed)) synchronized(lock) { field = f } } else t.answer(what.optBoolean("accept"), if (what.has("text")) typed else null)
                    }
                    "choose" -> {
                        val m = synchronized(lock) { menu.also { menu = null } }
                        if (m != null && m.id == what.getInt("id") && m.options.any { it.n == what.getInt("n") }) t.choose(m.id, what.getInt("n"))
                    }
                    "copy" -> text = t.selected()
                    else -> throw IOException("no action \"$d\"")
                }
            }
        }
        changed()
        return told() to text
    }

    /** The engine is part of Android: there is nothing to fetch here. */
    override fun fetch(): BrowserState = told()

    /* ---------- the agent ---------- */

    /** The person was asked for something; null when that is over. */
    fun asks(why: String?) { synchronized(lock) { ask = why }; used = clock(); changed() }

    /** Wait until the browser is the agent's again. True when it had to wait. */
    fun wait(stopped: () -> Boolean): Boolean {
        var waited = false
        synchronized(lock) {
            while (person) {
                if (stopped()) throw Stopped()
                waited = true
                lock.wait(500)
            }
        }
        return waited
    }

    /**
     * One step of the agent's on the page in front. It waits for the person, and a person who takes the browser waits
     * for its end, so a step is short: a press, a reading, never the time a page takes to load.
     */
    fun <T> step(stopped: () -> Boolean, work: (WebTab) -> T): T {
        while (true) {
            wait(stopped)
            hands.withLock {
                if (!person) {
                    used = clock()
                    return work(synchronized(lock) { pages[active] ?: throw NoPage() }.tab ?: throw IOException(BrowserEngine.CLOSED))
                }
            }
        }
    }

    /** The page is there again after it was closed for time or memory. True when it had to be opened anew. */
    fun back(stopped: () -> Boolean, create: Boolean = false): Boolean {
        wait(stopped)
        used = clock()
        return hands.withLock { wake(create) }
    }

    /** The page to load and stand still. Nothing of it is read here. */
    fun settle(most: Long = 10_000) { synchronized(lock) { pages[active]?.tab }?.settle(most); used = clock() }

    /** Go somewhere without holding the browser: a page can take long, and the person may want it meanwhile. */
    fun go(stopped: () -> Boolean, url: String) { step(stopped) { it }.go(url); used = clock() }

    fun newTab(stopped: () -> Boolean) { wait(stopped); hands.withLock { newPage() } }
    fun closeTab(stopped: () -> Boolean, id: Int) { wait(stopped); hands.withLock { shut(id) } }
    fun showTab(stopped: () -> Boolean, id: Int) { wait(stopped); hands.withLock { show(id) } }
    val tabs: List<BrowserPage> get() = told().tabs
    val front: Int get() = synchronized(lock) { active }

    class NoPage : IOException("no page is open")
    class Stopped : IOException("stopped by the user")
    /** This phone has no engine that can be used ([WebEngine.NONE], [WebEngine.OLD]). */
    class Unfit(val why: String) : IOException(why)

    companion object {
        const val IDLE_MS = 10 * 60_000L
        const val ASKED_MS = 30 * 60_000L
        private const val LOOK_MS = 5_000L
        const val MAX_TABS = 8
        private const val DESK_WIDTH = 1280
    }
}
