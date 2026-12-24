package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.engine.AnthropicClient
import io.github.lahkiri.vara.mobile.engine.Http
import io.github.lahkiri.vara.mobile.engine.ModelClient
import io.github.lahkiri.vara.mobile.engine.ModelError
import io.github.lahkiri.vara.mobile.engine.ModelNames
import io.github.lahkiri.vara.mobile.engine.Msg
import io.github.lahkiri.vara.mobile.engine.OpenAiClient
import io.github.lahkiri.vara.mobile.engine.Thinking
import org.json.JSONArray
import org.json.JSONObject

/**
 * The providers and models of this phone's own sessions: as many as you like, each with its key, and each model with
 * its own settings. [call] answers the same requests as a computer's `/api/manage/providers…`, so the models screens
 * are one and the same whether they change the computer, the phone's Linux, or this phone.
 *
 * A key is sealed by the Keystore ([seal]) and is sent only to the address it was typed for: change the address and
 * the key must be typed again. No Android types here, so all of it runs in JVM tests.
 */
class PhoneModels(private val store: TextStore, private val seal: (String) -> String, private val open: (String) -> String, private val net: Net = Live) {
    /** The three requests the settings make. The live one goes to the provider; tests put a fake here. */
    interface Net {
        fun get(url: String, headers: Map<String, String>): JSONObject
        /** One tiny real answer; throws [ModelError] with the provider's own words. */
        fun ping(client: ModelClient)
    }

    object Live : Net {
        override fun get(url: String, headers: Map<String, String>): JSONObject = Http.getJson(url, headers)
        override fun ping(client: ModelClient) {
            // Enough to see that the key and the model work: the answer is cut at its first words.
            var heard = false
            Http.silenceMs.set(45_000)
            try { client.turn("Answer with one word.", listOf(Msg.User("ping")), emptyList(), { heard = true }, { heard }) } finally { Http.silenceMs.remove() }
        }
    }

    data class Preset(val name: String, val label: String, val type: String, val baseUrl: String, val note: String, val models: List<String> = emptyList())
    data class Choice(val provider: String, val label: String, val type: String, val baseUrl: String, val model: String)

    private val lock = Any()

    private fun read(): JSONObject = store.get(KEY)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: JSONObject().put("active", JSONObject()).put("providers", JSONArray())
    private fun write(o: JSONObject) = store.put(KEY, o.toString())
    private fun rows(o: JSONObject): List<JSONObject> = o.optJSONArray("providers").let { a -> if (a == null) emptyList() else List(a.length()) { a.getJSONObject(it) } }
    private fun models(p: JSONObject): List<JSONObject> = p.optJSONArray("models").let { a -> if (a == null) emptyList() else List(a.length()) { a.getJSONObject(it) } }
    private fun usable(p: JSONObject) = p.optBoolean("keyless") || (p.optString("sealed").isNotEmpty() && p.optString("keyFor") == p.optString("baseUrl"))

    /** The one provider an older version of the app kept, brought over once with its key. */
    fun adopt(provider: String, model: String, baseUrl: String?, sealed: String?, hint: String?, keyFor: String?) {
        if (store.get(KEY) != null || sealed == null) return
        val known = PRESETS.firstOrNull { it.name == provider }
        val base = (baseUrl ?: known?.baseUrl ?: return).trimEnd('/')
        // It was saved for another address: it must be typed again, as before.
        if (keyFor != "$provider|$base") return
        val row = JSONObject().put("name", provider).put("label", known?.label ?: provider).put("type", if (provider == "anthropic") "anthropic" else "openai").put("baseUrl", base)
            .put("sealed", sealed).put("keyFor", base).put("hint", hint ?: "").put("models", JSONArray(((known?.models ?: emptyList()) + model).distinct().map { JSONObject().put("id", it).put("status", if (it == model) "ok" else "unknown") }))
        write(JSONObject().put("active", JSONObject().put("name", provider).put("model", model)).put("providers", JSONArray().put(row)))
    }

