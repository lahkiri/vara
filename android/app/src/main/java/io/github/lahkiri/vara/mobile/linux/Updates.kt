package io.github.lahkiri.vara.mobile.linux

import org.json.JSONArray
import org.json.JSONObject

/**
 * The two update channels (docs/RELEASES.md): "stable" is the latest release, "beta" is the newest build of dev —
 * every push to dev is signed and published as a pre-release with the same files. Each release carries
 * update.json: the version, its build number, and the name, SHA-256 and size of the app and of the agent core
 * (vara.mjs). The app and the phone's Linux environment both update from it.
 */
object Updates {
    const val REPO = "lahkiri/vara"
    const val STABLE_URL = "https://github.com/$REPO/releases/latest/download/update.json"
    const val RELEASES_API = "https://api.github.com/repos/$REPO/releases?per_page=15"

    const val FEED = "https://github.com/$REPO/releases.atom"

    enum class Channel(val id: String) { STABLE("stable"), BETA("beta");
        companion object { fun of(id: String?) = entries.firstOrNull { it.id == id } ?: STABLE }
    }

    data class Asset(val name: String, val sha256: String, val size: Long)
    data class Manifest(val tag: String, val version: String, val prerelease: Boolean, val versionCode: Long, val apk: Asset?, val core: Asset?, val notes: String) {
        fun url(a: Asset) = "https://github.com/$REPO/releases/download/$tag/${a.name}"
    }

    fun parse(text: String): Manifest {
        val j = JSONObject(text)
        require(j.optString("app") == "vara") { "not a VARA update file" }
        val tag = j.getString("tag")
        require(Regex("^v\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.]+)?$").matches(tag)) { "bad tag in update file: $tag" }
        return Manifest(tag, j.getString("version"), j.optBoolean("prerelease"), j.getLong("versionCode"), asset(j.optJSONObject("apk")), asset(j.optJSONObject("core")), j.optString("notes"))
    }

    private fun asset(o: JSONObject?): Asset? {
        if (o == null) return null
        val name = o.optString("name")
        val sha = o.optString("sha256").lowercase()
        // A plain file name only: it is put in a URL path and used as a file name.
        if (!Regex("^[A-Za-z0-9._-]+$").matches(name) || name.startsWith(".")) return null
        if (!Regex("^[0-9a-f]{64}$").matches(sha)) return null
        return Asset(name, sha, o.optLong("size"))
    }

    /** From the releases list: the newest release (pre-releases included) that has an update.json, by version. */
    fun pickBeta(releasesJson: String): String? {
        val arr = JSONArray(releasesJson)
        var best: Pair<List<Int>, String>? = null
        for (i in 0 until arr.length()) {
            val r = arr.getJSONObject(i)
            if (r.optBoolean("draft")) continue
            val tag = r.optString("tag_name")
            val assets = r.optJSONArray("assets") ?: continue
            val has = (0 until assets.length()).any { assets.getJSONObject(it).optString("name") == "update.json" }
            if (!has) continue
            val key = order(tag) ?: continue
            if (best == null || compare(key, best.first) > 0) best = key to tag
        }
        return best?.second?.let { "https://github.com/$REPO/releases/download/$it/update.json" }
    }

    /** v1.2.3 > v1.2.3-beta.9 > v1.2.3-beta.2 > v1.2.2. */
    fun order(tag: String): List<Int>? {
        val m = Regex("^v(\\d+)\\.(\\d+)\\.(\\d+)(?:-beta\\.(\\d+))?$").find(tag) ?: return null
        val g = m.groupValues
        return listOf(g[1].toInt(), g[2].toInt(), g[3].toInt(), if (g[4].isEmpty()) Int.MAX_VALUE else g[4].toInt())
    }

    fun compare(a: List<Int>, b: List<Int>): Int {
        for (i in a.indices) if (a[i] != b[i]) return a[i].compareTo(b[i])
        return 0
    }

    /** The channel an app of this version belongs to: "0.9.2-beta.62" is a test build. */
    fun channelOf(version: String): String = if ('-' in version) "beta" else "stable"

    /** Whether the release [latest] is newer than the installed [tag]. An unreadable or missing tag counts as behind. */
    fun behind(tag: String?, latest: String): Boolean {
        val l = order(latest) ?: return false
        val h = tag?.let { order(it) } ?: return true
        return compare(l, h) > 0
    }

    enum class Verdict { NEWER, CURRENT, OLDER }

    /** Compared by build number (it keeps growing across stable and beta, see scripts/release-meta.mjs). */
    fun verdict(m: Manifest, installedCode: Long): Verdict = when {
        m.apk == null -> Verdict.CURRENT
        m.versionCode > installedCode -> Verdict.NEWER
        m.versionCode == installedCode -> Verdict.CURRENT
        else -> Verdict.OLDER
    }

    /** Network: the manifest for [channel]. Background thread only. */
    fun latest(channel: Channel): Manifest = when (channel) {
        Channel.STABLE -> parse(Fetch.text(STABLE_URL))
        Channel.BETA -> newestBeta(Fetch::text)
    }

    /**
     * GitHub answers its list to 60 askers an hour from one address, and phones of one mobile network share an address.
     * Refused there, the public feed names the same releases; one without the update file (a build that broke off) is passed over.
     */
    fun newestBeta(text: (String) -> String): Manifest {
        val listed = try { pickBeta(text(RELEASES_API)) } catch (_: Exception) { null }
        if (listed != null) return parse(text(listed))
        var why: Exception? = null
        for (tag in tagsInFeed(text(FEED)).take(4)) try { return parse(text("https://github.com/$REPO/releases/download/$tag/update.json")) } catch (e: Exception) { why = e }
        throw java.io.IOException(why?.message ?: "no beta build is published yet")
    }

    /** The releases a feed names, newest version first. */
    fun tagsInFeed(feed: String): List<String> =
        Regex("/releases/tag/(v[0-9A-Za-z.-]+)").findAll(feed).map { it.groupValues[1] }.distinct().filter { order(it) != null }.sortedWith { a, b -> compare(order(b)!!, order(a)!!) }.toList()
}
