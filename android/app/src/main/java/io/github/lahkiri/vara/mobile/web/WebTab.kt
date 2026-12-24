package io.github.lahkiri.vara.mobile.web

import org.json.JSONArray
import org.json.JSONObject
import java.io.Closeable
import java.io.IOException
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

internal fun o(vararg p: Pair<String, Any?>) = JSONObject().apply { for ((k, v) in p) if (v != null) put(k, v) }

/** A question of the page itself (`alert`, `confirm`, `prompt`, leaving it). */
data class PageDialog(val type: String, val message: String, val value: String? = null)

/** One entry of a page's menu. */
data class MenuOption(val n: Int, val text: String, val on: Boolean, val off: Boolean)

/**
 * One page, driven over the DevTools protocol: the Kotlin side of src/browser/tab.ts, with the same reader script and
 * the same gate. It knows nothing of approvals and of who holds the browser: it asks [Hooks]. Its calls wait, so
 * never from the main thread; pure JVM, tested in WebTabTest against a scripted engine.
 */
class WebTab(
    private val cdp: Cdp, private val sites: SitePolicy, private val reader: String, private val hooks: Hooks,
    /** The engine takes a finger's events. Older ones never answer them: there a finger is told as a mouse and its wheel. */
    private val fingers: Boolean = true,
) : Closeable {
    interface Hooks {
        /** The page wants to go to a site nobody approved yet. The request waits for the answer. */
        fun want(url: String): Boolean
        /** The person holds the browser: dialogs are theirs to answer, and where they go is their own choice. */
        fun personHolds(): Boolean
        /** Address, title, dialog or loading changed. */
        fun changed()
        fun picture(jpeg: ByteArray)
        /** The page is gone: Android needed the memory, or it fell over. Not told after [close]. */
        fun gone()
    }

    /** A frame of the page. The reader runs in each, in a world the page cannot reach. */
    private data class Frame(val id: String, val parent: String?, val url: String, /** Who holds it: the page's own door, or that of a frame the engine runs apart. */ val session: String)

    @Volatile var url = "about:blank"
        private set
    @Volatile var title = ""
        private set
    @Volatile var loading = false
        private set
    @Volatile var dialog: PageDialog? = null
        private set
    @Volatile private var dialogIn = ""
    @Volatile var closed = false
        private set
    @Volatile private var mainFrame = ""
    private val frames = ConcurrentHashMap<String, Frame>()
    private val worlds = ConcurrentHashMap<String, Int>()
    /** Which frame a numbered control is in. */
    private val where = ConcurrentHashMap<Int, String>()
    private val next = AtomicInteger(1)
    private val notes = LinkedHashSet<String>()
    /** Requests that wait for a person's yes: whoever waits for the page waits for them too. */
    private val wanting = AtomicInteger()
    private val bell = Object()
    private val gates = Executors.newCachedThreadPool { r -> Thread(r, "vara-gate").apply { isDaemon = true } }
    @Volatile private var view: View? = null

    private fun s(method: String, params: JSONObject = JSONObject(), session: String = "", timeoutMs: Long = 30_000): JSONObject = cdp.send(method, params, session, timeoutMs)
    private inline fun quietly(run: () -> Unit) { try { run() } catch (e: IOException) { if (cdp.closed) throw e } }

    /** Listen first, then let the page go anywhere: nothing it asks for gets past. */
    fun open() {
        cdp.on(::event)
        guard("")
        val top = s("Page.getFrameTree").getJSONObject("frameTree").getJSONObject("frame")
        mainFrame = top.getString("id")
        frames[mainFrame] = Frame(mainFrame, null, top.optString("url"), "")
        // Pages behave as in the window in front, and as under a finger.
        quietly { s("Emulation.setFocusEmulationEnabled", o("enabled" to true)) }
        if (fingers) quietly { s("Emulation.setTouchEmulationEnabled", o("enabled" to true, "maxTouchPoints" to 5)) }
    }

    /** Everything this door loads is looked at before it goes out. Without that there is no browser. */
    private fun guard(session: String) {
        // A frame that waits to be let go answers some of these only then: they are sent first and heard later, in this order.
        val must = listOf(cdp.post("Fetch.enable", everything(), session), cdp.post("Page.enable", o(), session))
        cdp.tell("DOM.enable", o(), session)
        cdp.tell("Network.enable", o(), session)
        // A service worker would load things past the gate.
        cdp.tell("Network.setBypassServiceWorker", o("bypass" to true), session)
        cdp.tell("Target.setAutoAttach", o("autoAttach" to true, "waitForDebuggerOnStart" to true, "flatten" to true), session)
        // Android's own windows for menus, dates and colours cannot open here and would end the browser (NO_WINDOWS).
        cdp.tell("Page.addScriptToEvaluateOnNewDocument", o("source" to NO_WINDOWS, "worldName" to "vara-guard"), session)
        cdp.tell("Page.addScriptToEvaluateOnNewDocument", o("source" to NO_PICKER), session)
        cdp.tell("Runtime.runIfWaitingForDebugger", o(), session)
        for (m in must) m.join()
    }

    private fun event(m: String, p: JSONObject, session: String) {
        when (m) {
            "Fetch.requestPaused" -> gates.execute { runCatching { gate(p, session) } }
            "Page.frameAttached" -> frames[p.getString("frameId")] = Frame(p.getString("frameId"), p.optString("parentFrameId"), "", session)
            // Moved to a process of its own, it comes back through that door.
            "Page.frameDetached" -> if (p.optString("reason") != "swap") forget(p.getString("frameId"))
            "Page.frameNavigated" -> {
                val f = p.getJSONObject("frame")
                val id = f.getString("id")
                worlds.remove(id)
                val parent = f.optString("parentId").ifEmpty { frames[id]?.parent }
                frames[id] = Frame(id, parent, f.optString("url"), session)
                if (parent == null) { mainFrame = id; arrived(f.optString("unreachableUrl").ifEmpty { f.optString("url") }) }
            }
            "Page.navigatedWithinDocument" -> if (p.optString("frameId") == mainFrame) arrived(p.optString("url"))
            "Page.frameStartedLoading" -> if (p.optString("frameId") == mainFrame) { loading = true; hooks.changed() }
            "Page.frameStoppedLoading" -> if (p.optString("frameId") == mainFrame) { loading = false; view = null; ring(); gates.execute { runCatching { name() } } }
            "Page.javascriptDialogOpening" -> asked(p, session)
            "Page.javascriptDialogClosed" -> { dialog = null; hooks.changed(); ring() }
            "Page.screencastFrame" -> {
                cdp.tell("Page.screencastFrameAck", o("sessionId" to p.getInt("sessionId")))
                hooks.picture(Base64.getDecoder().decode(p.getString("data")))
            }
            "Target.attachedToTarget" -> gates.execute { runCatching { adopt(p) } }
            Cdp.GONE -> { ring(); if (!closed) { closed = true; gates.shutdown(); hooks.gone() } }
        }
    }

    private fun ring() = synchronized(bell) { bell.notifyAll() }

    /** A frame of another site, or a worker, may run apart: the same gate goes in front of it before it starts. */
    private fun adopt(p: JSONObject) {
        val session = p.getString("sessionId")
        if (p.getJSONObject("targetInfo").optString("type") == "iframe") return guard(session)
        cdp.tell("Fetch.enable", everything(), session)
        cdp.tell("Runtime.runIfWaitingForDebugger", o(), session)
    }

    private fun gate(p: JSONObject, session: String) {
        val id = p.getString("requestId")
        val url = p.getJSONObject("request").optString("url")
        val main = p.optString("resourceType") == "Document" && p.optString("frameId") == mainFrame
        fun go() = s("Fetch.continueRequest", o("requestId" to id), session)
        // Aborted, the page that was there stays there.
        fun no(why: String) { note(why); s("Fetch.failRequest", o("requestId" to id, "errorReason" to if (main) "Aborted" else "BlockedByClient"), session) }
        if (!main) {
            WebRules.refusedLoad(url, this.url)?.let { no("did not load $it") } ?: go()
            return
        }
        val v = sites.check(url)
        val short = url.take(200)
        when {
            v is SitePolicy.Allow -> go()
            // They typed it or pressed it themselves: that is a yes to the site. A bank stays theirs alone.
            hooks.personHolds() && v is SitePolicy.Ask -> { sites.allow(url); go() }
            hooks.personHolds() && WebRules.isDenied(WebRules.hostOf(url) ?: "") -> go()
            v is SitePolicy.Deny -> no("did not go to $short: ${v.why}")
            else -> {
                wanting.incrementAndGet()
                val yes = try { hooks.want(url) } finally { wanting.decrementAndGet() }
                if (yes) { loading = true; go() } else no("did not go to $short: the user did not approve ${WebRules.hostOf(url)}")
                ring()
            }
        }
    }

    private fun asked(p: JSONObject, session: String) {
        val type = p.optString("type")
        val message = p.optString("message")
        dialog = PageDialog(type, message, p.optString("defaultPrompt").ifEmpty { null })
        dialogIn = session
        ring()
        hooks.changed()
        if (hooks.personHolds()) return
        // An alert only has "OK", and leaving a page is what was asked for. A question is not answered for the person.
        val accept = type == "alert" || type == "beforeunload"
        if (type != "beforeunload") note("the page said: \"${message.take(300)}\"" + if (accept) "" else " and was answered with Cancel")
        cdp.tell("Page.handleJavaScriptDialog", o("accept" to accept), session)
    }

    fun answer(accept: Boolean, text: String? = null) { if (dialog != null) s("Page.handleJavaScriptDialog", o("accept" to accept, "promptText" to text), dialogIn) }

    private fun arrived(to: String) {
        url = to
        where.clear()
        view = null
        hooks.changed()
    }

    private fun name() {
        title = s("Runtime.evaluate", o("expression" to "document.title", "returnByValue" to true)).optJSONObject("result")?.optString("value").orEmpty().take(300)
        hooks.changed()
    }

    private fun forget(id: String) {
        for (f in frames.values.filter { it.parent == id }) forget(f.id)
        frames.remove(id)
        worlds.remove(id)
    }

    private fun note(s: String) = synchronized(notes) { if (notes.size < 30) notes += s }

    /** What the page wanted and did not get since the last look. */
    fun takeNotes(): List<String> = synchronized(notes) {
        val (loads, rest) = notes.toList().also { notes.clear() }.partition { it.startsWith("did not load") }
        rest + loads.take(3) + if (loads.size > 3) listOf("and ${loads.size - 3} more things it may not load") else emptyList()
    }

    /* ---------- the reader ---------- */

    private fun world(f: Frame): Int = worlds[f.id] ?: s("Page.createIsolatedWorld", o("frameId" to f.id, "worldName" to "vara"), f.session).getInt("executionContextId").also {
        run(f, it, reader)
        worlds[f.id] = it
    }

    private fun run(f: Frame, world: Int, code: String): Any? {
        val r = s("Runtime.evaluate", o("expression" to code, "contextId" to world, "returnByValue" to true, "awaitPromise" to true), f.session)
        r.optJSONObject("exceptionDetails")?.let { x -> throw IOException(x.optJSONObject("exception")?.optString("description")?.lineSequence()?.first() ?: x.optString("text", "script error")) }
        return r.optJSONObject("result")?.opt("value")?.takeIf { it != JSONObject.NULL }
    }

    /** Run [code] beside the reader. A page that changed under it gets one more try. */
    private fun eval(f: Frame, code: String): Any? = try {
        run(f, world(f), code)
    } catch (e: IOException) {
        if (closed || !Regex("context|navigat|not found|__vara", RegexOption.IGNORE_CASE).containsMatchIn(e.message.orEmpty())) throw e
        worlds.remove(f.id)
        val now = frames[f.id] ?: throw e
        Thread.sleep(150)
        run(now, world(now), code)
    }

    private fun call(f: Frame, fn: String, vararg args: Any?): Any? = eval(f, "__vara.$fn(" + args.joinToString(",") { a -> if (a is String) JSONObject.quote(a) else a?.toString() ?: "null" } + ")")

    private val main: Frame get() = frames[mainFrame] ?: throw IOException(BrowserEngine.CLOSED)

    private class Corner(val x: Double, val y: Double, val seen: Boolean)

    /** Where a frame's page begins, in the whole page's points. */
    private fun corner(f: Frame): Corner {
        val parent = f.parent ?: return Corner(0.0, 0.0, true)
        val up = frames[parent] ?: return Corner(0.0, 0.0, false)
        val node = s("DOM.getFrameOwner", o("frameId" to f.id), up.session).getInt("backendNodeId")
        val handle = s("DOM.resolveNode", o("backendNodeId" to node, "executionContextId" to world(up)), up.session).getJSONObject("object").getString("objectId")
        val here = s("Runtime.callFunctionOn", o("objectId" to handle, "functionDeclaration" to "function(n){return __vara.frame(this,n)}", "arguments" to JSONArray().put(o("value" to f.id)), "returnByValue" to true), up.session).getJSONObject("result").getJSONObject("value")
        val above = corner(up)
        return Corner(above.x + here.getDouble("x"), above.y + here.getDouble("y"), above.seen && here.getBoolean("seen"))
    }

    /** The page as a person sees it, frames in their place, every control with its number: the reader's own answer. */
    fun read(): JSONObject {
        val shown = frames.values.filter { it.parent != null && it.url.isNotEmpty() && !WebRules.isDenied(WebRules.hostOf(it.url) ?: "") }.filter { f -> runCatching { corner(f).seen }.getOrDefault(false) }
        fun one(f: Frame): JSONObject {
            val r = call(f, "read", next.get()) as? JSONObject ?: throw IOException("the page could not be read")
            next.set(r.getInt("next"))
            for (e in elements(r)) where[e.getInt("id")] = f.id
            return r
        }
        val top = one(main)
        val parts = LinkedHashMap<String, JSONObject>()
        for (f in shown.take(20)) runCatching { one(f) }.getOrNull()?.let { parts[f.id] = it }
        fun fill(text: String, deep: Int = 0): String = Regex("\u0001([^\u0001]*)\u0001").replace(text) { m -> parts[m.groupValues[1]]?.takeIf { deep <= 4 }?.let { fill(it.optString("text"), deep + 1) } ?: "" }
        url = top.optString("url", url)
        title = top.optString("title").take(300)
        val all = listOf(top) + parts.values
        return JSONObject(top.toString()).put("text", fill(top.optString("text")).replace(Regex("\n{2,}"), "\n").trim())
            .put("elements", JSONArray().apply { for (r in all) for (e in elements(r)) put(e) }).put("signIn", all.any { it.optBoolean("signIn") })
    }

    private fun elements(r: JSONObject): List<JSONObject> = r.optJSONArray("elements")?.let { a -> List(a.length()) { a.getJSONObject(it) } } ?: emptyList()

    private fun frameOf(id: Int): Frame = where[id]?.let { frames[it] } ?: throw IOException("there is no [$id] on this page now; read it again")

    /** What a number stands for right now, or null when it is gone. */
    fun what(id: Int): JSONObject? = where[id]?.let { frames[it] }?.let { call(it, "what", id) as? JSONObject }

    private fun place(id: Int): JSONObject {
        val f = frameOf(id)
        // The frame itself may be out of sight.
        val p = call(f, "place", id) as? JSONObject ?: throw IOException("[$id] is no longer on the page; read it again")
        val c = corner(f)
        return p.put("x", p.getDouble("x") + c.x).put("y", p.getDouble("y") + c.y)
    }

    /** Wait until the page has come and stands still, but not for long: some pages never do. A question to the person is waited for. */
    fun settle(most: Long = 10_000) {
        Thread.sleep(120)
        var end = System.currentTimeMillis() + most
        synchronized(bell) {
            while (!closed && dialog == null) {
                val now = System.currentTimeMillis()
                if (wanting.get() > 0) end = now + most
                else if (!loading || now >= end) break
                bell.wait(200)
            }
        }
        if (dialog == null && !closed) runCatching { s("Runtime.evaluate", o("expression" to "__vara.quiet(250,1500)", "contextId" to world(main), "awaitPromise" to true), timeoutMs = 3000) }
    }

    /* ---------- acting ---------- */

    /** [wait]: until it stands still, which the agent wants and a person sees for themselves. */
    fun go(to: String, wait: Boolean = true) {
        loading = true
        if (!wait) return cdp.tell("Page.navigate", o("url" to to))
        val said = s("Page.navigate", o("url" to to), timeoutMs = 20 * 60_000L).optString("errorText")
        if (said.isNotEmpty()) {
            loading = false
            val why = synchronized(notes) { notes.lastOrNull { it.startsWith("did not go to") } }
            throw IOException(why ?: "the page could not be opened: ${said.removePrefix("net::ERR_").lowercase().replace('_', ' ')}")
        }
        settle(20_000)
    }

    fun history(step: Int, wait: Boolean = true): Boolean {
        val h = s("Page.getNavigationHistory")
        val list = h.getJSONArray("entries")
        val to = h.getInt("currentIndex") + step
        // The blank page every tab starts from is not a place to go back to.
        if (to !in 0 until list.length() || list.getJSONObject(to).optString("url").startsWith("about:blank")) return false
        loading = true
        s("Page.navigateToHistoryEntry", o("entryId" to list.getJSONObject(to).getInt("id")))
        if (wait) settle()
        return true
    }

    fun reload() { loading = true; s("Page.reload") }

    private fun touch(phase: String, points: List<Pair<Double, Double>>) = s("Input.dispatchTouchEvent", o("type" to "touch$phase", "touchPoints" to JSONArray().apply { for ((x, y) in points) put(o("x" to x, "y" to y)) }), timeoutMs = 5000)

    /** A question the page asks (`confirm`) holds the answer to a press back until it is answered: that is no failure. */
    private fun press(x: Double, y: Double) {
        try {
            if (!fingers) return click(x, y)
            touch("Start", listOf(x to y))
            touch("End", emptyList())
        } catch (e: IOException) {
            if (cdp.closed) throw e
        }
    }

    private fun click(x: Double, y: Double) {
        s("Input.dispatchMouseEvent", o("type" to "mouseMoved", "x" to x, "y" to y), timeoutMs = 5000)
        for (t in listOf("mousePressed", "mouseReleased")) s("Input.dispatchMouseEvent", o("type" to t, "x" to x, "y" to y, "button" to "left", "clickCount" to 1), timeoutMs = 5000)
    }

    fun click(id: Int) {
        val p = place(id)
        val label = "[$id] \"${p.optString("label")}\""
        if (p.optBoolean("off")) throw IOException("$label is disabled")
        if (p.getDouble("x") < 0) throw IOException("$label is out of reach")
        if (p.has("covered")) throw IOException("$label is covered by ${p.getString("covered")}; close or move that first")
        press(p.getDouble("x"), p.getDouble("y"))
    }

    fun type(id: Int, text: String, add: Boolean) {
        // Pressed first, as a person does: many fields only come alive then.
        val p = place(id)
        if (p.optBoolean("off")) throw IOException("[$id] \"${p.optString("label")}\" is disabled")
        if (!p.has("covered") && p.getDouble("x") >= 0) press(p.getDouble("x"), p.getDouble("y"))
        focus(id, !add)
        if (text.isEmpty() && !add) key("Backspace") else s("Input.insertText", o("text" to text))
    }

    fun focus(id: Int, clear: Boolean) { if (call(frameOf(id), "focus", id, clear) != true) throw IOException("[$id] is no longer on the page; read it again") }

    /** The reader's answer: `ok`, or what is `missing` and the `options` there are. */
    fun pick(id: Int, values: List<String>): JSONObject = eval(frameOf(id), "__vara.pick($id,${JSONArray(values)})") as? JSONObject ?: throw IOException("[$id] is not a menu")

    fun options(id: Int): List<MenuOption>? = (call(frameOf(id), "options", id) as? JSONArray)?.let { a -> List(a.length()) { i -> a.getJSONObject(i).let { MenuOption(it.getInt("n"), it.optString("text"), it.optBoolean("on"), it.optBoolean("off")) } } }

    /** The person's choice from a menu shown outside the page, by its place in the list. */
    fun choose(id: Int, n: Int) { call(frameOf(id), "choose", id, n) }

    fun scroll(id: Int?, dx: Double, dy: Double) { if (call(if (id != null) frameOf(id) else main, "scroll", id, dx, dy) != true) throw IOException("[$id] is no longer on the page; read it again") }

    fun key(name: String, code: String? = null, vk: Int? = null, mods: Int = 0) {
        val k = KEYS[name]
        val number = vk ?: k?.first ?: throw IOException("no key \"$name\"")
        val text = k?.second?.takeIf { mods and 7 == 0 }
        val base = arrayOf<Pair<String, Any?>>("key" to name, "code" to (code ?: name), "windowsVirtualKeyCode" to number, "modifiers" to mods)
        s("Input.dispatchKeyEvent", o("type" to if (text != null) "keyDown" else "rawKeyDown", "text" to text, *base))
        s("Input.dispatchKeyEvent", o("type" to "keyUp", *base))
    }

    fun picture(): ByteArray = Base64.getDecoder().decode(s("Page.captureScreenshot", o("format" to "jpeg", "quality" to 70)).getString("data"))

    fun watch(on: Boolean, size: PageSize) {
        if (on) s("Page.startScreencast", o("format" to "jpeg", "quality" to 72, "maxWidth" to size.pixelsWide, "maxHeight" to size.pixelsHigh)) else cdp.tell("Page.stopScreencast")
    }

    /* ---------- the person's hands ---------- */

    /** What of the page the picture shows, in the page's own points: one made for a desk is laid out wide and shown small. */
    private class View(val w: Double, val h: Double, val x: Double, val y: Double)
    private fun view(): View = view ?: (call(main, "view") as? JSONObject ?: throw IOException("the page has no size")).let { View(it.getDouble("w"), it.getDouble("h"), it.getDouble("x"), it.getDouble("y")) }.also { if (!loading) view = it }
    fun resized() { view = null }

    /** Where a finger came down and where it is, and the menu or date it came down on. */
    private class Finger(val x: Double, val y: Double, val on: Int?) { var nowX = x; var nowY = y; var moved = false }
    private var finger: Finger? = null

    /**
     * One event of the contract. Returns the control a tap wants Android's own window for (a menu, a date), which cannot
     * open here: the app shows it instead.
     */
    fun hand(e: JSONObject): Int? {
        val v by lazy { view() }
        fun x(p: JSONObject) = p.getDouble("x").coerceIn(0.0, 1.0) * v.w
        fun y(p: JSONObject) = p.getDouble("y").coerceIn(0.0, 1.0) * v.h
        when (val t = e.getString("t")) {
            "text" -> s("Input.insertText", o("text" to e.getString("text").take(20_000)))
            "key" -> key(e.getString("key"), e.optString("code").ifEmpty { null }, if (e.has("vk")) e.getInt("vk") else null, e.optInt("mods") and 15)
            "wheel" -> wheel(x(e), y(e), e.optDouble("dx", 0.0), e.optDouble("dy", 0.0))
            "move", "down", "up" -> cdp.tell("Input.dispatchMouseEvent", o("type" to mapOf("move" to "mouseMoved", "down" to "mousePressed", "up" to "mouseReleased")[t], "x" to x(e), "y" to y(e), "button" to if (t == "move") null else e.optString("button", "left"), "clickCount" to if (t == "move") null else e.optInt("clicks", 1)))
            "touch" -> {
                val points = e.optJSONArray("points")?.let { a -> List(minOf(a.length(), 5)) { a.getJSONObject(it).let { p -> x(p) to y(p) } } } ?: emptyList()
                val first = points.firstOrNull()
                val f = finger
                when (e.getString("phase")) {
                    "start" -> if (first != null) {
                        val down = Finger(first.first, first.second, if (points.size == 1) pickerAt(first.first + v.x, first.second + v.y) else null)
                        finger = down
                        // On a menu nothing is told to the page yet: it may be the start of a scroll, or a press.
                        if (fingers && down.on == null) touchTold("Start", points)
                    }
                    "move" -> if (f != null && first != null) {
                        if (!f.moved && Math.hypot(first.first - f.x, first.second - f.y) > 8) {
                            f.moved = true
                            if (fingers && f.on != null) touchTold("Start", listOf(f.x to f.y))
                        }
                        if (fingers) { if (f.moved || f.on == null) touchTold("Move", points) } else if (f.moved) wheel(f.x, f.y, f.nowX - first.first, f.nowY - first.second)
                        f.nowX = first.first
                        f.nowY = first.second
                    }
                    else -> if (f != null) {
                        finger = null
                        if (!f.moved && f.on != null) return f.on
                        if (fingers) touchTold("End", emptyList()) else if (!f.moved) click(f.x, f.y)
                    }
                }
            }
            else -> throw IOException("no event \"$t\"")
        }
        return null
    }

    /** The page answers a finger when it has dealt with it, which a question of its own can hold back: nobody waits for that. */
    private fun touchTold(phase: String, points: List<Pair<Double, Double>>) = cdp.tell("Input.dispatchTouchEvent", o("type" to "touch$phase", "touchPoints" to JSONArray().apply { for ((x, y) in points) put(o("x" to x, "y" to y)) }))
    private fun wheel(x: Double, y: Double, dx: Double, dy: Double) = cdp.tell("Input.dispatchMouseEvent", o("type" to "mouseWheel", "x" to x, "y" to y, "deltaX" to dx, "deltaY" to dy))

    /** The menu, date, time or colour field at a point, by its number. */
    private fun pickerAt(x: Double, y: Double): Int? {
        for (f in frames.values) {
            if (f.parent != null && f.url.isEmpty()) continue
            val c = runCatching { corner(f) }.getOrNull()?.takeIf { it.seen && x >= it.x && y >= it.y } ?: continue
            val m = runCatching { call(f, "hit", x - c.x, y - c.y, next.get()) as? JSONObject }.getOrNull() ?: continue
            next.set(maxOf(next.get(), m.getInt("next")))
            val id = m.getJSONObject("control").getInt("id")
            if (runCatching { eval(f, "$WINDOWED(__vara.node($id))") == true }.getOrDefault(false)) { where[id] = f.id; return id }
        }
        return null
    }

    /** A field that is chosen, not written: its kind (`date`, `color`…) and value, or null for any other. */
    fun chosen(id: Int): Pair<String, String>? = (eval(frameOf(id), "(e=>$WINDOWED(e)&&e.tagName==='INPUT'?[e.type,e.value]:null)(__vara.node($id))") as? JSONArray)?.let { it.optString(0) to it.optString(1) }

    /** Put a value into such a field, as the engine's own window would. False when the page's rules refuse it as written. */
    fun setChosen(id: Int, value: String): Boolean = eval(frameOf(id), "((e,v)=>{e.value=v;if(e.value!==v&&v!=='')return false;for(const t of ['input','change'])e.dispatchEvent(new Event(t,{bubbles:true,composed:true}));return true})(__vara.node($id),${JSONObject.quote(value)})") == true

    fun selected(): String = frames.values.firstNotNullOfOrNull { f -> runCatching { call(f, "selected") as? String }.getOrNull()?.ifEmpty { null } }.orEmpty()

    /** A text field has the cursor: the keyboard belongs on the screen. */
    fun typing(): Boolean {
        // Not asked of the page as "do you have the focus": its window is one nobody sees, and it says no with a cursor in a field.
        val top = eval(main, "(()=>{const a=document.activeElement;return !!a&&/^I?FRAME$/.test(a.tagName)})()") == true
        return if (!top) eval(main, TYPING) == true else frames.values.any { f -> f.parent != null && runCatching { eval(f, TYPING) == true }.getOrDefault(false) }
    }

    /** The keyboard came up: the field stays in sight. */
    fun showField() { for (f in frames.values) runCatching { eval(f, "(()=>{const a=document.activeElement;if(a&&a!==document.body&&a.scrollIntoView)a.scrollIntoView({block:'nearest'})})()") } }

    override fun close() {
        closed = true
        cdp.close()
        gates.shutdown()
        ring()
    }

    companion object {
        private fun everything() = o("patterns" to JSONArray().put(o("urlPattern" to "*")))
        /** Key names with their numbers, and what they write. */
        val KEYS: Map<String, Pair<Int, String?>> = mapOf(
            "Enter" to (13 to "\r"), "Tab" to (9 to null), "Escape" to (27 to null), "Backspace" to (8 to null), "Delete" to (46 to null),
            "ArrowDown" to (40 to null), "ArrowUp" to (38 to null), "ArrowLeft" to (37 to null), "ArrowRight" to (39 to null),
            "Home" to (36 to null), "End" to (35 to null), "PageDown" to (34 to null), "PageUp" to (33 to null),
        )
        private const val WINDOWED = "(e=>!!e&&(e.tagName==='SELECT'||e.tagName==='INPUT'&&/^(date|time|month|week|datetime-local|color)$/.test(e.type)))"
        /** In a world of VARA's own, before the page's first script. */
        private const val NO_WINDOWS = "(()=>{const w=$WINDOWED,at=e=>e.composedPath().some(w);for(const t of ['mousedown','click'])addEventListener(t,e=>{if(at(e))e.preventDefault()},true);addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' '||e.altKey)&&at(e))e.preventDefault()},true)})()"
        /** And in the page's: a page may ask for the window itself. */
        private const val NO_PICKER = "for(const c of [self.HTMLInputElement,self.HTMLSelectElement])if(c&&c.prototype.showPicker)c.prototype.showPicker=function(){}"
        private const val TYPING = "(()=>{let a=document.activeElement;while(a&&a.shadowRoot&&a.shadowRoot.activeElement)a=a.shadowRoot.activeElement;return !!a&&!a.readOnly&&!a.disabled&&(a.isContentEditable||a.tagName==='TEXTAREA'||a.tagName==='INPUT'&&!/^(button|checkbox|radio|submit|reset|file|image|range|color|hidden)$/.test(a.type))})()"
    }
}
