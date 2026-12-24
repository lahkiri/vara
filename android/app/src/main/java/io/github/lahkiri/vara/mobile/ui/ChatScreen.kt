package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.runtime.key
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.runtime.CompositionLocalProvider
import io.github.lahkiri.vara.mobile.Problem
import io.github.lahkiri.vara.mobile.Problems
import io.github.lahkiri.vara.mobile.SkillHint
import io.github.lahkiri.vara.mobile.Slash
import io.github.lahkiri.vara.mobile.AgentHint
import io.github.lahkiri.vara.mobile.Mentions
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.combinedClickable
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
import androidx.compose.material3.OutlinedTextField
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
import kotlinx.coroutines.launch

data class ChatActions(
    val back: () -> Unit,
    val send: (String, List<PickedFile>) -> Unit,
    val decide: (approvalId: String, approve: Boolean, decision: ApprovalDecision) -> Unit,
    val pause: () -> Unit,
    val stop: () -> Unit,
    val copy: (String) -> Unit = {},
    val share: (String) -> Unit = {},
    /** The time of a request ran out while its card was on screen. */
    val expired: (approvalId: String) -> Unit = {},
    val moveToComputer: () -> Unit = {},
    /** Put the full agent on this phone: a light session goes on in it. */
    val installLinux: (() -> Unit)? = null,
    val continueHere: () -> Unit = {},
    val files: (() -> Unit)? = null,
    val openMoved: () -> Unit = {},
    val retry: () -> Unit = {},
    /** Change this session's spending limit (phone sessions). */
    val setLimit: (() -> Unit)? = null,
    /** Choose the model of this session. */
    val pickModel: (() -> Unit)? = null,
    /** How hard that model thinks, when it lets you choose. */
    val setThinking: (() -> Unit)? = null,
    /** Plan, build, or a mode of your own. */
    val setMode: (() -> Unit)? = null,
    /** Change what the agent may do without asking (owner only; null when not allowed). */
    val setPermissions: (() -> Unit)? = null,
    /** Whether chats may read the other chats of that host, and their files (owner only). */
    val otherChats: (() -> Unit)? = null,
    /** Go on in another folder (owner only). */
    val pickFolder: (() -> Unit)? = null,
    /** Trust the chat's folder as it is now (owner only; null where the host cannot). */
    val trustFolder: (() -> Unit)? = null,
    val undoAll: (() -> Unit)? = null,
    /** Put back the last change only. */
    val undoLast: (() -> Unit)? = null,
    /** Put old output away so the conversation takes less room. */
    val shorten: (() -> Unit)? = null,
    val export: (() -> Unit)? = null,
    /** Put the outside-text note away for this session, or bring it back. */
    val hideOutside: ((Boolean) -> Unit)? = null,
    /** Go on after the work stopped by itself. */
    val goOn: (() -> Unit)? = null,
    /** Where this session's models and keys are kept. */
    val models: (() -> Unit)? = null,
    /** The tabs beside the conversation; null for the light sessions of this phone, which have nothing to put there. */
    val work: WorkActions? = null,
    val github: GithubActions? = null,
    /** The browser of this session; null where there is none to show. */
    val browser: BrowserActions? = null,
)

