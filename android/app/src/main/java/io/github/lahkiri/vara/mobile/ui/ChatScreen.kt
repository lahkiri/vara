package io.github.lahkiri.vara.mobile.ui

import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.runtime.CompositionLocalProvider
import io.github.lahkiri.vara.mobile.SkillHint
import io.github.lahkiri.vara.mobile.Slash
import io.github.lahkiri.vara.mobile.AgentHint
import io.github.lahkiri.vara.mobile.Mentions
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.lahkiri.vara.mobile.PickedFile
import io.github.lahkiri.vara.mobile.R

class ChatActions(
    val back: () -> Unit,
    val send: (String, List<PickedFile>) -> Unit,
    val decide: (approvalId: String, approve: Boolean, decision: ApprovalDecision) -> Unit,
    val pause: () -> Unit,
    val stop: () -> Unit,
    val moveToComputer: () -> Unit = {},
    /** Phone session (light engine) → the Linux VARA on this phone, one tap. */
    val continueOnLinux: () -> Unit = {},
    val continueHere: () -> Unit = {},
    val files: (() -> Unit)? = null,
    val openMoved: () -> Unit = {},
    val retry: () -> Unit = {},
    /** Change this session's spending limit (phone sessions). */
    val setLimit: (() -> Unit)? = null,
    /** Change the model (opens the model and key screen). */
    val pickModel: (() -> Unit)? = null,
    /** Change what the agent may do without asking (owner only; null when not allowed). */
    val setPermissions: (() -> Unit)? = null,
    /** Trust the chat's folder as it is now (owner only; null where the host cannot). */
    val trustFolder: (() -> Unit)? = null,
    /** Every change this session made (null: the engine keeps no list). */
    val changes: (() -> Unit)? = null,
    val undoAll: (() -> Unit)? = null,
)

