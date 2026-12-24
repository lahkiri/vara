package io.github.lahkiri.vara.mobile.engine

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.time.Instant
import java.util.UUID

/** The full grammar of a card answer on this phone: scope, duration, matching rule, and an optional edit. */
data class LocalApprovalDecision(
    val scope: String = "action",
    val duration: String = "once",
    val ruleKind: String = "exact",
    val rulePattern: String = "",
    val editedDetail: String? = null,
)

/** How a pending approval is answered: approved true/false, null when nobody answered in time. */
data class LocalApprovalAnswer(val approved: Boolean?, val decision: LocalApprovalDecision = LocalApprovalDecision())

interface Approver {
    fun await(sessionId: String, approvalId: String, timeoutMs: Long, cancelled: () -> Boolean): LocalApprovalAnswer
}

/** Does a remembered rule cover this action/value? A remembered decline beats a remembered allow. */
fun localRuleMatches(rule: JSONObject, action: String, value: String): Boolean {
    if (rule.optString("action") != action) return false
    val exp = rule.optString("expiresAt")
    if (exp.isNotEmpty() && runCatching { Instant.parse(exp).toEpochMilli() <= System.currentTimeMillis() }.getOrDefault(true)) return false
    return when (rule.optString("kind")) {
        "action" -> true
        "prefix" -> {
            // More arguments, never a second command: the same rule as the host's (src/core/approval-rules.ts).
            val pattern = rule.optString("pattern")
            val rest = if (value.startsWith(pattern)) value.substring(pattern.length) else return false
            pattern.length >= 3 && (rest.isEmpty() || (rest[0].isWhitespace() && !Regex("[;&|<>`\\r\\n]|\\$\\(").containsMatchIn(rest)))
        }
        else -> rule.optString("pattern") == value
    }
}

/**
 * The phone's agent loop. One user message runs model calls and tools until the model ends its turn, asks the
 * user, needs an approval that is declined, hits the budget or the step limit, or is stopped. The rules are
 * enforced here, where the tools run:
 * - plan mode: the model is offered no tool that changes anything, and a write that arrives anyway is refused;
 * - build mode: every file change waits for the user's approval; a web fetch needs approval once per host;
 * - build mode, the browser: a new site and each step that sends, buys or deletes waits (web/BrowserTool.kt);
 * - this light engine has no permission modes and no outside-text gate: ask/risky/auto/bypass (bypass = the
 *   highest permission, nothing waits) live in the full VARA engine on the computer / phone Linux (src/core/engine.ts);
 * - budget: no new model call once the known cost reaches the session's limit; a model with no known price runs
 *   under the step limit only, and the cost is shown as unknown — never as zero;
 * - every model text, tool output and approval detail is scrubbed of secrets before it is written to the log.
 */