    /** What new sessions use, or null when nothing here can run yet. */
    fun active(): Choice? {
        val o = read()
        val a = o.optJSONObject("active") ?: return null
        val p = rows(o).firstOrNull { it.optString("name") == a.optString("name") && usable(it) } ?: return null
        return choice(p, a.optString("model").ifEmpty { return null })
    }

    /** The choice a session made earlier, while its provider can still be used. */
    fun find(provider: String, model: String): Choice? = rows(read()).firstOrNull { it.optString("name") == provider && usable(it) }?.let { choice(it, model) }

    /** Everything a session could use, the active one first. */
    fun choices(): List<Choice> {
        val o = read()
        val on = o.optJSONObject("active")?.optString("name")
        return rows(o).filter(::usable).sortedByDescending { it.optString("name") == on }.flatMap { p -> models(p).filter { it.optString("status") != "fail" && ModelNames.isChat(it.optString("id")) }.map { choice(p, it.optString("id")) } }
    }

    private fun choice(p: JSONObject, model: String) = Choice(p.optString("name"), p.optString("label"), p.optString("type"), p.optString("baseUrl"), model)

    /** What is in use, with its key as it is kept (sealed): different after any change that new sessions must follow. */
    fun inUse(): String {
        val o = read()
        val a = o.optJSONObject("active") ?: return ""
        val p = rows(o).firstOrNull { it.optString("name") == a.optString("name") } ?: return ""
        return listOf(p.optString("name"), a.optString("model"), p.optString("baseUrl"), p.optString("sealed")).joinToString("\n")
    }

    fun keyless(provider: String): Boolean = rows(read()).firstOrNull { it.optString("name") == provider }?.optBoolean("keyless") == true

    fun key(provider: String): String? = rows(read()).firstOrNull { it.optString("name") == provider && usable(it) }?.optString("sealed")?.ifEmpty { null }?.let(open)

    /** Every key, for removing them from what is written to the log. */
    fun secrets(): List<String> = rows(read()).mapNotNull { p -> p.optString("sealed").ifEmpty { null }?.let { runCatching { open(it) }.getOrNull() } }

    fun client(c: Choice): ModelClient {
        val p = rows(read()).firstOrNull { it.optString("name") == c.provider } ?: throw IllegalStateException("this provider is no longer on this phone")
        if (!usable(p)) throw IllegalStateException("the saved key was for another provider or address: add the key again in Settings")
        if (!p.optBoolean("keyless") && !c.baseUrl.startsWith("https://")) throw IllegalStateException("the model address must use https://")
        return speaker(c.type, c.provider, c.baseUrl, c.model, null, models(p).firstOrNull { it.optString("id") == c.model })
    }

    /** [fresh] is a key that is not kept yet (a check); without it the kept one is read at each call. */
    private fun speaker(type: String, name: String, base: String, model: String, fresh: String?, m: JSONObject?): ModelClient {
        val secret = { fresh ?: key(name) ?: "" }
        val level = m?.optString("thinking")?.ifEmpty { null }
        val out = m?.optInt("maxOutputTokens")?.takeIf { it > 0 }
        return if (type == "anthropic") AnthropicClient(model, secret, base, out ?: 64_000, level)
        else OpenAiClient(model, secret, base, name, out, level, if (m != null && m.has("reasons")) m.optBoolean("reasons") else null)
    }

    // ---- the host's routes, answered here ----

    fun call(method: String, path: String, body: JSONObject?): String {
        val parts = path.removePrefix("/api/manage/").split('/').map { java.net.URLDecoder.decode(it, "UTF-8") }
        if (parts.first() != "providers") throw HttpError(404, "not found", "gone")
        val name = parts.getOrNull(1)
        val b = body ?: JSONObject()
        val found = when {
            name == null && method == "GET" -> null
            name == null -> add(b)
            name == "activate" -> activate(b.optString("name"), b.optString("model"))
            method == "DELETE" && parts.size == 2 -> remove(name)
            parts.getOrNull(2) == "key" -> if (method == "DELETE") dropKey(name) else setKey(name, b)
            parts.getOrNull(2) == "refresh" -> refresh(name)
            parts.getOrNull(2) == "test" -> test(name, b.optString("model").ifEmpty { null })
            parts.getOrNull(2) == "model" -> model(name, b)
            else -> throw HttpError(404, "not found", "gone")
        }
        return state().apply { if (found is Int) put("found", found); if (found is Proof) put("proven", found.json(name ?: found.name)) }.toString()
    }

