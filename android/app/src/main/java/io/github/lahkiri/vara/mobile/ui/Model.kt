package io.github.lahkiri.vara.mobile.ui

/**
 * What the screens show. Plain data, no Android or network types, so every screen can be rendered in a JVM test
 * (Paparazzi) and driven by either engine: the computer's (over the API) or this phone's (the local engine).
 */
enum class Place { PHONE, COMPUTER, SERVER }

enum class Conn { LIVE, CONNECTING, OFFLINE }

data class SessionItem(
    val key: String,
    val place: Place,
    val title: String,
    val state: String,
    val costUsd: Double?,
    val costPartial: Boolean,
    val updatedAt: String,
    val needsYou: Boolean = false,
    /** Mirrored on this phone: readable without a connection. */
    val offlineCopy: Boolean = false,
    /** A phone session that was handed to the computer (or the other way round): where it lives now. */
    val movedTo: Place? = null,
    /** Points proven, of how many (0 of 0: nothing had to be proven). */
    val proven: Int = 0,
    val points: Int = 0,
    /** What it asks, in the host's words: "Install decimal.js", or the question itself. */
    val asks: String? = null,
    /** It was a question or small talk, so "not checked" would be the wrong thing to say. */
    val chat: Boolean = false,
)

/** Why an action waits, what it touches and where it connects: said by the host, not by the model. */
data class ApprovalFact(val label: String, val text: String, /** Lets the app say it in its own language. */ val key: String? = null)

/** A key the change needs: typed on the card, sent once, kept only in that VARA's vault. */
data class ApprovalSecret(val label: String, val help: String)

data class Approval(
    val id: String,
    val title: String,
    val detail: String,
    val expiresAt: String?,
    val tool: String? = null,
    /** When it was asked (the waiting counter counts from here). */
    val at: String? = null,
    /** The folder scope `folder` would mean; null on this phone (no folder choice there). */
    val folder: String? = null,
    /** Must be answered by a person every time: scope is locked to this action. */
    val alwaysAsk: Boolean = false,
    val editable: Boolean = false,
    val editLabel: String? = null,
    val editValue: String? = null,
    val ruleKind: String = "exact",
    val rulePattern: String = detail,
    val facts: List<ApprovalFact> = emptyList(),
    /** The rule would not cover all of the action, so "always" cannot be offered. */
    val rulePartial: Boolean = false,
    val secret: ApprovalSecret? = null,
    /** Connecting GitHub: the card has its own steps (GithubCard.kt). */
    val github: ApprovalGithub? = null,
    /** The agent asks the person to take the browser: why, in its own words. The card has its own button. */
    val browser: String? = null,
)

/** The full grammar of an approval card answer: scope, duration, matching rule, and an optional edit. */
data class ApprovalDecision(
    val scope: String = "action",
    val duration: String = "once",
    val ruleKind: String = "exact",
    val rulePattern: String = "",
    val editedDetail: String? = null,
    /** What was typed for [Approval.secret]. Goes to the host's vault, never into the session. */
    val secret: String? = null,
)

/** A waiting time as a counter: 0:07, 12:34, 1:02:03. */
fun formatWait(ms: Long): String {
    val s = maxOf(0L, ms / 1000)
    val h = s / 3600
    val m = (s % 3600) / 60
    val sec = s % 60
    val mm = if (h > 0) m.toString().padStart(2, '0') else m.toString()
    return (if (h > 0) "$h:" else "") + mm + ":" + sec.toString().padStart(2, '0')
}

/** Does the chosen rule cover the action as it would run (edited text included)? Mirrors the host's check. */
fun ruleCovers(ap: Approval, d: ApprovalDecision): Boolean {
    if (d.scope == "action" || d.ruleKind == "action") return true
    val pattern = d.rulePattern.trim()
    if (pattern.isEmpty()) return false
    if (d.ruleKind == "prefix" && pattern.length < 3) return false
    val value = if (d.editedDetail != null && ap.editable) d.editedDetail else ap.rulePattern
    if (d.ruleKind == "exact") return pattern == value
    if (!value.startsWith(pattern)) return false
    // More arguments, never a second command after `;`, `&&`, a pipe, a redirect or `$(…)`.
    val rest = value.substring(pattern.length)
    return rest.isEmpty() || (rest[0].isWhitespace() && !Regex("[;&|<>`\\r\\n]|\\$\\(").containsMatchIn(rest))
}