@Composable
fun ChatScreen(s: ChatState, a: ChatActions, initialDraft: String = "") {
    var menu by remember { mutableStateOf(false) }
    Scaffold(
        topBar = {
            VaraTopBar(
                s.title.ifBlank { stringResource(R.string.untitled) },
                onBack = a.back,
                subtitle = {
                    // How it stands and where it runs, as one line of words.
                    val state = if (s.movedTo != null) "moved" else s.state
                    val proof = (s.items.lastOrNull { it is ChatItem.Proof && it.view != null } as? ChatItem.Proof)?.view?.takeIf { s.state == "completed" }
                    val chat = s.items.none { it is ChatItem.Tool }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(standingText(state, proof?.proven ?: 0, proof?.total ?: 0, chat), style = MaterialTheme.typography.bodySmall, color = toneColor(toneOf(state, proof?.proven ?: 0, proof?.total ?: 0)), maxLines = 1)
                        Text(placeName(s.place), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 10.dp))
                    }
                },
                actions = {
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(VIcons.More, stringResource(R.string.more)) }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            if (s.running) DropdownMenuItem(text = { Text(stringResource(R.string.pause)) }, leadingIcon = { Icon(VIcons.Pause, null) }, onClick = { menu = false; a.pause() })
                            a.changes?.let { c -> DropdownMenuItem(text = { Text(stringResource(R.string.ch_title)) }, leadingIcon = { Icon(VIcons.Pencil, null) }, onClick = { menu = false; c() }) }
                            a.files?.let { f -> DropdownMenuItem(text = { Text(stringResource(R.string.files)) }, leadingIcon = { Icon(VIcons.Folder, null) }, onClick = { menu = false; f() }) }
                            if (s.canContinueOnLinux) DropdownMenuItem(text = { Text(stringResource(R.string.continue_on_linux)) }, leadingIcon = { Icon(VIcons.Server, null) }, onClick = { menu = false; a.continueOnLinux() })
                            if (s.canMoveToComputer) DropdownMenuItem(text = { Text(stringResource(R.string.move_to_computer)) }, leadingIcon = { Icon(VIcons.Move, null) }, onClick = { menu = false; a.moveToComputer() })
                            if (s.canContinueHere) DropdownMenuItem(text = { Text(stringResource(R.string.continue_here)) }, leadingIcon = { Icon(VIcons.Phone, null) }, onClick = { menu = false; a.continueHere() })
                            DropdownMenuItem(text = { Text(stringResource(R.string.end_session)) }, leadingIcon = { Icon(VIcons.Close, null) }, onClick = { menu = false; a.stop() })
                        }
                    }
                },
            )
        },
        containerColor = MaterialTheme.colorScheme.background,
    ) { pad ->
        Column(Modifier.padding(pad).fillMaxSize().imePadding()) {
            when {
                s.movedTo != null -> Banner(stringResource(R.string.chat_moved, placeName(s.movedTo)), "info", VIcons.Move) {
                    Text(stringResource(R.string.open), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge, modifier = Modifier.clickable(onClick = a.openMoved).padding(6.dp))
                }
                s.conn == Conn.OFFLINE -> Banner(
                    if (s.copyFrom != null) stringResource(R.string.chat_offline_copy, shortTime(s.copyFrom)) else stringResource(R.string.chat_offline),
                    "warn", VIcons.Offline,
                ) { Text(stringResource(R.string.retry), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge, modifier = Modifier.clickable(onClick = a.retry).padding(6.dp)) }
                s.conn == Conn.CONNECTING -> Banner(stringResource(R.string.chat_connecting), "info", VIcons.Refresh)
            }
            // After a web page, an MCP reply or a guest's message, the host makes changes to VARA and sending out ask —
            // except in the owner's bypass mode, where nothing waits (the banner says so).
            if (s.projectOff.isNotEmpty()) {
                Banner(stringResource(R.string.chat_project_off, s.projectOff.size, s.projectOff.take(3).joinToString(", ")), "warn", VIcons.Shield) {
                    a.trustFolder?.let { trust -> TextButton(onClick = trust) { Text(stringResource(R.string.chat_trust_folder)) } }
                }
            }
            s.outside?.let { Banner(stringResource(if (s.permissions == "bypass") R.string.chat_outside_bypass else R.string.chat_outside, outsideName(it)), "warn", VIcons.Shield) }
            val list = rememberLazyListState()
            val count = s.items.size
            LaunchedEffect(count, s.items.lastOrNull()?.let { (it as? ChatItem.Assistant)?.text?.length }) { if (count > 0) list.scrollToItem(count - 1) }
            val thinking = s.running && s.approvals.isEmpty() && (s.items.lastOrNull() as? ChatItem.Assistant)?.streaming != true
            LaunchedEffect(thinking) { if (thinking && count > 0) list.scrollToItem(count) }
            if (s.items.isEmpty() && !s.running) {
                Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                    EmptyState(placeIcon(s.place), stringResource(R.string.chat_empty_title), stringResource(R.string.chat_empty_body))
                }
            } else LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = list, contentPadding = PaddingValues(horizontal = 20.dp, vertical = 16.dp)) {
                val thread = Steps.build(s.items)
                itemsIndexed(thread, key = { _, it -> it.key }) { i, shown ->
                    // The line runs from one step to the next one, and stops where something else begins.
                    val joined = thread.getOrNull(i + 1).let { it is Steps.Shown.Row || it is Steps.Shown.Folded }
                    when (shown) {
                        is Steps.Shown.Row -> StepRow(shown.step, joined)
                        is Steps.Shown.Folded -> FoldedSteps(shown, joined)
                        is Steps.Shown.One -> when (val item = shown.item) {
                            is ChatItem.User -> UserMessage(item, s.agents)
                            is ChatItem.Assistant -> AssistantText(item)
                            is ChatItem.Tool -> Unit // always a step (Steps.build)
                            is ChatItem.Notice -> NoticeLine(item)
                            is ChatItem.Proof -> if (item.view != null) Box(Modifier.padding(vertical = 12.dp)) { ProofCard(item.view, a.changes, a.undoAll.takeIf { item === s.items.lastOrNull { x -> x is ChatItem.Proof && x.view != null } }) } else DecisionLine(item)
                        }
                    }
                }
                if (thinking) item(key = "thinking") { ThinkingDots(stringResource(R.string.thinking)) }
            }
            // One at a time, the oldest first: a decision is made on what is in front of you.
            s.approvals.firstOrNull()?.let { ap -> androidx.compose.runtime.key(ap.id) { ApprovalCard(ap, more = s.approvals.size - 1, onDecide = { yes, decision -> a.decide(ap.id, yes, decision) }) } }
            s.question?.let { QuestionCard(it, if (s.conn == Conn.OFFLINE) null else ({ t -> a.send(t, emptyList()) })) }
            if (s.movedTo == null) Composer(s, a, initialDraft)
        }
    }
}

