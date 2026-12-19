package io.github.lahkiri.vara.mobile

import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * Small view helpers. Screens are built in code with start/end (never left/right) paddings and gravity,
 * so Arabic lays out right-to-left by itself.
 */
fun Context.dp(v: Int): Int = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

fun Context.column(pad: Int = 16): LinearLayout = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    setPaddingRelative(dp(pad), dp(pad), dp(pad), dp(pad))
}

fun Context.row(): LinearLayout = LinearLayout(this).apply {
    orientation = LinearLayout.HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
}

fun Context.scroll(child: View): ScrollView = ScrollView(this).apply {
    isFillViewport = true
    addView(child)
}

fun Context.text(s: CharSequence, size: Float = 15f, bold: Boolean = false, muted: Boolean = false): TextView = TextView(this).apply {
    text = s
    textSize = size
    textAlignment = View.TEXT_ALIGNMENT_VIEW_START
    if (bold) setTypeface(typeface, Typeface.BOLD)
    if (muted) alpha = 0.7f
    setPaddingRelative(0, dp(4), 0, dp(4))
    setTextIsSelectable(false)
}

fun Context.title(s: CharSequence): TextView = text(s, 18f, bold = true).apply { setPaddingRelative(0, dp(12), 0, dp(4)) }

fun Context.button(s: CharSequence, onClick: () -> Unit): Button = Button(this).apply {
    text = s
    isAllCaps = false
    setOnClickListener { onClick() }
}

fun Context.field(hint: CharSequence, value: String = "", type: Int = InputType.TYPE_CLASS_TEXT, ltr: Boolean = false): EditText = EditText(this).apply {
    this.hint = hint
    setText(value)
    inputType = type
    // Addresses, codes and fingerprints read left to right even in Arabic.
    if (ltr) {
        textDirection = View.TEXT_DIRECTION_LTR
        layoutDirection = View.LAYOUT_DIRECTION_LTR
    }
}

/** A rounded card. */
fun Context.card(tint: Int = 0x14808080): LinearLayout = column(12).apply {
    background = GradientDrawable().apply {
        cornerRadius = dp(10).toFloat()
        setColor(tint)
    }
    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
        setMargins(0, dp(6), 0, dp(6))
    }
}

fun matchWidth(): LinearLayout.LayoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
fun weight(w: Float = 1f): LinearLayout.LayoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, w)

const val COLOR_WARN = 0x33E0A000
const val COLOR_USER = 0x227A5AF8
