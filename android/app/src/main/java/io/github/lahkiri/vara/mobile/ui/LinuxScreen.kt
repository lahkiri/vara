package io.github.lahkiri.vara.mobile.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.linux.Distro
import io.github.lahkiri.vara.mobile.linux.LinuxEnv.Phase
import io.github.lahkiri.vara.mobile.linux.WebPolicy

data class LinuxState(
    val phase: Phase,
    val distro: Distro?,
    val step: String = "",
    val done: Long = 0,
    val total: Long = -1,
    val error: String? = null,
    val coreTag: String? = null,
    val channel: String = "stable",
    val abis: List<String> = emptyList(),
    val supported: Boolean = true,
    val sizeBytes: Long = 0,
    val log: List<String> = emptyList(),
    val bundled: Boolean = true,
)

class LinuxActions(
    val back: () -> Unit,
    val install: (Distro) -> Unit,
    val cancel: () -> Unit,
    val start: () -> Unit,
    val stop: () -> Unit,
    val openFull: () -> Unit,
    val terminal: () -> Unit,
    val updateCore: () -> Unit,
    val channel: () -> Unit,
    val remove: () -> Unit,
)

/**
 * "Linux on this phone": choose a system, install it, start the full VARA inside it, open it, or use its terminal.
 * Says plainly what it downloads, from where, how big it gets, and what does not work under proot.
 */
@Composable
fun LinuxScreen(s: LinuxState, a: LinuxActions) {
    var showLog by rememberSaveable { mutableStateOf(false) }
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.lx_title), onBack = a.back) }) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = 24.dp)) {
            if (!s.supported) item { Banner(stringResource(R.string.lx_unsupported, s.abis.joinToString()), tone = "bad") }
            else if (!s.bundled) item { Banner(stringResource(R.string.lx_not_bundled), tone = "bad") }
            when (s.phase) {
                Phase.NONE -> {
                    item { Text(stringResource(R.string.lx_intro), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) }
                    item { SectionLabel(stringResource(R.string.lx_choose)) }
                    item { DistroCard(Distro.ALPINE, stringResource(R.string.lx_alpine_body), s.supported && s.bundled) { a.install(Distro.ALPINE) } }
                    item { DistroCard(Distro.UBUNTU, stringResource(R.string.lx_ubuntu_body), s.supported && s.bundled) { a.install(Distro.UBUNTU) } }
                    item { Text(stringResource(R.string.lx_limits), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(20.dp)) }
                }
                Phase.INSTALLING -> {
                    item {
                        Column(Modifier.padding(20.dp)) {
                            Text(s.distro?.label ?: "", style = MaterialTheme.typography.titleMedium)
                            Text(s.step, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp, bottom = 12.dp))
                            if (s.total > 0) {
                                LinearProgressIndicator(progress = { (s.done.toFloat() / s.total).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth())
                                Text(stringResource(R.string.lx_mb_of, s.done / 1_048_576, s.total / 1_048_576), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
                            } else {
                                LinearProgressIndicator(Modifier.fillMaxWidth())
                                if (s.done > 0) Text(stringResource(R.string.lx_files, s.done), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp))
                            }
                            TextButton(onClick = a.cancel, modifier = Modifier.padding(top = 8.dp)) { Text(stringResource(R.string.cancel)) }
                        }
                    }
                    item { LogBox(s.log.takeLast(14)) }
                }
                Phase.FAILED -> {
                    item { Banner(s.error ?: stringResource(R.string.err_generic), tone = "bad") }
                    item {
                        Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (s.distro != null) Button(onClick = { a.install(s.distro) }) { Text(stringResource(R.string.lx_retry)) }
                            OutlinedButton(onClick = a.remove) { Text(stringResource(R.string.lx_start_over)) }
                        }
                    }
                    item { LogBox(s.log.takeLast(40)) }
                }
                else -> {
                    item { StatusCard(s, a) }
                    item { SectionLabel(stringResource(R.string.lx_manage)) }
                    item {
                        Group {
                            ListRow(stringResource(R.string.lx_terminal), subtitle = stringResource(R.string.lx_terminal_body), icon = VIcons.Server, onClick = a.terminal)
                            ListRow(stringResource(R.string.lx_update_core), subtitle = stringResource(R.string.lx_update_core_body, s.coreTag ?: "?"), icon = VIcons.History, onClick = a.updateCore)
                            ListRow(stringResource(R.string.lx_channel), subtitle = stringResource(if (s.channel == "beta") R.string.up_beta else R.string.up_stable), onClick = a.channel)
                            ListRow(stringResource(R.string.lx_open_advanced), subtitle = stringResource(R.string.lx_open_advanced_body), icon = VIcons.Computer, onClick = a.openFull)
                            ListRow(stringResource(R.string.lx_remove), subtitle = stringResource(R.string.lx_remove_body, s.sizeBytes / 1_048_576), onClick = a.remove)
                        }
                    }
                    item { SectionLabel(stringResource(R.string.lx_diag)) }
                    item {
                        Text(
                            stringResource(R.string.lx_diag_body, s.distro?.label ?: "", s.abis.joinToString(), s.coreTag ?: "?", s.sizeBytes / 1_048_576),
                            style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr), color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp),
                        )
                    }
                    item { TextButton(onClick = { showLog = !showLog }, modifier = Modifier.padding(horizontal = 12.dp)) { Text(stringResource(if (showLog) R.string.lx_hide_log else R.string.lx_show_log)) } }
                    if (showLog) item { LogBox(s.log.takeLast(80)) }
                }
            }
        }
    }
}

