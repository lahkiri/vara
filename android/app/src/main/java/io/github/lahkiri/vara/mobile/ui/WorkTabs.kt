package io.github.lahkiri.vara.mobile.ui

import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import android.annotation.SuppressLint
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.Said
import org.json.JSONObject

/** The same places as the browser's tabs: the conversation, then what came out of it. */
enum class WorkTab { TALK, CHANGES, PREVIEW, BROWSER, COMMANDS, AGENTS, COST }

data class PreviewState(
    val loaded: Boolean = false,
    /** starting | running | stopped | failed, or null when none was started. */
    val state: String? = null,
    val command: String? = null,
    /** Where this phone opens the page; only while it runs. */
    val url: String? = null,
    val logs: String = "",
    val busy: Boolean = false,
    val error: Said? = null,
)

/** What a session cost and the room it has left (GET /insights). Null stays unknown, never zero. */
data class SpendState(
    val costUsd: Double?, val partial: Boolean, val calls: Int,
    val input: Long?, val cached: Long?, val output: Long?,
    val used: Long, val room: Long, val window: Long,
    val turns: Int, val maxTurns: Int, val modelCalls: Int, val maxModelCalls: Int,
    val cacheUsd: Double?, val compacted: Long, val dedupedReads: Int, val cheapCalls: Int, val subagents: Int,
) {
    companion object {
        fun of(o: JSONObject): SpendState {
            val c = o.optJSONObject("cost") ?: JSONObject()
            val s = o.optJSONObject("savings") ?: JSONObject()
            val x = o.optJSONObject("context") ?: JSONObject()
            val b = o.optJSONObject("budget") ?: JSONObject()
            fun JSONObject.long(k: String) = if (has(k) && !isNull(k)) optLong(k) else null
            fun JSONObject.usd(k: String) = if (has(k) && !isNull(k)) optDouble(k) else null
            return SpendState(
                c.usd("costUsd"), c.optBoolean("costPartial"), c.optInt("modelCalls"), c.long("inputTokens"), c.long("cachedTokens"), c.long("outputTokens"),
                x.optLong("usedTokens"), x.optLong("requestBudgetTokens"), x.optLong("windowTokens"),
                b.optInt("turns"), b.optInt("maxTurns"), b.optInt("modelCalls"), b.optInt("maxModelCalls"),
                s.usd("cacheUsd"), s.optLong("compactedTokens"), s.optInt("dedupedReads"), s.optInt("cheapCalls"), s.optInt("subagents"),
            )
        }
    }
}

data class WorkState(
    val tab: WorkTab = WorkTab.TALK,
    val changes: ChangesState = ChangesState(null),
    val preview: PreviewState = PreviewState(),
    val spend: SpendState? = null,
    val spendError: Said? = null,
    val browser: BrowserUi = BrowserUi(),
    /** The tabs there are: an older VARA has no browser to show, and the light agent of this phone has little more. */
    val tabs: List<WorkTab> = WorkTab.entries - WorkTab.BROWSER,
)

class WorkActions(
    val tab: (WorkTab) -> Unit,
    val reloadChanges: () -> Unit = {},
    val undoFile: ((ChangedFile) -> Unit)? = null,
    val startPreview: (String) -> Unit = {},
    val stopPreview: () -> Unit = {},
    /** One agent by its id, or every one of them (null). */
    val cancelAgents: (String?) -> Unit = {},
    val shorten: () -> Unit = {},
)

@Composable
private fun tabName(t: WorkTab): String = stringResource(
    when (t) {
        WorkTab.TALK -> R.string.wt_talk
        WorkTab.CHANGES -> R.string.ch_title
        WorkTab.PREVIEW -> R.string.wt_preview
        WorkTab.BROWSER -> R.string.wt_browser
        WorkTab.COMMANDS -> R.string.wt_commands
        WorkTab.AGENTS -> R.string.wt_agents
        WorkTab.COST -> R.string.wt_cost
    },
)