/** What the person asked: a quiet card across the thread. */
@Composable
private fun UserMessage(m: ChatItem.User, agents: List<AgentHint> = emptyList()) {
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp).background(MaterialTheme.colorScheme.surfaceContainer, MaterialTheme.shapes.medium).padding(horizontal = 14.dp, vertical = 11.dp)) {
        if (m.author != null) Text(m.author, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(bottom = 2.dp))
        SelectionContainer { Text(withAgentTags(Md.isolate(m.text), agents), style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), color = if (m.queued) Vara.colors.soft else MaterialTheme.colorScheme.onSurface) }
        if (m.queued) Text(stringResource(R.string.queued), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 2.dp))
    }
}

@Composable
private fun AssistantText(m: ChatItem.Assistant) {
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
        Markdown(m.text + if (m.streaming) " ▍" else "")
    }
}

private fun stepIcon(k: Steps.Kind) = when (k) {
    Steps.Kind.READ -> VIcons.Eye
    Steps.Kind.FIND -> VIcons.Find
    Steps.Kind.CHANGE, Steps.Kind.ADD, Steps.Kind.DELETE -> VIcons.Pencil
    Steps.Kind.RUN -> VIcons.Prompt
    Steps.Kind.WEB -> VIcons.Globe
    else -> VIcons.Wrench
}

/** The line that ties the steps together, with the step's icon on it. */
@Composable
private fun OnThread(icon: androidx.compose.ui.graphics.vector.ImageVector, joined: Boolean, tint: Color = Vara.colors.muted, onClick: (() -> Unit)? = null, content: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).let { if (onClick != null) it.clickable(onClick = onClick) else it }) {
        Column(Modifier.width(18.dp).fillMaxHeight(), horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(icon, null, tint = tint, modifier = Modifier.padding(top = 11.dp).size(16.dp))
            if (joined) Box(Modifier.padding(top = 5.dp).width(1.dp).weight(1f).background(MaterialTheme.colorScheme.outlineVariant))
        }
        Column(Modifier.weight(1f).padding(start = 12.dp, top = 7.dp, bottom = 7.dp)) { content() }
    }
}

/** A step in plain words: what was done, to what, and how it went. What it printed is behind a tap. */
@Composable
private fun StepRow(g: Steps.Step, joined: Boolean) {
    var open by rememberSaveable(g.key) { mutableStateOf(false) }
    val first = g.items.first()
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val failed = g.status == "failed" || g.status == "denied"
    val names = g.items.map { Steps.name(it.summary) }.filter { it.isNotEmpty() }.distinct()
    val words = when (g.kind) {
        Steps.Kind.READ -> if (g.items.size > 1) pluralStringResource(R.plurals.sp_read_n, g.items.size, g.items.size) else stringResource(R.string.sp_read)
        Steps.Kind.FIND -> stringResource(R.string.sp_find)
        Steps.Kind.CHANGE -> stringResource(R.string.sp_change)
        Steps.Kind.ADD -> stringResource(R.string.sp_add)
        Steps.Kind.DELETE -> stringResource(R.string.sp_delete)
        Steps.Kind.RUN -> stringResource(R.string.sp_run)
        Steps.Kind.WEB -> stringResource(R.string.sp_web)
        Steps.Kind.AGENTS -> stringResource(R.string.sp_agents)
        Steps.Kind.ASK -> stringResource(R.string.sp_ask)
        Steps.Kind.TOOL -> ToolRows.title(first.name, rtl)
    }
    val file = g.kind == Steps.Kind.CHANGE || g.kind == Steps.Kind.ADD || g.kind == Steps.Kind.DELETE
    val subject = when {
        g.kind == Steps.Kind.READ && g.items.size > 1 -> names.take(2).joinToString(", ") + if (names.size > 2) " \u2026" else ""
        file || g.kind == Steps.Kind.READ -> names.firstOrNull() ?: ""
        g.kind == Steps.Kind.AGENTS || g.kind == Steps.Kind.ASK -> ""
        else -> first.summary
    }
    val tests = g.tests
    val passed = tests?.passed
    val broke = tests?.failed
    OnThread(stepIcon(g.kind), joined, if (failed && tests == null) Vara.colors.failed else Vara.colors.muted, onClick = if (g.output.isNotEmpty()) ({ open = !open }) else null) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(words, style = MaterialTheme.typography.bodyLarge.copy(fontSize = 15.sp), maxLines = 1)
            Text(
                subject,
                style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr, fontFamily = if (file || g.kind == Steps.Kind.RUN) VaraMono else VaraSans, fontSize = if (file || g.kind == Steps.Kind.RUN) 13.5.sp else 15.sp),
                color = if (file) MaterialTheme.colorScheme.onSurface else Vara.colors.muted,
                textAlign = if (rtl) TextAlign.Right else TextAlign.Left,
                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 7.dp).weight(1f),
            )
            when {
                g.adds > 0 || g.dels > 0 -> Counts(g.adds, g.dels, Modifier.padding(start = 8.dp))
                g.status == "running" -> Text(stringResource(R.string.sp_running), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.running, modifier = Modifier.padding(start = 8.dp))
                broke != null -> Text(stringResource(R.string.sp_tests_failed, broke), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.failed, modifier = Modifier.padding(start = 8.dp))
                passed != null -> Text(stringResource(R.string.sp_tests_passed, passed), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(start = 8.dp))
                failed -> Text(stringResource(if (g.status == "denied") R.string.sp_denied else R.string.sp_failed), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.failed, modifier = Modifier.padding(start = 8.dp))
                else -> Text(Steps.took(g.ms), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(start = 8.dp))
            }
        }
        if (open) CodeBlock(g.output.take(20_000), Modifier.padding(top = 8.dp).heightIn(max = 360.dp))
        // Why it failed, without a tap: the last lines it printed.
        else if (failed && tests == null && g.output.isNotBlank()) Text(g.output.trim().lines().takeLast(2).joinToString("\n"), style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr, fontFamily = VaraMono), color = Vara.colors.soft, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
    }
}

