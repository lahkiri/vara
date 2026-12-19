package io.github.lahkiri.vara.mobile.linux

import java.net.URI

/**
 * Which addresses the in-app VARA page may open inside the app: only the VARA running in this phone's Linux, on
 * 127.0.0.1 and its exact port. Everything else (links in the agent's answers, docs, a provider's site) opens in
 * the phone's browser, which never sees the owner token. Pure, so it is tested on the computer.
 */
object WebPolicy {
    fun inApp(url: String, port: Int = LinuxEnv.PORT): Boolean {
        val u = try { URI(url) } catch (_: Exception) { return false }
        if (u.scheme != "http") return false
        if (u.rawUserInfo != null) return false
        return u.host == "127.0.0.1" && u.port == port
    }

    /** The page with the owner token in the fragment (never sent over the network; the page moves it to memory). */
    fun ownerUrl(token: String, port: Int = LinuxEnv.PORT): String {
        require(Regex("^[A-Za-z0-9_-]{24,}$").matches(token)) { "bad token" }
        return "http://127.0.0.1:$port/#token=$token"
    }

    /** A route of the page (#/s/<id>, #/settings…), refused when it is anything else. */
    fun route(hash: String): String? = if (Regex("^#/(s/[A-Za-z0-9_-]{1,80}|settings(/[a-z]{1,20})?|team)?$").matches(hash)) hash else null
}