/** One line of tabs under the title: words, with a count where there is something to count. */
@Composable
fun WorkTabRow(s: ChatState, w: WorkState, onTab: (WorkTab) -> Unit) {
    val changed = remember(s.items) { s.items.filterIsInstance<ChatItem.Tool>().filter { it.status == "ok" && Steps.kindOf(it.name).let { k -> k == Steps.Kind.CHANGE || k == Steps.Kind.ADD || k == Steps.Kind.DELETE } }.map { it.summary }.distinct().size }
    val counts = mapOf(WorkTab.CHANGES to (w.changes.files?.size ?: changed), WorkTab.AGENTS to (s.agentRuns.lastOrNull()?.agents?.size ?: 0))
    Column {
        // The tab in front is always in sight, wherever the row was left.
        val row = rememberScrollState()
        val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
        val here = remember { androidx.compose.runtime.mutableStateMapOf<WorkTab, Pair<Int, Int>>() }
        val at = here[w.tab]
        LaunchedEffect(w.tab, row.maxValue, at) { if (at != null) row.animateScrollTo(at.first - (row.viewportSize - at.second) / 2) }
        Row(Modifier.fillMaxWidth().horizontalScroll(row).padding(horizontal = 10.dp)) {
            for (t in w.tabs) {
                val on = t == w.tab
                val ink = if (on) MaterialTheme.colorScheme.onSurface else Vara.colors.muted
                Column(Modifier.onGloballyPositioned { p ->
                    // From the edge the row starts at, whichever side that is.
                    val x = p.positionInParent().x.toInt()
                    here[t] = (if (rtl) (p.parentLayoutCoordinates?.size?.width ?: 0) - x - p.size.width else x) to p.size.width
                }.clickable { onTab(t) }.semantics { role = Role.Tab; selected = on }.padding(horizontal = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Row(Modifier.height(41.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(tabName(t), style = MaterialTheme.typography.bodyMedium, color = ink, maxLines = 1)
                        val n = counts[t] ?: 0
                        // The browser waits for you, or is yours: it says so from any tab.
                        if (t == WorkTab.BROWSER && (w.browser.ask != null || w.browser.held)) Box(Modifier.padding(start = 6.dp)) { Dot(Vara.colors.waiting, 6.dp) }
                        if (n > 0) Text("$n", style = MaterialTheme.typography.bodySmall, color = if (t == WorkTab.AGENTS && s.agentRuns.last().live) Vara.colors.running else Vara.colors.muted, modifier = Modifier.padding(start = 5.dp))
                    }
                    Box(Modifier.height(2.dp).width(22.dp).background(if (on) MaterialTheme.colorScheme.onSurface else androidx.compose.ui.graphics.Color.Transparent))
                }
            }
        }
        Line()
    }
}

/** What the chosen tab shows, in place of the conversation. */
@Composable
fun WorkPane(s: ChatState, w: WorkState, a: WorkActions, onAsk: (ChangedFile) -> Unit, modifier: Modifier = Modifier, browser: BrowserActions? = null) {
    Box(modifier.fillMaxWidth()) {
        when (w.tab) {
            WorkTab.TALK -> Unit
            WorkTab.CHANGES -> ChangesPane(w.changes, a.reloadChanges, a.undoFile.takeIf { !s.running }, onAsk)
            WorkTab.PREVIEW -> PreviewPane(w.preview, a)
            WorkTab.BROWSER -> browser?.let { BrowserPane(w.browser, it, computer = s.place == Place.COMPUTER) }
            WorkTab.COMMANDS -> CommandsPane(s)
            WorkTab.AGENTS -> AgentsPane(s, a)
            WorkTab.COST -> CostPane(w, a, s.running)
        }
    }
}

/* ---------------- preview ---------------- */

/** The running app itself. It opens at an address on this phone; links that leave it open in the browser. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun PreviewPane(p: PreviewState, a: WorkActions) {
    var command by rememberSaveable { mutableStateOf("npm run dev") }
    var logs by rememberSaveable { mutableStateOf(false) }
    var web by remember { mutableStateOf<WebView?>(null) }
    val uri = LocalUriHandler.current
    val inTest = LocalInspectionMode.current
    if (!p.loaded) return LinearProgressIndicator(Modifier.fillMaxWidth())
    if (p.url != null) Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Dot(Vara.colors.done, 7.dp)
            Text(p.command ?: "", style = MaterialTheme.typography.bodySmall.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr), color = Vara.colors.soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 8.dp).weight(1f))
            IconButton(onClick = { web?.reload() }) { Icon(VIcons.Refresh, stringResource(R.string.pw_reload), tint = Vara.colors.soft) }
            IconButton(onClick = { uri.openUri(p.url) }) { Icon(VIcons.OpenWith, stringResource(R.string.pw_browser), tint = Vara.colors.soft) }
            TextButton(onClick = a.stopPreview) { Text(stringResource(R.string.pw_stop)) }
        }
        Line()
        if (inTest) Box(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Color.White))
        else androidx.compose.runtime.key(p.url) {
            AndroidView(
                factory = { c ->
                    WebView(c).apply {
                        // Without a height of its own the page is laid out in zero: 100vh and full backgrounds vanish.
                        layoutParams = android.view.ViewGroup.LayoutParams(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT)
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        // The page gets the network and nothing of this phone's.
                        settings.allowFileAccess = false
                        settings.allowContentAccess = false
                        webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                                val u = request.url
                                if (u.host == "127.0.0.1" || u.host == "localhost") return false
                                if (u.scheme == "https" || u.scheme == "http") runCatching { uri.openUri(u.toString()) }
                                return true
                            }
                        }
                        loadUrl(p.url)
                        web = this
                    }
                },
                onRelease = { it.destroy(); web = null },
                modifier = Modifier.fillMaxSize(),
            )
        }
    } else Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = 24.dp)) {
        val starting = p.busy || p.state == "starting"
        Text(stringResource(R.string.pw_title), style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(horizontal = 20.dp))
        Text(stringResource(R.string.pw_body), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 6.dp))
        OutlinedTextField(
            command, { command = it.take(500) }, singleLine = true, enabled = !starting, label = { Text(stringResource(R.string.pw_command)) },
            textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr), modifier = Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 16.dp),
        )
        if (p.error != null) ErrorNote(p.error, Modifier.padding(top = 14.dp))
        if (starting) LinearProgressIndicator(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 16.dp))
        Row(Modifier.padding(start = 20.dp, end = 20.dp, top = 16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Button(onClick = { a.startPreview(command.trim()) }, enabled = command.isNotBlank() && !starting) { Text(stringResource(if (starting) R.string.pw_starting else R.string.pw_start)) }
            if (p.logs.isNotBlank()) TextButton(onClick = { logs = !logs }) { Text(stringResource(if (logs) R.string.lx_hide_log else R.string.pw_logs)) }
        }
        if (logs && p.logs.isNotBlank()) CodeBlock(p.logs.takeLast(8000), Modifier.padding(start = 20.dp, end = 20.dp, top = 14.dp))
    }
}

/* ---------------- commands ---------------- */

/** Every command VARA ran in this session, newest first, and what each one printed. */
@Composable
private fun CommandsPane(s: ChatState) {
    val runs = remember(s.items) { s.items.filterIsInstance<ChatItem.Tool>().filter { it.name == "shell" || it.name == "process" }.asReversed() }
    if (runs.isEmpty()) return EmptyState(VIcons.Prompt, stringResource(R.string.cm_none), stringResource(R.string.cm_none_body))
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        items(runs, key = { it.key }) { r ->
            val on = open == r.key
            Column(Modifier.fillMaxWidth().clickable { open = if (on) null else r.key }) {
                Row(Modifier.padding(horizontal = 20.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
                    ToneMark(when (r.status) { "running" -> Tone.RUN; "ok" -> Tone.OK; else -> Tone.BAD })
                    Text(r.summary, style = MaterialTheme.typography.bodyMedium.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr), maxLines = if (on) 6 else 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 14.dp).weight(1f))
                    Text(if (r.status == "running") stringResource(R.string.sp_running) else Steps.took(r.ms ?: 0), style = MaterialTheme.typography.bodySmall, color = if (r.status == "running") Vara.colors.running else Vara.colors.muted, modifier = Modifier.padding(start = 10.dp))
                }
                if (on) Box(Modifier.padding(start = 20.dp, end = 20.dp, bottom = 14.dp).heightIn(max = 420.dp).verticalScroll(rememberScrollState())) { CodeBlock(r.output.ifBlank { stringResource(R.string.cm_silent) }.takeLast(20_000)) }
                Line()
            }
        }
    }
}

