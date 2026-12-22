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
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.lahkiri.vara.mobile.R

/**
 * VARA's look on the phone: the values of design/tokens.mjs, the same ones the browser and the terminal carry
 * (tests/design-tokens.test.ts fails when a copy drifts). Surfaces, rows and buttons are neutral. Colour only ever means something:
 * green is proven or working, amber waits for you, violet is in progress, red is removed or broken.
 */
@Immutable
data class VaraColors(
    /** Text a step below the main one. */
    val soft: Color,
    val muted: Color,
    val running: Color,
    val waiting: Color,
    val done: Color,
    val failed: Color,
    val line: Color,
    val code: Color,
    /** Behind added and removed lines, and behind the words that changed in them. */
    val add: Color,
    val addWord: Color,
    val del: Color,
    val delWord: Color,
)

private val DarkVara = VaraColors(
    soft = Color(0xFFABADB1),
    muted = Color(0xFF8B8E93),
    running = Color(0xFFA695FF),
    waiting = Color(0xFFE7B450),
    done = Color(0xFF5CC492),
    failed = Color(0xFFF08790),
    line = Color(0x16FFFFFF),
    code = Color(0xFF0E0F10),
    add = Color(0xFF15291F),
    addWord = Color(0xFF22573D),
    del = Color(0xFF2D1B1E),
    delWord = Color(0xFF6A2B33),
)

private val LightVara = VaraColors(
    soft = Color(0xFF4C5053),
    muted = Color(0xFF62666A),
    running = Color(0xFF5638D2),
    waiting = Color(0xFF845600),
    done = Color(0xFF137449),
    failed = Color(0xFFB92B3A),
    line = Color(0x1A121618),
    code = Color(0xFFF2F3F3),
    add = Color(0xFFE8F6EE),
    addWord = Color(0xFFB5E3C8),
    del = Color(0xFFFBECED),
    delWord = Color(0xFFF5C2C7),
)

/** Material's roles filled with the same neutral steps, so its own switches, dialogs and fields sit in the palette. */
private val DarkScheme = darkColorScheme(
    primary = Color(0xFFECEDEE),
    onPrimary = Color(0xFF151617),
    primaryContainer = Color(0xFF27292B),
    onPrimaryContainer = Color(0xFFECEDEE),
    secondary = Color(0xFFABADB1),
    onSecondary = Color(0xFF151617),
    secondaryContainer = Color(0xFF27292B),
    onSecondaryContainer = Color(0xFFECEDEE),
    tertiary = Color(0xFFA695FF),
    background = Color(0xFF151617),
    onBackground = Color(0xFFECEDEE),
    surface = Color(0xFF151617),
    onSurface = Color(0xFFECEDEE),
    surfaceVariant = Color(0xFF1C1D1F),
    onSurfaceVariant = Color(0xFFABADB1),
    surfaceContainerLowest = Color(0xFF0E0F10),
    surfaceContainerLow = Color(0xFF151617),
    surfaceContainer = Color(0xFF1C1D1F),
    surfaceContainerHigh = Color(0xFF1C1D1F),
    surfaceContainerHighest = Color(0xFF27292B),
    surfaceTint = Color(0xFF151617),
    outline = Color(0xFF55585C),
    outlineVariant = Color(0xFF2C2E30),
    error = Color(0xFFF08790),
    onError = Color(0xFF151617),
)

private val LightScheme = lightColorScheme(
    primary = Color(0xFF17191A),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE6E8E8),
    onPrimaryContainer = Color(0xFF17191A),
    secondary = Color(0xFF4C5053),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFE6E8E8),
    onSecondaryContainer = Color(0xFF17191A),
    tertiary = Color(0xFF5638D2),
    background = Color.White,
    onBackground = Color(0xFF17191A),
    surface = Color.White,
    onSurface = Color(0xFF17191A),
    surfaceVariant = Color(0xFFF6F7F7),
    onSurfaceVariant = Color(0xFF4C5053),
    surfaceContainerLowest = Color(0xFFF2F3F3),
    surfaceContainerLow = Color.White,
    surfaceContainer = Color(0xFFF6F7F7),
    surfaceContainerHigh = Color(0xFFF6F7F7),
    surfaceContainerHighest = Color(0xFFE6E8E8),
    surfaceTint = Color.White,
    outline = Color(0xFF8A8E91),
    outlineVariant = Color(0xFFE2E4E5),
    error = Color(0xFFB92B3A),
    onError = Color.White,
)

val LocalVara = staticCompositionLocalOf { DarkVara }

/** IBM Plex, one file a weight for Latin and Arabic together (android/fonts/build.py): a mixed line keeps one typeface. */
val VaraSans = FontFamily(Font(R.font.vara_sans_400, FontWeight.Normal), Font(R.font.vara_sans_600, FontWeight.SemiBold))
val VaraMono = FontFamily(Font(R.font.vara_mono_400, FontWeight.Normal), Font(R.font.vara_mono_500, FontWeight.Medium))

private fun type(size: Int, line: Int, weight: FontWeight = FontWeight.Normal) = TextStyle(fontFamily = VaraSans, fontSize = size.sp, lineHeight = line.sp, fontWeight = weight)

/** The type scale: a few sizes with clear steps. */
private val VaraType = Typography(
    headlineMedium = type(30, 38, FontWeight.SemiBold),
    headlineSmall = type(24, 32, FontWeight.SemiBold),
    titleLarge = type(20, 28, FontWeight.SemiBold),
    titleMedium = type(16, 24, FontWeight.SemiBold),
    titleSmall = type(15, 22, FontWeight.SemiBold),
    bodyLarge = type(16, 24),
    bodyMedium = type(15, 23),
    bodySmall = type(13, 19),
    labelLarge = type(15, 21, FontWeight.SemiBold),
    labelMedium = type(13, 18),
    labelSmall = type(12, 16),
)

private val VaraShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(10.dp),
    large = RoundedCornerShape(12.dp),
    extraLarge = RoundedCornerShape(14.dp),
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