@Composable
fun ChatScreen(s: ChatState, a: ChatActions, work: WorkState = WorkState(), initialDraft: String = "") {
    var menu by remember { mutableStateOf(false) }
    var draft by rememberSaveable { mutableStateOf(initialDraft) }
    val context = LocalContext.current
    val noteShown = s.outside != null && !(s.outsideHidden && a.hideOutside != null)
    // Taking the browser from a card shows it at once.
    val takeBrowser: (() -> Unit)? = a.browser?.let { b -> { a.work?.tab?.invoke(WorkTab.BROWSER); b.take(null) } }
    // In the person's hands the page gets the whole screen. Back leads to the conversation; the browser stays theirs.
    if (work.tab == WorkTab.BROWSER && work.browser.held && a.browser != null && a.work != null) {
        androidx.activity.compose.BackHandler { a.work.tab(WorkTab.TALK) }
        return BrowserHeld(work.browser, a.browser, talk = { a.work.tab(WorkTab.TALK) })
    }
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
                        Text(placeName(s.place), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, maxLines = 1, softWrap = false, modifier = Modifier.padding(start = 10.dp))
                        // The model at work is always in sight, and a tap changes it.
                        if (s.model != null) Text(apart(shortModel(s.model)), style = MaterialTheme.typography.bodySmall, color = Vara.colors.soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false).padding(start = 10.dp).then(a.pickModel?.let { Modifier.clickable(onClick = it) } ?: Modifier))
                    }
                },
                actions = {
                    // The note was put away; its rule was not. The shield says so and brings the note back.
                    if (s.outside != null && !noteShown) IconButton(onClick = { a.hideOutside?.invoke(false) }) { Icon(VIcons.Shield, stringResource(R.string.chat_outside_show), tint = Vara.colors.waiting, modifier = Modifier.size(18.dp)) }
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(VIcons.More, stringResource(R.string.more)) }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            @Composable fun entry(label: Int, icon: androidx.compose.ui.graphics.vector.ImageVector, go: () -> Unit) = DropdownMenuItem(text = { Text(stringResource(label)) }, leadingIcon = { Icon(icon, null, Modifier.size(20.dp)) }, onClick = { menu = false; go() })
                            if (s.running) entry(R.string.pause, VIcons.Pause, a.pause)
                            a.files?.let { entry(R.string.files, VIcons.Folder, it) }
                            a.otherChats?.let { entry(R.string.ag_chats, VIcons.Chat, it) }
                            if (!s.running) a.undoLast?.let { entry(R.string.undo_last, VIcons.History, it) }
                            if (!s.running) a.shorten?.let { entry(R.string.compact, VIcons.Collapse, it) }
                            a.export?.let { entry(R.string.export, VIcons.Share, it) }
                            if (s.canMoveToComputer) entry(R.string.move_to_computer, VIcons.Move, a.moveToComputer)
                            if (s.canContinueHere) entry(R.string.continue_here, VIcons.Phone, a.continueHere)
                            entry(R.string.end_session, VIcons.Close, a.stop)
                        }
                    }
                },
            )
        },
        containerColor = MaterialTheme.colorScheme.background,
    ) { pad ->
        Column(Modifier.padding(pad).fillMaxSize().imePadding()) {
            a.work?.let { WorkTabRow(s, work, it.tab) }
            when {
                s.movedTo != null -> Banner(stringResource(R.string.chat_moved, placeName(s.movedTo)), "info", VIcons.Move) {
                    Text(stringResource(R.string.open), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge, modifier = Modifier.clickable(onClick = a.openMoved).padding(6.dp))
                }
                s.linuxStarting -> Banner(stringResource(R.string.chat_linux_starting), "info", VIcons.Refresh)
                s.conn == Conn.OFFLINE -> Banner(
                    if (s.copyFrom != null) stringResource(R.string.chat_offline_copy, shortTime(s.copyFrom)) else stringResource(R.string.chat_offline),
                    "warn", VIcons.Offline,
                ) { Text(stringResource(R.string.retry), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge, modifier = Modifier.clickable(onClick = a.retry).padding(6.dp)) }
                s.conn == Conn.CONNECTING -> Banner(stringResource(R.string.chat_connecting), "info", VIcons.Refresh)
            }
            if (work.tab != WorkTab.TALK && a.work != null) {
                WorkPane(s, work, a.work, onAsk = { f -> draft = context.getString(R.string.ch_ask_draft, f.path) + " "; a.work.tab(WorkTab.TALK) }, modifier = Modifier.weight(1f), browser = a.browser)
                // An approval holds the work up: it is answered from wherever you are.
                s.approvals.firstOrNull()?.let { ap -> key(ap.id) { ApprovalCard(ap, more = s.approvals.size - 1, onExpired = { a.expired(ap.id) }, onDecide = { yes, decision -> a.decide(ap.id, yes, decision) }, github = s.github, githubActions = a.github, takeBrowser = takeBrowser) } }
                return@Column
            }
            if (work.browser.held && a.browser != null) Banner(stringResource(R.string.bw_yours), "warn", VIcons.Globe) {
                TextButton(onClick = { a.work?.tab?.invoke(WorkTab.BROWSER) }) { Text(stringResource(R.string.bw_show)) }
                TextButton(onClick = a.browser.give) { Text(stringResource(R.string.bw_give)) }
            }
            // A chat on a home or system folder can do nothing there: the way on is a project folder.
            if (s.folderRefused) Banner(stringResource(R.string.chat_folder_refused), "warn", VIcons.Folder) {
                a.pickFolder?.let { pick -> TextButton(onClick = pick) { Text(stringResource(R.string.chat_folder_choose)) } }
            }
            if (s.light) a.installLinux?.let { go ->
                Banner(stringResource(R.string.chat_light), "info", VIcons.Phone) { TextButton(onClick = go) { Text(stringResource(R.string.rs_full_install)) } }
            }
            // The folder's own files are not used until the owner has read them. The note goes when they are trusted, or with the cross.
            var projectNote by rememberSaveable(s.projectOff) { mutableStateOf(true) }
            if (s.projectOff.isNotEmpty() && projectNote) {
                Banner(stringResource(R.string.chat_project_off, s.projectOff.size, s.projectOff.take(3).joinToString(", ")), "warn", VIcons.Shield, onClose = { projectNote = false }) {
                    a.trustFolder?.let { trust -> TextButton(onClick = trust) { Text(stringResource(R.string.chat_trust_folder)) } }
                }
            }
            // After a web page, an MCP reply or a guest's message, the host makes changes to VARA and sending out ask,
            // except in the owner's bypass mode, where nothing waits (the banner says so).
            if (noteShown) s.outside?.let { o ->
                Banner(stringResource(if (s.permissions == "bypass") R.string.chat_outside_bypass else R.string.chat_outside, outsideName(o)), "warn", VIcons.Shield, onClose = a.hideOutside?.let { hide -> { hide(true) } })
            }
            Conversation(s, a, Modifier.weight(1f))
            // One at a time, the oldest first: a decision is made on what is in front of you.
            s.approvals.firstOrNull()?.let { ap -> key(ap.id) { ApprovalCard(ap, more = s.approvals.size - 1, onExpired = { a.expired(ap.id) }, onDecide = { yes, decision -> a.decide(ap.id, yes, decision) }, github = s.github, githubActions = a.github, takeBrowser = takeBrowser) } }
            s.question?.let { QuestionCard(it, if (s.conn == Conn.OFFLINE) null else ({ t -> a.send(t, emptyList()) })) }
            if (s.movedTo == null) Composer(s, a, draft) { draft = it }
        }
    }
}

