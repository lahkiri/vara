package io.github.lahkiri.vara.mobile.web

import android.annotation.SuppressLint
import android.app.Presentation
import android.app.Service
import android.content.Intent
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.Process
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ServiceWorkerController
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout

/**
 * The phone's own browser, in a process of its own (`:web`). It owns the tabs and nothing else: what is opened, read
 * and pressed is decided in the app and sent through the engine's DevTools door ([Cdp]), as on a computer.
 *
 * - The door is open for every page of the process that opens it, so VARA's own pages live in another process.
 *   Android lets only this app's user (and adb, on a phone with USB debugging on) through it.
 * - Every tab is drawn on a private display of its own that nobody sees, so the agent can go on with the app closed.
 * - Its cookies and storage are apart from every other page the app shows.
 */
class BrowserService : Service() {
    /** One tab: a page and the display it is drawn on. */
    private inner class Tab(val web: WebView, val display: VirtualDisplay, val stage: Presentation, var images: ImageReader) {
        /** Where the page is: what it may load depends on it. Read off the main thread. */
        @Volatile var at = "about:blank"

        fun size(w: Int, h: Int, dpi: Int) {
            val next = images(w, h)
            display.resize(w, h, dpi)
            display.surface = next.surface
            images.close()
            images = next
        }

        fun end() {
            (web.parent as? ViewGroup)?.removeView(web)
            web.destroy()
            stage.dismiss()
            display.release()
            images.close()
        }
    }

    private val tabs = LinkedHashMap<Int, Tab>()
    private var out: WayOut? = null
    private val drain = HandlerThread("vara-frames").apply { start() }

    private val inbox = Messenger(object : Handler(Looper.getMainLooper()) {
        override fun handleMessage(m: Message) {
            val d = m.data
            val reply = m.replyTo
            val out = Bundle()
            try {
                val tab = d.getInt("tab")
                when (m.what) {
                    OPEN -> open(tab, d.getInt("w"), d.getInt("h"), d.getInt("dpi"))
                    SIZE -> (tabs[tab] ?: throw IllegalStateException("this tab is closed")).size(d.getInt("w"), d.getInt("h"), d.getInt("dpi"))
                    CLOSE -> { tabs.remove(tab)?.end(); CookieManager.getInstance().flush() }
                    WIPE -> wipe()
                }
                out.putInt("pid", Process.myPid())
            } catch (e: Exception) {
                out.putString("error", e.message ?: e.javaClass.simpleName)
            }
            runCatching { reply?.send(Message.obtain(null, m.what, m.arg1, 0).apply { data = out }) }
        }
    })

    override fun onCreate() {
        super.onCreate()
        // Before the first WebView of this process, or Android refuses.
        if (Build.VERSION.SDK_INT >= 28) runCatching { WebView.setDataDirectorySuffix(DATA) }
        WebView.setWebContentsDebuggingEnabled(true)
        // A page's own background worker would load things past the gate.
        runCatching { ServiceWorkerController.getInstance().serviceWorkerWebSettings.blockNetworkLoads = true }
    }

    override fun onBind(intent: Intent?): IBinder = inbox.binder

    private fun images(w: Int, h: Int): ImageReader {
        require(w in 200..4000 && h in 200..4000) { "a page of $w × $h" }
        // The picture is taken through the engine; here the frames only have to be taken away.
        return ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2).apply {
            setOnImageAvailableListener({ r -> runCatching { r.acquireLatestImage()?.close() } }, Handler(drain.looper))
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun open(id: Int, w: Int, h: Int, dpi: Int) {
        // Every connection goes out through VARA's own small proxy. Without it there is no browser.
        if (out == null) out = WayOut({ tabs.values.any { WebRules.isLoopback(WebRules.hostOf(it.at) ?: "") } }).also {
            try { WayOut.use(it.port) } catch (e: Throwable) { it.close(); throw IllegalStateException(NO_WAY_OUT) }
        }
        val images = images(w, h)
        val display = getSystemService(DisplayManager::class.java).createVirtualDisplay("vara-browser-$id", w, h, dpi, images.surface, DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY)
            ?: throw IllegalStateException("Android gave no display for the page")
        val room = FrameLayout(this)
        val stage = Presentation(this, display.display).apply {
            // A window on this app's private display: no permission, and never on the person's screen.
            window?.setType(WindowManager.LayoutParams.TYPE_PRIVATE_PRESENTATION)
            // It must never take the keyboard: Android gives keys to one display at a time, and a new window took them from
            // the person's own screen. The page itself is told that it has the focus (Emulation.setFocusEmulationEnabled).
            window?.addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
            setContentView(room)
            show()
        }
        val web = WebView(stage.context)
        val tab = Tab(web, display, stage, images)
        web.layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            setSupportMultipleWindows(false)
            // The page gets the network and nothing of this phone's.
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.webViewClient = object : WebViewClient() {
            // Links of other apps (intent:, tel:, market:) go nowhere.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = request.url.scheme != "https" && request.url.scheme != "http"

            /** The gate in the app decides (Tab.gate); this one refuses what is never right, also from a page's workers. */
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url.toString()
                if (request.isForMainFrame) { tab.at = url; return null }
                if (WebRules.refusedLoad(url, tab.at) == null) return null
                return WebResourceResponse("text/plain", "utf-8", 403, "Refused", emptyMap(), "".byteInputStream())
            }

            /** The page's own process was ended (memory, a crash). Without this Android ends the whole browser. */
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                tabs.entries.firstOrNull { it.value === tab }?.let { tabs.remove(it.key) }
                tab.end()
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            // Camera, microphone and place are this phone's: a page of the agent's never gets them.
            override fun onPermissionRequest(request: PermissionRequest) = request.deny()
            // What a page writes to its console stays out of the phone's log.
            override fun onConsoleMessage(message: ConsoleMessage) = true
            // A question of the page waits: it is answered through the door, by the person or by the rules (Tab.asked).
            override fun onJsAlert(view: WebView, url: String?, message: String?, result: JsResult) = true
            override fun onJsConfirm(view: WebView, url: String?, message: String?, result: JsResult) = true
            override fun onJsPrompt(view: WebView, url: String?, message: String?, value: String?, result: JsPromptResult) = true
            override fun onJsBeforeUnload(view: WebView, url: String?, message: String?, result: JsResult) = true
        }
        // Holding a finger on text or a picture would open Android's own menus on a display nobody sees.
        web.setOnLongClickListener { true }
        web.isHapticFeedbackEnabled = false
        room.addView(web)
        web.requestFocus()
        tabs[id] = tab
        // The engine's list shows this address: it is how the app knows which page is which tab.
        web.loadUrl("about:blank#vara-$id")
    }

    private fun wipe() {
        for (t in tabs.values) { t.web.clearCache(true); t.web.clearHistory(); t.web.clearFormData() }
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        WebStorage.getInstance().deleteAllData()
    }

    override fun onDestroy() {
        CookieManager.getInstance().flush()
        for (t in tabs.values.toList()) runCatching { t.end() }
        tabs.clear()
        super.onDestroy()
        // The process goes with its last tab: the memory is free again and the door is shut.
        Process.killProcess(Process.myPid())
    }

    companion object {
        const val OPEN = 1
        const val SIZE = 2
        const val CLOSE = 3
        const val WIPE = 4
        /** This engine cannot be led through a proxy: it is as unfit as one that is too old. */
        const val NO_WAY_OUT = "the web engine takes no proxy"
        /** Where the engine keeps this browser's data: `app_webview_<suffix>`. */
        const val DATA = "agent"
    }
}