    private fun refuse(message: String): Nothing = throw HttpError(400, message, "invalid")

    /** Change the stored state in one step; [fn] refuses by throwing. */
    private fun change(fn: (JSONObject) -> Unit) = synchronized(lock) { val o = read(); fn(o); write(o) }
    private fun row(o: JSONObject, name: String) = rows(o).firstOrNull { it.optString("name") == name } ?: throw HttpError(404, "No such provider.", "gone")

    // ---- proof: nothing is kept that does not work (the host's rules, src/llm/prove.ts) ----

    /** What the provider answered: its list (null when it has none), the model that spoke, and what still stands in the way. */
    private class Proof(val name: String, val base: String, val list: List<JSONObject>?, val model: String?, val status: String, val detail: String?, val note: String?) {
        fun json(name: String): JSONObject = JSONObject().put("name", name).put("model", model ?: "").put("note", note ?: "").put("baseUrl", base)
    }

    private fun refusal(code: String, message: String, provider: String? = null): Nothing = throw HttpError(400, message, code, provider)

    /** An answer that is no AI service's: a web page, or nothing under this path. */
    private fun nowhere(e: Throwable): Boolean = e is org.json.JSONException || e is ModelError && (e.status == 404 || e.status == 405) || e is java.net.UnknownHostException

    private fun list(type: String, base: String, key: String?): List<JSONObject> {
        val answer = if (type == "anthropic") net.get("$base/v1/models?limit=100", mapOf("x-api-key" to key.orEmpty(), "anthropic-version" to "2023-06-01"))
        else net.get("$base/models", if (key == null) emptyMap() else mapOf("authorization" to "Bearer $key"))
        // An answer without a list is not a provider's, whatever it says.
        val a = answer.optJSONArray("data") ?: if (answer.has("data")) JSONArray() else throw org.json.JSONException("no list of models in the answer")
        return List(a.length()) { a.getJSONObject(it) }.filter { it.optString("id").isNotEmpty() }
    }

    private fun prove(name: String, preset: Preset?, type: String, typed: String, key: String?, model: String?): Proof {
        val owner = key?.let(ModelNames::keyOwner)
        if (preset != null && owner != null && owner != preset.name) refusal("wrong_provider", "This key looks like one from ${PRESETS.firstOrNull { it.name == owner }?.label ?: owner}, not ${preset.label}.", owner)
        var base = typed
        var why: Throwable? = null
        var found = try { list(type, base, key) } catch (e: Exception) { why = e; null }
        // The most common slip in an address: the /v1 at its end.
        if (found == null && preset == null && type == "openai" && nowhere(why!!) && !Regex("/v\\d").containsMatchIn(base)) {
            found = runCatching { list(type, "$base/v1", key) }.getOrNull()?.also { base = "$base/v1" }
        }
        val ids = found?.map { it.optString("id") }
        // Out of hundreds none is chosen for the person: the first in the list is as likely the dearest.
        val few = ids != null && ids.size <= FEW
        val ask = model ?: preset?.models?.firstOrNull { ids == null || it in ids } ?: if (few) ids?.firstOrNull(ModelNames::isChat) else preset?.models?.firstOrNull()
        fun code(e: Throwable): String = if (e is java.net.SocketTimeoutException) "provider_silent" else if (e is ModelError) codeOf(e) else "provider_down"
        if (ask == null) {
            if (found != null) return Proof(name, base, found, null, "unknown", null, null)
            val e = why!!
            refusal(if (preset == null && nowhere(e)) "wrong_address" else code(e), e.message ?: "no answer")
        }
        val e = runCatching { net.ping(speaker(type, name, base, ask, key, null)) }.exceptionOrNull() ?: return Proof(name, base, found, ask, "ok", null, null)
        val kind = code(e)
        val said = e.message ?: "no answer"
        return when {
            // Busy, slow or out of credit is not a refusal: the key was taken.
            kind == "no_credit" || kind == "provider_busy" -> Proof(name, base, found, ask, if (kind == "no_credit") "fail" else "unknown", said, kind)
            kind == "key_refused" -> refusal(kind, said)
            kind == "model_gone" && model != null -> refusal(if (found == null && preset == null && nowhere(why!!)) "wrong_address" else kind, said)
            found != null -> Proof(name, base, found, ask.takeIf { kind != "model_gone" }, if (kind == "provider_silent") "unknown" else "fail", said, kind)
            else -> refusal(if (preset == null && nowhere(e)) "wrong_address" else kind, said)
        }
    }