@Composable
private fun DistroCard(d: Distro, body: String, enabled: Boolean, install: () -> Unit) {
    Group(Modifier.padding(bottom = 10.dp)) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 14.dp)) {
            Text(d.label, style = MaterialTheme.typography.titleMedium)
            Text(body, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp, bottom = 10.dp))
            FilledTonalButton(onClick = install, enabled = enabled) { Text(stringResource(R.string.lx_install, d.label)) }
        }
    }
}

@Composable
private fun StatusCard(s: LinuxState, a: LinuxActions) {
    val running = s.phase == Phase.RUNNING
    Group(Modifier.padding(top = 8.dp)) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Dot(if (running) Vara.colors.done else if (s.phase == Phase.STARTING) Vara.colors.waiting else Vara.colors.muted)
                Spacer(Modifier.width(8.dp))
                Text(
                    stringResource(when (s.phase) { Phase.RUNNING -> R.string.lx_running; Phase.STARTING -> R.string.lx_starting; else -> R.string.lx_stopped }, s.distro?.label ?: ""),
                    style = MaterialTheme.typography.titleMedium,
                )
            }
            Text(stringResource(R.string.lx_running_body), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp, bottom = 12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (running) {
                    OutlinedButton(onClick = a.stop) { Text(stringResource(R.string.lx_stop)) }
                } else {
                    Button(onClick = a.start, enabled = s.phase != Phase.STARTING) { Text(stringResource(R.string.lx_start)) }
                }
            }
        }
    }
}

@Composable
private fun LogBox(lines: List<String>) {
    if (lines.isEmpty()) return
    Surface(color = MaterialTheme.colorScheme.surfaceVariant, shape = MaterialTheme.shapes.small, modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp)) {
        Column(Modifier.padding(10.dp)) {
            for (l in lines) Text(l, fontFamily = FontFamily.Monospace, fontSize = 11.sp, lineHeight = 14.sp, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr))
        }
    }
}

class TerminalActions(val back: () -> Unit, val send: (String) -> Unit, val interrupt: () -> Unit, val clear: () -> Unit)