/** Many finished steps as one line. A step that failed or was refused stays under it, so an error never hides in a fold. */
@Composable
private fun FoldedSteps(g: Steps.Shown.Folded, joined: Boolean) {
    var open by rememberSaveable(g.key) { mutableStateOf(false) }
    val shown = if (open) g.steps else g.failed
    OnThread(if (open) VIcons.Up else VIcons.Eye, joined || shown.isNotEmpty(), onClick = { open = !open }) {
        Row(Modifier.semantics { stateDescription = if (open) "open" else "closed" }, verticalAlignment = Alignment.CenterVertically) {
            Text(pluralStringResource(R.plurals.sp_steps, g.count, g.count), style = MaterialTheme.typography.bodyLarge.copy(fontSize = 15.sp))
            Text(if (g.files > 0) pluralStringResource(R.plurals.sp_files, g.files, g.files) else "", style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 8.dp).weight(1f))
            Text(Steps.took(g.steps.sumOf { it.ms }), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
        }
    }
    shown.forEachIndexed { i, st -> StepRow(st, joined || i < shown.lastIndex) }
}

@Composable
private fun NoticeLine(n: ChatItem.Notice) {
    val c = when (n.tone) {
        "good" -> Vara.colors.done
        "warn" -> Vara.colors.waiting
        "bad" -> Vara.colors.failed
        else -> Vara.colors.muted
    }
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Dot(c, 6.dp)
        Spacer(Modifier.width(8.dp))
        Text(Md.isolate(n.text), style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content), color = c)
    }
}