    /** What the proof found goes in with the provider, and is used at once when that was asked. */
    private fun keepProof(name: String, p: Proof, use: Boolean) {
        p.list?.let { merge(name, it) }
        p.model?.let { id ->
            change { o ->
                val r = row(o, name)
                val m = models(r).firstOrNull { it.optString("id") == id } ?: JSONObject().put("id", id).put("mine", true).also { r.getJSONArray("models").put(it) }
                m.put("status", p.status)
                if (p.detail == null) { m.remove("statusDetail"); m.remove("problem") } else m.put("statusDetail", p.detail).put("problem", p.note ?: "unknown")
            }
            if (use) activate(name, id)
        }
    }

    private fun add(b: JSONObject): Any? {
        val preset = b.optString("preset").ifEmpty { null }
        val custom = b.optJSONObject("custom")
        val name = preset ?: custom?.optString("name")?.trim()?.lowercase().orEmpty()
        val key = b.optString("apiKey").trim().ifEmpty { null }
        val known = preset?.let { p -> PRESETS.firstOrNull { it.name == p } }
        var proof: Proof? = null
        if (b.optBoolean("check") && (key != null || custom?.optBoolean("keyless") == true) && rows(read()).none { it.optString("name") == name && (preset != null || PRESETS.any { p -> p.name == name }) }) {
            val base = known?.baseUrl ?: custom?.optString("baseUrl").orEmpty().trim().trimEnd('/')
            val safe = base.startsWith("https://") || key == null && base.startsWith("http://")
            // A name or an address that will not do is refused below, in its own words; nothing is sent there.
            if (safe && Regex("^[a-z0-9][a-z0-9_-]{0,31}$").matches(name)) {
                proof = prove(name, known, known?.type ?: if (custom?.optString("type") == "anthropic") "anthropic" else "openai", base, key, b.optString("model").trim().ifEmpty { null })
                custom?.put("baseUrl", proof.base)
            }
        }
        change { o ->
            // There already: a second try, with a better address or key. Its models stay.
            val had = rows(o).firstOrNull { it.optString("name") == name }
            if (had != null && (preset != null || PRESETS.any { it.name == name })) refuse("\"$name\" is already added.")
            val row = if (preset != null) {
                val p = PRESETS.firstOrNull { it.name == preset } ?: refuse("Unknown provider \"$preset\".")
                JSONObject().put("name", p.name).put("label", p.label).put("type", p.type).put("baseUrl", p.baseUrl).put("models", JSONArray(p.models.map { JSONObject().put("id", it).put("status", "unknown") }))
            } else {
                if (!Regex("^[a-z0-9][a-z0-9_-]{0,31}$").matches(name)) refuse("Provider name must be lowercase letters, digits, \"-\" or \"_\" (max 32).")
                val base = custom?.optString("baseUrl").orEmpty().trim().trimEnd('/')
                val keyless = custom?.optBoolean("keyless") == true
                if (!base.startsWith("https://") && !(keyless && base.startsWith("http://"))) refuse("The address must start with https://, so your key is never sent in the clear.")
                JSONObject().put("name", name).put("label", name).put("type", if (custom?.optString("type") == "anthropic") "anthropic" else "openai").put("baseUrl", base).put("keyless", keyless).put("models", JSONArray())
            }
            // The stored key stays with it, bound to the address it was typed for (keyFor).
            if (had != null) { for (k in listOf("type", "baseUrl", "keyless")) had.put(k, row.get(k)) } else o.getJSONArray("providers").put(row)
        }
        key?.let { keep(name, it) }
        if (proof != null) {
            keepProof(name, proof, b.optBoolean("use"))
            begin(name)
            return proof
        }
        // The first provider is the one to use: with a key (or none needed) its models are asked for at once.
        val p = row(read(), name)
        if (usable(p)) runCatching { refresh(name) }
        begin(name)
        if (b.optBoolean("use") && usable(row(read(), name)) && (b.optString("model").isNotBlank() || models(row(read(), name)).size in 1..FEW)) activate(name, b.optString("model").trim())
        return null
    }

