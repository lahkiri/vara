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
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.Process
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout

/**
 * The phone's own browser, in a process of its own (`:web`). It owns the tabs and nothing else: what is opened, read
 * and pressed is decided in the app and sent through the engine's DevTools door ([Cdp]), as on a computer.
 *
 * - The door is open for every page of the process that opens it, so VARA's own pages live in another process.
 *   Android lets only this app's user (and adb, on a phone with USB debugging on) through it.
 * - The pages are drawn on a private display nobody sees, so the agent can go on with the app closed.
 * - Its cookies and storage are apart from every other page the app shows.
 */
class BrowserService : Service() {
    private val tabs = LinkedHashMap<Int, WebView>()
    private var display: VirtualDisplay? = null
    private var reader: ImageReader? = null
    private var stage: Presentation? = null
    private var room: FrameLayout? = null

    private val inbox = Messenger(object : Handler(Looper.getMainLooper()) {
        override fun handleMessage(m: Message) {
            val d = m.data
            val reply = m.replyTo
            val out = Bundle()
            try {
                when (m.what) {
                    SIZE -> size(d.getInt("w"), d.getInt("h"), d.getInt("dpi"))
                    OPEN -> open(d.getInt("tab"))
                    SHOW -> show(d.getInt("tab"))
                    CLOSE -> shut(d.getInt("tab"))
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
        if (Build.VERSION.SDK_INT >= 28) runCatching { WebView.setDataDirectorySuffix("agent") }
        WebView.setWebContentsDebuggingEnabled(true)
    }

    override fun onBind(intent: Intent?): IBinder = inbox.binder

    private fun size(w: Int, h: Int, dpi: Int) {
        require(w in 200..4000 && h in 200..4000 && dpi in 80..640) { "a page of $w × $h" }
        val images = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2)
        // The picture is taken through the engine; here the frames only have to be taken away.
        images.setOnImageAvailableListener({ r -> runCatching { r.acquireLatestImage()?.close() } }, Handler(Looper.getMainLooper()))
        val d = display
        if (d == null) {
            val made = getSystemService(DisplayManager::class.java).createVirtualDisplay("vara-browser", w, h, dpi, images.surface, DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY)
                ?: throw IllegalStateException("Android gave no display for the page")
            display = made
            val r = FrameLayout(this)
            stage = Presentation(this, made.display).apply {
                // A window on this app's private display: no permission, and never on the person's screen.
                window?.setType(WindowManager.LayoutParams.TYPE_PRIVATE_PRESENTATION)
                setContentView(r)
                show()
            }
            room = r
        } else {
            d.resize(w, h, dpi)
            d.surface = images.surface
        }
        reader?.close()
        reader = images
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun open(id: Int) {
        if (display == null) size(412, 800, 160)
        val r = room ?: throw IllegalStateException("no place for the page")
        val w = WebView(stage!!.context)
        w.layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        w.settings.javaScriptEnabled = true
        w.settings.domStorageEnabled = true
        w.settings.useWideViewPort = true
        w.settings.loadWithOverviewMode = true
        w.settings.setSupportMultipleWindows(false)
        // The page gets the network and nothing of this phone's.
        w.settings.allowFileAccess = false
        w.settings.allowContentAccess = false
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, false)
        w.webViewClient = object : WebViewClient() {
            // Links of other apps (intent:, tel:, market:) go nowhere.
            override fun shouldOverrideUrlLoading(view: WebView, request: android.webkit.WebResourceRequest): Boolean = request.url.scheme != "https" && request.url.scheme != "http"
        }
        w.webChromeClient = object : WebChromeClient() {
            // Camera, microphone and place are this phone's: a page of the agent's never gets them.
            override fun onPermissionRequest(request: PermissionRequest) = request.deny()
        }
        tabs[id] = w
        r.addView(w)
        show(id)
        // The engine's list shows this address: it is how the app knows which page is which tab.
        w.loadUrl("about:blank#vara-$id")
    }

    private fun show(id: Int) {
        for ((k, v) in tabs) v.visibility = if (k == id) View.VISIBLE else View.INVISIBLE
        tabs[id]?.apply { onResume(); requestFocus() }
    }

    private fun shut(id: Int) {
        tabs.remove(id)?.let { room?.removeView(it); it.destroy() }
        tabs.keys.lastOrNull()?.let { show(it) }
        CookieManager.getInstance().flush()
    }

    private fun wipe() {
        for (w in tabs.values) { w.clearCache(true); w.clearHistory(); w.clearFormData() }
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        android.webkit.WebStorage.getInstance().deleteAllData()
    }

    override fun onDestroy() {
        CookieManager.getInstance().flush()
        for (w in tabs.values) w.destroy()
        tabs.clear()
        stage?.dismiss()
        display?.release()
        reader?.close()
        super.onDestroy()
    }

    companion object {
        const val SIZE = 1
        const val OPEN = 2
        const val SHOW = 3
        const val CLOSE = 4
        const val WIPE = 5
    }
}