/**
 * The thread. It follows what is written only while you are at its end: scroll up to read, and it stays where you
 * put it, with a button that leads back to the newest line.
 */
@Composable
private fun Conversation(s: ChatState, a: ChatActions, modifier: Modifier) {
    val thinking = s.running && s.approvals.isEmpty() && (s.items.lastOrNull() as? ChatItem.Assistant)?.streaming != true
    if (s.items.isEmpty() && !s.running) {
        Box(modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            EmptyState(placeIcon(s.place), stringResource(R.string.chat_empty_title), stringResource(R.string.chat_empty_body))
        }
        return
    }
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val thread = Steps.build(s.items)
    var follow by remember { mutableStateOf(true) }
    val dragged by list.interactionSource.collectIsDraggedAsState()
    // Only the person's own scrolling decides: text that arrives by itself never stops the following.
    var moved by remember { mutableStateOf(false) }
    LaunchedEffect(dragged, list.isScrollInProgress) {
        if (dragged) { follow = false; moved = true } else if (moved && !list.isScrollInProgress) { follow = !list.canScrollForward; moved = false }
    }
    // The last item is an empty one: going to it always shows the end, however long the last message is.
    val end = thread.size + (if (s.problem != null && a.goOn != null) 1 else 0) + if (thinking) 1 else 0
    val written = (s.items.lastOrNull() as? ChatItem.Assistant)?.text?.length ?: 0
    LaunchedEffect(end, written) { if (follow) list.scrollToItem(end) }
    // Your own message always comes into view.
    LaunchedEffect(s.items.count { it is ChatItem.User }) { list.scrollToItem(end); follow = true }
    var picked by remember { mutableStateOf<String?>(null) }
    picked?.let { text -> MessageSheet(text, a) { picked = null } }
    Box(modifier.fillMaxWidth()) {
        LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(horizontal = 20.dp, vertical = 16.dp)) {
            itemsIndexed(thread, key = { _, it -> it.key }) { i, shown ->
                // The line runs from one step to the next one, and stops where something else begins.
                val joined = thread.getOrNull(i + 1).let { it is Steps.Shown.Row || it is Steps.Shown.Folded }
                when (shown) {
                    is Steps.Shown.Row -> StepRow(shown.step, joined)
                    is Steps.Shown.Folded -> FoldedSteps(shown, joined)
                    is Steps.Shown.One -> when (val item = shown.item) {
                        is ChatItem.User -> UserMessage(item, s.agents, a) { picked = item.text }
                        is ChatItem.Assistant -> AssistantText(item, a) { picked = item.text }
                        is ChatItem.Tool -> Unit // always a step (Steps.build)
                        is ChatItem.Notice -> NoticeLine(item)
                        is ChatItem.Proof -> if (item.view != null) Box(Modifier.padding(vertical = 12.dp)) {
                            ProofCard(item.view, a.work?.let { w -> { w.tab(WorkTab.CHANGES) } }, a.undoAll.takeIf { item === s.items.lastOrNull { x -> x is ChatItem.Proof && x.view != null } })
                        } else DecisionLine(item)
                    }
                }
            }
            if (s.problem != null && a.goOn != null) item(key = "problem") { ProblemCard(s, s.problem, a) }
            if (thinking) item(key = "thinking") { Waiting(s, a) }
            item(key = "end") { Spacer(Modifier.height(1.dp)) }
        }
        if (!follow && list.canScrollForward) Row(
            Modifier.align(Alignment.BottomCenter).padding(bottom = 10.dp).clip(RoundedCornerShape(18.dp)).background(MaterialTheme.colorScheme.surfaceContainerHighest)
                .clickable { follow = true; scope.launch { list.scrollToItem(end) } }.padding(start = 12.dp, end = 14.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(VIcons.Down, null, tint = Vara.colors.soft, modifier = Modifier.size(15.dp))
            Text(stringResource(R.string.chat_newest), style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(start = 7.dp))
        }
    }
}

