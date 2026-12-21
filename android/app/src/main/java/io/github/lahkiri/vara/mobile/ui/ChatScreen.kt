package io.github.lahkiri.vara.mobile.ui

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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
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
                    // Where it runs and its state. ("Shared" is not repeated here: the place already says "My computer",
                    // and a third label was squeezed into one letter per line on a narrow phone.)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 2.dp)) {
                        PlaceChip(s.place)
                        StateLabel(if (s.movedTo != null) "moved" else s.state)
                    }
                },
                actions = {
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(VIcons.More, stringResource(R.string.more)) }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            if (s.running) DropdownMenuItem(text = { Text(stringResource(R.string.pause)) }, leadingIcon = { Icon(VIcons.Pause, null) }, onClick = { menu = false; a.pause() })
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
            } else LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = list, contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                items(ToolRows.group(s.items), key = { it.key }) { shown ->
                    when (shown) {
                        is ToolRows.Shown.Steps -> StepsGroup(shown)
                        is ToolRows.Shown.One -> when (val item = shown.item) {
                            is ChatItem.User -> UserBubble(item, s.place, s.agents)
                            is ChatItem.Assistant -> AssistantText(item)
                            is ChatItem.Tool -> ToolStep(item)
                            is ChatItem.Notice -> NoticeLine(item)
                            is ChatItem.Proof -> ProofReceipt(item)
                        }
                    }
                }
                if (thinking) item(key = "thinking") { ThinkingDots(stringResource(R.string.thinking)) }
            }
            if (s.approvals.isNotEmpty()) Text(
                stringResource(R.string.ap_waiting_count, s.approvals.size),
                style = MaterialTheme.typography.labelLarge, color = Vara.colors.waiting,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp),
            )
            for (ap in s.approvals) ApprovalCard(ap, onDecide = { yes, decision -> a.decide(ap.id, yes, decision) })
            s.question?.let { QuestionCard(it) }
            if (s.movedTo == null) Composer(s, a, initialDraft)
        }
    }
}

@Composable
private fun UserBubble(m: ChatItem.User, place: Place, agents: List<AgentHint> = emptyList()) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
        if (m.author != null) Text(m.author, style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted, modifier = Modifier.padding(bottom = 2.dp, end = 6.dp))
        Box(
            Modifier.widthIn(max = 320.dp)
                .background(Vara.colors.userBubble.copy(alpha = if (m.queued) 0.5f else 1f), RoundedCornerShape(18.dp, 18.dp, 4.dp, 18.dp))
                .padding(horizontal = 14.dp, vertical = 10.dp),
        ) {
            SelectionContainer { Text(withAgentTags(Md.isolate(m.text), agents), style = MaterialTheme.typography.bodyLarge.copy(fontSize = 15.sp, lineHeight = 23.sp, textDirection = TextDirection.Content)) }
        }
        if (m.queued) Row(Modifier.padding(top = 4.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(VIcons.History, null, tint = Vara.colors.muted, modifier = Modifier.size(12.dp))
            Spacer(Modifier.width(4.dp))
            Text(stringResource(R.string.queued), style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted)
        }
    }
}

@Composable
private fun AssistantText(m: ChatItem.Assistant) {
    Column(Modifier.fillMaxWidth()) {
        Markdown(m.text + if (m.streaming) " ▍" else "")
    }
}

/**
 * Two or more steps in a row: one line ("4 steps", running or done), the steps behind a tap. A step that failed
 * or was refused is shown under the line without a tap, so an error never hides in a fold.
 */
@Composable
private fun StepsGroup(g: ToolRows.Shown.Steps) {
    var open by rememberSaveable(g.key) { mutableStateOf(false) }
    val failed = g.failed
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small)
                .border(1.dp, MaterialTheme.colorScheme.outlineVariant, MaterialTheme.shapes.small)
                .clickable { open = !open }
                .semantics { stateDescription = if (open) "open" else "closed" }
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(VIcons.Tool, null, tint = Vara.colors.muted, modifier = Modifier.size(14.dp))
            Spacer(Modifier.width(8.dp))
            Text(stringResource(R.string.steps_count, g.tools.size), style = MaterialTheme.typography.labelLarge, modifier = Modifier.weight(1f))
            if (failed.isNotEmpty()) Text(stringResource(R.string.steps_failed, failed.size), color = Vara.colors.failed, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(end = 8.dp))
            Text(if (g.running) "…" else if (failed.isEmpty()) "✓" else "", color = if (g.running) MaterialTheme.colorScheme.primary else Vara.colors.done, style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(end = 6.dp))
            Icon(if (open) VIcons.Collapse else VIcons.Expand, null, tint = Vara.colors.muted, modifier = Modifier.size(18.dp))
        }
        if (open) for (t in g.tools) ToolStep(t) else for (t in failed) ToolStep(t)
    }
}