/** The simple terminal: lines in, lines out. Named honestly: no full-screen programs, no Ctrl+C (Stop ends the shell). */
@Composable
fun TerminalScreen(title: String, lines: List<String>, a: TerminalActions) {
    var line by rememberSaveable { mutableStateOf("") }
    val list = rememberLazyListState()
    LaunchedEffect(lines.size) { if (lines.isNotEmpty()) list.scrollToItem(lines.lastIndex) }
    Scaffold(topBar = {
        VaraTopBar(title, onBack = a.back) {
            TextButton(onClick = a.interrupt) { Text(stringResource(R.string.lx_stop)) }
            TextButton(onClick = a.clear) { Text(stringResource(R.string.clear)) }
        }
    }) { pad ->
        Column(Modifier.padding(pad).fillMaxSize().imePadding()) {
            Box(Modifier.weight(1f).fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f))) {
                if (lines.isEmpty()) Text(stringResource(R.string.lx_terminal_hint), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(16.dp))
                LazyColumn(state = list, modifier = Modifier.fillMaxSize().padding(horizontal = 10.dp, vertical = 6.dp)) {
                    items(lines) { l ->
                        Text(l, fontFamily = FontFamily.Monospace, fontSize = 12.sp, lineHeight = 16.sp, color = if (l.startsWith("$ ")) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface, style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr))
                    }
                }
            }
            Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    line, { line = it }, singleLine = true, modifier = Modifier.weight(1f),
                    textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace, textDirection = TextDirection.Ltr),
                    placeholder = { Text("npm i -g …", fontFamily = FontFamily.Monospace) },
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrect = false, imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(onSend = { if (line.isNotBlank()) { a.send(line); line = "" } }),
                )
                IconButton(onClick = { if (line.isNotBlank()) { a.send(line); line = "" } }) { Icon(VIcons.Send, stringResource(R.string.send)) }
            }
        }
    }
}

/**
 * The advanced/debug web interface from this phone's Linux. It is never a session screen: sessions open in the
 * native chat. Only 127.0.0.1:<port> stays in the app (WebPolicy); other links open outside. A page that fails
 * to load says so in the app's language and offers Retry — never a silent black screen.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun VaraWebScreen(url: String, route: String?, onBack: () -> Unit) {
    var view by remember { mutableStateOf<WebView?>(null) }
    var loading by remember { mutableStateOf(true) }
    var failed by remember { mutableStateOf(false) }
    var attempt by remember { mutableStateOf(0) }
    BackHandler { val v = view; if (v != null && v.canGoBack()) v.goBack() else onBack() }
    Box(Modifier.fillMaxSize().imePadding().background(MaterialTheme.colorScheme.background)) {
        key(attempt) {
            AndroidView(factory = { ctx ->
                WebView(ctx).apply {
                    setBackgroundColor(android.graphics.Color.TRANSPARENT)
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    settings.setSupportMultipleWindows(false)
                    webViewClient = object : WebViewClient() {
                        var routed = false
                        override fun onPageStarted(v: WebView, u: String, favicon: android.graphics.Bitmap?) {
                            loading = true
                            failed = false
                        }
                        override fun shouldOverrideUrlLoading(v: WebView, req: WebResourceRequest): Boolean {
                            val u = req.url.toString()
                            if (WebPolicy.inApp(u)) return false
                            runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                            return true
                        }
                        override fun onPageFinished(v: WebView, u: String) {
                            loading = false
                            if (routed) return
                            routed = true
                            val r = route?.let(WebPolicy::route) ?: return
                            v.evaluateJavascript("location.hash=${org.json.JSONObject.quote(r)}", null)
                        }
                        override fun onReceivedError(v: WebView, req: WebResourceRequest, err: android.webkit.WebResourceError) {
                            if (req.isForMainFrame) { failed = true; loading = false }
                        }
                        override fun onReceivedHttpError(v: WebView, req: WebResourceRequest, res: android.webkit.WebResourceResponse) {
                            if (req.isForMainFrame && res.statusCode >= 500) { failed = true; loading = false }
                        }
                    }
                    loadUrl(url)
                    view = this
                }
            }, modifier = Modifier.fillMaxSize())
        }
        if (loading && !failed) {
            LinearProgressIndicator(Modifier.fillMaxWidth().align(Alignment.TopCenter))
            Text(stringResource(R.string.web_loading), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.align(Alignment.Center))
        }
        if (failed) {
            Column(Modifier.fillMaxSize().padding(28.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                Text(stringResource(R.string.web_load_failed), style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Content), color = MaterialTheme.colorScheme.onBackground)
                Button(onClick = { failed = false; loading = true; attempt++ }, modifier = Modifier.padding(top = 16.dp)) { Text(stringResource(R.string.retry)) }
            }
        }
    }
}
