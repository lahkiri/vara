package io.github.lahkiri.vara.mobile.ui

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.lahkiri.vara.mobile.GithubUi
import io.github.lahkiri.vara.mobile.R

class GithubActions(
    val look: () -> Unit = {}, val signIn: () -> Unit = {}, val cancel: () -> Unit = {}, val key: (String) -> Unit = {},
    /** repo, read or write; then [done]. */
    val open: (String, String, () -> Unit) -> Unit = { _, _, _ -> },
)

/** What a GitHub card was raised for (src/core/types.ts). [here]: the folder is a git project, nothing can be copied into it. */
data class ApprovalGithub(val repo: String? = null, val write: Boolean = false, val here: Boolean = false)

/** Connecting GitHub on the card itself, one step at a time. The key typed here goes to the host's vault and nowhere else. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun GithubSteps(want: ApprovalGithub, s: GithubUi, a: GithubActions, onDone: (repo: String, copy: Boolean) -> Unit) {
    val context = LocalContext.current
    var access by rememberSaveable { mutableStateOf(if (want.write) "write" else "read") }
    var byKey by rememberSaveable { mutableStateOf(false) }
    var pick by rememberSaveable { mutableStateOf(want.repo ?: "") }
    var copy by rememberSaveable { mutableStateOf(false) }
    var find by rememberSaveable { mutableStateOf("") }
    // Not saveable on purpose: a key is never written to the screen's saved state.
    var key by remember { mutableStateOf("") }
    val browse: (String?) -> Unit = { u -> if (u != null) runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u))) } }
    val soft = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content)
    LaunchedEffect(Unit) { a.look() }

    Column(Modifier.fillMaxWidth().padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        val st = s.status
        val far = @Composable {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stringResource(R.string.gh_far), style = soft, color = Vara.colors.muted, modifier = Modifier.align(Alignment.CenterVertically))
                for (v in listOf("read", "write")) FilterChip(selected = access == v, onClick = { access = v }, enabled = !s.busy, label = { Text(stringResource(if (v == "read") R.string.gh_read else R.string.gh_write)) })
            }
        }
        when (st?.state) {
            null -> if (s.error == null) LinearProgressIndicator(Modifier.fillMaxWidth())
            "waiting" -> {
                Text(stringResource(R.string.gh_code), style = soft)
                Text(st.code.orEmpty(), style = MaterialTheme.typography.headlineMedium.copy(fontFamily = VaraMono, letterSpacing = 3.sp, textDirection = TextDirection.Ltr))
                Button(onClick = { clip(context).setPrimaryClip(android.content.ClipData.newPlainText("GitHub", st.code)); browse(st.url) }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.gh_open)) }
                Text(stringResource(R.string.gh_waiting), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
            }
            "choose" -> {
                Text(stringResource(R.string.gh_choose, Md.isolate(st.login.orEmpty())), style = soft)
                Button(onClick = { browse(st.installUrl) }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.gh_choose_open)) }
                Text(stringResource(R.string.gh_waiting), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
            }
            "connected" -> {
                Text(stringResource(R.string.gh_as, Md.isolate(st.login.orEmpty())), style = soft, color = Vara.colors.soft)
                val rows = s.repos
                if (want.repo != null) Text(want.repo, style = MaterialTheme.typography.bodyLarge.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr))
                else if (rows == null) { if (s.error == null) LinearProgressIndicator(Modifier.fillMaxWidth()) }
                else if (rows.isEmpty()) Text(stringResource(R.string.gh_none), style = soft, color = Vara.colors.muted)
                else {
                    if (rows.size > 6) OutlinedTextField(find, { find = it.take(80) }, singleLine = true, placeholder = { Text(stringResource(R.string.gh_find)) }, modifier = Modifier.fillMaxWidth())
                    val box = RoundedCornerShape(8.dp)
                    Column(Modifier.fillMaxWidth().heightIn(max = 220.dp).clip(box).border(1.dp, MaterialTheme.colorScheme.outlineVariant, box).verticalScroll(rememberScrollState())) {
                        for (r in rows.filter { it.name.contains(find.trim(), ignoreCase = true) }.take(40)) Row(
                            Modifier.fillMaxWidth().background(if (pick == r.name) MaterialTheme.colorScheme.surfaceContainerHighest else MaterialTheme.colorScheme.surfaceContainer)
                                .clickable(enabled = !s.busy) { pick = r.name; if (r.readOnly) access = "read" }.heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            RadioButton(selected = pick == r.name, onClick = null)
                            Text(r.name, style = MaterialTheme.typography.bodyMedium.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 10.dp).weight(1f))
                            if (r.private) Text(stringResource(R.string.gh_private), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                        }
                    }
                }
                far()
                if (!want.here) Row(Modifier.fillMaxWidth().clickable { copy = !copy }.heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = copy, onCheckedChange = null)
                    Text(stringResource(R.string.gh_copy), style = soft, modifier = Modifier.padding(start = 10.dp))
                }
                Button(onClick = { a.open(pick, access) { onDone(pick, copy) } }, enabled = !s.busy && pick.isNotBlank(), modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.gh_open_it)) }
            }
            else -> {
                st.failed?.let { Text(stringResource(when (it) { "denied" -> R.string.gh_denied; "expired" -> R.string.gh_expired; else -> R.string.gh_refused }), style = soft, color = Vara.colors.waiting) }
                if (st.signIn && !byKey) {
                    Button(onClick = a.signIn, enabled = !s.busy, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.gh_sign_in)) }
                    TextButton(onClick = { byKey = true }) { Text(stringResource(R.string.gh_by_key)) }
                } else {
                    far()
                    OutlinedButton(onClick = { browse(if (access == "write") st.writeKeyUrl else st.readKeyUrl) }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.gh_make_key)) }
                    Text(stringResource(R.string.gh_make_key_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted)
                    OutlinedTextField(
                        key, { key = it.take(500) }, singleLine = true, label = { Text(stringResource(R.string.gh_paste)) }, visualTransformation = PasswordVisualTransformation(),
                        trailingIcon = { TextButton(onClick = { key = clip(context).primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()?.trim()?.take(500) ?: key }) { Text(stringResource(R.string.gh_paste_now)) } },
                        textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr), modifier = Modifier.fillMaxWidth(),
                    )
                    Button(onClick = { a.key(key.trim()) }, enabled = !s.busy && key.trim().length >= 20, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.ap_connect)) }
                }
            }
        }
        s.error?.let { ErrorNote(it, retry = null) }
    }
}

private fun clip(c: Context): ClipboardManager = c.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