/**
 * The work is quiet: who was asked, how long ago, and what happens if they stay quiet. Without it a person cannot tell
 * thinking from broken. The first seconds are the usual dots; a request that goes out again says why at once.
 */
@Composable
private fun Waiting(s: ChatState, a: ChatActions) {
    val w = s.waiting
    // A host that does not say it, or the light agent: the time since the last thing that happened here.
    val from = remember(w, s.items.size) { w?.since ?: System.currentTimeMillis() }
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(from) { while (true) { now = System.currentTimeMillis(); kotlinx.coroutines.delay(1000) } }
    val secs = ((now - from) / 1000).coerceAtLeast(0)
    val who = s.provider ?: stringResource(R.string.pb_provider)
    // A command at work says so in its own line: only the model's silence is counted.
    val tool = (s.items.lastOrNull() as? ChatItem.Tool)?.status == "running"
    Column(Modifier.fillMaxWidth()) {
        if (w?.again == true) {
            val left = (w.inMs + 999) / 1000 - secs
            ThinkingDots(Problems.say(LocalContext.current, Problem(w.code ?: "unknown"), who).title)
            WaitDetail(if (left > 0) stringResource(R.string.wt_again, left.toInt(), w.attempt, w.of) else stringResource(R.string.wt_again_now, w.attempt, w.of), a.pause)
        } else if (tool || secs < 5) ThinkingDots(stringResource(R.string.thinking))
        else {
            // "Waiting for" is said only when the host said that nothing came yet.
            val silent = w != null && !w.heard
            ThinkingDots(if (silent) stringResource(R.string.wt_asking, who) else stringResource(R.string.thinking))
            val clock = "\u2066%d:%02d\u2069".format(java.util.Locale.ROOT, secs / 60, secs % 60)
            WaitDetail(listOfNotNull((w?.model?.ifEmpty { null } ?: s.model)?.let { apart(shortModel(it)) }, clock).joinToString(stringResource(R.string.comma)), a.pause)
            if (silent && secs >= 30) Text(stringResource(R.string.wt_long), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(bottom = 6.dp))
        }
    }
}

@Composable
private fun WaitDetail(text: String, stop: () -> Unit) = Row(verticalAlignment = Alignment.CenterVertically) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.weight(1f, fill = false))
    TextButton(onClick = stop) { Text(stringResource(R.string.wt_stop)) }
}

/** The work stopped before it was done: what happened, that nothing is lost, and the way on. */
@Composable
private fun ProblemCard(s: ChatState, p: Problem, a: ChatActions) {
    var open by rememberSaveable(p.code, p.detail) { mutableStateOf(false) }
    val said = Problems.say(LocalContext.current, p, s.provider)
    val own = p.code == "you_paused" || p.code == "limit" || p.code == "budget"
    val provider = p.code == "no_credit" || p.code == "key_refused" || p.code == "model_gone" || p.code == "provider_busy"
    val tone = if (s.state == "paused") Vara.colors.waiting else Vara.colors.failed
    Column(Modifier.fillMaxWidth().padding(vertical = 10.dp).clip(MaterialTheme.shapes.medium).background(MaterialTheme.colorScheme.surfaceContainer).border(1.dp, tone.copy(alpha = 0.45f), MaterialTheme.shapes.medium).padding(16.dp)) {
        Text(said.title, style = MaterialTheme.typography.titleMedium.copy(textDirection = TextDirection.Content))
        if (said.help != null && !own) Text(said.help, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.soft, modifier = Modifier.padding(top = 4.dp))
        Text(stringResource(R.string.er_safe), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
        if (open && said.detail != null) Text(said.detail, style = MaterialTheme.typography.bodySmall.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr), color = Vara.colors.soft, modifier = Modifier.padding(top = 10.dp))
        Row(Modifier.fillMaxWidth().padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(onClick = { a.goOn?.invoke() }, modifier = Modifier.weight(1f)) { Text(stringResource(if (provider) R.string.er_again else if (p.code == "limit" || p.code == "budget") R.string.er_anyway else R.string.er_continue)) }
            if (provider) (a.pickModel ?: a.models)?.let { go -> OutlinedButton(onClick = go, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.er_other_model)) } }
        }
        if (said.detail != null && p.code != "you_paused") Text(stringResource(if (open) R.string.er_hide else R.string.er_details), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.clickable { open = !open }.padding(top = 10.dp))
    }
}

