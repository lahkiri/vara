package io.github.lahkiri.vara.mobile.ui

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.lahkiri.vara.mobile.R
import java.util.Locale

@Composable
fun placeColor(p: Place): Color = when (p) {
    Place.PHONE -> Vara.colors.phone
    Place.COMPUTER -> Vara.colors.computer
    Place.SERVER -> Vara.colors.server
}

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

/** "On this phone" / "On my computer": the place, its colour and its shape together, never colour alone. */
@Composable
fun PlaceChip(place: Place, modifier: Modifier = Modifier, label: String? = null) {
    val c = placeColor(place)
    Row(
        modifier
            .background(c.copy(alpha = 0.14f), RoundedCornerShape(50))
            .padding(start = 8.dp, end = 10.dp, top = 3.dp, bottom = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(placeIcon(place), null, tint = c, modifier = Modifier.size(14.dp))
        Spacer(Modifier.width(5.dp))
        Text(label ?: placeName(place), style = MaterialTheme.typography.labelMedium, color = c)
    }
}

@Composable
fun stateText(state: String): String = stringResource(
    when (state) {
        "running" -> R.string.st_running
        "waiting_user" -> R.string.st_waiting
        "paused" -> R.string.st_paused
        "interrupted" -> R.string.st_interrupted
        "ready", "idle" -> R.string.st_ready
        "completed" -> R.string.st_completed
        "failed" -> R.string.st_failed
        "stopped" -> R.string.st_stopped
        "moved" -> R.string.st_moved
        else -> R.string.st_ready
    },
)

@Composable
fun stateColor(state: String): Color = when (state) {
    "running" -> MaterialTheme.colorScheme.primary
    "waiting_user" -> Vara.colors.waiting
    "completed" -> Vara.colors.done
    "failed" -> Vara.colors.failed
    else -> Vara.colors.muted
}

/** A dot and the state's name. The dot breathes while the agent works — the one animation on the list. */
@Composable
fun StateLabel(state: String, modifier: Modifier = Modifier) {
    val c = stateColor(state)
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        val a = if (state == "running") {
            val t = rememberInfiniteTransition(label = "pulse")
            t.animateFloat(1f, 0.3f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "a").value
        } else 1f
        Box(Modifier.size(8.dp).alpha(a).background(c, CircleShape))
        Spacer(Modifier.width(6.dp))
        Text(stateText(state), style = MaterialTheme.typography.labelMedium, color = c)
    }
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

/** 950 → "950", 12_340 → "12.3k", 2_500_000 → "2.5M". */
fun tokenCount(n: Long): String = when {
    n < 1_000 -> n.toString()
    n < 1_000_000 -> String.format(Locale.US, if (n < 10_000) "%.1fk" else "%.0fk", n / 1_000.0)
    else -> String.format(Locale.US, "%.1fM", n / 1_000_000.0)
}

fun money(v: Double): String = if (v != 0.0 && v < 0.01) String.format(Locale.US, "%.4f", v) else String.format(Locale.US, "%.2f", v)

@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier, trailing: (@Composable () -> Unit)? = null) {
    Row(modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = 20.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, style = MaterialTheme.typography.titleSmall, color = Vara.colors.muted, modifier = Modifier.weight(1f))
        trailing?.invoke()
    }
}

/** An empty screen says what to do next, with the button to do it. */
@Composable
fun EmptyState(icon: ImageVector, title: String, body: String, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) {
    Column(modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(56.dp).background(MaterialTheme.colorScheme.primary.copy(alpha = 0.12f), CircleShape), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(26.dp))
        }
        Spacer(Modifier.heightIn(16.dp))
        Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 16.dp))
        Text(body, style = MaterialTheme.typography.bodyMedium, color = Vara.colors.muted, modifier = Modifier.padding(top = 6.dp), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        if (action != null) Box(Modifier.padding(top = 20.dp)) { action() }
    }
}

/** A strip under the top bar for the connection's truth: offline copy, reconnecting, refused. */
@Composable
fun Banner(text: String, tone: String = "info", icon: ImageVector? = null, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) {
    val c = when (tone) {
        "warn" -> Vara.colors.waiting
        "bad" -> Vara.colors.failed
        "good" -> Vara.colors.done
        else -> MaterialTheme.colorScheme.primary
    }
    Row(
        modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp)
            .background(c.copy(alpha = 0.12f), MaterialTheme.shapes.small)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, null, tint = c, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f))
        action?.invoke()
    }
}

/** A tappable row in a settings-like list: a title, an optional line under it, and whatever sits at the end. */
@Composable
fun ListRow(
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    icon: ImageVector? = null,
    iconTint: Color? = null,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    Row(
        modifier.fillMaxWidth()
            .let { if (onClick != null) it.clickable(onClick = onClick) else it }
            .heightIn(min = 56.dp)
            .padding(horizontal = 20.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, null, tint = iconTint ?: Vara.colors.muted, modifier = Modifier.size(22.dp))
            Spacer(Modifier.width(16.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            if (subtitle != null) Text(subtitle, style = MaterialTheme.typography.bodySmall, color = Vara.colors.muted, maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
        if (trailing != null) {
            Spacer(Modifier.width(12.dp))
            trailing()
        }
    }
}

/** A group of rows on one surface. Groups separate topics; rows inside are divided by spacing, not lines. */
@Composable
fun Group(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Surface(
        modifier.fillMaxWidth().padding(horizontal = 12.dp),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceContainer,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) { Column(Modifier.padding(vertical = 4.dp)) { content() } }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VaraTopBar(title: String, onBack: (() -> Unit)? = null, subtitle: (@Composable () -> Unit)? = null, actions: @Composable () -> Unit = {}) {
    TopAppBar(
        title = {
            Column {
                Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                subtitle?.invoke()
            }
        },
        navigationIcon = {
            if (onBack != null) IconButton(onClick = onBack) { Icon(VIcons.Back, stringResource(R.string.back)) }
        },
        actions = { actions() },
        colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
    )
}

@Composable
fun Pill(text: String, color: Color, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.labelSmall,
        color = color,
        maxLines = 1,
        softWrap = false,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier.border(1.dp, color.copy(alpha = 0.5f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp),
    )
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
