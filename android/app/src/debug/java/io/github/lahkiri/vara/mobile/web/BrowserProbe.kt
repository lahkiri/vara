package io.github.lahkiri.vara.mobile.web

import android.app.Activity
import android.os.Bundle
import android.util.Base64
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.ConcurrentHashMap

/** Debug builds only: what this phone's own web engine lets VARA do through its DevTools door. Writes files/probe.txt. */
class BrowserProbe : Activity() {
    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        if (!begun) Thread { probe() }.start()
        begun = true
    }

    private fun probe() {
        val f = File(filesDir, "probe.txt").apply { writeText("") }
        fun say(s: String) { f.appendText("$s\n"); android.util.Log.i("VARAPROBE", s) }
        fun o(vararg p: Pair<String, Any?>) = JSONObject().apply { for ((k, v) in p) put(k, v) }
        fun step(name: String, run: () -> String) = say("$name: " + try { "ok ${run()}" } catch (e: Throwable) { "FAILED ${e.javaClass.simpleName} ${e.message}" })
        val asked = ConcurrentHashMap.newKeySet<String>()
        val server = ServerSocket(0, 20, InetAddress.getByName("127.0.0.1"))
        val port = server.localPort
        Thread {
            while (true) runCatching {
                val s = server.accept()
                Thread { runCatching { s.use {
                    val first = s.getInputStream().bufferedReader().readLine() ?: return@runCatching
                    asked += first.split(' ')[1]
                    val body = when {
                        "/frame" in first -> "<button onclick=\"this.textContent='in frame pressed'\">Frame button</button>"
                        "/wide" in first -> "<!doctype html><title>Wide</title><div style='width:900px'>w</div><button id=b style='position:absolute;left:700px;top:300px' onclick=\"this.textContent='wide '+event.isTrusted\">Far</button>"
                        "/ctl" in first -> "<!doctype html><title>Ctl</title><meta name=viewport content='width=device-width'><style>input,select,p{display:block;height:44px;margin:0 0 10px}</style><select id=sel><option>one<option>two</select><input id=date type=date><input id=color type=color><input id=file type=file><p id=text>some words to hold a finger on</p><a id=pop target=_blank href=/frame>new window</a>"
                        else -> PAGE.replace("PORT", "$port")
                    }
                    s.getOutputStream().write("HTTP/1.1 200 OK\r\ncontent-type: text/html\r\nset-cookie: a=1; max-age=9999\r\ncontent-length: ${body.toByteArray().size}\r\nconnection: close\r\n\r\n$body".toByteArray())
                } } }.start()
            }
        }.apply { isDaemon = true }.start()
        say("webview ${WebView.getCurrentWebViewPackage()?.versionName} api ${android.os.Build.VERSION.SDK_INT}")
        val e = BrowserEngine(applicationContext)
        say("lacks: ${e.lacks()}")
        var tab = 0
        step("start") { tab = e.open(PageSize(412, 800)); "pid ${e.pid} mine ${android.os.Process.myPid()}" }
        val c = try { e.door(tab) } catch (x: Exception) { say("door FAILED $x"); say("done"); return }
        say("door: ok")
        fun js(s: String, d: Cdp = c): Any? = d.send("Runtime.evaluate", o("expression" to s, "returnByValue" to true, "awaitPromise" to true)).let { it.optJSONObject("exceptionDetails")?.let { x -> throw IllegalStateException(x.toString().take(200)) }; it.getJSONObject("result").opt("value") }
        fun at(q: String): JSONArray = JSONArray(js("(()=>{const r=document.querySelector('$q').getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()") as String)
        fun mouse(x: Double, y: Double) { for (t in listOf("mousePressed", "mouseReleased")) c.send("Input.dispatchMouseEvent", o("type" to t, "x" to x, "y" to y, "button" to "left", "clickCount" to 1), timeoutMs = 4000) }
        fun touch(type: String, vararg p: Pair<Double, Double>) = c.send("Input.dispatchTouchEvent", o("type" to type, "touchPoints" to JSONArray().apply { for ((x, y) in p) put(o("x" to x, "y" to y)) }), timeoutMs = 4000)
        var frames = 0; var bytes = 0L; val paused = ConcurrentHashMap.newKeySet<String>(); val attached = ConcurrentHashMap.newKeySet<String>(); var dialog = ""; val gone = java.util.concurrent.atomic.AtomicInteger()
        c.on { m, p, s ->
            if (m == "Page.screencastFrame") { frames++; bytes += p.getString("data").length * 3L / 4; c.tell("Page.screencastFrameAck", o("sessionId" to p.getInt("sessionId"))) }
            if (m == "Fetch.requestPaused") { paused += p.getJSONObject("request").getString("url").substringAfter("$port"); c.tell("Fetch.continueRequest", o("requestId" to p.getString("requestId")), s) }
            if (m == "Target.attachedToTarget") { attached += p.getJSONObject("targetInfo").getString("type"); val id = p.getString("sessionId"); c.tell("Fetch.enable", o("patterns" to JSONArray().put(o("urlPattern" to "*"))), id); c.tell("Runtime.runIfWaitingForDebugger", o(), id) }
            if (m == "Page.javascriptDialogOpening") dialog = p.optString("type") + ":" + p.optString("message")
            if (m == Cdp.GONE) gone.incrementAndGet()
        }
        step("enable") { c.send("Page.enable"); c.send("Runtime.enable"); c.send("DOM.enable"); c.send("Network.enable"); "" }
        step("fetch.enable") { c.send("Fetch.enable", o("patterns" to JSONArray().put(o("urlPattern" to "*")))); "" }
        step("bypassServiceWorker") { c.send("Network.setBypassServiceWorker", o("bypass" to true)); "" }
        step("autoAttach") { c.send("Target.setAutoAttach", o("autoAttach" to true, "waitForDebuggerOnStart" to true, "flatten" to true)); "" }
        step("navigate") { c.send("Page.navigate", o("url" to "http://127.0.0.1:$port/")); Thread.sleep(3500); "${js("document.title")} paused=$paused attached=$attached asked=$asked" }
        step("ws") { "blocked=" + ("/ws" !in asked) + " " + js("window.wsr") }
        step("isolatedWorld") {
            val frame = c.send("Page.getFrameTree").getJSONObject("frameTree")
            val w = c.send("Page.createIsolatedWorld", o("frameId" to frame.getJSONObject("frame").getString("id"), "worldName" to "vara")).getInt("executionContextId")
            c.send("Runtime.evaluate", o("expression" to assets.open("browser/reader.js").bufferedReader().readText(), "contextId" to w, "returnByValue" to true))
            c.send("Runtime.evaluate", o("expression" to "__vara.read(1).text.slice(0,120)", "contextId" to w, "returnByValue" to true)).getJSONObject("result").get("value").toString().replace("\n", "|") + " childFrames=" + (frame.optJSONArray("childFrames")?.length() ?: 0)
        }
        step("mouse") { at("#b").let { mouse(it.getDouble(0), it.getDouble(1)) }; Thread.sleep(300); "${js("document.getElementById('b').textContent")}" }
        step("focusEmulation") { c.send("Emulation.setFocusEmulationEnabled", o("enabled" to true)); "" }
        step("touchEmulation") { c.send("Emulation.setTouchEmulationEnabled", o("enabled" to true, "maxTouchPoints" to 5)); "" }
        step("touch") { at("#t").let { touch("touchStart", it.getDouble(0) to it.getDouble(1)); touch("touchEnd") }; Thread.sleep(500); "${js("document.getElementById('t').textContent")}" }
        step("touchScroll") { touch("touchStart", 200.0 to 600.0); for (i in 1..20) { touch("touchMove", 200.0 to 600.0 - i * 20); Thread.sleep(12) }; touch("touchEnd"); Thread.sleep(600); "${js("scrollY")}" }
        step("insertText") { js("scrollTo(0,0);document.getElementById('i').focus()"); c.send("Input.insertText", o("text" to "hello مرحبا")); "${js("document.getElementById('i').value")}" }
        step("key") {
            for (t in listOf("keyDown", "keyUp")) c.send("Input.dispatchKeyEvent", o("type" to t, "key" to "Enter", "code" to "Enter", "windowsVirtualKeyCode" to 13, "text" to if (t == "keyDown") "\r" else ""))
            Thread.sleep(300); "${js("document.getElementById('s').textContent")}"
        }
        step("dialog") {
            c.tell("Runtime.evaluate", o("expression" to "window.answer=confirm('really?')")); Thread.sleep(700); val d = dialog
            c.send("Page.handleJavaScriptDialog", o("accept" to true), timeoutMs = 5000); "$d answer=${js("window.answer")}"
        }
        step("screenshot") { val t = System.currentTimeMillis(); val d = Base64.decode(c.send("Page.captureScreenshot", o("format" to "png")).getString("data"), 0); File(filesDir, "probe.png").writeBytes(d); "${d.size} bytes ${System.currentTimeMillis() - t} ms" }
        step("size") { e.size(tab, PageSize(412, 600, 2.0)); Thread.sleep(700); "${js("innerWidth+'x'+innerHeight+' dpr '+devicePixelRatio")}" }
        step("screencast") {
            c.send("Page.startScreencast", o("format" to "jpeg", "quality" to 60, "maxWidth" to 824, "maxHeight" to 1600)); Thread.sleep(500)
            frames = 0; bytes = 0; val t = System.currentTimeMillis()
            for (i in 1..60) { js("scrollBy(0,30)"); Thread.sleep(16) }
            val s = (System.currentTimeMillis() - t) / 1000.0; c.send("Page.stopScreencast")
            "%.1f fps, %d KB a frame".format(frames / s, if (frames > 0) bytes / frames / 1024 else 0)
        }
        step("wide") {
            c.send("Page.navigate", o("url" to "http://127.0.0.1:$port/wide")); Thread.sleep(1500)
            val m = c.send("Page.getLayoutMetrics"); val v = m.optJSONObject("cssVisualViewport") ?: m.getJSONObject("visualViewport")
            at("#b").let { mouse(it.getDouble(0), it.getDouble(1)) }; Thread.sleep(300)
            "inner ${js("innerWidth+'x'+innerHeight")} visual ${v.optDouble("clientWidth")}x${v.optDouble("clientHeight")} scale ${v.optDouble("scale")} -> ${js("document.getElementById('b').textContent")}"
        }
        // From here on the app's own code drives the page, on a display of twice the dots from the start.
        c.close(); e.close(tab)
        val sites = SitePolicy()
        var lost = 0
        tab = e.open(PageSize(412, 800, 2.0))
        val c2 = e.door(tab)
        val t = WebTab(c2, sites, assets.open("browser/reader.js").bufferedReader().readText(), object : WebTab.Hooks {
            override fun want(url: String) = false
            override fun personHolds() = true
            override fun changed() = Unit
            override fun picture(jpeg: ByteArray) { frames++ }
            override fun gone() { lost++ }
        }, e.fingers)
        fun at(q: String, d: Cdp): Pair<Float, Float> = JSONArray(js("(()=>{const r=document.querySelector('$q').getBoundingClientRect();return JSON.stringify([(r.x+Math.min(40,r.width/2))/innerWidth,(r.y+r.height/2)/innerHeight])})()", d) as String).let { it.getDouble(0).toFloat() to it.getDouble(1).toFloat() }
        fun tap(p: Pair<Float, Float>, ms: Long = 60): Int? { t.hand(Hands.touch("start", listOf(p))); Thread.sleep(ms); return t.hand(Hands.touch("end", emptyList())).also { Thread.sleep(900) } }
        step("tab.open") { t.open(); t.go("http://127.0.0.1:$port/ctl"); "${t.title} fingers=${e.fingers} ${js("innerWidth+'x'+innerHeight+' dpr '+devicePixelRatio", c2)}" }
        for (id in listOf("sel", "date", "color", "file")) step("tab.tap $id") { val on = tap(at("#$id", c2)); "wants=${on != null} ${on?.let { x -> t.options(x)?.map { it.text } ?: t.chosen(x) }} lost=$lost" }
        step("tab.mouse on select") { val p = at("#sel", c2); t.hand(Hands.mouse("down", p.first, p.second)); t.hand(Hands.mouse("up", p.first, p.second)); Thread.sleep(900); "${js("document.title", c2)} lost=$lost" }
        step("tab.showPicker") { js("document.getElementById('date').onclick=e=>{window.sp='asked';e.target.showPicker&&e.target.showPicker()}", c2); val p = at("#date", c2); t.hand(Hands.mouse("down", p.first, p.second)); t.hand(Hands.mouse("up", p.first, p.second)); Thread.sleep(900); "${js("window.sp", c2)} lost=$lost" }
        step("tab.hold") { tap(at("#text", c2), 1200); "selected='${js("String(getSelection())", c2)}' lost=$lost" }
        step("tab.read+type") { t.go("http://127.0.0.1:$port/"); val r = t.read(); val i = r.getJSONArray("elements").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }; val f = i.first { it.getString("kind") == "text field" }.getInt("id"); t.type(f, "كتب here", false); "${i.size} controls, value='${js("document.getElementById('i').value", c2)}' typing=${t.typing()}" }
        step("tab.press") { val r = t.read().getJSONArray("elements"); val b1 = r.getJSONObject(0).getInt("id"); t.click(b1); t.settle(); "${js("document.getElementById('b').textContent", c2)}" }
        step("tab.press in frame") { val a = t.read().getJSONArray("elements"); val f = (0 until a.length()).map { a.getJSONObject(it) }.first { "Frame" in it.getString("label") }.getInt("id"); t.click(f); t.settle(); "${t.what(f)?.getString("label")}" }
        step("tab.scroll by finger") { js("scrollTo(0,0)", c2); t.hand(Hands.touch("start", listOf(.5f to .8f))); for (i in 1..20) { t.hand(Hands.touch("move", listOf(.5f to .8f - i * .025f))); Thread.sleep(16) }; t.hand(Hands.touch("end", emptyList())); Thread.sleep(900); "${js("scrollY", c2)}" }
        step("tab.resize") { e.size(tab, PageSize(412, 420, 2.0)); t.resized(); Thread.sleep(700); "${js("innerWidth+'x'+innerHeight+' dpr '+devicePixelRatio", c2)}" }
        step("tab.picture") { t.watch(true, PageSize(412, 420, 2.0)); frames = 0; js("scrollBy(0,50)", c2); Thread.sleep(500); t.watch(false, PageSize(412, 420, 2.0)); "frames $frames, ${t.picture().size} bytes" }
        t.close(); e.close(tab)
        tab = e.open(PageSize(412, 800))
        val d3 = e.door(tab)
        d3.send("Page.enable")
        step("popup") { d3.send("Page.navigate", o("url" to "http://127.0.0.1:$port/ctl")); Thread.sleep(1500); val p = JSONArray(js("(()=>{const r=document.querySelector('#pop').getBoundingClientRect();return JSON.stringify([r.x+20,r.y+8])})()", d3) as String); for (k in listOf("mousePressed", "mouseReleased")) d3.send("Input.dispatchMouseEvent", o("type" to k, "x" to p.getDouble(0), "y" to p.getDouble(1), "button" to "left", "clickCount" to 1)); Thread.sleep(1200); "${js("location.pathname", d3)}" }
        rest(e, d3, tab, port, asked, ::say)
    }

    private fun rest(e: BrowserEngine, c: Cdp, first: Int, port: Int, asked: Set<String>, say: (String) -> Unit) {
        var tab = first
        fun o(vararg p: Pair<String, Any?>) = JSONObject().apply { for ((k, v) in p) put(k, v) }
        fun step(name: String, run: () -> String) = say("$name: " + try { "ok ${run()}" } catch (e: Throwable) { "FAILED ${e.javaClass.simpleName} ${e.message}" })
        fun js(s: String, d: Cdp = c): Any? = d.send("Runtime.evaluate", o("expression" to s, "returnByValue" to true, "awaitPromise" to true)).let { it.optJSONObject("exceptionDetails")?.let { x -> throw IllegalStateException(x.toString().take(200)) }; it.getJSONObject("result").opt("value") }
        var frames = 0
        val gone = java.util.concurrent.atomic.AtomicInteger()
        c.on { m, p, _ ->
            if (m == "Page.screencastFrame") { frames++; c.tell("Page.screencastFrameAck", o("sessionId" to p.getInt("sessionId"))) }
            if (m == Cdp.GONE) gone.incrementAndGet()
        }
        step("secondTab") {
            val two = e.open(PageSize(412, 800)); e.door(two).use { d ->
                d.send("Page.enable"); d.send("Page.navigate", o("url" to "http://127.0.0.1:$port/")); Thread.sleep(2000)
                js("document.getElementById('i').focus()", d); d.send("Input.insertText", o("text" to "two")); val shot = d.send("Page.captureScreenshot", o("format" to "jpeg"), timeoutMs = 5000).getString("data").length
                c.send("Page.navigate", o("url" to "http://127.0.0.1:$port/")); Thread.sleep(2000); js("document.getElementById('i').focus()"); c.send("Input.insertText", o("text" to "one"))
                "one=${js("document.getElementById('i').value")} two=${js("document.getElementById('i').value", d)} picture $shot"
            }.also { e.close(two) }
        }
        step("historyBack") { val h = c.send("Page.getNavigationHistory"); "${h.getInt("currentIndex")} of ${h.getJSONArray("entries").length()}" }
        step("cookies") { c.send("Network.getCookies").getJSONArray("cookies").length().toString() }
        step("away") {
            c.send("Page.navigate", o("url" to "http://example.com/")); Thread.sleep(4000)
            val t = "${js("document.title")}"
            js("const w1=new WebSocket('ws://127.0.0.1:$port/ws-away');w1.onerror=()=>window.w1='refused';w1.onopen=()=>window.w1='OPEN';new Worker(URL.createObjectURL(new Blob([\"new WebSocket('ws://127.0.0.1:$port/ws-worker');fetch('http://127.0.0.1:$port/fetch-worker')\"])));fetch('http://127.0.0.1:$port/fetch-page',{mode:'no-cors'}).catch(e=>window.f1=String(e));fetch('http://127.0.0.1.nip.io:$port/fetch-name',{mode:'no-cors'}).catch(e=>window.f2=String(e));1")
            Thread.sleep(4000)
            "title='$t' ws=${js("window.w1")} fetch=${js("window.f1")} name=${js("window.f2")} reached=${asked.filter { "away" in it || "worker" in it || "fetch-" in it }}"
        }
        step("name inside") { val r = c.send("Page.navigate", o("url" to "http://127.0.0.1.nip.io:$port/inside")); Thread.sleep(2000); "error=${r.optString("errorText")} status text='${js("document.body.innerText.slice(0,80)")}' reached=${asked.any { "inside" in it }}" }
        step("no such https") { val r = c.send("Page.navigate", o("url" to "https://no-such-name-for-vara.example/")); Thread.sleep(2500); "error=${r.optString("errorText")} '${js("document.body.innerText.slice(0,60)")}'" }
        step("nobody there") { val r = c.send("Page.navigate", o("url" to "http://127.0.0.1:1/")); Thread.sleep(2500); "error=${r.optString("errorText")} '${js("document.body.innerText.slice(0,60)")}'" }
        step("https") { c.send("Page.navigate", o("url" to "https://example.com/")); Thread.sleep(3000); "${js("document.title+' '+location.protocol")}" }
        step("back home") { c.send("Page.navigate", o("url" to "http://127.0.0.1:$port/")); Thread.sleep(2000); "${js("document.title")}" }
        step("ua") { "${js("navigator.userAgent")} webdriver=${js("navigator.webdriver")}" }
        step("appClosed") {
            runOnUiThread { moveTaskToBack(true) }; Thread.sleep(4000)
            frames = 0; c.send("Page.startScreencast", o("format" to "jpeg", "quality" to 60)); js("document.body.style.background='#cfe'"); Thread.sleep(1500)
            val d = Base64.decode(c.send("Page.captureScreenshot", o("format" to "png")).getString("data"), 0); File(filesDir, "probe-closed.png").writeBytes(d); "frames $frames, picture ${d.size} bytes"
        }
        step("pageCrash") { val g = gone.get(); c.tell("Page.crash"); Thread.sleep(3000); "gone ${gone.get() - g}" }
        step("reopen") { val t = e.open(PageSize(412, 800)); tab = t; e.door(t).use { d -> d.send("Page.enable"); d.send("Page.navigate", o("url" to "http://127.0.0.1:$port/")); Thread.sleep(2000); "${js("document.title+' cookie '+document.cookie", d)} pid ${e.pid}" } }
        step("killed") { val old = e.pid; android.os.Process.killProcess(old); Thread.sleep(2500); val t = e.open(PageSize(412, 800)); tab = t; e.door(t).use { d -> "$old -> ${e.pid} ${js("location.href", d)}" } }
        step("forget") { val k = e.kept(); e.forget(); "$k -> ${e.kept()}" }
        say("done")
    }

    private companion object {
        var begun = false
        val PAGE = "<!doctype html><title>Probe</title><meta name=viewport content='width=device-width'><style>body{font:18px sans-serif}button{padding:12px}</style><h1>A page for the agent</h1><button id=b onclick=\"this.textContent='pressed '+event.isTrusted\">Press</button><button id=t ontouchstart=\"window.x=1\" onclick=\"this.textContent='tapped '+event.isTrusted+' '+window.x\">Tap</button><form onsubmit=\"document.getElementById('s').textContent='sent';return false\"><input id=i></form><p id=s>-</p><iframe src=/frame></iframe><iframe src=http://localhost:PORT/frame2></iframe><script>new Worker(URL.createObjectURL(new Blob([\"fetch('http://127.0.0.1:PORT/worker')\"])));fetch('http://192.168.77.1/x').catch(()=>{});try{const w=new WebSocket('ws://127.0.0.1:PORT/ws');w.onerror=()=>{window.wsr='error'}}catch(e){window.wsr=String(e)}</script>" + (1..200).joinToString("") { "<p>Row $it</p>" }
    }
}
