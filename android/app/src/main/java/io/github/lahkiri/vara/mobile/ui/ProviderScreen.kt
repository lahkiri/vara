package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R

data class ProviderChoice(val id: String, val defaultBase: String?, val models: List<String>)

class ProviderActions(
    val back: () -> Unit,
    val save: (provider: String, model: String, baseUrl: String?, key: String?) -> Unit,
    val removeKey: () -> Unit,
)

/**
 * The model this phone's own sessions use. The key is typed once, encrypted with a key that never leaves Android's
 * Keystore, and sent only to the provider chosen here. It is never shown again; "ends with" helps tell keys apart.
 */
@Composable
fun ProviderScreen(current: ProviderInfo?, choices: List<ProviderChoice>, a: ProviderActions, error: String? = null) {
    var provider by rememberSaveable { mutableStateOf(current?.provider ?: choices.first().id) }
    val choice = choices.firstOrNull { it.id == provider } ?: choices.first()
    var model by rememberSaveable(provider) { mutableStateOf(if (current?.provider == provider) current.model else choice.models.firstOrNull() ?: "") }
    var base by rememberSaveable(provider) { mutableStateOf(if (current?.provider == provider) current.baseUrl ?: choice.defaultBase ?: "" else choice.defaultBase ?: "") }
    var key by rememberSaveable { mutableStateOf("") }
    Scaffold(topBar = { VaraTopBar(stringResource(R.string.set_model_key), onBack = a.back) }) { pad ->
        Column(Modifier.padding(pad).fillMaxSize().imePadding().verticalScroll(rememberScrollState())) {
            Text(stringResource(R.string.pv_intro), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
            SectionLabel(stringResource(R.string.pv_provider))
            Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (c in choices) FilterChip(selected = provider == c.id, onClick = { provider = c.id }, label = { Text(providerName(c.id)) })
            }
            SectionLabel(stringResource(R.string.pv_model))
            OutlinedTextField(model, { model = it }, singleLine = true, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp), textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr))
            if (choice.models.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (m in choice.models) FilterChip(selected = model == m, onClick = { model = m }, label = { Text(m, style = MaterialTheme.typography.labelMedium) })
            }
            if (provider == "compatible" || provider == "openrouter") {
                SectionLabel(stringResource(R.string.pv_base))
                OutlinedTextField(base, { base = it }, singleLine = true, placeholder = { Text("https://…/v1") }, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp), textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr))
                Text(stringResource(R.string.pv_base_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp))
            }
            SectionLabel(stringResource(R.string.pv_key))
            OutlinedTextField(
                key, { key = it }, singleLine = true,
                placeholder = { Text(if (current?.hasKey == true && current.provider == provider) stringResource(R.string.pv_key_saved, current.keyHint ?: "") else stringResource(R.string.pv_key_paste)) },
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
            )
            Text(stringResource(R.string.pv_key_help), style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp))
            if (error != null) Banner(error, "bad", VIcons.Warning)
            Button(
                onClick = { a.save(provider, model.trim(), base.trim().ifEmpty { null }, key.trim().ifEmpty { null }) },
                enabled = model.isNotBlank() && (key.isNotBlank() || current?.hasKey == true && current.provider == provider),
                modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp),
            ) { Text(stringResource(R.string.save)) }
            if (current?.hasKey == true) TextButton(onClick = a.removeKey, modifier = Modifier.padding(horizontal = 8.dp)) { Text(stringResource(R.string.pv_remove), color = Vara.colors.failed) }
        }
    }
}