/* ---------------- agents ---------------- */

@Composable
private fun agentTone(x: AgentRow): Tone = when (x.status) { "running" -> Tone.RUN; "done" -> Tone.OK; "failed" -> Tone.BAD; else -> Tone.IDLE }

@Composable
private fun agentWord(x: AgentRow): String = if (x.cancelled) stringResource(R.string.ag2_cancelled) else stringResource(
    when (x.status) { "running" -> R.string.ag2_running; "done" -> R.string.ag2_done; "failed" -> R.string.ag2_failed; "skipped" -> R.string.ag2_skipped; else -> R.string.ag2_waiting },
)

/** Who works on what, newest run first; a tap opens what an agent found. */
@Composable
private fun AgentsPane(s: ChatState, a: WorkActions) {
    if (s.agentRuns.isEmpty()) return EmptyState(VIcons.People, stringResource(R.string.ag2_none), stringResource(R.string.ag2_none_body))
    val live = s.agentRuns.any { it.live }
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(live) { while (live) { now = System.currentTimeMillis(); kotlinx.coroutines.delay(1000) } }
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        for (run in s.agentRuns.asReversed()) {
            item(key = "h:" + run.key) {
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 22.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    val busy = run.agents.count { it.status == "running" || it.status == "waiting" }
                    Column(Modifier.weight(1f)) {
                        Text(pluralStringResource(R.plurals.ag2_n, run.agents.size, run.agents.size), style = MaterialTheme.typography.titleMedium)
                        val known = run.costUsd ?: run.agents.takeIf { l -> l.isNotEmpty() && l.all { it.costUsd != null } }?.sumOf { it.costUsd ?: 0.0 }
                        val line = listOfNotNull(if (run.live) stringResource(R.string.ag2_left, busy) else null, known?.let { "\u2068$" + money(it) + "\u2069" })
                        if (line.isNotEmpty()) Text(line.joinToString(stringResource(R.string.comma)), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                    }
                    if (run.live) TextButton(onClick = { a.cancelAgents(null) }) { Text(stringResource(R.string.ag2_cancel_all)) }
                }
                if (run.rejected != null) ErrorNote(Said(stringResource(R.string.ag2_rejected), run.rejected))
            }
            items(run.agents, key = { run.key + ":" + it.id }) { x ->
                val id = run.key + ":" + x.id
                val on = open == id
                Column(Modifier.fillMaxWidth().clickable { open = if (on) null else id }) {
                    Line()
                    Row(Modifier.padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        ToneMark(agentTone(x))
                        Column(Modifier.weight(1f).padding(horizontal = 14.dp)) {
                            Text(x.title, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), maxLines = if (on) 4 else 1, overflow = TextOverflow.Ellipsis)
                            Text(listOfNotNull(x.role, x.detail?.takeIf { x.status == "running" } ?: agentWord(x)).joinToString(stringResource(R.string.comma)), style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content), color = Vara.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        val ms = x.startedAt?.let { (x.endedAt ?: if (run.live) now else null)?.minus(it) }
                        Text(ms?.let { Steps.took(it) } ?: "", style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                    }
                    if (on) Column(Modifier.padding(start = 43.dp, end = 20.dp, bottom = 14.dp)) {
                        val facts = listOfNotNull(agentWord(x), if (x.steps > 0) pluralStringResource(R.plurals.sp_steps, x.steps, x.steps) else null, x.costUsd?.let { "\u2068$" + money(it) + "\u2069" } ?: if (x.costReported) stringResource(R.string.cost_unknown) else null)
                        Text(facts.joinToString(stringResource(R.string.comma)), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                        if (x.report != null) Box(Modifier.padding(top = 8.dp)) { Markdown(x.report) }
                        if (x.status == "running") TextButton(onClick = { a.cancelAgents(x.id) }) { Text(stringResource(R.string.ag2_cancel_one)) }
                    }
                }
            }
        }
    }
}

/* ---------------- cost ---------------- */

@Composable
private fun Meter(label: String, value: Long, max: Long) {
    val part = if (max > 0) (value.toFloat() / max).coerceIn(0f, 1f) else 0f
    val c = if (part >= 0.9f) Vara.colors.failed else if (part >= 0.7f) Vara.colors.waiting else Vara.colors.soft
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 9.dp)) {
        Row {
            Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            Text("\u2068" + tokenCount(value) + (if (max > 0) " / " + tokenCount(max) else "") + "\u2069", style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
        }
        if (max > 0) Box(Modifier.fillMaxWidth().padding(top = 7.dp).height(4.dp).background(MaterialTheme.colorScheme.surfaceContainerHighest, MaterialTheme.shapes.extraSmall)) {
            Box(Modifier.fillMaxWidth(maxOf(part, 0.01f)).fillMaxHeight().background(c, MaterialTheme.shapes.extraSmall))
        }
    }
}

