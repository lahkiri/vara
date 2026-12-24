package io.github.lahkiri.vara.mobile.web

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection

data class BrowserPage(val id: Int, val title: String, val url: String, val loading: Boolean)

data class BrowserMenu(val id: Int, val x: Double, val y: Double, val options: List<MenuOption>)

/** The browser of one chat, as every VARA tells it (the contract of src/browser): the computer's, and this phone's own. */
data class BrowserState(
    val rev: Int = 0,
    /** none, missing (there is no browser to use), opening, open. */
    val status: String = "none",
    /** The person holds it; otherwise the agent does. Never both. */
    val person: Boolean = false,
    val by: String? = null,
    /** The agent waits for the person: why, in its own words. */
    val ask: String? = null,
    val tabs: List<BrowserPage> = emptyList(),
    val active: Int = 0,
    val size: PageSize = PageSize(1280, 800, 1.0, false),
    /** phone or computer: how pages are laid out, by the person's choice. Null where that VARA knows no choice. */
    val view: String? = null,
    val dialog: PageDialog? = null,
    val menu: BrowserMenu? = null,
    /** A browser is being fetched there: how many of how many MB. */
    val fetching: Pair<Long, Long>? = null,
    val fetchMb: Int? = null,
    val unsandboxed: Boolean = false,
    /** What went wrong, in the host's words; [GONE] and the reasons of [WebEngine] are said in the app's own. */
    val error: String? = null,
    /** A text field has the cursor. Null where the VARA does not say. */
    val typing: Boolean? = null,
) {
    val page: BrowserPage? get() = tabs.firstOrNull { it.id == active }

    companion object {
        /** Android closed the page to free memory. */
        const val GONE = "gone"

        fun of(j: JSONObject): BrowserState {
            fun JSONObject.str(k: String) = if (isNull(k)) null else optString(k).ifEmpty { null }
            fun JSONArray?.objects() = this?.let { a -> List(a.length()) { a.getJSONObject(it) } } ?: emptyList()
            return BrowserState(
                rev = j.optInt("rev"), status = j.optString("status", "none"), person = j.optString("holder") == "person", by = j.str("by"), ask = j.str("ask"),
                tabs = j.optJSONArray("tabs").objects().map { BrowserPage(it.optInt("id"), it.optString("title"), it.optString("url"), it.optBoolean("loading")) },
                active = j.optInt("active"),
                size = j.optJSONObject("size")?.let { PageSize(it.optInt("width", 1280), it.optInt("height", 800), it.optDouble("dpr", 1.0), it.optBoolean("mobile")) } ?: PageSize(1280, 800, 1.0, false),
                view = j.str("view"),
                dialog = j.optJSONObject("dialog")?.let { PageDialog(it.optString("type"), it.optString("message"), it.str("value")) },
                menu = j.optJSONObject("menu")?.let { m -> BrowserMenu(m.optInt("id"), m.optDouble("x"), m.optDouble("y"), m.optJSONArray("options").objects().map { MenuOption(it.optInt("n"), it.optString("text"), it.optBoolean("on"), it.optBoolean("off")) }) },
                fetching = j.optJSONObject("fetching")?.let { it.optLong("done") to it.optLong("total") },
                fetchMb = if (j.has("fetchMb")) j.optInt("fetchMb") else null, unsandboxed = j.optBoolean("unsandboxed"), error = j.str("error"),
                typing = if (j.has("typing")) j.optBoolean("typing") else null,
            )
        }
    }
}

/** One picture of the page. A picture counts only when its number is higher than that of the one shown. */
class BrowserFrame(val n: Int, val jpeg: ByteArray)

/** What the person's fingers and keyboard do, as the contract sends it. x and y are parts (0 to 1) of the page. */
object Hands {
    fun text(s: String) = o("t" to "text", "text" to s)
    fun key(name: String, mods: Int = 0) = o("t" to "key", "key" to name, "code" to name, "vk" to WebTab.KEYS.getValue(name).first, "mods" to mods)
    fun touch(phase: String, points: List<Pair<Float, Float>>) = o("t" to "touch", "phase" to phase, "points" to JSONArray().apply { for ((x, y) in points) put(o("x" to x.toDouble(), "y" to y.toDouble())) })
    fun mouse(what: String, x: Float, y: Float) = o("t" to what, "x" to x.toDouble(), "y" to y.toDouble()).apply { if (what != "move") put("button", "left").put("clicks", 1) }
    fun wheel(x: Float, y: Float, dx: Float, dy: Float) = o("t" to "wheel", "x" to x.toDouble(), "y" to y.toDouble(), "dx" to dx.toDouble(), "dy" to dy.toDouble())

