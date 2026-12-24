package io.github.lahkiri.vara.mobile.web

import io.github.lahkiri.vara.mobile.engine.AgentBrowser
import io.github.lahkiri.vara.mobile.engine.Ask
import io.github.lahkiri.vara.mobile.engine.ToolContext
import io.github.lahkiri.vara.mobile.engine.ToolError
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException

/**
 * What the phone's agent may do with its browser. The rules are here, where the acts happen: a new site, a control that
 * cannot be undone and Enter outside a search wait for the person; passwords and payment fields are never typed in or
 * read; whatever a page says arrives marked as outside text.
 */
class BrowserTool(private val desk: () -> PhoneDesk, private val lacks: () -> String?) : AgentBrowser {
    override val usable: Boolean get() = lacks() == null

    override fun run(ctx: ToolContext, input: JSONObject): String {
        val d = desk()
        val action = input.optString("action")
        d.asker = { url -> site(ctx, url) == null }
        try {
            if (action == "close") { d.wait(ctx.cancelled); d.close(); return "The browser is closed. Its sign-ins are kept on this phone until the user forgets them in Settings." }
            // A person may hold it: nothing is done or read until they give it back.
            val waited = d.wait(ctx.cancelled)
            val again = if (action == "open") { d.back(ctx.cancelled, create = true); false } else d.back(ctx.cancelled)
            if (again) return "The browser had been closed (unused, or Android needed the memory). It is open again at the same address, but what was typed on the page is gone, and \"$action\" was not done. The page now:\n" + look(d, ctx, 1)
            if (waited && action !in setOf("open", "read", "tabs", "hand_over")) return "The user had the browser in the meantime, so \"$action\" was not done. The page as they left it:\n" + look(d, ctx, 1)
            return act(d, ctx, action, input)
        } catch (e: PhoneDesk.NoPage) {
            throw ToolError("no page is open; use action \"open\" with a url")
        } catch (e: PhoneDesk.Unfit) {
            throw ToolError("this phone's web engine cannot be used for this (${if (e.why == WebEngine.OLD) "it is too old: the user can update \"Android System WebView\" in the Play Store" else "it is missing"})")
        } catch (e: IOException) {
            throw ToolError(e.message ?: "the browser failed")
        } finally {
            d.asker = null
        }
    }

    private fun act(d: PhoneDesk, ctx: ToolContext, action: String, input: JSONObject): String {
        val stop = ctx.cancelled
        fun id(): Int = input.optInt("id").takeIf { it > 0 } ?: throw ToolError("\"$action\" needs the id of a control: the number in [brackets]")
        fun text(k: String): String = if (input.has(k) && !input.isNull(k)) input.get(k).toString() else throw ToolError("\"$action\" needs \"$k\"")
        fun control(n: Int): JSONObject = d.step(stop) { it.what(n) } ?: throw ToolError("there is no [$n] on this page now; use action \"read\"")
        fun after(): String { d.settle(); return look(d, ctx, 1) }

        when (action) {
            "open" -> {
                val url = text("url").trim().let { if (Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:").containsMatchIn(it) && !Regex("^[^/]+:\\d+(/|$)").containsMatchIn(it)) it else (if (WebRules.isLoopback(it.substringBefore('/').substringBefore(':'))) "http://" else "https://") + it }
                site(ctx, url)?.let { throw ToolError("not opened: $it") }
                if (input.optBoolean("new_tab") && d.tabs.any { it.id == d.front && it.url.isNotEmpty() }) d.newTab(stop)
                d.go(stop, url)
                return look(d, ctx, 1)
            }
            "read" -> { d.settle(3000); return look(d, ctx, input.optInt("part", 1)) }
            "click" -> {
                val n = id()
                val c = control(n)
                val label = c.optString("label")
                if (c.optString("kind") == "menu") return "[$n] is a menu: use action \"pick\" with one of: " + options(d, ctx, n)
                if (c.optBoolean("file")) throw ToolError("this phone's browser cannot attach files")
                if (c.optBoolean("risky") && !ctx.ask(Ask(CLICK, "Press “$label”?", "$label\n${where(d)}", label, always = true))) throw ToolError("the user did not approve pressing \"$label\"")
                d.step(stop) { t ->
                    // While the person thought about it, the page may have put something else there.
                    val now = t.what(n)
                    if (now == null || now.optString("label") != label || now.optBoolean("risky") && !c.optBoolean("risky")) throw IOException("[$n] is not \"$label\" any more; read the page again")
                    t.click(n)
                }
                return after()
            }
            "type" -> {
                val n = id()
                val c = control(n)
                if (c.optBoolean("secret")) throw ToolError("[$n] \"${c.optString("label")}\" is for a password or a payment: only the user types there. Use action \"hand_over\" and say what is needed")
                val what = text("text")
                val chosen = d.step(stop) { it.chosen(n) }
                if (chosen != null) { if (!d.step(stop) { it.setChosen(n, what) }) throw ToolError("[$n] takes a ${chosen.first} written like ${example(chosen.first)}") }
                else d.step(stop) { it.type(n, what, input.optBoolean("add")) }
                if (input.optBoolean("submit")) {
                    d.settle(2000)
                    enter(d, ctx, c, what)
                }
                return after()
            }
            "pick" -> {
                val n = id()
                if (control(n).optBoolean("secret")) throw ToolError("[$n] is for a payment: only the user chooses there. Use action \"hand_over\"")
                val want = input.optJSONArray("values")?.let { a -> List(a.length()) { a.optString(it) } } ?: listOf(text("text"))
                val r = d.step(stop) { it.pick(n, want) }
                if (!r.optBoolean("ok")) throw ToolError("there is no \"${r.optString("missing")}\" in [$n]; there is: " + (r.optJSONArray("options")?.let { a -> List(a.length()) { a.optString(it) } }?.joinToString(", ") ?: "nothing"))
                return after()
            }
            "press" -> {
                val key = text("key")
                if (key !in KEYS) throw ToolError("the keys are: ${KEYS.joinToString(", ")}")
                val on = input.optInt("id").takeIf { it > 0 }
                val c = on?.let { control(it) }
                if (on != null) d.step(stop) { it.focus(on, false) }
                if (key == "Enter") enter(d, ctx, c, "") else d.step(stop) { it.key(key) }
                return after()
            }
            "scroll" -> {
                val (x, y) = when (input.optString("to", "down")) { "up" -> 0.0 to -0.8; "left" -> -0.8 to 0.0; "right" -> 0.8 to 0.0; "top" -> 0.0 to -1000.0; "bottom" -> 0.0 to 1000.0; else -> 0.0 to 0.8 }
                d.step(stop) { it.scroll(input.optInt("id").takeIf { n -> n > 0 }, x, y) }
                return after()
            }
            "back" -> return if (d.step(stop) { it.history(-1, wait = false) }) after() else "there is no page before this one"
            "tabs" -> return WebRules.wrap(d.tabs.joinToString("\n") { "tab ${it.id}${if (it.id == d.front) " (in front)" else ""}: ${it.title} — ${it.url}" }.ifEmpty { "no tabs" }, "tabs")
            "tab" -> { d.showTab(stop, input.optInt("tab")); return look(d, ctx, 1) }
            "close_tab" -> { d.closeTab(stop, input.optInt("tab", d.front)); return if (d.tabs.isEmpty()) "closed; no tab is open" else look(d, ctx, 1) }
            "screenshot" -> {
                // What the person typed into a password or card field stays theirs, dots and all.
                val jpeg = d.step(stop) { t -> if (secrets(t.read())) null else t.picture() } ?: throw ToolError("no picture is taken while a password or payment field on the page is filled in; use action \"read\"")
                return "The picture was saved as ${ctx.picture(jpeg, "browser")}. A model that can see pictures gets it with this answer."
            }
            "hand_over" -> return handOver(d, ctx, text("reason").take(300))
            else -> throw ToolError("no action \"$action\"")
        }
    }

    private fun handOver(d: PhoneDesk, ctx: ToolContext, reason: String): String {
        d.asks(reason)
        try {
            if (!ctx.ask(Ask(HAND_OVER, "Your turn in the browser", reason, reason, always = true, browser = JSONObject().put("reason", reason)))) return "The user did not take the browser (\"not now\", or nobody answered in time). Go on without it, or ask them what to do."
            d.wait(ctx.cancelled)
        } finally {
            d.asks(null)
        }
        if (d.back(ctx.cancelled, create = true)) d.settle()
        return "The user has given the browser back. What they typed is theirs: do not ask for it. The page now:\n" + look(d, ctx, 1)
    }

    /** Enter sends a form off: a search may be sent, anything else is the person's to say. */
    private fun enter(d: PhoneDesk, ctx: ToolContext, on: JSONObject?, typed: String) {
        val label = on?.optString("label").orEmpty()
        if (on?.optString("form") != "get" && !ctx.ask(Ask(SUBMIT, "Press Enter to send this?", listOf(label, typed.take(500), where(d)).filter { it.isNotBlank() }.joinToString("\n"), label, always = true))) throw ToolError("the user did not approve pressing Enter; nothing was sent")
        d.step(ctx.cancelled) { it.key("Enter") }
    }

    /** Null when the agent may go there, else why not. */
    private fun site(ctx: ToolContext, url: String): String? {
        val d = desk()
        return when (val v = d.sites.check(url)) {
            is SitePolicy.Allow -> null
            is SitePolicy.Deny -> v.why
            is SitePolicy.Ask -> if (ctx.ask(Ask(SITE, "Open ${v.host} in the browser?", url.take(2000), v.host))) { d.sites.allow(v.host); null } else "the user did not approve ${v.host}"
        }
    }

    private fun where(d: PhoneDesk) = d.tabs.firstOrNull { it.id == d.front }?.url?.take(300).orEmpty()
    private fun options(d: PhoneDesk, ctx: ToolContext, n: Int) = d.step(ctx.cancelled) { it.options(n) }?.filterNot { it.off }?.take(60)?.joinToString(", ") { "\"${it.text}\"" } ?: "nothing"
    private fun secrets(r: JSONObject) = r.optJSONArray("elements")?.let { a -> (0 until a.length()).any { a.getJSONObject(it).let { e -> e.optBoolean("secret") && e.optBoolean("filled") } } } == true
    private fun example(type: String) = mapOf("date" to "2026-01-31", "time" to "14:05", "month" to "2026-01", "week" to "2026-W05", "datetime-local" to "2026-01-31T14:05", "color" to "#1a2b3c")[type] ?: "it asks for"

    /** The page as the model gets it: in parts, with what the page did marked as the page's own words. */
    private fun look(d: PhoneDesk, ctx: ToolContext, part: Int): String {
        val (r, notes) = d.step(ctx.cancelled) { it.read() to it.takeNotes() }
        val parts = parts(r.optString("text"))
        val n = part.coerceIn(1, parts.size)
        val scroll = r.optJSONObject("scroll")
        val more = if (parts.size > 1) "Part $n of ${parts.size} of the page's text; action \"read\" with part ${if (n < parts.size) n + 1 else 1} gives another.\n" else ""
        val below = if (scroll != null && scroll.optInt("page") > scroll.optInt("view") + 8) "The screen shows ${scroll.optInt("y")} to ${scroll.optInt("y") + scroll.optInt("view")} of ${scroll.optInt("page")} points; the text is of the whole page.\n" else ""
        val hints = listOfNotNull(
            "This page asks for a sign-in. Only the user signs in: use action \"hand_over\" with the reason.".takeIf { r.optBoolean("signIn") },
            "This page checks that a person is there. Do not try to get past it: use action \"hand_over\".".takeIf { r.optBoolean("robot") },
        ).joinToString("\n")
        val body = "Title: ${r.optString("title")}\nAddress: ${r.optString("url")}\n" + (if (notes.isEmpty()) "" else "What the browser noted: ${notes.joinToString("; ")}\n") + "\n" + parts[n - 1].ifEmpty { "(an empty page)" }
        return more + below + WebRules.wrap(body, r.optString("url")) + if (hints.isEmpty()) "" else "\n$hints"
    }

    companion object {
        const val SITE = "browser.origin"
        const val CLICK = "browser.click"
        const val SUBMIT = "browser.submit"
        const val HAND_OVER = "browser.handover"
        private const val PART = 16_000
        private val KEYS = listOf("Enter", "Tab", "Escape", "Backspace", "Delete", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "PageDown", "PageUp")

        /** Cut at a line, so a control is never cut in two. */
        fun parts(text: String, size: Int = PART): List<String> {
            val out = ArrayList<String>()
            var rest = text
            while (rest.length > size) {
                val at = rest.lastIndexOf('\n', size).takeIf { it > size / 2 } ?: size
                out += rest.substring(0, at)
                rest = rest.substring(at).trimStart('\n')
            }
            return out + rest
        }
    }
}