data class Question(val id: String, val text: String)

sealed interface ChatItem {
    val key: String
    data class User(override val key: String, val text: String, val queued: Boolean = false, val author: String? = null) : ChatItem
    data class Assistant(override val key: String, val text: String, val streaming: Boolean = false) : ChatItem
    /** status: "running", "ok", "failed", "denied". */
    data class Tool(override val key: String, val name: String, val summary: String, val status: String, val output: String = "", val adds: Int = 0, val dels: Int = 0, val ms: Long? = null, val startedAt: Long? = null) : ChatItem
    /** tone: "info", "good", "warn", "bad". */
    data class Notice(override val key: String, val text: String, val tone: String = "info") : ChatItem
    /** What was proven, point by point ([view]), or a line about a decision; lines are already in the app's language. */
    data class Proof(override val key: String, val lines: List<String>, val ok: Boolean? = null, val view: ProofView? = null) : ChatItem
}

data class ChatState(
    val title: String,
    val place: Place,
    val state: String,
    val stateReason: String? = null,
    val mode: String? = null,
    val model: String? = null,
    /** ask, risky, auto or bypass (computer sessions; null where it does not apply). */
    val permissions: String? = null,
    val costUsd: Double? = null,
    val costPartial: Boolean = false,
    /** Tokens used so far (input + output), when the host reports them: shown when no price is known. */
    val tokens: Long? = null,
    val budgetUsd: Double? = null,
    val conn: Conn = Conn.LIVE,
    /** When an offline copy is shown: the time it was saved. */
    val copyFrom: String? = null,
    val items: List<ChatItem> = emptyList(),
    val approvals: List<Approval> = emptyList(),
    val question: Question? = null,
    val canMoveToComputer: Boolean = false,
    /** A session of the light agent, without the full one on this phone: no commands and no tabs until that is installed. */
    val light: Boolean = false,
    /** The phone's Linux, which this session needs, is starting. */
    val linuxStarting: Boolean = false,
    /** Where the session works, and whether VARA refuses to work there (a home or system folder). */
    val folder: String? = null,
    val folderRefused: Boolean = false,
    val canContinueHere: Boolean = false,
    val movedTo: Place? = null,
    val running: Boolean = false,
    /** A computer session with a copy kept on this phone (spec §4.1 "shared"): the computer owns it. */
    val shared: Boolean = false,
    /** Skills the agent there can use: typing "/" in the box lists them. */
    val skills: List<io.github.lahkiri.vara.mobile.SkillHint> = emptyList(),
    /** Your agents there: typing "@" lists them, and "@Name" shows in the agent's colour. */
    val agents: List<io.github.lahkiri.vara.mobile.AgentHint> = emptyList(),
    /** The chat read outside text (security/untrusted.ts on the host): changes to VARA and sending out ask first (never in bypass). */
    val outside: io.github.lahkiri.vara.mobile.Outside? = null,
    /** The computer runs this chat without the folder's own instructions, skills and memory (not trusted as they are now). */
    val projectOff: List<String> = emptyList(),
    /** The person put the outside-text note away for this session: a small shield stays, because the rule does too. */
    val outsideHidden: Boolean = false,
    /** Why the work stopped before it was done, in the host's own kinds (core/problem.ts). */
    val problem: io.github.lahkiri.vara.mobile.Problem? = null,
    /** The model's provider, by name: a failure about it says who. */
    val provider: String? = null,
    /** How hard the model thinks, when it lets you choose ("medium"). */
    val thinking: String? = null,
    /** What the work waits for at this moment, on hosts that say it. */
    val waiting: ModelWait? = null,
    /** Every run of sub-agents, oldest first. */
    val agentRuns: List<AgentRun> = emptyList(),
    /** The agent's own plan: each point and whether it is pending, in_progress or done. */
    val plan: List<PlanPoint> = emptyList(),
    /** The GitHub card of this chat, while one is up. */
    val github: io.github.lahkiri.vara.mobile.GithubUi? = null,
)

