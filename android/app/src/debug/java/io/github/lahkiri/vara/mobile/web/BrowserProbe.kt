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
        Thread { probe() }.start()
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
                    val first = s.getInputStream().bufferedReader().readLine()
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
        step("blockWs") { c.send("Network.setBlockedURLs", o("urls" to JSONArray().put("ws://*").put("wss://*"))); "" }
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
        step("ctl") { e.size(tab, PageSize(412, 800)); c.send("Page.navigate", o("url" to "http://127.0.0.1:$port/ctl")); Thread.sleep(1500); "${js("innerWidth")}" }
        for (id in listOf("sel", "date", "color", "file")) step("tap $id") { at("#$id").let { touch("touchStart", it.getDouble(0) - 5 to it.getDouble(1)); touch("touchEnd") }; Thread.sleep(1200); "alive title=${js("document.title")} gone=$gone" }
        step("hold") { at("#text").let { touch("touchStart", 60.0 to it.getDouble(1)); Thread.sleep(900); touch("touchEnd") }; Thread.sleep(600); "selected='${js("String(getSelection())")}' gone=$gone" }
        step("popup") { at("#pop").let { mouse(20.0, it.getDouble(1)) }; Thread.sleep(1200); "${js("location.pathname")}" }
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
        val PAGE = "<!doctype html><title>Probe</title><meta name=viewport content='width=device-width'><style>body{font:18px sans-serif}button{padding:12px}</style><h1>A page for the agent</h1><button id=b onclick=\"this.textContent='pressed '+event.isTrusted\">Press</button><button id=t ontouchstart=\"window.x=1\" onclick=\"this.textContent='tapped '+event.isTrusted+' '+window.x\">Tap</button><form onsubmit=\"document.getElementById('s').textContent='sent';return false\"><input id=i></form><p id=s>-</p><iframe src=/frame></iframe><iframe src=http://localhost:PORT/frame2></iframe><script>new Worker(URL.createObjectURL(new Blob([\"fetch('http://127.0.0.1:PORT/worker')\"])));fetch('http://192.168.77.1/x').catch(()=>{});try{const w=new WebSocket('ws://127.0.0.1:PORT/ws');w.onerror=()=>{window.wsr='error'}}catch(e){window.wsr=String(e)}</script>" + (1..200).joinToString("") { "<p>Row $it</p>" }
    }
}
