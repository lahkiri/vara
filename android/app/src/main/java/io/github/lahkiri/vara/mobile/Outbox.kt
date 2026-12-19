package io.github.lahkiri.vara.mobile

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException

/** Where the outbox keeps its list: SharedPreferences on the phone, a map in tests. */
interface TextStore {
    fun get(key: String): String?
    fun put(key: String, value: String)
}

/**
 * Messages written while the computer could not be reached (spec phase 2, "outbox without a connection").
 * Each keeps the clientMsgId it was given when written, so the host delivers it once even if an earlier try
 * did arrive. Sent oldest first, per session; sending stops at the first network failure so the order holds.
 * A message the host refuses (4xx: the session is gone, not allowed) is dropped and reported, never retried forever.
 */
class Outbox(private val store: TextStore, private val key: String = "outbox") {
    data class Item(val sessionId: String, val text: String, val clientMsgId: String)

    @Synchronized
    fun items(): List<Item> {
        val raw = store.get(key) ?: return emptyList()
        return try {
            val a = JSONArray(raw)
            (0 until a.length()).map { a.getJSONObject(it) }.map { Item(it.getString("s"), it.getString("t"), it.getString("id")) }
        } catch (e: Exception) {
            emptyList()
        }
    }

    @Synchronized
    private fun save(list: List<Item>) {
        val a = JSONArray()
        for (i in list) a.put(JSONObject().put("s", i.sessionId).put("t", i.text).put("id", i.clientMsgId))
        store.put(key, a.toString())
    }

    @Synchronized
    fun add(item: Item) {
        if (items().any { it.clientMsgId == item.clientMsgId }) return
        save(items() + item)
    }

    fun forSession(sessionId: String): List<Item> = items().filter { it.sessionId == sessionId }

    /**
     * Send what waits, oldest first. Returns (sent, refused): refused items are removed with the host's reason.
     * A network failure stops the run and keeps the rest for the next try.
     */
    fun flush(send: (Item) -> Unit, sessionId: String? = null): Pair<List<Item>, List<Pair<Item, String>>> = synchronized(flushing) {
        val sent = mutableListOf<Item>()
        val refused = mutableListOf<Pair<Item, String>>()
        for (item in items().filter { sessionId == null || it.sessionId == sessionId }) {
            try {
                send(item)
                sent += item
            } catch (e: HttpError) {
                if (e.status in 400..499 && e.status != 401 && e.status != 429) refused += item to (e.message ?: "HTTP ${e.status}") else break
            } catch (e: IOException) {
                break
            }
            remove(item)
        }
        sent to refused
    }

    /** One flush at a time (the screen and the notification service may both try), so the order holds. */
    private val flushing = Any()

    @Synchronized
    private fun remove(item: Item) {
        save(items().filter { it.clientMsgId != item.clientMsgId })
    }
}
