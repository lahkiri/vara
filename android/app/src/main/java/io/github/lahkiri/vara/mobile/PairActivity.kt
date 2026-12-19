package io.github.lahkiri.vara.mobile

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.widget.TextView
import org.json.JSONObject

/**
 * Pair this phone with a computer (docs/MOBILE.md §1). Opened by a `vara://pair?…` link (most camera apps open the
 * QR as a link) or filled in by hand. The phone checks the host's key and signature before anything is trusted,
 * then waits for the owner to accept it on the computer.
 */
class PairActivity : BaseActivity() {
    private lateinit var address: android.widget.EditText
    private lateinit var code: android.widget.EditText
    private lateinit var fp: android.widget.EditText
    private lateinit var remote: android.widget.EditText
    private lateinit var name: android.widget.EditText
    private lateinit var status: TextView
    private lateinit var pairBtn: android.widget.Button
    @Volatile private var polling = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        title = getString(R.string.pair_title)
        val col = column()
        col.addView(text(getString(R.string.pair_intro)))
        col.addView(text(getString(R.string.pair_how), muted = true))
        address = field(getString(R.string.pair_address), type = InputType.TYPE_TEXT_VARIATION_URI or InputType.TYPE_CLASS_TEXT, ltr = true)
        code = field(getString(R.string.pair_code), type = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS, ltr = true)
        fp = field(getString(R.string.pair_fingerprint), ltr = true)
        remote = field(getString(R.string.pair_remote), type = InputType.TYPE_TEXT_VARIATION_URI or InputType.TYPE_CLASS_TEXT, ltr = true)
        name = field(getString(R.string.pair_name), value = "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(60))
        for (v in listOf(address, code, fp, remote, name)) col.addView(v, matchWidth())
        col.addView(button(getString(R.string.pair_paste)) { pasteLink() })
        pairBtn = button(getString(R.string.pair_go)) { pair() }
        col.addView(pairBtn)
        status = text("", muted = false)
        col.addView(status)
        setContentView(scroll(col))
        intent?.data?.toString()?.let { fill(it) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.data?.toString()?.let { fill(it) }
    }

    override fun onDestroy() {
        polling = false
        super.onDestroy()
    }

    private fun fill(link: String): Boolean {
        val p = Protocol.parsePairLink(link) ?: run {
            status.text = getString(R.string.pair_bad_link)
            return false
        }
        address.setText(p.address)
        code.setText(p.code)
        fp.setText(p.fingerprint)
        remote.setText(p.remote ?: "")
        status.text = getString(R.string.pair_from_link)
        return true
    }

    private fun pasteLink() {
        val clip = (getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip
        val s = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString() ?: ""
        fill(s)
    }

    private fun pair() {
        val addr = address.text.toString().trim().trimEnd('/')
        val c = Protocol.normCode(code.text.toString())
        val f = fp.text.toString().trim()
        val r = remote.text.toString().trim().trimEnd('/').ifEmpty { null }
        val n = name.text.toString().trim().ifEmpty { Build.MODEL }
        if (!Protocol.isHttpUrl(addr) || c.length != 10 || f.length != 16 || (r != null && !Protocol.isHttpUrl(r))) {
            status.text = getString(R.string.pair_fill_all)
            return
        }
        pairBtn.isEnabled = false
        status.text = getString(R.string.pair_contacting)
        val client = app.client
        work({
            DeviceKey.ensure()
            try {
                Pairing.request(client, addr, c, f, n, DeviceKey.publicKey())
            } catch (e: Pairing.Untrusted) {
                throw SecurityException(getString(if (e.reason == "host-key") R.string.pair_wrong_host else R.string.pair_bad_signature))
            }
        }, { req ->
            status.text = getString(R.string.pair_waiting, req.ourFingerprint)
            waitForOwner(addr, r, f, req)
        }, { err ->
            pairBtn.isEnabled = true
            status.text = err
        })
    }

    private fun waitForOwner(addr: String, r: String?, f: String, req: Pairing.Request) {
        polling = true
        val client = app.client
        val prefs = app.prefs
        App.io.execute {
            val end = System.currentTimeMillis() + 10 * 60_000
            var result: String = "timeout"
            var deviceId: String? = null
            while (polling && System.currentTimeMillis() < end) {
                try {
                    val st = Pairing.status(client, addr, req)
                    if (st.startsWith("accepted:")) {
                        deviceId = st.removePrefix("accepted:")
                        result = "accepted"
                        break
                    }
                    if (st == "rejected" || st == "unknown") {
                        result = st
                        break
                    }
                } catch (_: Exception) {
                }
                Thread.sleep(2000)
            }
            if (deviceId != null) {
                prefs.deviceId = deviceId
                prefs.localUrl = addr
                prefs.remoteUrl = r
                prefs.hostFingerprint = f
                client.forgetToken()
                try {
                    prefs.hostName = JSONObject(client.call("GET", "/api/host")).optString("name").ifEmpty { null }
                } catch (_: Exception) {
                }
            }
            App.main.post {
                if (isFinishing || isDestroyed) return@post
                when (result) {
                    "accepted" -> {
                        if (prefs.notifications) InboxService.start(this)
                        startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK))
                        finish()
                    }
                    "rejected" -> status.text = getString(R.string.pair_rejected)
                    else -> status.text = getString(R.string.pair_timeout)
                }
                pairBtn.isEnabled = true
            }
        }
    }
}