/**
 * The decision card. It shows the exact action — the command or the file and change — in full and scrollable,
 * never cut short, so the choice is made on what will run, not on a summary. The answer carries its scope,
 * duration and matching rule, and the action can be edited first where that is offered; a waiting counter
 * ticks from when it was asked until it is answered or declined on its own.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ApprovalCard(ap: Approval, onDecide: (Boolean, ApprovalDecision) -> Unit, modifier: Modifier = Modifier, more: Int = 0) {
    var choices by rememberSaveable(ap.id) { mutableStateOf(false) }
    var scope by rememberSaveable(ap.id) { mutableStateOf("action") }
    var duration by rememberSaveable(ap.id) { mutableStateOf("once") }
    var kind by rememberSaveable(ap.id) { mutableStateOf(ap.ruleKind) }
    var pattern by rememberSaveable(ap.id) { mutableStateOf(ap.rulePattern) }
    var patternTouched by rememberSaveable(ap.id) { mutableStateOf(false) }
    var editing by rememberSaveable(ap.id) { mutableStateOf(false) }
    var edited by rememberSaveable(ap.id) { mutableStateOf(ap.editValue ?: ap.detail) }
    var now by remember(ap.id) { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(ap.id) {
        while (true) {
            kotlinx.coroutines.delay(1000)
            now = System.currentTimeMillis()
        }
    }
    val decision = ApprovalDecision(
        scope = scope, duration = duration, ruleKind = kind,
        rulePattern = if (!patternTouched && editing && ap.editable && kind == "exact") edited.take(500) else pattern,
        editedDetail = if (editing && ap.editable) edited else null,
    )
    val covers = ruleCovers(ap, decision)
    val canAnswer = covers && (!editing || edited.isNotBlank())
    val top = RoundedCornerShape(topStart = 14.dp, topEnd = 14.dp)
    Column(
        modifier.fillMaxWidth().clip(top).background(MaterialTheme.colorScheme.surfaceContainer)
            .border(1.dp, Vara.colors.waiting.copy(alpha = 0.5f), top)
            .heightIn(max = 560.dp).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.ap_question, Md.isolate(ap.title.trimEnd('?', '\u061f', '.'))), style = MaterialTheme.typography.titleMedium.copy(textDirection = TextDirection.Content), modifier = Modifier.weight(1f))
            if (more > 0) Text(stringResource(R.string.ap_more, more), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
        }
        if (ap.detail.isNotBlank()) Box(Modifier.padding(top = 10.dp).heightIn(max = 200.dp).verticalScroll(rememberScrollState())) { CodeBlock(ap.detail) }
        for (f in ap.facts) Row(Modifier.padding(top = 8.dp)) {
            val label = when (f.label) { "why" -> stringResource(R.string.ap_why); "touches" -> stringResource(R.string.ap_touches); "network" -> stringResource(R.string.ap_network); else -> f.label }
            Text(label, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.width(78.dp))
            Text(Md.isolate(f.text), style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.soft, modifier = Modifier.weight(1f))
        }
        if (!choices) {
            Button(onClick = { onDecide(true, ApprovalDecision(ruleKind = ap.ruleKind, rulePattern = ap.rulePattern)) }, modifier = Modifier.fillMaxWidth().padding(top = 16.dp)) { Text(stringResource(R.string.ap_allow_once)) }
            Row(Modifier.fillMaxWidth().padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                // One tap for this project from now on: the rule the host proposed, forgotten again in the computer's settings.
                if (ap.folder != null && !ap.alwaysAsk && !ap.rulePartial) OutlinedButton(
                    onClick = { onDecide(true, ApprovalDecision("folder", "always", ap.ruleKind, ap.rulePattern)) }, modifier = Modifier.weight(1.25f),
                ) { Text(stringResource(R.string.ap_always_here), maxLines = 1, overflow = TextOverflow.Ellipsis) }
                OutlinedButton(onClick = { onDecide(false, ApprovalDecision(ruleKind = ap.ruleKind, rulePattern = ap.rulePattern)) }, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.decline)) }
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            val exp = ap.expiresAt?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() }
            val at = ap.at?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() }
            Text(
                if (exp != null) stringResource(R.string.ap_expires_in, formatWait(exp - now)) else if (at != null) stringResource(R.string.ap_waited, formatWait(now - at)) else "",
                style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.weight(1f),
            )
            if (!ap.alwaysAsk || ap.editable) TextButton(onClick = { choices = !choices }) { Text(stringResource(if (choices) R.string.ap_fewer else R.string.ap_choices), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.soft) }
        }
        if (choices) {
            if (ap.alwaysAsk) {
                Text(stringResource(R.string.ap_always_ask), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 8.dp))
            } else {
                ApprovalChoice(
                    stringResource(R.string.ap_scope), scope,
                    listOf(
                        "action" to stringResource(R.string.ap_scope_action),
                        "session" to stringResource(R.string.ap_scope_session),
                    ) + (if (ap.folder != null) listOf("folder" to stringResource(R.string.ap_scope_folder)) else emptyList()) +
                        listOf("all" to stringResource(R.string.ap_scope_all)),
                ) { scope = it; duration = if (it == "action") "once" else if (duration == "once") "hour" else duration }
                if (ap.folder != null && scope == "folder") Text(ap.folder, style = MaterialTheme.typography.labelSmall.copy(textDirection = TextDirection.Ltr), color = Vara.colors.muted)
                ApprovalChoice(
                    stringResource(R.string.ap_duration), duration,
                    listOf(
                        "once" to stringResource(R.string.ap_duration_once),
                        "hour" to stringResource(R.string.ap_duration_hour),
                        "day" to stringResource(R.string.ap_duration_day),
                        "always" to stringResource(R.string.ap_duration_always),
                    ),
                    enabled = { id -> if (scope == "action") id == "once" else id != "once" },
                ) { duration = it }
                if (scope != "action") {
                    ApprovalChoice(
                        stringResource(R.string.ap_rule), kind,
                        listOf(
                            "exact" to stringResource(R.string.ap_rule_exact),
                            "prefix" to stringResource(R.string.ap_rule_prefix),
                            "action" to stringResource(R.string.ap_rule_action),
                        ),
                    ) { kind = it; patternTouched = true; if (it == "action") pattern = ap.tool ?: ap.rulePattern }
                    if (kind != "action") TextField(
                        value = decision.rulePattern,
                        onValueChange = { pattern = it; patternTouched = true },
                        singleLine = false,
                        textStyle = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr, fontFamily = VaraMono),
                        modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                    )
                    Text(
                        stringResource(if (covers) R.string.ap_rule_help else R.string.ap_rule_mismatch),
                        style = MaterialTheme.typography.bodySmall,
                        color = if (covers) Vara.colors.muted else Vara.colors.failed,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                }
            }
            if (ap.editable) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp)) {
                    Checkbox(checked = editing, onCheckedChange = { editing = it })
                    Text(
                        stringResource(R.string.ap_edit_before) + (ap.editLabel?.let {
                            " (" + when (it) {
                                "Command" -> stringResource(R.string.edit_command)
                                "Content" -> stringResource(R.string.edit_content)
                                "New text" -> stringResource(R.string.edit_new_text)
                                "Address" -> stringResource(R.string.edit_address)
                                "Note" -> stringResource(R.string.edit_note)
                                else -> it
                            } + ")"
                        } ?: ""),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
                if (editing) {
                    TextField(
                        value = edited,
                        onValueChange = { edited = it },
                        textStyle = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content, fontFamily = VaraMono),
                        modifier = Modifier.fillMaxWidth().heightIn(max = 220.dp),
                    )
                    Text(stringResource(R.string.ap_edit_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
                }
            }
            Row(Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = { onDecide(false, decision) }, enabled = canAnswer, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.decline)) }
                Button(onClick = { onDecide(true, decision) }, enabled = canAnswer, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.approve)) }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ApprovalChoice(
    label: String,
    value: String,
    options: List<Pair<String, String>>,
    enabled: (String) -> Boolean = { true },
    onPick: (String) -> Unit,
) {
    Column(Modifier.padding(top = 10.dp)) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = Vara.colors.muted)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
            for ((id, text) in options) FilterChip(
                selected = value == id,
                onClick = { onPick(id) },
                enabled = enabled(id),
                label = { Text(text, style = MaterialTheme.typography.labelMedium) },
            )
        }
    }
}

/** A decision made earlier, or the check of a session on an older host: a line or two, never a card. */
@Composable
private fun DecisionLine(item: ChatItem.Proof) {
    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
        for (line in item.lines) Text(
            Md.isolate(line),
            style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content),
            color = if (item.ok == false) Vara.colors.waiting else Vara.colors.muted,
            modifier = Modifier.padding(top = 2.dp),
        )
    }
}