    /**
     * What a keyboard changed in the word it holds, as key presses and text: a phone's keyboard rewrites a word while it
     * is written, and a page only knows letters and Backspace.
     */
    fun rewrite(old: String, new: String): List<JSONObject> {
        var same = old.commonPrefixWith(new).length
        if (same > 0 && old[same - 1].isHighSurrogate()) same--
        val gone = old.codePointCount(same, old.length)
        return List(gone) { key("Backspace") } + if (new.length > same) listOf(text(new.substring(same))) else emptyList()
    }
}

/**
 * The browser of one chat, for the one screen that shows it. [HostDesk] speaks to a VARA (the computer's, or the one in
 * the phone's Linux), [PhoneDesk] is the phone's own. Every call waits, so none is made from the main thread.
 */
interface BrowserDesk {
    /** The state as soon as its number is not [rev]; the same one after a while. */
    fun state(rev: Int?): BrowserState
    /** A picture newer than [after], or null when nothing moved for a while. Throws [NotOpen] when there is no page. */
    fun frame(after: Int): BrowserFrame?
    /** The person opens it, and holds it. */
    fun open(url: String?): BrowserState
    fun control(hold: Boolean, size: PageSize? = null): BrowserState
    fun input(events: List<JSONObject>)
    /** `do`: go, back, forward, reload, close, newTab, tab, closeTab, dialog, choose, copy, view (phone or computer), room. */
    fun act(what: JSONObject): Pair<BrowserState, String?>
    /** Fetch a browser for that machine, after the person said yes. */
    fun fetch(): BrowserState

    class NotOpen : IOException("no page is open")
}

/** The room the screen has for the page. It never takes the browser: told late, after it was given back, it does nothing. */
fun room(size: PageSize) = o("do" to "room", "size" to o("width" to size.width, "height" to size.height, "dpr" to size.dpr, "mobile" to size.mobile))
fun layout(view: String) = o("do" to "view", "view" to view)

/** The browser behind a VARA's routes. What is typed goes into one request and is kept nowhere. */
class HostDesk(session: String, private val call: (method: String, path: String, body: JSONObject?) -> String, private val get: (path: String) -> HttpURLConnection) : BrowserDesk {
    private val base = "/api/sessions/$session/browser"

    private fun post(path: String, body: JSONObject = JSONObject()) = JSONObject(call("POST", base + path, body))

    override fun state(rev: Int?) = BrowserState.of(JSONObject(call("GET", base + if (rev != null) "?rev=$rev" else "", null)))

    override fun frame(after: Int): BrowserFrame? {
        val c = get("$base/frame?after=$after")
        try {
            return when (val status = c.responseCode) {
                200 -> BrowserFrame(c.getHeaderField("x-frame")?.toIntOrNull() ?: (after + 1), c.inputStream.use { it.readBytes() })
                204 -> null
                409 -> throw BrowserDesk.NotOpen()
                else -> throw IOException("the picture was refused ($status)")
            }
        } finally {
            c.disconnect()
        }
    }

    override fun open(url: String?) = BrowserState.of(post("/open", o("url" to url)))
    override fun control(hold: Boolean, size: PageSize?) = BrowserState.of(post("/control", o("hold" to hold, "size" to size?.let { o("width" to it.width, "height" to it.height, "dpr" to it.dpr, "mobile" to it.mobile) })))
    override fun input(events: List<JSONObject>) { if (events.isNotEmpty()) post("/input", o("events" to JSONArray(events))) }
    override fun act(what: JSONObject): Pair<BrowserState, String?> = post("/act", what).let { BrowserState.of(it.getJSONObject("state")) to if (it.has("text")) it.optString("text") else null }
    override fun fetch() = BrowserState.of(post("/fetch"))
}