class Engine(
    private val store: LocalStore,
    private val clientFor: (Meta) -> ModelClient,
    private val approver: Approver,
    private val fetcher: Fetcher = HttpFetcher(),
    private val scrub: Scrubber = Scrubber { emptyList() },
    /** Live events for the screen (text deltas are only here, the log keeps whole texts). */
    private val listener: (sessionId: String, event: JSONObject) -> Unit = { _, _ -> },
    private val approvalTimeoutMs: Long = 15 * 60_000,
    private val maxStepsPerMessage: Int = 40,
    /** The full agent is installed in this phone's Linux: work this one cannot do belongs there. */
    private val fullAgentHere: () -> Boolean = { false },
    /** The browser of a session, on a phone that has one. */
    private val browserOf: (sessionId: String) -> AgentBrowser? = { null },
    /** The app itself: what it is, and the settings that may be changed on a card. */
    private val self: AgentSelf? = null,
    /** What a model costs here: typed by the person, or published. */
    private val priceOf: (provider: String, model: String) -> Pricing.Price? = { _, model -> Pricing.of(model) },
) {
    fun create(title: String, mode: String, provider: String, model: String, budgetUsd: Double): Meta =
        store.create(title, if (mode == "plan") "plan" else "build", provider, model, budgetUsd)

    /** Changes a session's spending limit ([Budget.NONE] = no limit). The next model call checks the new one. */
    fun setBudget(id: String, budgetUsd: Double) {
        val m = store.meta(id) ?: throw IllegalArgumentException("no such session")
        m.budgetUsd = if (Budget.limited(budgetUsd)) budgetUsd else Budget.NONE
        store.save(m)
        emit(id, "budget", Json.obj("budgetUsd" to m.budgetUsd))
    }

    private fun emit(id: String, type: String, payload: JSONObject = JSONObject()): JSONObject {
        val e = store.append(id, type, payload)
        listener(id, e)
        return e
    }

    private fun setState(m: Meta, state: String, reason: String? = null, problem: String? = null) {
        m.state = state
        m.stateReason = reason
        m.problem = problem
        store.save(m)
        emit(m.id, "state", Json.obj("state" to state, "reason" to reason))
    }

    /** Runs on the caller's thread until the turn ends. Returns the final state. */
    fun send(id: String, text: String, cancelled: () -> Boolean = { false }, clientMsgId: String? = null, images: List<ImageRef> = emptyList()): String {
        val m = store.meta(id) ?: throw IllegalArgumentException("no such session")
        if (m.movedTo != null) throw IllegalStateException("this session continues on the computer")
        if (clientMsgId != null && store.events(id).any { it.optString("type") == "user_message" && it.optString("clientMsgId") == clientMsgId }) return m.state
        val typed = scrub.clean(text.trim())
        if (typed.isEmpty() && images.isEmpty()) throw IllegalArgumentException("write a message first")
        val shown = typed.ifEmpty { "(see the attached files)" }
        emit(id, "user_message", Json.obj("text" to shown, "clientMsgId" to clientMsgId))
        store.append(id, "msg", Json.obj("msg" to LocalStore.msgJson(Msg.User(shown, images))))
        if (m.pendingQuestion != null) m.pendingQuestion = null
        setState(m, "running")
        return loop(m, cancelled)
    }

    private fun loop(m: Meta, cancelled: () -> Boolean): String {
        val client = try { clientFor(m) } catch (e: Exception) {
            setState(m, "failed", e.message ?: "no model configured", "key_refused")
            return m.state
        }
        val approvedHosts = HashSet<String>()
        val ctx = ToolContext(store.workspace(m.id), store.memory, fetcher, browserOf(m.id)?.takeIf { it.usable }, self)
        ctx.about = { about(m, ctx.browser != null) }
        var steps = 0
        while (true) {
            if (cancelled()) { setState(m, "paused", "stopped by you"); return m.state }
            if (Budget.limited(m.budgetUsd) && m.pricedCalls > 0 && m.knownCostUsd >= m.budgetUsd) {
                emit(m.id, "notice", Json.obj("text" to "Spending limit reached ($${"%.2f".format(java.util.Locale.US, m.budgetUsd)}).", "tone" to "warn", "code" to "budget", "arg" to "%.2f".format(java.util.Locale.US, m.budgetUsd)))
                setState(m, "stopped", "budget")
                return m.state
            }
            if (steps >= maxStepsPerMessage) {
                emit(m.id, "notice", Json.obj("text" to "Step limit reached ($maxStepsPerMessage model calls for one message). Send a message to continue.", "tone" to "warn", "code" to "steps", "arg" to maxStepsPerMessage.toString()))
                setState(m, "paused", "step limit")
                return m.state
            }
            steps++
            val tools = Tools.forMode(m.mode, ctx.browser != null, self != null)
            val turn = try {
                client.turn(systemPrompt(m, ctx.browser != null), withImageData(m), tools.map { it.spec() }, { d -> listener(m.id, Json.obj("type" to "text", "delta" to d)) }, cancelled)
            } catch (e: ModelError) {
                setState(m, "failed", scrub.clean(e.message ?: "model error"), io.github.lahkiri.vara.mobile.PhoneModels.codeOf(e))
                return m.state
            } catch (e: IOException) {
                setState(m, "interrupted", scrub.clean(e.message ?: e.javaClass.simpleName), "provider_down")
                return m.state
            } catch (e: IllegalStateException) {
                // A refusal before anything was sent (no key, or a key saved for another provider or address).
                setState(m, "failed", scrub.clean(e.message ?: "not configured"), "key_refused")
                return m.state
            }
            if (cancelled()) { setState(m, "paused", "stopped by you"); return m.state }

            val cost = Pricing.cost(client.model, turn.usage, priceOf(m.provider, client.model))
            if (cost == null) m.unpricedCalls++ else { m.pricedCalls++; m.knownCostUsd += cost }
            store.save(m)
            store.ledgerAdd(m.id, client.model, cost)
            emit(m.id, "model_usage", Json.obj("model" to client.model, "input" to turn.usage?.input, "output" to turn.usage?.output, "cacheRead" to turn.usage?.cacheRead, "cacheWrite" to turn.usage?.cacheWrite, "costUsd" to cost))

            val clean = scrub.clean(turn.text)
            val raw = turn.raw?.let { scrubRaw(it) }
            // The log keeps the calls with secrets scrubbed from their inputs; the tools run on what the model sent.
            val logged = turn.calls.map { it.copy(input = scrubJson(it.input)) }
            store.append(m.id, "msg", Json.obj("msg" to LocalStore.msgJson(Msg.Assistant(clean, logged, raw, if (raw != null) client.provider else null))))
            if (clean.isNotBlank()) emit(m.id, "text", Json.obj("text" to clean))

            if (turn.stop == "refusal") {
                emit(m.id, "notice", Json.obj("text" to "The model declined this request" + (turn.refusal?.let { ": $it" } ?: "."), "tone" to "bad", "code" to "refusal", "arg" to turn.refusal))
                // A declined turn must not leave tool calls without answers in the log.
                if (turn.calls.isNotEmpty()) closeCalls(m, turn.calls, "not run: the model declined")
                setState(m, "ready", "declined")
                return m.state
            }
            if (turn.calls.isEmpty()) {
                if (turn.stop == "max_tokens") emit(m.id, "notice", Json.obj("text" to "The answer was cut at the output limit.", "tone" to "warn", "code" to "max_tokens"))
                setState(m, "ready")
                return m.state
            }

            val results = ArrayList<ToolOutcome>()
            var asked: String? = null
            for (call in turn.calls) {
                if (cancelled()) { results += ToolOutcome(call.id, call.name, "not run: stopped by the user", true); continue }
                val r = runCall(m, ctx, call, approvedHosts, cancelled)
                results += r
                if (call.name == "ask_user" && !r.isError) asked = call.input.optString("question")
            }
            store.append(m.id, "msg", Json.obj("msg" to LocalStore.msgJson(Msg.Results(results))))
            if (asked != null) {
                m.pendingQuestion = scrub.clean(asked)
                store.save(m)
                emit(m.id, "question", Json.obj("text" to m.pendingQuestion))
                setState(m, "waiting_user", "question")
                return m.state
            }
            if (m.state != "running") setState(m, "running")
        }
    }

    /**
     * The conversation with attached images loaded for a vision model. A model not known to
     * see images gets the honest text note only (the file stays in the session folder).
     */
    /** Models known to accept image input; unknown models are not guessed at. Mirrors Attachments.visionLikely. */
    private fun visionLikely(model: String): Boolean {
        val m = model.lowercase()
        return listOf("claude", "gpt-4o", "gpt-4.1", "gpt-5", "gpt-6", "gemini", "qwen2.5-vl", "qwen2-vl", "llama3.2-vision", "llava", "pixtral", "vision").any { it in m }
    }

    private fun withImageData(m: Meta): List<Msg> {
        val history = store.conversation(m.id)
        if (!visionLikely(m.model)) return history
        val ws = store.workspace(m.id)
        fun seen(images: List<ImageRef>) = images.mapNotNull { img ->
            try {
                val f = ws.resolve(img.path)
                if (!f.isFile || f.length() > 5L * 1024 * 1024) null
                else img.copy(data = java.util.Base64.getEncoder().encodeToString(f.readBytes()))
            } catch (_: Exception) { null }
        }
        // A picture a tool took is a look at one moment: only the last two go along, the older ones are described by the text.
        val last = history.filterIsInstance<Msg.Results>().flatMap { it.results }.flatMap { it.images }.takeLast(2).toSet()
        return history.map { msg ->
            when {
                msg is Msg.User && msg.images.isNotEmpty() -> msg.copy(images = seen(msg.images))
                msg is Msg.Results && msg.results.any { it.images.isNotEmpty() } -> msg.copy(results = msg.results.map { r -> r.copy(images = seen(r.images.filter { it in last })) })
                else -> msg
            }
        }
    }

    private fun closeCalls(m: Meta, calls: List<ToolCall>, why: String) {
        store.append(m.id, "msg", Json.obj("msg" to LocalStore.msgJson(Msg.Results(calls.map { ToolOutcome(it.id, it.name, why, true) }))))
    }

    private fun runCall(m: Meta, ctx: ToolContext, call: ToolCall, approvedHosts: MutableSet<String>, cancelled: () -> Boolean): ToolOutcome {
        val tool = Tools.byName(call.name)
        fun fail(msg: String, status: String = "failed"): ToolOutcome {
            emit(m.id, "tool_end", Json.obj("id" to call.id, "name" to call.name, "status" to status, "output" to msg))
            return ToolOutcome(call.id, call.name, msg, true)
        }
        emit(m.id, "tool_start", Json.obj("id" to call.id, "name" to call.name, "summary" to scrub.clean(tool?.summary(call.input) ?: "")))
        if (tool == null) return fail("unknown tool “${call.name}”; the tools are: ${Tools.forMode(m.mode, ctx.browser != null, self != null).joinToString { it.name }}")
        if (call.badInput != null) return fail("INVALID_JSON: the input was not valid JSON; send the call again with complete JSON")
        // Enforced here, not only by what the model was offered.
        if (m.mode == "plan" && (tool.kind == Kind.WRITE || tool.kind == Kind.BROWSER)) return fail("plan mode is read-only: switch the session to build mode to ${if (tool.kind == Kind.BROWSER) "use the browser" else "change files"}", "denied")

        var input = call.input
        val host = if (tool.kind == Kind.NETWORK) {
            try { WebPolicy.check(input.optString("url")) } catch (e: ToolError) { return fail(e.message ?: "refused", "denied") }
        } else null
        if (tool.kind == Kind.WRITE || (tool.kind == Kind.NETWORK && host !in approvedHosts)) {
            val title = when (tool.kind) {
                Kind.NETWORK -> "Fetch a web page"
                else -> when (tool.name) { "write_file" -> "Write a file"; "edit_file" -> "Change a file"; "delete_file" -> "Delete a file"; else -> tool.name }
            }
            // What the card can edit: the edited text is what runs.
            val editField = when (tool.name) { "write_file" -> "content"; "edit_file" -> "new_text"; "web_fetch" -> "url"; else -> null }
            val a = ask(m, Ask(
                tool.name, title, try { tool.detail(ctx, input) } catch (_: Exception) { tool.summary(input) }, if (tool.kind == Kind.NETWORK) host ?: "" else input.optString("path"),
                editLabel = when (tool.name) { "write_file" -> "Content"; "edit_file" -> "New text"; "web_fetch" -> "Address"; else -> null },
                editValue = editField?.let { input.optString(it) },
            ), tool.summary(input).take(120), cancelled)
            if (a.why != null) return fail(a.why, "denied")
            if (a.edited != null && editField != null) {
                if (a.edited.isBlank()) return fail("the edited action is empty; nothing was done", "denied")
                input = JSONObject(input.toString()).put(editField, a.edited)
                if (tool.kind == Kind.NETWORK) {
                    // The edited address is checked like a new one.
                    val newHost = try { WebPolicy.check(a.edited) } catch (e: ToolError) { return fail(e.message ?: "refused", "denied") }
                    approvedHosts += newHost
                }
            } else if (tool.kind == Kind.NETWORK && host != null) approvedHosts += host
        }
        if (cancelled()) return fail("not run: stopped by the user", "denied")
        ctx.cancelled = cancelled
        ctx.ask = { a -> ask(m, a, a.detail.lineSequence().first().take(120), cancelled).why == null }
        ctx.pictures.clear()
        return try {
            val out = scrub.clean(tool.run(ctx, input))
            emit(m.id, "tool_end", Json.obj("id" to call.id, "name" to call.name, "status" to "ok", "output" to out.take(20_000)))
            ToolOutcome(call.id, call.name, out, false, ctx.pictures.toList())
        } catch (e: ToolError) {
            fail(scrub.clean(e.message ?: "failed"))
        } catch (e: Exception) {
            fail(scrub.clean("${e.javaClass.simpleName}: ${e.message ?: ""}"))
        }
    }

    /** [why] is null when it may be done. [edited]: what the person changed it to. */
    private class Answered(val why: String?, val edited: String? = null)

    /** Puts one question to the person and waits, unless a choice they made before already answers it. */
    private fun ask(m: Meta, a: Ask, what: String, cancelled: () -> Boolean): Answered {
        // A remembered choice decides without asking again: this chat's rules from its log, everywhere rules from the
        // store. Deny beats allow.
        val rules = store.events(m.id).filter { it.optString("type") == "approval_rule" }.mapNotNull { it.optJSONObject("rule") } + store.approvalRules()
        val matched = if (a.always) emptyList() else rules.filter { localRuleMatches(it, a.action, a.match) }
        val rule = matched.firstOrNull { it.optString("effect") == "deny" } ?: matched.firstOrNull()
        val aid = "ap_" + UUID.randomUUID().toString().substring(0, 12)
        if (rule != null) {
            val approved = rule.optString("effect") == "allow"
            emit(m.id, "approval_resolved", Json.obj(
                "id" to aid, "tool" to a.action, "title" to a.title, "approved" to approved, "expired" to false,
                "by" to "rule", "autoRule" to true, "waitedMs" to 0,
                "decision" to Json.obj("scope" to rule.optString("scope"), "duration" to rule.optString("duration"), "ruleKind" to rule.optString("kind"), "rulePattern" to scrub.clean(rule.optString("pattern"))),
            ))
            return Answered(if (approved) null else "declined by your remembered rule (${rule.optString("scope")}, ${rule.optString("kind")}: ${rule.optString("pattern")}); do not retry it unless they ask")
        }
        emit(m.id, "approval_request", Json.obj(
            "id" to aid, "tool" to a.action, "title" to scrub.clean(a.title), "detail" to scrub.clean(a.detail),
            "expiresAt" to Instant.now().plusMillis(approvalTimeoutMs).toString(),
            "editable" to (a.editValue != null), "editLabel" to a.editLabel,
            "editValue" to a.editValue?.let { scrub.clean(it) },
            "ruleKind" to "exact", "rulePattern" to scrub.clean(a.match),
        ).apply { if (a.always) put("alwaysAsk", true); if (a.browser != null) put("browser", a.browser) })
        setState(m, "waiting_user", "approval")
        val askedAt = System.currentTimeMillis()
        val answer = approver.await(m.id, aid, approvalTimeoutMs, cancelled)
        val waitedMs = System.currentTimeMillis() - askedAt
        val d = answer.decision
        val edited = if (answer.approved == true && a.editValue != null && d.editedDetail != null && d.editedDetail != a.editValue) d.editedDetail else null
        emit(m.id, "approval_resolved", Json.obj(
            "id" to aid, "tool" to a.action, "title" to scrub.clean(a.title),
            "approved" to (answer.approved == true), "expired" to (answer.approved == null),
            "by" to "this phone", "waitedMs" to waitedMs,
            "decision" to Json.obj("scope" to d.scope, "duration" to d.duration, "ruleKind" to d.ruleKind, "rulePattern" to scrub.clean(d.rulePattern)),
            "editedDetail" to edited?.let { scrub.clean(it).take(2000) },
        ))
        store.auditAdd((if (answer.approved == true) "Approved: " else if (answer.approved == null) "Expired: " else "Declined: ") + "${scrub.clean(a.title)} — ${scrub.clean(what)}", "phone session ${m.id}",
            if (answer.approved == true) "ap_ok" else if (answer.approved == null) "ap_expired" else "ap_no", scrub.clean(what), Json.obj("tool" to a.action, "session" to m.id))
        setState(m, "running")
        if (answer.approved == null) return Answered("nobody answered the approval within ${approvalTimeoutMs / 60_000} minutes; it was not done")
        // Remember the choice where the card said (never for an expired answer, nor for what is asked every time). The
        // rule must cover this action as edited, or nothing is remembered.
        if (!a.always && d.scope in listOf("session", "all") && d.duration in listOf("hour", "day", "always")) {
            val value = if (edited != null && a.action == "web_fetch") runCatching { WebPolicy.check(edited) }.getOrDefault(a.match) else a.match
            val probe = Json.obj("action" to a.action, "kind" to d.ruleKind, "pattern" to d.rulePattern)
            if (localRuleMatches(probe, a.action, value)) {
                val expiresAt = when (d.duration) {
                    "hour" -> Instant.now().plusMillis(60 * 60_000).toString()
                    "day" -> Instant.now().plusMillis(24 * 60 * 60_000).toString()
                    else -> null
                }
                val saved = Json.obj(
                    "id" to UUID.randomUUID().toString().substring(0, 8),
                    "action" to a.action, "effect" to if (answer.approved) "allow" else "deny",
                    "scope" to d.scope, "duration" to d.duration, "kind" to d.ruleKind,
                    "pattern" to scrub.clean(if (d.ruleKind == "action") a.action else d.rulePattern).take(500),
                    "createdAt" to Instant.now().toString(), "expiresAt" to expiresAt, "by" to "this phone",
                )
                if (d.scope == "session") emit(m.id, "approval_rule", Json.obj("rule" to saved)) else store.saveApprovalRule(saved)
            }
        }
        return if (answer.approved) Answered(null, edited) else Answered("the user declined this action; do not retry it unless they ask")
    }

    private fun scrubRaw(raw: JSONArray): JSONArray {
        val out = JSONArray()
        for (i in 0 until raw.length()) {
            val b = JSONObject(raw.getJSONObject(i).toString())
            if (b.optString("type") == "text") b.put("text", scrub.clean(b.optString("text")))
            if (b.optString("type") == "open_thinking") b.put("value", scrub.clean(b.optString("value")))
            if (b.optString("type") == "tool_use") b.optJSONObject("input")?.let { b.put("input", scrubJson(it)) }
            out.put(b)
        }
        return out
    }

    private fun scrubJson(j: JSONObject): JSONObject {
        val s = j.toString()
        val c = scrub.clean(s)
        return if (c == s) j else try { JSONObject(c) } catch (_: Exception) { JSONObject().put("note", "input hidden: it contained a secret") }
    }

    /** One session, read from what runs: for vara_system. */
    private fun about(m: Meta, browser: Boolean): JSONObject = Json.obj(
        "agent" to "the light agent of the VARA app: it works in this session's private folder",
        "id" to m.id, "mode" to m.mode, "model" to m.model, "provider" to m.provider, "seesPictures" to visionLikely(m.model),
        "toolsNow" to Json.arr(Tools.forMode(m.mode, browser, self != null).map { it.name }),
        "notHere" to JSONObject().apply {
            put("shell, git, npm, tests, web_search, skills, sub-agents, MCP servers, schedules", if (fullAgentHere()) "the full VARA in this phone's Linux has them; this conversation goes on there by itself after this turn" else "they come with the full VARA in this phone's Linux, which is not installed")
            if (m.mode == "plan") put("write_file, edit_file, delete_file, browser", "this session is in plan mode, which only reads; the user can switch it to build")
            else if (!browser) put("browser", "this phone has no web engine that can be used")
        },
        "permissions" to "every file change, the first visit of each site and each setting asks on a card; a remembered answer decides the first two; passwords and payments are never typed (browser hand_over)",
        "limits" to Json.obj("modelCallsPerMessage" to maxStepsPerMessage, "approvalWaitMinutes" to approvalTimeoutMs / 60_000, "spendingUsd" to if (Budget.limited(m.budgetUsd)) m.budgetUsd else "none"),
        "spentUsd" to if (m.costPartial || m.costUsd == null) "unknown for some or all calls" else m.costUsd,
    )

    fun systemPrompt(m: Meta, browser: Boolean = false): String {
        val notes = if (store.memory.isFile) store.memory.readText().take(20_000) else ""
        val tools = Tools.forMode(m.mode, browser, self != null).joinToString(", ") { it.name }
        return buildString {
            append("You are VARA, a coding and writing agent running inside the VARA app on the user's Android phone. ")
            append("This is VARA ${io.github.lahkiri.vara.mobile.BuildConfig.VERSION_NAME}; the model writing your words is ${m.model}. ")
            append("You work in this session's private folder only; paths are relative to it. Your tools: $tools. ")
            if (self != null) append("Asked what you are, have or can do, or what is set: call vara_system first, and answer only from it. To change a setting of the app when they ask, use setting_change: the card is their yes. ")
            if (browser && m.mode != "plan") append("You have a real browser, the browser tool: the user watches it live in this session's Browser tab and can take it over. When they say browser, use it at once; never say you have none. web_fetch only reads a page as text and opens nothing they can see. ")
            append("A file the user attached lies in this session's folder at the path the message names: use it there, do not search for it. ")
            append(if (visionLikely(m.model)) "You see attached pictures. " else "This model is not known to see pictures: if one matters, say so plainly and suggest choosing a model that can, instead of looking for the file. ")
            if (fullAgentHere()) {
                append("The full VARA, with shell, npm, git and tests, is on this same phone, and this conversation goes on in it by itself once your turn ends. ")
                append("If a task needs a command, say so in one sentence and stop: the full VARA does it with the user's next message. Never send them to a menu, a setting or a computer for it. ")
            } else {
                append("You cannot run code, a shell, git, npm or tests here, and you cannot reach the local network. ")
                append("If a task needs those, say so plainly: the full VARA, which can do them on this same phone without a computer, installs with the button at the top of this conversation. ")
            }
            if (m.mode == "plan") append("This session is in plan mode: read and think only; you cannot change files. ")
            else append("Every file change and the first fetch from each web host waits for the user's approval; if they decline, do not retry. ")
            append("Answer in the language the user writes in. Be concise: this is read on a phone. ")
            append("Never claim to have run or verified something you could not run here.")
            if (notes.isNotBlank()) append("\n\nNotes the user asked you to remember:\n").append(notes)
        }
    }

    /**
     * After the app was killed: a session left "running" or waiting for an approval is marked interrupted, with
     * the reason, and any approval still open is recorded as expired. Nothing is claimed to have finished.
     */
    fun recover() {
        for (m in store.list()) {
            if (m.state != "running" && !(m.state == "waiting_user" && m.stateReason == "approval")) continue
            // This runs on every start: one session that cannot be read must not keep the app from opening, or stop the others.
            try { recover(m) } catch (e: Exception) { android.util.Log.w("vara", "a session could not be recovered: ${e.javaClass.simpleName}") }
        }
    }

    private fun recover(m: Meta) {
        val ev = store.events(m.id)
        fun ids(type: String): Set<String> = ev.filter { it.optString("type") == type }.mapNotNull { it.optString("id").ifEmpty { null } }.toSet()
        val open = ids("approval_request") - ids("approval_resolved")
        for (a in open) store.append(m.id, "approval_resolved", Json.obj("id" to a, "approved" to false, "expired" to true, "by" to "app restart"))
        // The model's last tool calls may have no results: answer them so the next call is well-formed.
        val conv = store.conversation(m.id)
        val last = conv.lastOrNull()
        if (last is Msg.Assistant && last.calls.isNotEmpty()) closeCalls(m, last.calls, "not run: the app was closed before this step finished")
        m.state = "interrupted"
        m.stateReason = "the app was closed while the agent was working"
        store.save(m)
        store.append(m.id, "state", Json.obj("state" to "interrupted", "reason" to m.stateReason))
    }

    /**
     * The bundle for moving this session to the computer (POST /api/sessions/import): what was said, in order,
     * with tool steps summarised as text. The phone's files are listed (their content stays on the phone).
     */
    fun exportBundle(id: String): JSONObject {
        val m = store.meta(id) ?: throw IllegalArgumentException("no such session")
        val history = JSONArray()
        val pendingSteps = StringBuilder()
        for (msg in store.conversation(id)) when (msg) {
            is Msg.User -> {
                if (pendingSteps.isNotEmpty()) { history.put(Json.obj("role" to "assistant", "content" to pendingSteps.toString().trim())); pendingSteps.setLength(0) }
                history.put(Json.obj("role" to "user", "content" to msg.text))
            }
            is Msg.Assistant -> {
                if (msg.text.isNotBlank()) pendingSteps.append(msg.text).append("\n\n")
                for (c in msg.calls) pendingSteps.append("[phone tool ${c.name}: ${Tools.byName(c.name)?.summary(c.input) ?: ""}]\n")
            }
            is Msg.Results -> for (r in msg.results) if (r.isError) pendingSteps.append("[${r.name} failed: ${r.content.take(200)}]\n")
        }
        if (pendingSteps.isNotEmpty()) history.put(Json.obj("role" to "assistant", "content" to pendingSteps.toString().trim()))
        val files = store.workspace(id).let { ws -> ws.list().filter { it.isFile }.map { ws.rel(it) } }
        return Json.obj(
            "uid" to m.uid, "title" to m.title, "mode" to m.mode, "fromModel" to m.model,
            "costUsd" to m.costUsd, "costPartial" to m.costPartial,
            "history" to history, "phoneFiles" to Json.arr(files),
        )
    }

    fun markMoved(id: String, to: String, remoteId: String) {
        val m = store.meta(id) ?: return
        m.movedTo = to
        m.remoteId = remoteId
        m.state = "moved"
        store.save(m)
        emit(id, "session_migrated", Json.obj("to" to to, "remoteId" to remoteId))
        store.auditAdd("Moved “${m.title.take(80)}” to the $to", "phone session $id", "moved", m.title.take(80), Json.obj("session" to id))
    }
}

/** A session's spending limit in dollars. [NONE] is an explicit "no limit" chosen by the user, never a default. */
object Budget {
    const val NONE = -1.0
    fun limited(v: Double): Boolean = v >= 0.0 && !v.isNaN() && !v.isInfinite()
}
