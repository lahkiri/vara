package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.Said
import java.util.Locale

fun placeIcon(p: Place): ImageVector = when (p) {
    Place.PHONE -> VIcons.Phone
    Place.COMPUTER -> VIcons.Computer
    Place.SERVER -> VIcons.Server
}

@Composable
fun placeName(p: Place): String = stringResource(
    when (p) {
        Place.PHONE -> R.string.place_phone
        Place.COMPUTER -> R.string.place_computer
        Place.SERVER -> R.string.place_server
    },
)

/** How a session stands, in words and one tone: the same words as the browser and the terminal (ui/src/status.ts). */
enum class Tone { RUN, WAIT, OK, PART, BAD, IDLE }

fun toneOf(state: String, proven: Int = 0, total: Int = 0): Tone = when (state) {
    "running" -> Tone.RUN
    "waiting_user", "paused" -> Tone.WAIT
    "failed", "interrupted" -> Tone.BAD
    "completed" -> if (total > 0 && proven == total) Tone.OK else if (proven > 0) Tone.PART else Tone.IDLE
    else -> Tone.IDLE
}

@Composable
fun standingText(state: String, proven: Int = 0, total: Int = 0, chat: Boolean = false): String = when (state) {
    "running" -> stringResource(R.string.st_running)
    "waiting_user" -> stringResource(R.string.st_waiting)
    "paused" -> stringResource(R.string.st_paused)
    "interrupted" -> stringResource(R.string.st_interrupted)
    "failed" -> stringResource(R.string.st_failed)
    "stopped" -> stringResource(R.string.st_stopped)
    "moved" -> stringResource(R.string.st_moved)
    "completed" -> when {
        total > 0 && proven == total -> stringResource(R.string.st_proven, proven, total)
        proven > 0 -> stringResource(R.string.st_partly, proven, total)
        chat -> stringResource(R.string.st_answered)
        else -> stringResource(R.string.st_unchecked)
    }
    else -> stringResource(R.string.st_answered)
}

@Composable
fun toneColor(t: Tone): Color = when (t) {
    Tone.RUN -> Vara.colors.running
    Tone.WAIT -> Vara.colors.waiting
    Tone.OK -> Vara.colors.done
    Tone.BAD -> Vara.colors.failed
    else -> Vara.colors.muted
}

/** The state as a mark: full where something is settled or waits, a ring while it works or when nothing was proven. */
@Composable
fun ToneMark(t: Tone, size: Dp = 9.dp) {
    val c = toneColor(t)
    if (t == Tone.RUN || t == Tone.PART || t == Tone.IDLE) Box(Modifier.size(size).border(1.6.dp, c, CircleShape))
    else Box(Modifier.size(size).background(c, CircleShape))
}

/** Unknown cost is never shown as zero; a total missing some prices says "at least". */
@Composable
fun costLabel(costUsd: Double?, partial: Boolean): String = when {
    costUsd == null -> stringResource(R.string.cost_unknown)
    partial -> stringResource(R.string.cost_at_least, money(costUsd))
    else -> stringResource(R.string.cost_is, money(costUsd))
}

/**
 * The composer's short cost: the price when known; otherwise the tokens used (the provider gave no price, so a
 * long "cost unknown" took the model's room); "$ —" when neither is known.
 */
@Composable
fun costShort(costUsd: Double?, partial: Boolean, tokens: Long?): String = when {
    costUsd != null -> costLabel(costUsd, partial)
    tokens != null -> stringResource(R.string.cost_tokens, tokenCount(tokens))
    else -> stringResource(R.string.cost_none_short)
}

/** Text that keeps its own direction inside a line of the other one: a model's name, an amount, a path. */
fun apart(s: String): String = "\u2068$s\u2069"

/** 950 → "950", 12_340 → "12.3k", 2_500_000 → "2.5M". */
fun tokenCount(n: Long): String = when {
    n < 1_000 -> n.toString()
    n < 1_000_000 -> String.format(Locale.US, if (n < 10_000) "%.1fk" else "%.0fk", n / 1_000.0)
    else -> String.format(Locale.US, "%.1fM", n / 1_000_000.0)
}