/** The model was asked and has not answered ([again] false), or the request goes out again by itself, and why. */
data class ModelWait(
    val again: Boolean, val model: String, val since: Long,
    val code: String? = null, val detail: String? = null, val attempt: Int = 1, val of: Int = 1, val inMs: Long = 0,
    /** It has begun to think: it is slow, not gone. */
    val heard: Boolean = false,
)

data class PlanPoint(val text: String, val status: String)

/** One sub-agent of a run: what it was asked, how it stands, and what it reported. */
data class AgentRow(
    val id: String,
    val title: String,
    val role: String? = null,
    /** waiting | running | done | failed | skipped. */
    val status: String = "waiting",
    /** What it is doing now, or why it was skipped. */
    val detail: String? = null,
    val steps: Int = 0,
    val calls: Int? = null,
    /** Null while unknown; [costReported] tells "the provider gave no price" from "the host has not said yet". */
    val costUsd: Double? = null,
    val costReported: Boolean = false,
    val report: String? = null,
    val cancelled: Boolean = false,
    val startedAt: Long? = null,
    val endedAt: Long? = null,
)

data class AgentRun(val key: String, val live: Boolean, val agents: List<AgentRow>, val rejected: String? = null, val calls: Int? = null, val costUsd: Double? = null)

/** One thing waiting for the user, from any session on any engine. */
data class InboxItem(
    val sessionKey: String,
    val place: Place,
    val sessionTitle: String,
    val approval: Approval? = null,
    val question: Question? = null,
)

data class HostInfo(
    val name: String,
    val version: String?,
    val fingerprint: String?,
    val localUrl: String?,
    val remoteUrl: String?,
    val conn: Conn,
    val via: String?,
    val error: String? = null,
    val protocolMismatch: String? = null,
)

data class DeviceItem(val id: String, val name: String, val kind: String, val current: Boolean)

/** The model this phone uses for its own new sessions, by name. */
data class ProviderInfo(val provider: String, val model: String)

/**
 * What a new session at one place can start with, for the box on the home screen. [models] are the names to send
 * ("provider\nmodel" on this phone, whose sessions can use any of its providers).
 */
data class StartSet(
    val models: List<StartOption> = emptyList(),
    val model: String? = null,
    val modes: List<String> = listOf("plan", "build"),
    /** The folder new sessions work in there, then the ones used lately; empty where there is only one. */
    val folders: List<String> = emptyList(),
)

data class StartOption(val id: String, val label: String, val hint: String? = null)

/** What was chosen in the box: null leaves the place's own default. */
data class StartChoice(val mode: String = "build", val model: String? = null, val folder: String? = null, val workspace: String? = null, val keepSecrets: Boolean = false)

data class CostRow(val label: String, val place: Place?, val costUsd: Double?, val partial: Boolean, val sessions: Int)

data class CostSummary(
    val today: Double?,
    val todayPartial: Boolean,
    val month: Double?,
    val monthPartial: Boolean,
    val rows: List<CostRow>,
    /** The computer's own limit for the month, when it is in dollars. */
    val limit: Double? = null,
    val forecast: Double? = null,
    /** The last days, oldest first, today last: day of the month and dollars. */
    val days: List<Pair<Int, Double>> = emptyList(),
)

/** One file or folder in a session folder; [items] is how many entries a folder holds (-1 for a file). */
data class FileEntry(val path: String, val size: Long, val modified: String, val dir: Boolean, val items: Int = -1) {
    val name: String get() = path.substringAfterLast('/')
}

data class AuditEntry(val at: String, val what: String, val where: String)