/** A step the agent took: one line with a human title and one detail, its outcome, and the output behind a tap. */
@Composable
private fun ToolStep(t: ChatItem.Tool) {
    var open by rememberSaveable(t.key) { mutableStateOf(false) }
    val (c, mark) = when (t.status) {
        "ok" -> Vara.colors.done to "✓"
        "failed" -> Vara.colors.failed to "✗"
        "denied" -> Vara.colors.waiting to "⊘"
        else -> MaterialTheme.colorScheme.primary to "…"
    }
    Column(
        Modifier.fillMaxWidth().clip(MaterialTheme.shapes.small)
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant, MaterialTheme.shapes.small)
            .clickable(enabled = t.output.isNotEmpty()) { open = !open }
            .animateContentSize()
            .padding(horizontal = 12.dp, vertical = 8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(VIcons.Tool, null, tint = Vara.colors.muted, modifier = Modifier.size(14.dp))
            Spacer(Modifier.width(8.dp))
            Text(ToolRows.title(t.name, LocalLayoutDirection.current == LayoutDirection.Rtl), style = MaterialTheme.typography.labelLarge)
            Spacer(Modifier.width(8.dp))
            Text(
                t.summary,
                style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr),
                fontFamily = FontFamily.Monospace,
                color = Vara.colors.muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(mark, color = c, style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(start = 8.dp))
            if (t.output.isNotEmpty()) Icon(if (open) VIcons.Collapse else VIcons.Expand, null, tint = Vara.colors.muted, modifier = Modifier.size(18.dp))
        }
        if (open) CodeBlock(t.output.take(20_000), Modifier.padding(top = 8.dp).heightIn(max = 360.dp))
    }
}

@Composable
private fun NoticeLine(n: ChatItem.Notice) {
    val c = when (n.tone) {
        "good" -> Vara.colors.done
        "warn" -> Vara.colors.waiting
        "bad" -> Vara.colors.failed
        else -> Vara.colors.muted
    }
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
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
fun ApprovalCard(ap: Approval, onDecide: (Boolean, ApprovalDecision) -> Unit, modifier: Modifier = Modifier) {
    val w = Vara.colors.waiting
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
    Surface(
        modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        border = androidx.compose.foundation.BorderStroke(1.dp, w.copy(alpha = 0.7f)),
    ) {
        Column(Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(VIcons.Shield, null, tint = w, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.approval_title), style = MaterialTheme.typography.titleSmall, color = w, modifier = Modifier.weight(1f))
                val at = ap.at?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() }
                if (at != null) Text(
                    stringResource(R.string.ap_waited, formatWait(now - at)),
                    style = MaterialTheme.typography.labelMedium, color = w,
                )
            }
            Text(ap.title, style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), modifier = Modifier.padding(top = 8.dp))
            if (ap.detail.isNotBlank()) {
                Box(Modifier.padding(top = 8.dp).heightIn(max = 200.dp).verticalScroll(rememberScrollState())) { CodeBlock(ap.detail) }
                Text(stringResource(R.string.approval_length, ap.detail.length), style = MaterialTheme.typography.labelSmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
            }
            if (ap.expiresAt != null) {
                val exp = runCatching { java.time.Instant.parse(ap.expiresAt).toEpochMilli() }.getOrNull()
                Text(
                    if (exp != null) stringResource(R.string.ap_expires_in, formatWait(exp - now)) else stringResource(R.string.approval_expires, shortTime(ap.expiresAt)),
                    style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp),
                )
            }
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
                        textStyle = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr, fontFamily = FontFamily.Monospace),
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
                        textStyle = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content, fontFamily = FontFamily.Monospace),
                        modifier = Modifier.fillMaxWidth().heightIn(max = 220.dp),
                    )
                    Text(stringResource(R.string.ap_edit_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
                }
            }
            Row(Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = { onDecide(false, decision) }, enabled = canAnswer, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.decline)) }
                Button(onClick = { onDecide(true, decision) }, enabled = canAnswer, modifier = Modifier.weight(1f), colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary)) { Text(stringResource(R.string.approve)) }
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

/** The proof receipt in the chat: the check, the evidence and the decisions, without opening another screen. */
@Composable
private fun ProofReceipt(item: ChatItem.Proof) {
    val c = when (item.ok) {
        true -> Vara.colors.done
        false -> Vara.colors.waiting
        null -> Vara.colors.muted
    }
    Surface(
        Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        border = androidx.compose.foundation.BorderStroke(1.dp, c.copy(alpha = 0.55f)),
    ) {
        Column(Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(VIcons.Shield, null, tint = c, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(7.dp))
                Text(stringResource(R.string.pf_title), style = MaterialTheme.typography.titleSmall, color = c)
            }
            for (line in item.lines) Text(
                Md.isolate(line),
                style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content),
                modifier = Modifier.padding(top = 5.dp),
            )
        }
    }
}

