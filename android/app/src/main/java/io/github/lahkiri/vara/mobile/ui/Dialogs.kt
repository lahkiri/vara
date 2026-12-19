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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R
import java.util.Locale

/**
 * The app's dialogs, drawn in its own theme. 0.7.0 used the platform's AlertDialog, which came out grey and
 * unthemed on the Redmi A5; these follow the app's colours, language and direction.
 */
sealed interface DialogSpec {
    data class Choice(val title: String, val labels: List<String>, val current: Int, val pick: (Int) -> Unit, val body: String? = null) : DialogSpec
    data class Confirm(val text: String, val confirm: String, val danger: Boolean, val go: () -> Unit) : DialogSpec
    /** A dollar amount typed by the user; [go] receives a valid, positive amount. */
    data class Amount(val title: String, val initial: Double?, val go: (Double) -> Unit) : DialogSpec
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
                    spec.labels.forEachIndexed { i, label ->
                        Row(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { dismiss(); spec.pick(i) }.padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            RadioButton(selected = i == spec.current, onClick = { dismiss(); spec.pick(i) })
                            Spacer(Modifier.width(4.dp))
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
