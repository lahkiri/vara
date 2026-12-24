package io.github.lahkiri.vara.mobile

import org.json.JSONArray
import org.json.JSONObject

data class GithubRepo(val name: String, val private: Boolean, val pushedAt: String?, val readOnly: Boolean)

/** The owner's GitHub on one host (src/core/github-status.ts). [state]: off, waiting, choose or connected. */
data class GithubStatus(
    val state: String, val login: String?, val signIn: Boolean, val code: String?, val url: String?,
    val failed: String?, val installUrl: String?, val readKeyUrl: String?, val writeKeyUrl: String?,
)

/** What the card shows: the host's word, the repositories once they are there, and what went wrong. */
data class GithubUi(val status: GithubStatus? = null, val repos: List<GithubRepo>? = null, val busy: Boolean = false, val error: Said? = null)

object GithubParse {
    fun status(o: JSONObject): GithubStatus {
        fun s(k: String) = o.optString(k).ifBlank { null }
        val key = o.optJSONObject("keyUrl")
        return GithubStatus(o.optString("state", "off"), s("login"), o.optBoolean("signIn"), s("code"), web(s("url")), s("failed"), web(s("installUrl")), web(key?.optString("read")), web(key?.optString("write")))
    }

    /** Only GitHub's own pages are opened from the card, whatever an answer says. */
    private fun web(u: String?): String? = u?.takeIf { it.startsWith("https://github.com/") }

    fun repos(o: JSONObject): List<GithubRepo> = (o.optJSONArray("repos") ?: JSONArray()).let { a ->
        List(a.length()) { i -> a.getJSONObject(i).let { GithubRepo(it.optString("name"), it.optBoolean("private"), it.optString("pushedAt").ifBlank { null }, it.optBoolean("readOnly")) } }
    }.filter { it.name.isNotBlank() }
}

/** The GitHub card of one chat: what it asks its host, and what it shows. [shown] draws again. */
class GithubDesk(private val call: (String, String, JSONObject?) -> String, private val said: (Throwable) -> Said, private val shown: () -> Unit) {
    var ui = GithubUi()
        private set
    private var closed = false
    private val poll = Runnable { if (!closed) look() }

    private fun put(next: GithubUi) { ui = next; shown() }

    private fun run(job: () -> GithubStatus, done: (GithubStatus) -> Unit = {}) {
        put(ui.copy(busy = true, error = null))
        App.io.execute {
            val r = runCatching(job)
            App.main.post {
                if (closed) return@post
                r.onSuccess { taken(it); done(it) }.onFailure { put(ui.copy(busy = false, error = said(it))) }
            }
        }
    }

    private fun taken(s: GithubStatus) {
        put(ui.copy(status = s, busy = false))
        App.main.removeCallbacks(poll)
        if (s.state == "waiting" || s.state == "choose") App.main.postDelayed(poll, 2500)
        if (s.state == "connected" && ui.repos == null) App.io.execute {
            val r = runCatching { GithubParse.repos(JSONObject(call("GET", "/api/github/repos", null))) }
            App.main.post { if (!closed) r.onSuccess { put(ui.copy(repos = it)) }.onFailure { put(ui.copy(error = said(it))) } }
        }
    }

    /** Ask the host where it stands; quiet when it does not answer, the next look tells. */
    fun look() = App.io.execute {
        val r = runCatching { GithubParse.status(JSONObject(call("GET", "/api/github", null))) }
        App.main.post { if (!closed) r.onSuccess(::taken).onFailure { if (ui.status == null) put(ui.copy(error = said(it))) } }
    }

    fun signIn() = run({ GithubParse.status(JSONObject(call("POST", "/api/github/start", JSONObject()))) })
    fun cancel() = run({ GithubParse.status(JSONObject(call("POST", "/api/github/cancel", JSONObject()))) })
    fun key(key: String) = run({ GithubParse.status(JSONObject(call("POST", "/api/github/key", JSONObject().put("key", key)))) })
    fun open(repo: String, access: String, done: () -> Unit) = run({ GithubParse.status(JSONObject(call("POST", "/api/github/open", JSONObject().put("repo", repo).put("access", access)))) }) { done() }

    fun close() { closed = true; App.main.removeCallbacks(poll) }
}
