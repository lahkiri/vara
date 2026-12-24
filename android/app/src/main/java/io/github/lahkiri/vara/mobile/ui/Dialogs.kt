package io.github.lahkiri.vara.mobile.ui

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R
import java.util.Locale

/**
 * The app's dialogs, drawn in its own theme. 0.7.0 used the platform's AlertDialog, which came out grey and
 * unthemed on the Redmi A5; these follow the app's colours, language and direction.
 */
sealed interface DialogSpec {
    /** [code] is shown as it was written, left to right: a log, a stack. */
    data class Choice(val title: String, val labels: List<String>, val current: Int, val pick: (Int) -> Unit, val body: String? = null, val code: String? = null) : DialogSpec
    data class Confirm(val text: String, val confirm: String, val danger: Boolean, val go: () -> Unit) : DialogSpec
    /** A dollar amount typed by the user; [go] receives a valid, positive amount. */
    data class Amount(val title: String, val initial: Double?, val go: (Double) -> Unit) : DialogSpec
    /**
     * A few typed values (a key, a model id, a number of tokens). [go] gets them in order once every required
     * field is filled and valid; a secret field is masked and its value never shown again.
     */
    data class Fields(val title: String, val fields: List<Field>, val confirm: String, val go: (List<String>) -> Unit, val body: String? = null) : DialogSpec
}

/** One field of [DialogSpec.Fields]. `ltr`: ids, addresses and keys read left to right even in Arabic. */
data class Field(
    val label: String,
    val initial: String = "",
    val required: Boolean = true,
    val secret: Boolean = false,
    val number: Boolean = false,
    /** An amount: digits with a point or a comma. */
    val decimal: Boolean = false,
    val ltr: Boolean = true,
    val help: String? = null,
    val placeholder: String? = null,
)

/** Whole positive numbers only (tokens); an empty optional field is fine. */
fun fieldValid(f: Field, v: String): Boolean = when {
    v.isBlank() -> !f.required
    f.number -> v.trim().toLongOrNull()?.let { it > 0 } == true
    f.decimal -> v.trim().replace(',', '.').toDoubleOrNull()?.let { it >= 0 && it <= 100_000 } == true
    else -> true
}