    /** Nothing in use yet: start with the provider's usual model. A provider with hundreds of them is left to the person. */
    private fun begin(name: String) {
        val p = row(read(), name)
        if (active() != null || !usable(p)) return
        val ids = models(p).map { it.optString("id") }
        val usual = PRESETS.firstOrNull { it.name == name }?.models?.firstOrNull { it in ids } ?: ids.singleOrNull() ?: return
        activate(name, usual)
    }

    private fun keep(name: String, key: String) {
        val sealed = seal(key)
        change { o -> row(o, name).apply { put("sealed", sealed).put("hint", key.takeLast(4)).put("keyFor", optString("baseUrl")) } }
    }

    private fun setKey(name: String, b: JSONObject): Any? {
        val key = b.optString("apiKey").trim().ifEmpty { refuse("Paste the key first.") }
        val p = row(read(), name)
        // A new key that is refused leaves the old one where it is.
        val proof = if (b.optBoolean("check")) prove(name, PRESETS.firstOrNull { it.name == name && it.baseUrl == p.optString("baseUrl") }, p.optString("type"), p.optString("baseUrl"), key, null) else null
        keep(name, key)
        if (proof != null) keepProof(name, proof, b.optBoolean("use"))
        else if (models(p).isEmpty()) runCatching { refresh(name) }
        begin(name)
        return proof
    }

    private fun dropKey(name: String): Any? { change { o -> row(o, name).apply { remove("sealed"); remove("hint"); remove("keyFor") } }; return null }

    private fun remove(name: String): Any? {
        change { o ->
            row(o, name)
            if (o.optJSONObject("active")?.optString("name") == name && rows(o).size > 1) refuse("Cannot remove the provider in use: switch to another one first.")
            o.put("providers", JSONArray(rows(o).filter { it.optString("name") != name }))
            if (rows(o).isEmpty()) o.put("active", JSONObject())
        }
        return null
    }

    private fun activate(name: String, model: String): Any? {
        change { o ->
            val p = row(o, name)
            val talk = models(p).filter { ModelNames.isChat(it.optString("id")) }.ifEmpty { models(p) }
            val id = model.ifEmpty { null } ?: (talk.firstOrNull { it.optString("status") == "ok" } ?: talk.firstOrNull())?.optString("id") ?: refuse("Pick a model, or fetch the list first.")
            if (models(p).none { it.optString("id") == id }) p.getJSONArray("models").put(JSONObject().put("id", id).put("status", "unknown"))
            o.put("active", JSONObject().put("name", name).put("model", id))
        }
        return null
    }

    /** Ask the provider for its own list. What you set on a model stays. */
    private fun refresh(name: String): Int {
        val p = row(read(), name)
        if (!usable(p)) refuse("Save a key first.")
        val key = p.optString("sealed").ifEmpty { null }?.let(open)
        val ids = try { list(p.optString("type"), p.optString("baseUrl"), key) } catch (e: ModelError) { throw HttpError(e.status.takeIf { it > 0 } ?: 502, e.message ?: "no answer", codeOf(e)) } catch (e: org.json.JSONException) { throw HttpError(502, e.message ?: "no list", "wrong_address") }
        merge(name, ids)
        return ids.size
    }