fun money(v: Double): String = if (v != 0.0 && v < 0.01) String.format(Locale.US, "%.4f", v) else String.format(Locale.US, "%.2f", v)

/** A hairline across the screen: rows and sections are parted by it, not by boxes. */
@Composable
fun Line(modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().height(1.dp).background(Vara.colors.line))

@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier, trailing: (@Composable () -> Unit)? = null) {
    Row(modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 28.dp, bottom = 9.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.weight(1f))
        trailing?.invoke()
    }
}

/** An empty screen says what to do next, with the button to do it. */
@Composable
fun EmptyState(icon: ImageVector, title: String, body: String, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) {
    Column(modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(icon, null, tint = Vara.colors.muted, modifier = Modifier.size(26.dp))
        Text(title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 14.dp))
        Text(body, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 4.dp), textAlign = TextAlign.Center)
        if (action != null) Box(Modifier.padding(top = 20.dp)) { action() }
    }
}

/** A strip under the top bar for the connection's truth: offline copy, reconnecting, refused. */
@Composable
fun Banner(text: String, tone: String = "info", icon: ImageVector? = null, modifier: Modifier = Modifier, onClose: (() -> Unit)? = null, action: (@Composable () -> Unit)? = null) {
    val c = when (tone) {
        "warn" -> Vara.colors.waiting
        "bad" -> Vara.colors.failed
        "good" -> Vara.colors.done
        else -> Vara.colors.muted
    }
    Column(modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainer)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            if (icon != null) {
                Icon(icon, null, tint = c, modifier = Modifier.size(17.dp))
                Spacer(Modifier.width(10.dp))
            }
            Text(text, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.soft, modifier = Modifier.weight(1f))
            action?.invoke()
            if (onClose != null) IconButton(onClick = onClose, modifier = Modifier.size(34.dp)) { Icon(VIcons.Close, stringResource(R.string.close), tint = Vara.colors.muted, modifier = Modifier.size(15.dp)) }
        }
        Line()
    }
}

/**
 * A failure beside what caused it: what happened, what to do about it, and the exact message for whoever wants it.
 * Short words first; a long machine message never pushes the screen apart.
 */
@Composable
fun ErrorNote(said: Said, modifier: Modifier = Modifier, retry: (() -> Unit)? = null, onClose: (() -> Unit)? = null, action: (@Composable () -> Unit)? = null) {
    var open by rememberSaveable(said.title, said.detail) { mutableStateOf(false) }
    Row(
        modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 6.dp).background(MaterialTheme.colorScheme.surfaceContainer, MaterialTheme.shapes.small).padding(start = 14.dp, end = if (onClose != null) 2.dp else 14.dp, top = 12.dp, bottom = 12.dp),
    ) {
        Icon(VIcons.Warning, null, tint = Vara.colors.failed, modifier = Modifier.padding(top = 2.dp).size(16.dp))
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            Text(said.title, style = MaterialTheme.typography.titleSmall.copy(textDirection = TextDirection.Content), maxLines = 8, overflow = TextOverflow.Ellipsis)
            if (said.help != null) Text(said.help, style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content), color = Vara.colors.soft, modifier = Modifier.padding(top = 2.dp))
            if (open && said.detail != null) Box(Modifier.padding(top = 8.dp).heightIn(max = 220.dp).verticalScroll(rememberScrollState())) {
                Text(said.detail, style = MaterialTheme.typography.bodySmall.copy(fontFamily = VaraMono, textDirection = TextDirection.Ltr), color = Vara.colors.soft)
            }
            if (retry != null || said.detail != null || action != null) Row(Modifier.padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                action?.invoke()
                if (retry != null) Text(stringResource(R.string.retry), style = MaterialTheme.typography.labelLarge, modifier = Modifier.clickable(onClick = retry).padding(end = 16.dp, top = 6.dp, bottom = 6.dp))
                if (said.detail != null) Text(stringResource(if (open) R.string.er_hide else R.string.er_details), style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.clickable { open = !open }.padding(vertical = 6.dp))
            }
        }
        if (onClose != null) IconButton(onClick = onClose) { Icon(VIcons.Close, stringResource(R.string.close), tint = Vara.colors.muted, modifier = Modifier.size(16.dp)) }
    }
}