/** What the person asked: a quiet card across the thread. */
/** What can be done with one message, small and quiet under it. Holding the message opens the same and more. */
@Composable
private fun MessageTools(text: String, a: ChatActions, modifier: Modifier = Modifier) {
    Row(modifier) {
        for ((icon, label, act) in listOf(Triple(VIcons.Copy, R.string.copy, a.copy), Triple(VIcons.Share, R.string.ms_share, a.share)))
            Box(Modifier.size(width = 40.dp, height = 34.dp).clip(MaterialTheme.shapes.small).clickable(role = androidx.compose.ui.semantics.Role.Button) { act(text) }, contentAlignment = Alignment.Center) {
                Icon(icon, stringResource(label), tint = Vara.colors.muted, modifier = Modifier.size(16.dp))
            }
    }
}

/** Held: copy, share, or the words on their own to pick a part of them. */
@Composable
private fun MessageSheet(text: String, a: ChatActions, close: () -> Unit) {
    var part by remember { mutableStateOf(false) }
    VaraSheet(close) {
        if (part) SelectionContainer(Modifier.heightIn(max = 480.dp).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 8.dp)) {
            Text(text, style = MaterialTheme.typography.bodyLarge.copy(textDirection = Md.direction(text)), modifier = Modifier.fillMaxWidth())
        } else {
            ListRow(stringResource(R.string.copy), icon = VIcons.Copy, onClick = { a.copy(text); close() })
            ListRow(stringResource(R.string.ms_share), icon = VIcons.Share, onClick = { a.share(text); close() })
            ListRow(stringResource(R.string.ms_part), icon = VIcons.Pencil, onClick = { part = true })
        }
    }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun Modifier.held(open: () -> Unit): Modifier = combinedClickable(
    interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, indication = null,
    onLongClickLabel = stringResource(R.string.ms_more), onLongClick = open, onClick = {},
)

@Composable
private fun UserMessage(m: ChatItem.User, agents: List<AgentHint>, a: ChatActions, held: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 2.dp)) {
        Column(Modifier.fillMaxWidth().clip(MaterialTheme.shapes.medium).background(MaterialTheme.colorScheme.surfaceContainer).held(held).padding(horizontal = 14.dp, vertical = 11.dp)) {
            if (m.author != null) Text(m.author, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(bottom = 2.dp))
            Text(withAgentTags(Md.isolate(m.text), agents), style = MaterialTheme.typography.bodyLarge.copy(textDirection = Md.direction(m.text)), color = if (m.queued) Vara.colors.soft else MaterialTheme.colorScheme.onSurface, modifier = Modifier.fillMaxWidth())
            if (m.queued) Text(stringResource(R.string.queued), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 2.dp))
        }
        MessageTools(m.text, a, Modifier.padding(start = 4.dp))
    }
}

@Composable
private fun AssistantText(m: ChatItem.Assistant, a: ChatActions, held: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 2.dp)) {
        Markdown(m.text + if (m.streaming) " \u258d" else "", Modifier.fillMaxWidth().held(held), selectable = false)
        // Lined up with the words: the first icon's own space is outside.
        if (!m.streaming && m.text.isNotBlank()) MessageTools(m.text, a, Modifier.offset(x = (-12).dp))
    }
}