@Composable
fun VaraDialog(spec: DialogSpec, dismiss: () -> Unit) {
    when (spec) {
        is DialogSpec.Choice -> AlertDialog(
            onDismissRequest = dismiss,
            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            title = { Text(spec.title, style = MaterialTheme.typography.titleLarge) },
            text = {
                Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState())) {
                    spec.body?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(bottom = 8.dp)) }
                    spec.code?.let { Text(it, style = MaterialTheme.typography.bodySmall.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr, textAlign = androidx.compose.ui.text.style.TextAlign.Left), color = Vara.colors.soft, modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp)) }
                    spec.labels.forEachIndexed { i, label ->
                        Row(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { dismiss(); spec.pick(i) }.padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (spec.current >= 0) {
                                RadioButton(selected = i == spec.current, onClick = { dismiss(); spec.pick(i) })
                                Spacer(Modifier.width(4.dp))
                            } else Spacer(Modifier.width(12.dp).heightIn(min = 44.dp))
                            Text(label, style = MaterialTheme.typography.bodyLarge)
                        }
                    }
                }
            },
            confirmButton = {},
            dismissButton = { TextButton(onClick = dismiss) { Text(stringResource(R.string.cancel)) } },
        )
        is DialogSpec.Confirm -> AlertDialog(
            onDismissRequest = dismiss,
            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            text = { Text(spec.text, style = MaterialTheme.typography.bodyLarge) },
            confirmButton = {
                TextButton(onClick = { dismiss(); spec.go() }) {
                    Text(spec.confirm, color = if (spec.danger) Vara.colors.failed else MaterialTheme.colorScheme.primary)
                }
            },
            dismissButton = { TextButton(onClick = dismiss) { Text(stringResource(R.string.cancel)) } },
        )
        is DialogSpec.Fields -> {
            val values = remember(spec) { mutableStateListOf(*spec.fields.map { it.initial }.toTypedArray()) }
            val ok = spec.fields.indices.all { fieldValid(spec.fields[it], values[it]) }
            AlertDialog(
                onDismissRequest = dismiss,
                containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                title = { Text(spec.title, style = MaterialTheme.typography.titleLarge) },
                text = {
                    Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState())) {
                        spec.body?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(bottom = 8.dp)) }
                        spec.fields.forEachIndexed { i, f ->
                            OutlinedTextField(
                                value = values[i],
                                onValueChange = { values[i] = it.take(if (f.secret) 4000 else 300) },
                                label = { Text(f.label) },
                                placeholder = f.placeholder?.let { p -> { Text(p) } },
                                singleLine = true,
                                isError = values[i].isNotBlank() && !fieldValid(f, values[i]),
                                supportingText = f.help?.let { h -> { Text(h) } },
                                visualTransformation = if (f.secret) PasswordVisualTransformation() else VisualTransformation.None,
                                keyboardOptions = KeyboardOptions(keyboardType = if (f.number) KeyboardType.Number else if (f.decimal) KeyboardType.Decimal else if (f.secret) KeyboardType.Password else KeyboardType.Text, autoCorrect = false),
                                textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = if (f.ltr) TextDirection.Ltr else TextDirection.Content),
                                modifier = Modifier.fillMaxWidth().padding(bottom = 4.dp),
                            )
                        }
                    }
                },
                confirmButton = { TextButton(enabled = ok, onClick = { dismiss(); spec.go(values.map { it.trim() }) }) { Text(spec.confirm) } },
                dismissButton = { TextButton(onClick = dismiss) { Text(stringResource(R.string.cancel)) } },
            )
        }
        is DialogSpec.Amount -> {
            var text by rememberSaveable { mutableStateOf(spec.initial?.let { String.format(Locale.US, "%.2f", it) } ?: "") }
            val value = parseAmount(text)
            AlertDialog(
                onDismissRequest = dismiss,
                containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                title = { Text(spec.title, style = MaterialTheme.typography.titleLarge) },
                text = {
                    OutlinedTextField(
                        value = text,
                        onValueChange = { text = it.take(12) },
                        prefix = { Text("$") },
                        singleLine = true,
                        isError = text.isNotBlank() && value == null,
                        supportingText = { Text(stringResource(R.string.amount_help)) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        textStyle = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr),
                    )
                },
                confirmButton = { TextButton(enabled = value != null, onClick = { value?.let { dismiss(); spec.go(it) } }) { Text(stringResource(R.string.save)) } },
                dismissButton = { TextButton(onClick = dismiss) { Text(stringResource(R.string.cancel)) } },
            )
        }
    }
}

/** "1.5", "1,5", "$2" → a positive dollar amount up to 10 000; anything else → null. */
fun parseAmount(text: String): Double? {
    val v = text.trim().removePrefix("$").replace(',', '.').toDoubleOrNull() ?: return null
    return if (v > 0.0 && v <= 10_000.0 && !v.isNaN()) v else null
}

/** A model id as a person reads it: the part after the provider's slash, without a ":free"-style tag. */
fun shortModel(model: String): String = model.substringAfterLast('/').substringBefore(':').ifBlank { model }

/** Shown while the agent works and nothing has been written yet: it is thinking, not stuck. */
@Composable
fun ThinkingDots(label: String, modifier: Modifier = Modifier) {
    val t = rememberInfiniteTransition(label = "thinking")
    Row(modifier.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        for (i in 0..2) {
            val a by t.animateFloat(0.25f, 1f, infiniteRepeatable(tween(600, delayMillis = i * 180), RepeatMode.Reverse), label = "dot$i")
            Box(Modifier.size(7.dp).alpha(a).background(MaterialTheme.colorScheme.primary, CircleShape))
            Spacer(Modifier.width(5.dp))
        }
        Spacer(Modifier.width(6.dp))
        Text(label, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted)
    }
}

/** Budget label for the composer and settings: "$0.12 / $5.00", or "no limit". */
@Composable
fun limitLabel(budgetUsd: Double?): String? = when {
    budgetUsd == null -> null
    budgetUsd < 0 -> stringResource(R.string.no_limit)
    else -> "$" + money(budgetUsd)
}