/**
 * A row in a list: a title, an optional line under it, the value it holds, and a chevron when it opens something.
 * Rows are parted by a hairline above each one.
 */
@Composable
fun ListRow(
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    icon: ImageVector? = null,
    iconTint: Color? = null,
    onClick: (() -> Unit)? = null,
    value: String? = null,
    valueColor: Color? = null,
    subtitleColor: Color? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    Column(modifier.fillMaxWidth()) {
        Line()
        Row(
            Modifier.fillMaxWidth()
                .let { if (onClick != null) it.clickable(onClick = onClick) else it }
                .heightIn(min = 60.dp)
                .padding(horizontal = 20.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (icon != null) {
                Icon(icon, null, tint = iconTint ?: Vara.colors.soft, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(16.dp))
            }
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleSmall)
                if (subtitle != null) Text(subtitle, style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp), color = subtitleColor ?: Vara.colors.muted, maxLines = 6, overflow = TextOverflow.Ellipsis)
            }
            if (value != null) Text(apart(value), style = MaterialTheme.typography.bodyMedium, color = valueColor ?: Vara.colors.soft, maxLines = 1, modifier = Modifier.padding(start = 12.dp))
            if (trailing != null) {
                Spacer(Modifier.width(12.dp))
                trailing()
            } else if (onClick != null) Icon(VIcons.Go, null, tint = Vara.colors.muted, modifier = Modifier.padding(start = 10.dp).size(17.dp))
        }
    }
}

/** Rows that belong together. The line under the last one closes the group. */
@Composable
fun Group(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Column(modifier.fillMaxWidth()) {
        content()
        Line()
    }
}

@Composable
fun VaraTopBar(title: String, onBack: (() -> Unit)? = null, subtitle: (@Composable () -> Unit)? = null, actions: @Composable () -> Unit = {}) {
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = if (onBack != null) 6.dp else 20.dp, end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            if (onBack != null) IconButton(onClick = onBack) { Icon(VIcons.Go, stringResource(R.string.back), modifier = Modifier.size(22.dp).scale(-1f, 1f)) }
            Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
                Text(title, style = MaterialTheme.typography.titleMedium.copy(textDirection = TextDirection.Content), maxLines = 1, overflow = TextOverflow.Ellipsis)
                subtitle?.invoke()
            }
            actions()
        }
        Line()
    }
}

/** The buttons of the app: one filled in the text colour for what the screen is for, the rest quiet. */
@Composable
fun Button(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) =
    androidx.compose.material3.Button(onClick, modifier.heightIn(min = 46.dp), enabled, MaterialTheme.shapes.small, content = content)

@Composable
fun OutlinedButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) =
    androidx.compose.material3.Button(
        onClick, modifier.heightIn(min = 46.dp), enabled, MaterialTheme.shapes.small,
        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHighest, contentColor = MaterialTheme.colorScheme.onSurface),
        content = content,
    )

@Composable
fun Pill(text: String, color: Color, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = color, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = modifier)
}

@Composable
fun Dot(color: Color, size: Dp = 8.dp) {
    Box(Modifier.size(size).background(color, CircleShape))
}

/** Times arrive as ISO strings; show "14:05" today and "12 Dec 14:05" otherwise, without parsing failures. */
fun shortTime(iso: String, today: String? = null): String {
    if (iso.length < 16) return iso
    val day = iso.substring(0, 10)
    val hm = iso.substring(11, 16)
    return if (today != null && day == today) hm else "${iso.substring(5, 10).replace('-', '/')} $hm"
}

/** How long ago, in the fewest letters: "2m", "3h", "2d"; an older date as "12/19". Empty when the time cannot be read. */
fun ago(iso: String, now: Long = System.currentTimeMillis()): String {
    val at = runCatching { java.time.Instant.parse(iso).toEpochMilli() }.getOrNull() ?: return ""
    val m = maxOf(0L, (now - at) / 60_000)
    return when {
        m < 60 -> "${m}m"
        m < 24 * 60 -> "${m / 60}h"
        m < 30 * 24 * 60 -> "${m / 1440}d"
        else -> if (iso.length >= 10) iso.substring(5, 10).replace('-', '/') else ""
    }
}