/** What this session cost and what it still has room for. */
@Composable
private fun CostPane(w: WorkState, a: WorkActions, running: Boolean) {
    val x = w.spend
    if (x == null) {
        if (w.spendError != null) ErrorNote(w.spendError, Modifier.padding(top = 16.dp)) else LinearProgressIndicator(Modifier.fillMaxWidth())
        return
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
        Text(costLabel(x.costUsd, x.partial), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 22.dp))
        Text(if (x.costUsd == null) stringResource(R.string.co_unpriced) else pluralStringResource(R.plurals.co_calls, x.calls, x.calls), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 4.dp))
        SectionLabel(stringResource(R.string.co_room))
        Meter(stringResource(R.string.co_talk), x.used, x.room)
        if (x.maxTurns > 0) Meter(stringResource(R.string.co_turns), x.turns.toLong(), x.maxTurns.toLong())
        if (x.maxModelCalls > 0) Meter(stringResource(R.string.co_model_calls), x.modelCalls.toLong(), x.maxModelCalls.toLong())
        Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.compact_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(14.dp))
            OutlinedButton(onClick = a.shorten, enabled = !running) { Text(stringResource(R.string.compact)) }
        }
        SectionLabel(stringResource(R.string.co_tokens))
        Group {
            ListRow(stringResource(R.string.co_in), value = x.input?.let { tokenCount(it) } ?: "—")
            if ((x.cached ?: 0) > 0) ListRow(stringResource(R.string.co_cached), value = tokenCount(x.cached ?: 0))
            ListRow(stringResource(R.string.co_out), value = x.output?.let { tokenCount(it) } ?: "—")
        }
        val saved = listOfNotNull(
            x.cacheUsd?.takeIf { it > 0 }?.let { stringResource(R.string.sv_cache) to "$" + money(it) },
            x.compacted.takeIf { it > 0 }?.let { stringResource(R.string.sv_compact) to tokenCount(it) },
            x.dedupedReads.takeIf { it > 0 }?.let { stringResource(R.string.sv_reads) to "$it" },
            x.cheapCalls.takeIf { it > 0 }?.let { stringResource(R.string.sv_cheap) to "$it" },
        )
        if (saved.isNotEmpty()) {
            SectionLabel(stringResource(R.string.sv_title))
            Group { for ((k, v) in saved) ListRow(k, value = v) }
        }
    }
}