@Composable
private fun QuestionCard(q: Question) {
    Surface(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.primaryContainer,
    ) {
        Column(Modifier.padding(14.dp)) {
            Text(stringResource(R.string.question_title), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onPrimaryContainer)
            Text(Md.isolate(q.text), style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), modifier = Modifier.padding(top = 6.dp))
            Text(stringResource(R.string.question_how), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onPrimaryContainer.copy(alpha = 0.8f), modifier = Modifier.padding(top = 6.dp))
        }
    }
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
    Surface(color = MaterialTheme.colorScheme.surfaceContainerLow, tonalElevation = 0.dp) {
        Column(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 10.dp)) {
            // Wraps onto a second line rather than cutting the model to one letter ("d…").
            FlowRow(
                Modifier.fillMaxWidth().padding(bottom = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                if (s.mode != null) InfoChip(modeName(s.mode), null)
                if (s.permissions != null) InfoChip(permName(s.permissions), a.setPermissions)
                if (s.model != null) InfoChip(shortModel(s.model), a.pickModel, Modifier.widthIn(max = 220.dp))
                val limit = limitLabel(s.budgetUsd)
                InfoChip(costShort(s.costUsd, s.costPartial, s.tokens) + (limit?.let { " / $it" } ?: ""), a.setLimit)
            }
            // "/" lists the skills; a tap puts "/name " in the box, and sending asks the agent to use it.
            val hints = Slash.suggestions(draft, s.skills)
            if (hints.isNotEmpty()) SkillHints(hints) { draft = "/${it.name} " }
            // "@" lists your agents; a tap puts "@Name " in the box (the host hands the request to that agent).
            val called = Mentions.suggestions(draft, s.agents)
            if (called.isNotEmpty()) AgentHints(called) { draft = Mentions.pick(draft, it) }
            AttachmentRow(picks, { picks = it }, Modifier.fillMaxWidth().padding(bottom = 6.dp))
            Row(verticalAlignment = Alignment.Bottom) {
                TextField(
                    value = draft,
                    onValueChange = { draft = it },
                    placeholder = { Text(stringResource(if (s.question != null) R.string.answer_hint else R.string.message_hint)) },
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp, max = 160.dp),
                    shape = RoundedCornerShape(24.dp),
                    textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content),
                    colors = TextFieldDefaults.colors(
                        focusedIndicatorColor = Color.Transparent,
                        unfocusedIndicatorColor = Color.Transparent,
                        focusedContainerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                    ),
                )
                Spacer(Modifier.width(8.dp))
                val c = placeColor(s.place)
                val ready = draft.isNotBlank() || picks.isNotEmpty()
                when {
                    // A message typed while the agent works still goes (it is queued); an empty box means "stop".
                    s.running && !ready -> IconButton(
                        onClick = a.pause,
                        modifier = Modifier.size(48.dp).background(MaterialTheme.colorScheme.surfaceContainerHighest, CircleShape).border(1.5.dp, c, CircleShape),
                    ) { Box(Modifier.size(14.dp).background(c, RoundedCornerShape(3.dp))) }
                    else -> IconButton(
                        onClick = { if (ready) { a.send(if (draft.isBlank()) "" else Slash.expand(draft.trim(), s.skills), picks); draft = ""; picks = emptyList() } },
                        enabled = ready,
                        modifier = Modifier.size(48.dp).background(if (ready) c else c.copy(alpha = 0.25f), CircleShape),
                    ) { Icon(VIcons.Send, stringResource(R.string.send), tint = MaterialTheme.colorScheme.surface) }
                }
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
                val about = listOfNotNull(h.description.ifEmpty { null }, if (h.chatOnly) stringResource(R.string.agent_chat_only) else null).joinToString(" · ")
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
                    Text("/${h.name}", style = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace), color = MaterialTheme.colorScheme.primary)
                }
                if (h.description.isNotEmpty()) Text(h.description, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content), color = Vara.colors.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/** A small label in the composer's top row; tappable (with a faint outline) when [onClick] is set. */
@Composable
private fun InfoChip(text: String, onClick: (() -> Unit)?, modifier: Modifier = Modifier) {
    val m = if (onClick != null) {
        modifier.clip(RoundedCornerShape(8.dp)).border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(8.dp)).clickable(onClick = onClick)
    } else modifier
    Text(
        text,
        style = MaterialTheme.typography.labelMedium.copy(textDirection = TextDirection.Content),
        color = Vara.colors.muted,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = m.padding(horizontal = 8.dp, vertical = 4.dp),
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
