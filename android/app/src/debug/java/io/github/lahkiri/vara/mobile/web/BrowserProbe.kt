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
        val server = ServerSocket(0, 20, InetAddress.getByName("127.0.0.1"))
        Thread {
            while (true) runCatching {
                server.accept().use { s ->
                    val first = s.getInputStream().bufferedReader().readLine()
                    val body = if ("/frame" in first) "<button onclick=\"this.textContent='in frame pressed'\">Frame button</button>" else PAGE
                    s.getOutputStream().write("HTTP/1.1 200 OK\r\ncontent-type: text/html\r\nset-cookie: a=1\r\ncontent-length: ${body.toByteArray().size}\r\nconnection: close\r\n\r\n$body".toByteArray())
                }
            }
        }.apply { isDaemon = true }.start()
        say("webview ${WebView.getCurrentWebViewPackage()?.versionName} api ${android.os.Build.VERSION.SDK_INT}")
        val e = BrowserEngine(applicationContext)
        step("start") { e.start(); e.ask(BrowserService.SIZE, "w" to 412, "h" to 800, "dpi" to 160); e.ask(BrowserService.OPEN, "tab" to 1); "pid ${e.pid} mine ${android.os.Process.myPid()}" }
        val c = try { e.door(1) } catch (x: Exception) { say("door FAILED $x"); say("done"); return }
        say("door: ok")
        fun js(s: String): Any? = c.send("Runtime.evaluate", o("expression" to s, "returnByValue" to true, "awaitPromise" to true)).let { it.optJSONObject("exceptionDetails")?.let { x -> throw IllegalStateException(x.toString().take(200)) }; it.getJSONObject("result").opt("value") }
        var frames = 0; var bytes = 0L; var paused = 0
        c.on { m, p ->
            if (m == "Page.screencastFrame") { frames++; bytes += p.getString("data").length * 3L / 4; c.tell("Page.screencastFrameAck", o("sessionId" to p.getInt("sessionId"))) }
            if (m == "Fetch.requestPaused") { paused++; c.tell("Fetch.continueRequest", o("requestId" to p.getString("requestId"))) }
        }
        step("enable") { c.send("Page.enable"); c.send("Runtime.enable"); c.send("DOM.enable"); "" }
        step("fetch.enable") { c.send("Fetch.enable", o("patterns" to JSONArray().put(o("urlPattern" to "*")))); "" }
        step("navigate") { c.send("Page.navigate", o("url" to "http://127.0.0.1:${server.localPort}/")); Thread.sleep(2500); "${js("document.title")} paused=$paused" }
        step("isolatedWorld") {
            val frame = c.send("Page.getFrameTree").getJSONObject("frameTree").getJSONObject("frame").getString("id")
            val w = c.send("Page.createIsolatedWorld", o("frameId" to frame, "worldName" to "vara")).getInt("executionContextId")
            c.send("Runtime.evaluate", o("expression" to "document.querySelectorAll('button').length", "contextId" to w, "returnByValue" to true)).getJSONObject("result").get("value").toString()
        }
        step("mouse") {
            val r = JSONArray(js("(()=>{const r=document.getElementById('b').getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()") as String)
            for (t in listOf("mousePressed", "mouseReleased")) c.send("Input.dispatchMouseEvent", o("type" to t, "x" to r.getDouble(0), "y" to r.getDouble(1), "button" to "left", "clickCount" to 1))
            Thread.sleep(300); "${js("document.getElementById('b').textContent")}"
        }
        step("touch") {
            val r = JSONArray(js("(()=>{const r=document.getElementById('t').getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()") as String)
            c.send("Input.dispatchTouchEvent", o("type" to "touchStart", "touchPoints" to JSONArray().put(o("x" to r.getDouble(0), "y" to r.getDouble(1)))))
            c.send("Input.dispatchTouchEvent", o("type" to "touchEnd", "touchPoints" to JSONArray()))
            Thread.sleep(500); "${js("document.getElementById('t').textContent")}"
        }
        step("focusEmulation") { c.send("Emulation.setFocusEmulationEnabled", o("enabled" to true)); "" }
        step("insertText") { js("document.getElementById('i').focus()"); c.send("Input.insertText", o("text" to "hello مرحبا")); "${js("document.getElementById('i').value")}" }
        step("key") {
            for (t in listOf("keyDown", "keyUp")) c.send("Input.dispatchKeyEvent", o("type" to t, "key" to "Enter", "code" to "Enter", "windowsVirtualKeyCode" to 13, "text" to if (t == "keyDown") "\r" else ""))
            Thread.sleep(300); "${js("document.getElementById('s').textContent")}"
        }
        step("axTree") { c.send("Accessibility.getFullAXTree").getJSONArray("nodes").length().toString() }
        step("screenshot") { val t = System.currentTimeMillis(); val d = Base64.decode(c.send("Page.captureScreenshot", o("format" to "png")).getString("data"), 0); File(filesDir, "probe.png").writeBytes(d); "${d.size} bytes ${System.currentTimeMillis() - t} ms" }
        step("screencast") {
            c.send("Page.startScreencast", o("format" to "jpeg", "quality" to 60, "maxWidth" to 800, "maxHeight" to 1600)); Thread.sleep(500)
            frames = 0; bytes = 0; val t = System.currentTimeMillis()
            for (i in 1..60) { js("scrollBy(0,30)"); Thread.sleep(16) }
            val s = (System.currentTimeMillis() - t) / 1000.0; c.send("Page.stopScreencast")
            "%.1f fps, %d KB a frame".format(frames / s, if (frames > 0) bytes / frames / 1024 else 0)
        }
        step("metrics") { c.send("Emulation.setDeviceMetricsOverride", o("width" to 1280, "height" to 800, "deviceScaleFactor" to 1, "mobile" to false)); "${js("innerWidth+'x'+innerHeight")}" }
        step("metrics.clear") { c.send("Emulation.clearDeviceMetricsOverride"); "${js("innerWidth+'x'+innerHeight")}" }
        step("resize") { e.ask(BrowserService.SIZE, "w" to 700, "h" to 900, "dpi" to 160); Thread.sleep(700); "${js("innerWidth+'x'+innerHeight+' dpr '+devicePixelRatio")}" }
        step("secondTab") { e.ask(BrowserService.OPEN, "tab" to 2); e.door(2).use { d -> d.send("Runtime.evaluate", o("expression" to "location.href", "returnByValue" to true)).getJSONObject("result").getString("value") } }
        step("firstTabHidden") { "${js("document.visibilityState")}" }
        step("createTarget") { c.send("Target.createTarget", o("url" to "about:blank")).toString() }
        step("cookies") { c.send("Network.getCookies").getJSONArray("cookies").length().toString() }
        step("ua") { "${js("navigator.userAgent")} webdriver=${js("navigator.webdriver")}" }
        step("appClosed") {
            runOnUiThread { moveTaskToBack(true) }; Thread.sleep(4000); e.ask(BrowserService.SHOW, "tab" to 1)
            frames = 0; c.send("Page.startScreencast", o("format" to "jpeg", "quality" to 60)); js("document.body.style.background='#cfe'"); Thread.sleep(1500)
            val d = Base64.decode(c.send("Page.captureScreenshot", o("format" to "png")).getString("data"), 0); File(filesDir, "probe-closed.png").writeBytes(d); "frames $frames, picture ${d.size} bytes"
        }
        say("done")
    }

    private companion object {
        val PAGE = "<!doctype html><title>Probe</title><meta name=viewport content='width=device-width'><style>body{font:18px sans-serif}button{padding:12px}</style><h1>A page for the agent</h1><button id=b onclick=\"this.textContent='pressed '+event.isTrusted\">Press</button><button id=t ontouchstart=\"window.x=1\" onclick=\"this.textContent='tapped '+event.isTrusted+' '+window.x\">Tap</button><form onsubmit=\"document.getElementById('s').textContent='sent';return false\"><input id=i></form><p id=s>-</p><iframe src=/frame></iframe>" + (1..200).joinToString("") { "<p>Row $it</p>" }
    }
}
