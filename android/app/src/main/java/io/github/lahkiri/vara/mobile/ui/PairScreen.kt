package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R

data class PairForm(
    val address: String = "",
    val code: String = "",
    val fingerprint: String = "",
    val remote: String = "",
    val name: String = "",
)

/** status: null, "contacting", "waiting", "error". */
data class PairState(val form: PairForm, val status: String? = null, val message: String? = null, val ourKey: String? = null)

class PairActions(val back: (() -> Unit)?, val change: (PairForm) -> Unit, val paste: () -> Unit, val pair: () -> Unit)

@Composable
fun PairScreen(s: PairState, a: PairActions) {
    val f = s.form
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.pair_title), onBack = a.back) }) { pad ->
        Column(Modifier.padding(pad).fillMaxSize().imePadding().verticalScroll(rememberScrollState()).padding(bottom = 24.dp)) {
            Text(stringResource(R.string.pair_intro), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
            // A real sequence, so numbered: what to do on the computer, then here, then there again.
            Step(1, stringResource(R.string.pair_step1))
            Step(2, stringResource(R.string.pair_step2))
            Step(3, stringResource(R.string.pair_step3))
            OutlinedButton(onClick = a.paste, modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp).fillMaxWidth()) { Text(stringResource(R.string.pair_paste)) }
            SectionLabel(stringResource(R.string.pair_by_hand))
            Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Field(stringResource(R.string.pair_address), f.address, ltr = true) { a.change(f.copy(address = it)) }
                Field(stringResource(R.string.pair_code), f.code, ltr = true, mono = true) { a.change(f.copy(code = it)) }
                Field(stringResource(R.string.pair_fingerprint), f.fingerprint, ltr = true, mono = true) { a.change(f.copy(fingerprint = it)) }
                Field(stringResource(R.string.pair_remote), f.remote, ltr = true) { a.change(f.copy(remote = it)) }
                Field(stringResource(R.string.pair_name), f.name) { a.change(f.copy(name = it)) }
            }
            when (s.status) {
                "contacting", "waiting" -> Row(Modifier.padding(20.dp), verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(12.dp))
                    Column {
                        Text(s.message ?: stringResource(R.string.pair_contacting), style = MaterialTheme.typography.bodyMedium)
                        if (s.ourKey != null) Text(s.ourKey, style = MaterialTheme.typography.titleMedium, fontFamily = FontFamily.Monospace, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 4.dp))
                    }
                }
                "error" -> Banner(s.message ?: "", "bad", VIcons.Warning, Modifier.padding(top = 12.dp))
                "info" -> Banner(s.message ?: "", "info", VIcons.Link, Modifier.padding(top = 12.dp))
            }
            Button(onClick = a.pair, enabled = s.status != "contacting" && s.status != "waiting", modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp)) { Text(stringResource(R.string.pair_go)) }
        }
    }
}

@Composable
private fun Step(n: Int, text: String) {
    Row(Modifier.padding(horizontal = 20.dp, vertical = 6.dp)) {
        Box(Modifier.size(26.dp).background(Vara.colors.computer.copy(alpha = 0.16f), CircleShape), contentAlignment = Alignment.Center) {
            Text("$n", style = MaterialTheme.typography.labelLarge, color = Vara.colors.computer)
        }
        Spacer(Modifier.width(12.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 3.dp))
    }
}

@Composable
private fun Field(label: String, value: String, ltr: Boolean = false, mono: Boolean = false, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = value, onValueChange = onChange, label = { Text(label) }, singleLine = true,
        textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = if (ltr) TextDirection.Ltr else TextDirection.Content, fontFamily = if (mono) FontFamily.Monospace else null),
        modifier = Modifier.fillMaxWidth(),
    )
}