private fun stepIcon(k: Steps.Kind) = when (k) {
    Steps.Kind.READ -> VIcons.Eye
    Steps.Kind.FIND -> VIcons.Find
    Steps.Kind.CHANGE, Steps.Kind.ADD, Steps.Kind.DELETE -> VIcons.Pencil
    Steps.Kind.RUN -> VIcons.Prompt
    Steps.Kind.WEB, Steps.Kind.PAGE, Steps.Kind.BROWSER -> VIcons.Globe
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
        Steps.Kind.PAGE -> stringResource(R.string.sp_page)
        Steps.Kind.BROWSER -> stringResource(R.string.sp_browser)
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
        if (open) CodeBlock(g.output.take(20_000), Modifier.padding(top = 8.dp).heightIn(max = 360.dp), wrap = true)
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

/** The question of a card in the app's language where VARA knows the sentence; the host's own words otherwise. */
@Composable
private fun askedTitle(ap: Approval): String {
    if (ap.tool == "model_use") Regex("^Use (.+) from (.+)$").find(ap.title)?.destructured?.let { (m, p) -> return stringResource(R.string.gate_model, apart(m), apart(p)) }
    // The browser's own questions, from the computer or from this phone.
    if (ap.browser != null) return stringResource(R.string.bw_your_turn)
    val quoted = remember(ap.title) { Regex("[\"“](.+)[\"”]").find(ap.title)?.groupValues?.get(1) }
    if (ap.tool == "browser.origin") return stringResource(R.string.ap_site, apart(ap.rulePattern))
    if (ap.tool == "browser.click") quoted?.let { return stringResource(R.string.ap_press, Md.isolate(it)) }
    if (ap.tool == "browser.submit") return stringResource(R.string.ap_enter)
    if (ap.tool == "github_connect") return Regex("^Open (\\S+) to VARA$").find(ap.title)?.destructured?.let { (p) -> stringResource(R.string.gate_github_open, apart(p)) } ?: stringResource(R.string.gate_github)
    if (ap.tool == "github_push") Regex("^(?:Push to|Delete (.+) on) (\\S+)$").find(ap.title)?.destructured?.let { (b, p) -> return if (b.isEmpty()) stringResource(R.string.gate_push, apart(p)) else stringResource(R.string.gate_unbranch, apart(b), apart(p)) }
    if (ap.tool == "connector_add") Regex("^Connect \"(.+)\" to read (only|and write)$").find(ap.title)?.destructured?.let { (p, how) -> return stringResource(if (how == "only") R.string.gate_connect_read else R.string.gate_connect_write, apart(p)) }
    return stringResource(R.string.ap_question, Md.isolate(ap.title.trimEnd('?', '\u061f', '.')))
}

@Composable
private fun factWords(f: ApprovalFact): String = when (f.key) {
    "model" -> stringResource(R.string.fx_model, apart(f.text.substringAfter("now it is ", "")))
    "connectRead" -> stringResource(R.string.fx_connect_read)
    "connectWrite" -> stringResource(R.string.fx_connect_write)
    "whyAsked" -> stringResource(R.string.fx_why_asked, Md.isolate(f.text.removePrefix("You asked: ")))
    else -> FACT_WORDS[f.key]?.let { stringResource(it) } ?: f.text
}

/** The general sentences of a card (src/security/envelope.ts), in the app's language. */
private val FACT_WORDS: Map<String, Int> = mapOf(
    "leavesNothing" to R.string.fx_leaves_nothing,
    "leavesText" to R.string.fx_leaves_text,
    "leavesCode" to R.string.fx_leaves_code,
    "leavesModel" to R.string.fx_leaves_model,
    "leavesNames" to R.string.fx_leaves_names,
    "networkNone" to R.string.fx_network_none,
    "undoFiles" to R.string.fx_undo_files,
    "undoCommand" to R.string.fx_undo_command,
    "undoNo" to R.string.fx_undo_no,
    "undoInstall" to R.string.fx_undo_install,
    "undoSent" to R.string.fx_undo_sent,
    "undoRead" to R.string.fx_undo_read,
    "undoSelf" to R.string.fx_undo_self,
    "undoConnect" to R.string.fx_undo_connect,
    "touchesFiles" to R.string.fx_touches_files,
    "touchesMachine" to R.string.fx_touches_machine,
    "touchesPackages" to R.string.fx_touches_packages,
    "touchesOutside" to R.string.fx_touches_outside,
    "touchesPublic" to R.string.fx_touches_public,
    "touchesPrivate" to R.string.fx_touches_private,
    "touchesSelf" to R.string.fx_touches_self,
    "touchesChosen" to R.string.fx_touches_chosen,
    "outsideBox" to R.string.fx_outside_box,
    "outsideCopy" to R.string.fx_outside_copy,
    "outsideNet" to R.string.fx_outside_net,
    "outsideLeaves" to R.string.fx_outside_leaves,
    "outsideUndo" to R.string.fx_outside_undo,
    "touchesBrowser" to R.string.fx_touches_browser,
    "touchesCleanBrowser" to R.string.fx_touches_clean_browser,
    "leavesBrowser" to R.string.fx_leaves_browser,
    "undoBrowser" to R.string.fx_undo_browser,
    "githubTouches" to R.string.fx_github_touches,
    "githubLeaves" to R.string.fx_github_leaves,
    "githubUndo" to R.string.fx_github_undo,
)

/**
 * The decision card. It shows the exact action — the command or the file and change — in full and scrollable,
 * never cut short, so the choice is made on what will run, not on a summary. The answer carries its scope,
 * duration and matching rule, and the action can be edited first where that is offered; a waiting counter
 * ticks from when it was asked until it is answered or declined on its own.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ApprovalCard(ap: Approval, onExpired: () -> Unit = {}, onDecide: (Boolean, ApprovalDecision) -> Unit, modifier: Modifier = Modifier, more: Int = 0, github: io.github.lahkiri.vara.mobile.GithubUi? = null, githubActions: GithubActions? = null, takeBrowser: (() -> Unit)? = null) {
    var choices by rememberSaveable(ap.id) { mutableStateOf(false) }
    var scope by rememberSaveable(ap.id) { mutableStateOf("action") }
    var duration by rememberSaveable(ap.id) { mutableStateOf("once") }
    var kind by rememberSaveable(ap.id) { mutableStateOf(ap.ruleKind) }
    var pattern by rememberSaveable(ap.id) { mutableStateOf(ap.rulePattern) }
    var patternTouched by rememberSaveable(ap.id) { mutableStateOf(false) }
    var editing by rememberSaveable(ap.id) { mutableStateOf(false) }
    var edited by rememberSaveable(ap.id) { mutableStateOf(ap.editValue ?: ap.detail) }
    var now by remember(ap.id) { mutableStateOf(System.currentTimeMillis()) }
    val ends = remember(ap.id) { ap.expiresAt?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() } }
    LaunchedEffect(ap.id) {
        while (true) {
            kotlinx.coroutines.delay(1000)
            now = System.currentTimeMillis()
            // A little later than the host, so its own word comes first.
            if (ends != null && now > ends + 4_000) { onExpired(); break }
        }
    }
    val decision = ApprovalDecision(
        scope = scope, duration = duration, ruleKind = kind,
        rulePattern = if (!patternTouched && editing && ap.editable && kind == "exact") edited.take(500) else pattern,
        editedDetail = if (editing && ap.editable) edited else null,
    )
    val covers = ruleCovers(ap, decision)
    val canAnswer = covers && (!editing || edited.isNotBlank())
    // Not saveable on purpose: a key is never written to the screen's saved state.
    var secret by remember(ap.id) { mutableStateOf("") }
    val top = RoundedCornerShape(topStart = 14.dp, topEnd = 14.dp)
    Column(
        modifier.fillMaxWidth().clip(top).background(MaterialTheme.colorScheme.surfaceContainer)
            .border(1.dp, Vara.colors.waiting.copy(alpha = 0.5f), top)
            .heightIn(max = 560.dp).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(askedTitle(ap), style = MaterialTheme.typography.titleMedium.copy(textDirection = TextDirection.Content), modifier = Modifier.weight(1f))
            if (more > 0) Text(stringResource(R.string.ap_more, more), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
        }
        if (ap.browser != null) {
            Text(Md.isolate(ap.browser), style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), modifier = Modifier.padding(top = 8.dp))
            Text(stringResource(R.string.bw_card_help), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
        } else if (ap.detail.isNotBlank()) Box(Modifier.padding(top = 10.dp).heightIn(max = 200.dp).verticalScroll(rememberScrollState())) { CodeBlock(ap.detail) }
        for (f in ap.facts) Row(Modifier.padding(top = 8.dp)) {
            val label = when (f.label) { "leaves" -> stringResource(R.string.ap_leaves); "undo" -> stringResource(R.string.ap_undo); "why" -> stringResource(R.string.ap_why); "touches" -> stringResource(R.string.ap_touches); "network" -> stringResource(R.string.ap_network); else -> f.label }
            Text(label, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.width(78.dp))
            Text(Md.isolate(factWords(f)), style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.soft, modifier = Modifier.weight(1f))
        }
        ap.secret?.let { k ->
            OutlinedTextField(
                secret, { secret = it.take(2000) }, singleLine = true, label = { Text(k.label) }, placeholder = { Text(stringResource(R.string.ap_secret)) },
                visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
                textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr), modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
            )
            Text(Md.isolate(k.help), style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Content), color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
            Text(stringResource(R.string.ap_secret_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp))
        }
        if (ap.github != null) {
            if (githubActions != null) GithubSteps(ap.github, github ?: io.github.lahkiri.vara.mobile.GithubUi(), githubActions) { repo, copy -> onDecide(true, ApprovalDecision(ruleKind = ap.ruleKind, rulePattern = ap.rulePattern, editedDetail = repo + if (copy) " copy" else "")) }
            else Text(stringResource(R.string.inbox_answer_in_chat), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 12.dp))
            TextButton(onClick = { onDecide(false, ApprovalDecision(ruleKind = ap.ruleKind, rulePattern = ap.rulePattern)) }, modifier = Modifier.fillMaxWidth().padding(top = 6.dp)) { Text(stringResource(R.string.gh_not_now)) }
        } else if (ap.browser != null) {
            if (takeBrowser != null) Button(onClick = takeBrowser, modifier = Modifier.fillMaxWidth().padding(top = 16.dp)) { Text(stringResource(R.string.bw_take)) }
            else Text(stringResource(R.string.inbox_answer_in_chat), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 12.dp))
            TextButton(onClick = { onDecide(false, ApprovalDecision(ruleKind = ap.ruleKind, rulePattern = ap.rulePattern)) }, modifier = Modifier.fillMaxWidth().padding(top = 6.dp)) { Text(stringResource(R.string.gh_not_now)) }
        } else if (!choices) {
            Button(
                onClick = { onDecide(true, ApprovalDecision(ruleKind = ap.ruleKind, rulePattern = ap.rulePattern, secret = secret.trim().ifEmpty { null })) },
                enabled = ap.secret == null || secret.isNotBlank(), modifier = Modifier.fillMaxWidth().padding(top = 16.dp),
            ) { Text(stringResource(if (ap.secret != null) R.string.ap_connect else R.string.ap_allow_once)) }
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
            if (ap.github == null && ap.browser == null && (!ap.alwaysAsk || ap.editable)) TextButton(onClick = { choices = !choices }) { Text(stringResource(if (choices) R.string.ap_fewer else R.string.ap_choices), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.soft) }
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
 * The box, with one button for what the session runs with (model, mode, permissions, folder, cost and limit).
 * While the agent works the send button becomes a stop button, so stopping is where the eye already is.
 */
@Composable
private fun Composer(s: ChatState, a: ChatActions, draft: String, onDraft: (String) -> Unit) {
    var picks by remember { mutableStateOf<List<PickedFile>>(emptyList()) }
    var sheet by rememberSaveable { mutableStateOf(false) }
    val hints = Slash.suggestions(draft, s.skills)
    val called = Mentions.suggestions(draft, s.agents)
    val ready = draft.isNotBlank() || picks.isNotEmpty()
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background).padding(start = 14.dp, end = 14.dp, top = 8.dp, bottom = 12.dp)) {
        // "/" lists the skills; a tap puts "/name " in the box, and sending asks the agent to use it.
        if (hints.isNotEmpty()) SkillHints(hints) { onDraft("/${it.name} ") }
        // "@" lists your agents; a tap puts "@Name " in the box (the host hands the request to that agent).
        if (called.isNotEmpty()) AgentHints(called) { onDraft(Mentions.pick(draft, it)) }
        WriteBox(
            draft, onDraft,
            stringResource(if (s.question != null) R.string.answer_hint else if (s.conn == Conn.OFFLINE) R.string.message_later else R.string.message_hint),
            picks, { picks = it },
            end = {
                // A message typed while the agent works still goes (it is queued); an empty box means "stop".
                if (s.running && !ready) SendButton(true, onClick = a.pause, stop = true)
                else SendButton(ready, onClick = { a.send(if (draft.isBlank()) "" else Slash.expand(draft.trim(), s.skills), picks); onDraft(""); picks = emptyList() })
            },
            model = s.model.orEmpty(),
        ) {
            // Nothing asks in bypass: that is said here, in the colour of what needs watching.
            val free = s.permissions == "bypass"
            RunButton(runWith(s.mode, s.model), if (free) VIcons.Shield else VIcons.Tune, if (free) Vara.colors.waiting else Vara.colors.muted) { sheet = true }
        }
    }
    if (sheet) VaraSheet({ sheet = false }) { ChatSheet(s, a) { sheet = false } }
}