/** A question from the agent, and its answers when it offers some: a tap sends one. */
@Composable
private fun QuestionCard(q: Question, answer: ((String) -> Unit)?) {
    val (ask, options) = splitQuestion(q.text)
    val top = RoundedCornerShape(topStart = 14.dp, topEnd = 14.dp)
    Column(
        Modifier.fillMaxWidth().clip(top).background(MaterialTheme.colorScheme.surfaceContainer).border(1.dp, Vara.colors.waiting.copy(alpha = 0.5f), top)
            .heightIn(max = 420.dp).verticalScroll(rememberScrollState()).padding(vertical = 16.dp),
    ) {
        Text(Md.isolate(ask), style = MaterialTheme.typography.titleMedium.copy(textDirection = TextDirection.Content), modifier = Modifier.padding(horizontal = 20.dp))
        if (options.isNotEmpty() && answer != null) Column(Modifier.padding(top = 10.dp)) {
            for (o in options) ListRow(Md.isolate(o), onClick = { answer(o) })
        } else Text(stringResource(R.string.question_how), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp).padding(top = 6.dp))
    }
}

/** The host sends a question's choices as lines after "Options:"; each one starts with a dash or a number. */
internal fun splitQuestion(text: String): Pair<String, List<String>> {
    val at = text.indexOf("\nOptions:")
    if (at < 0) return text.trim() to emptyList()
    val options = text.substring(at + 9).lines().map { it.trim().replace(Regex("^(?:[-*\u2022]|\\d+[.)])\\s*"), "") }.filter { it.isNotEmpty() }
    return text.substring(0, at).trim() to options
}

