package io.github.lahkiri.vara.mobile.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * VARA's look on the phone. One idea carries it: every session says where it runs. The place has its own colour
 * (this phone = VARA violet, the computer = teal, a server = amber) and that colour marks the session everywhere —
 * the list rail, the chat header, the composer. Everything else stays quiet: one violet, neutral surfaces, the
 * phone's own font (Arabic included), so nothing extra is downloaded or held in memory on a 3 GB phone.
 */
@Immutable
data class VaraColors(
    val phone: Color,
    val computer: Color,
    val server: Color,
    val waiting: Color,
    val done: Color,
    val failed: Color,
    val muted: Color,
    val line: Color,
    val userBubble: Color,
    val code: Color,
)

private val Violet = Color(0xFF7A5AF8)

private val DarkScheme = darkColorScheme(
    primary = Color(0xFF9C84FF),
    onPrimary = Color(0xFF14102A),
    primaryContainer = Color(0xFF2B2156),
    onPrimaryContainer = Color(0xFFE3DCFF),
    secondary = Color(0xFF3CC7BC),
    background = Color(0xFF0C0C0E),
    onBackground = Color(0xFFECEAF2),
    surface = Color(0xFF0C0C0E),
    onSurface = Color(0xFFECEAF2),
    surfaceVariant = Color(0xFF1B1A21),
    onSurfaceVariant = Color(0xFFA29EB2),
    surfaceContainerLowest = Color(0xFF08080A),
    surfaceContainerLow = Color(0xFF121116),
    surfaceContainer = Color(0xFF16151B),
    surfaceContainerHigh = Color(0xFF1D1C23),
    surfaceContainerHighest = Color(0xFF25232D),
    outline = Color(0xFF3A3746),
    outlineVariant = Color(0xFF2A2833),
    error = Color(0xFFFF7A7A),
    onError = Color(0xFF2A0A0A),
)

private val LightScheme = lightColorScheme(
    primary = Color(0xFF5F40E6),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE6E0FF),
    onPrimaryContainer = Color(0xFF1E1257),
    secondary = Color(0xFF13887F),
    background = Color(0xFFF6F5FA),
    onBackground = Color(0xFF17151F),
    surface = Color(0xFFF6F5FA),
    onSurface = Color(0xFF17151F),
    surfaceVariant = Color(0xFFECEAF3),
    onSurfaceVariant = Color(0xFF615D70),
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color(0xFFFBFAFE),
    surfaceContainer = Color.White,
    surfaceContainerHigh = Color(0xFFF0EEF7),
    surfaceContainerHighest = Color(0xFFE7E4F0),
    outline = Color(0xFFCFCBDD),
    outlineVariant = Color(0xFFE2DFEB),
    error = Color(0xFFC62F2F),
    onError = Color.White,
)

private val DarkVara = VaraColors(
    phone = Color(0xFF9C84FF),
    computer = Color(0xFF3CC7BC),
    server = Color(0xFFF0B04F),
    waiting = Color(0xFFF0B04F),
    done = Color(0xFF4CC38A),
    failed = Color(0xFFFF7A7A),
    muted = Color(0xFFA29EB2),
    line = Color(0xFF2A2833),
    userBubble = Color(0xFF2B2156),
    code = Color(0xFF121116),
)

private val LightVara = VaraColors(
    phone = Violet,
    computer = Color(0xFF13887F),
    server = Color(0xFFB87414),
    waiting = Color(0xFFB87414),
    done = Color(0xFF1F8A55),
    failed = Color(0xFFC62F2F),
    muted = Color(0xFF615D70),
    line = Color(0xFFE2DFEB),
    userBubble = Color(0xFFE6E0FF),
    code = Color(0xFFF0EEF7),
)

val LocalVara = staticCompositionLocalOf { DarkVara }

/** The type scale: the phone's own font, a few sizes with clear steps, tighter headings, roomy body text. */
private val VaraType = Typography(
    headlineSmall = TextStyle(fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.2).sp),
    titleLarge = TextStyle(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold),
    titleMedium = TextStyle(fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold),
    titleSmall = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = TextStyle(fontSize = 16.sp, lineHeight = 24.sp),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 21.sp),
    bodySmall = TextStyle(fontSize = 12.sp, lineHeight = 17.sp),
    labelLarge = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium),
    labelMedium = TextStyle(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium),
    labelSmall = TextStyle(fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.Medium),
)

private val VaraShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(24.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

/** "system", "dark" or "light". */
@Composable
fun VaraTheme(theme: String = "system", content: @Composable () -> Unit) {
    val dark = when (theme) {
        "dark" -> true
        "light" -> false
        else -> isSystemInDarkTheme()
    }
    val scheme: ColorScheme = if (dark) DarkScheme else LightScheme
    CompositionLocalProvider(LocalVara provides if (dark) DarkVara else LightVara) {
        MaterialTheme(colorScheme = scheme, typography = VaraType, shapes = VaraShapes) {
            // Every screen draws on the background with its text colour. Without this, text that sets no colour falls
            // back to black, which vanished on the dark welcome screen (seen on a Redmi A5 in 0.7.0).
            Surface(color = scheme.background, contentColor = scheme.onBackground, content = content)
        }
    }
}

object Vara {
    val colors: VaraColors
        @Composable get() = LocalVara.current
}