/** The send button, or the stop button while the agent works and nothing is typed: stopping is where the eye already is. */
@Composable
fun SendButton(enabled: Boolean, onClick: () -> Unit, stop: Boolean = false, busy: Boolean = false) {
    val fill = if (enabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHighest
    Box(
        Modifier.size(44.dp).clip(MaterialTheme.shapes.small).background(fill).clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        if (busy) androidx.compose.material3.CircularProgressIndicator(Modifier.size(18.dp), color = Vara.colors.soft, strokeWidth = 2.dp)
        else if (stop) Box(Modifier.size(13.dp).background(MaterialTheme.colorScheme.onPrimary, RoundedCornerShape(2.dp)).semantics { contentDescription = "stop" })
        else Icon(VIcons.Up, stringResource(R.string.send), tint = if (enabled) MaterialTheme.colorScheme.onPrimary else Vara.colors.muted, modifier = Modifier.size(20.dp))
    }
}

/** The box to write in, the same on the home screen and in a session: the text, then the clip, what it runs with, and send. */
@Composable
fun WriteBox(
    draft: String, onDraft: (String) -> Unit, hint: String,
    picks: List<PickedFile>, onPicks: (List<PickedFile>) -> Unit,
    end: @Composable () -> Unit,
    model: String = "",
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
        Attachments(picks, onPicks, model) { clip ->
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
                val about = listOfNotNull(h.description.ifEmpty { null }, if (h.chatOnly) stringResource(R.string.agent_chat_only) else null).joinToString(stringResource(R.string.comma))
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