/**
 * What the session runs with (mode, model, cost and limit, each tappable when it can be changed), then the box.
 * While the agent works the send button becomes a stop button, so stopping is where the eye already is.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Composer(s: ChatState, a: ChatActions, initial: String) {
    var draft by rememberSaveable { mutableStateOf(initial) }
    var picks by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    val hints = Slash.suggestions(draft, s.skills)
    val called = Mentions.suggestions(draft, s.agents)
    val ready = draft.isNotBlank() || picks.isNotEmpty()
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background).padding(start = 14.dp, end = 14.dp, top = 8.dp, bottom = 12.dp)) {
        // "/" lists the skills; a tap puts "/name " in the box, and sending asks the agent to use it.
        if (hints.isNotEmpty()) SkillHints(hints) { draft = "/${it.name} " }
        // "@" lists your agents; a tap puts "@Name " in the box (the host hands the request to that agent).
        if (called.isNotEmpty()) AgentHints(called) { draft = Mentions.pick(draft, it) }
        WriteBox(
            draft, { draft = it },
            stringResource(if (s.question != null) R.string.answer_hint else if (s.conn == Conn.OFFLINE) R.string.message_later else R.string.message_hint),
            picks, { picks = it },
            end = {
                // A message typed while the agent works still goes (it is queued); an empty box means "stop".
                if (s.running && !ready) SendButton(true, onClick = a.pause, stop = true)
                else SendButton(ready, onClick = { a.send(if (draft.isBlank()) "" else Slash.expand(draft.trim(), s.skills), picks); draft = ""; picks = emptyList() })
            },
        ) {
            // Wraps onto a second line rather than cutting the model to one letter ("d…").
            FlowRow(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                if (s.mode != null) InfoChip(modeName(s.mode), null)
                if (s.permissions != null) InfoChip(permName(s.permissions), a.setPermissions)
                if (s.model != null) InfoChip(shortModel(s.model), a.pickModel, Modifier.widthIn(max = 200.dp))
                val limit = limitLabel(s.budgetUsd)
                InfoChip("\u2068" + costShort(s.costUsd, s.costPartial, s.tokens) + "\u2069" + (limit?.let { " / \u2068$it\u2069" } ?: ""), a.setLimit)
            }
        }
    }
}

/** The send button, or the stop button while the agent works and nothing is typed: stopping is where the eye already is. */
@Composable
fun SendButton(enabled: Boolean, onClick: () -> Unit, stop: Boolean = false) {
    val fill = if (enabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHighest
    Box(
        Modifier.size(44.dp).clip(MaterialTheme.shapes.small).background(fill).clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        if (stop) Box(Modifier.size(13.dp).background(MaterialTheme.colorScheme.onPrimary, RoundedCornerShape(2.dp)).semantics { contentDescription = "stop" })
        else Icon(VIcons.Up, stringResource(R.string.send), tint = if (enabled) MaterialTheme.colorScheme.onPrimary else Vara.colors.muted, modifier = Modifier.size(20.dp))
    }
}

/** The box to write in, the same on the home screen and in a session: the text, then the clip, what it runs with, and send. */
@Composable
fun WriteBox(
    draft: String, onDraft: (String) -> Unit, hint: String,
    picks: List<PickedFile>, onPicks: (List<PickedFile>) -> Unit,
    end: @Composable () -> Unit,
    foot: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit,
) {
    Column(Modifier.fillMaxWidth().clip(MaterialTheme.shapes.large).background(MaterialTheme.colorScheme.surfaceContainer).border(1.dp, MaterialTheme.colorScheme.outlineVariant, MaterialTheme.shapes.large).padding(bottom = 10.dp)) {
        TextField(
            value = draft, onValueChange = onDraft,
            placeholder = { Text(hint, color = Vara.colors.muted) },
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp, max = 180.dp),
            textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content),
            colors = TextFieldDefaults.colors(focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent, focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent),
        )
        Attachments(picks, onPicks) { clip ->
            Row(Modifier.fillMaxWidth().padding(start = 6.dp, end = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                clip()
                foot()
                Spacer(Modifier.width(8.dp))
                end()
            }
        }
    }
}