    /** The provider's own list, with what was set on a model by hand. */
    private fun merge(name: String, ids: List<JSONObject>) {
        change { o ->
            val r = row(o, name)
            val old = models(r).associateBy { it.optString("id") }
            val next = ids.map { x ->
                (old[x.optString("id")] ?: JSONObject().put("id", x.optString("id")).put("status", "unknown")).apply {
                    val ctx = x.optLong("context_length").takeIf { it > 0 } ?: x.optLong("max_input_tokens").takeIf { it > 0 }
                    if (ctx != null) put("listed", ctx)
                    x.optJSONArray("supported_parameters")?.let { a -> put("reasons", (0 until a.length()).any { a.optString(it).startsWith("reasoning") }) }
                }
            }
            val on = o.optJSONObject("active")?.takeIf { it.optString("name") == name }?.optString("model")
            val seen = next.map { it.optString("id") }.toSet()
            // A model in use or set by hand is kept even when the provider's list leaves it out.
            r.put("models", JSONArray(next + old.values.filter { it.optString("id") !in seen && (it.optString("id") == on || it.optBoolean("mine")) }))
        }
    }

    private fun test(name: String, only: String?): Any? {
        val p = row(read(), name)
        for (id in models(p).map { it.optString("id") }.filter { only == null || it == only }.take(20)) {
            val r = runCatching { net.ping(client(choice(p, id))) }
            change { o ->
                models(row(o, name)).firstOrNull { it.optString("id") == id }?.apply {
                    put("status", if (r.isSuccess) "ok" else "fail")
                    r.exceptionOrNull()?.let { e -> put("statusDetail", e.message ?: "no answer"); put("problem", if (e is ModelError) codeOf(e) else "provider_down") } ?: run { remove("statusDetail"); remove("problem") }
                }
            }
        }
        return null
    }

    private fun model(name: String, b: JSONObject): Any? {
        val id = b.optString("id").trim()
        if (id.isEmpty() || id.length > 200) refuse("Model id looks wrong.")
        change { o ->
            val p = row(o, name)
            val m = models(p).firstOrNull { it.optString("id") == id }
            when (b.optString("action")) {
                "add" -> if (m == null) p.getJSONArray("models").put(JSONObject().put("id", id).put("status", "unknown").put("mine", true))
                "remove" -> {
                    if (o.optJSONObject("active")?.let { it.optString("name") == name && it.optString("model") == id } == true) refuse("This model is in use: switch to another one first.")
                    p.put("models", JSONArray(models(p).filter { it.optString("id") != id }))
                }
                "thinking" -> (m ?: refuse("No such model.")).put("thinking", b.optString("level")).put("mine", true)
                "context" -> (m ?: refuse("No such model.")).apply {
                    for (k in listOf("contextWindow", "maxOutputTokens")) if (b.has(k)) { if (b.isNull(k)) remove(k) else put(k, b.optLong(k)) }
                    if (b.has("price")) { if (b.isNull("price")) remove("price") else put("price", b.getJSONObject("price")) }
                    put("mine", true)
                }
                else -> refuse("Unknown action.")
            }
        }
        return null
    }

    /** What the person typed, else what is published for it. */
    private fun priceOf(m: JSONObject): io.github.lahkiri.vara.mobile.engine.Pricing.Price? =
        m.optJSONObject("price")?.let { io.github.lahkiri.vara.mobile.engine.Pricing.Price(it.optDouble("input"), it.optDouble("output")) } ?: io.github.lahkiri.vara.mobile.engine.Pricing.of(m.optString("id"))

    /** The price a session's calls are counted with; null when nobody knows it. */
    fun price(provider: String, model: String): io.github.lahkiri.vara.mobile.engine.Pricing.Price? =
        rows(read()).firstOrNull { it.optString("name") == provider }?.let { p -> models(p).firstOrNull { it.optString("id") == model } }?.let(::priceOf) ?: io.github.lahkiri.vara.mobile.engine.Pricing.of(model)