/** The text with each known "@Name" in its agent's colour (bold, on a faint wash of the same colour). */
@Composable
fun withAgentTags(text: String, agents: List<AgentHint>): AnnotatedString {
    val spans = Mentions.spans(text, agents)
    if (spans.isEmpty()) return AnnotatedString(text)
    val ink = MaterialTheme.colorScheme.onSurface
    return buildAnnotatedString {
        append(text)
        for ((range, a) in spans) {
            val hue = Color(Mentions.argb(a.color))
            addStyle(SpanStyle(color = lerp(hue, ink, 0.25f), background = hue.copy(alpha = 0.16f), fontWeight = FontWeight.SemiBold), range.first, range.last + 1)
        }
    }
}

/** A tag for one agent: "@Name" in its colour (always left to right). */
@Composable
fun AgentTag(a: AgentHint) {
    val hue = Color(Mentions.argb(a.color))
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Text(
            "@${a.name}",
            style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
            color = lerp(hue, MaterialTheme.colorScheme.onSurface, 0.25f),
            modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(hue.copy(alpha = 0.16f)).border(1.dp, hue.copy(alpha = 0.4f), RoundedCornerShape(6.dp)).padding(horizontal = 6.dp, vertical = 1.dp),
        )
    }
}

/** Your agents that match what follows "@": the tag, and what it is for. */
@Composable
private fun AgentHints(hints: List<AgentHint>, pick: (AgentHint) -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(bottom = 6.dp).clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHighest),
    ) {
        Text(stringResource(R.string.agents_hint), style = MaterialTheme.typography.labelMedium, color = Vara.colors.muted, modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp))
        for (h in hints) {
            Row(Modifier.fillMaxWidth().clickable { pick(h) }.heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                AgentTag(h)
                val about = listOfNotNull(h.description.ifEmpty { null }, if (h.chatOnly) stringResource(R.string.agent_chat_only) else null).joinToString(", ")
                if (about.isNotEmpty()) Text(about, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content), color = Vara.colors.muted, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 10.dp).weight(1f))
            }
        }
    }
}

/** The skills that match what follows "/": name (left to right, as typed) and what it is for. */
@Composable
private fun SkillHints(hints: List<SkillHint>, pick: (SkillHint) -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(bottom = 6.dp).clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHighest),
    ) {
        Text(stringResource(R.string.skills_hint), style = MaterialTheme.typography.labelMedium, color = Vara.colors.muted, modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp))
        for (h in hints) {
            Column(Modifier.fillMaxWidth().clickable { pick(h) }.heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 6.dp)) {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    Text("/${h.name}", style = MaterialTheme.typography.bodyMedium.copy(fontFamily = VaraMono), color = MaterialTheme.colorScheme.primary)
                }
                if (h.description.isNotEmpty()) Text(h.description, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content), color = Vara.colors.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/** A quiet label under the message: what it runs with. Brighter, and tappable, when it can be changed. */
@Composable
private fun InfoChip(text: String, onClick: (() -> Unit)?, modifier: Modifier = Modifier) {
    val m = if (onClick != null) modifier.clip(MaterialTheme.shapes.extraSmall).clickable(onClick = onClick) else modifier
    Text(
        text,
        style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content),
        color = if (onClick != null) Vara.colors.soft else Vara.colors.muted,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = m.padding(horizontal = 6.dp, vertical = 5.dp),
    )
}

@Composable
fun permName(p: String): String = when (p) {
    "ask" -> stringResource(R.string.perm_ask)
    "risky" -> stringResource(R.string.perm_risky)
    "auto" -> stringResource(R.string.perm_auto)
    "bypass" -> stringResource(R.string.perm_bypass)
    else -> p
}

@Composable
fun modeName(mode: String): String = when (mode) {
    "plan" -> stringResource(R.string.mode_plan)
    "build" -> stringResource(R.string.mode_build)
    else -> mode
}

/** Where the outside text came from, in the phone's language (the host's own words when the kind is new to the app). */
@Composable
private fun outsideName(o: io.github.lahkiri.vara.mobile.Outside): String = when (o.kind) {
    "web" -> o.detail?.let { stringResource(R.string.outside_web_named, it) } ?: stringResource(R.string.outside_web)
    "search" -> stringResource(R.string.outside_search)
    "chat" -> stringResource(R.string.outside_chat)
    "mcp" -> o.detail?.let { stringResource(R.string.outside_mcp_named, it) } ?: stringResource(R.string.outside_mcp)
    "guest" -> stringResource(R.string.outside_guest, o.detail ?: "")
    else -> o.by
}