    private fun state(): JSONObject {
        val o = read()
        val on = o.optJSONObject("active") ?: JSONObject()
        return JSONObject().put("active", JSONObject().put("name", on.optString("name")).put("model", on.optString("model")))
            .put("providers", JSONArray(rows(o).map { p ->
                val active = p.optString("name") == on.optString("name")
                JSONObject().put("name", p.optString("name")).put("label", p.optString("label")).put("type", p.optString("type")).put("baseUrl", p.optString("baseUrl"))
                    .put("keyless", p.optBoolean("keyless")).put("key", if (usable(p) && !p.optBoolean("keyless")) "vault" else "none").put("active", active)
                    .put("models", JSONArray(models(p).map { m ->
                        val id = m.optString("id")
                        val levels = Thinking.levels(p.optString("type"), p.optString("baseUrl"), id, if (m.has("reasons")) m.optBoolean("reasons") else null)
                        val window = m.optLong("contextWindow").takeIf { it > 0 }
                        JSONObject().put("id", id).put("status", m.optString("status", "unknown")).put("active", active && id == on.optString("model"))
                            .put("statusDetail", m.optString("statusDetail")).put("problem", m.optString("problem"))
                            .apply { if (!ModelNames.isChat(id)) put("chat", false) }
                            .apply { priceOf(m)?.let { put("price", JSONObject().put("input", it.input).put("output", it.output)) } }
                            .put("contextTokens", window ?: m.optLong("listed")).put("contextOrigin", if (window != null) "manual" else "known").put("maxOutputTokens", m.optLong("maxOutputTokens"))
                            .apply { if (levels.isNotEmpty()) put("thinking", JSONObject().put("levels", JSONArray(levels)).put("level", m.optString("thinking").ifEmpty { "medium" })) }
                    }))
            }))
            .put("presets", JSONArray(PRESETS.map { p -> JSONObject().put("name", p.name).put("label", p.label).put("type", p.type).put("baseUrl", p.baseUrl).put("note", p.note).put("added", rows(o).any { it.optString("name") == p.name }) }))
    }

    companion object {
        private const val KEY = "phoneModels"

        /** A list this short may be tried from the top; the same number as the host's (src/llm/prove.ts). */
        const val FEW = 20

        fun codeOf(e: ModelError): String = when (e.status) {
            401, 403 -> "key_refused"
            402 -> "no_credit"
            404 -> "model_gone"
            429, 529 -> "provider_busy"
            in 500..599, 0 -> "provider_down"
            else -> if (Regex("credit|quota|billing|balance", RegexOption.IGNORE_CASE).containsMatchIn(e.message ?: "")) "no_credit" else "unknown"
        }

        /** The same names, addresses and pages as the host's (src/llm/presets.ts); tests/presets-app.test.ts keeps the two lists equal. */
        val PRESETS = listOf(
            Preset("anthropic", "Anthropic", "anthropic", "https://api.anthropic.com", "console.anthropic.com/settings/keys", listOf("claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5")),
            Preset("openai", "OpenAI", "openai", "https://api.openai.com/v1", "platform.openai.com/api-keys", listOf("gpt-6.2-sol", "gpt-6.3-astra", "gpt-6-luna")),
            Preset("openrouter", "OpenRouter", "openai", "https://openrouter.ai/api/v1", "openrouter.ai/keys", listOf("openrouter/free")),
            Preset("deepseek", "DeepSeek", "openai", "https://api.deepseek.com/v1", "platform.deepseek.com/api_keys", listOf("deepseek-chat", "deepseek-reasoner")),
            Preset("groq", "Groq", "openai", "https://api.groq.com/openai/v1", "console.groq.com/keys", listOf("llama-3.3-70b-versatile")),
            Preset("gemini", "Google Gemini", "openai", "https://generativelanguage.googleapis.com/v1beta/openai", "aistudio.google.com/apikey", listOf("gemini-2.5-flash", "gemini-2.5-pro")),
            Preset("mistral", "Mistral", "openai", "https://api.mistral.ai/v1", "console.mistral.ai/api-keys", listOf("mistral-large-latest")),
            Preset("xai", "xAI", "openai", "https://api.x.ai/v1", "console.x.ai"),
            Preset("together", "Together AI", "openai", "https://api.together.xyz/v1", "api.together.ai/settings/api-keys"),
        )
    }
}
