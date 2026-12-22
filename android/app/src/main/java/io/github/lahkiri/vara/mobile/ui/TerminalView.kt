package io.github.lahkiri.vara.mobile.ui

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.text.InputType
import android.view.GestureDetector
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import android.widget.OverScroller
import io.github.lahkiri.vara.mobile.R
import io.github.lahkiri.vara.mobile.term.Key
import io.github.lahkiri.vara.mobile.term.Keys
import io.github.lahkiri.vara.mobile.term.TermSession
import io.github.lahkiri.vara.mobile.term.Terminal
import kotlin.math.abs
import kotlin.math.ceil

/** The colours of a terminal: its ground, its text, and the sixteen a program names by number. */
class TermColors(val ground: Int, val text: Int, val cursor: Int, val select: Int, val named: IntArray) {
    /** A colour as a program gave it: by number, from the cube of 256, or exact. */
    fun of(c: Int, other: Int): Int = when {
        c == Terminal.DEFAULT -> other
        c and Terminal.TRUE != 0 -> 0xFF000000.toInt() or (c and 0xFFFFFF)
        c < 16 -> named[c]
        c < 232 -> (c - 16).let { n -> argb(step(n / 36), step(n / 6 % 6), step(n % 6)) }
        else -> { val v = 8 + (c - 232) * 10; argb(v, v, v) }
    }

    /**
     * [c] as it can be read on [ground]: moved towards white or black until it stands out. Programs choose their colours
     * for a black screen; "white on red" must stay readable in the light theme too. A program that gives text the colour
     * of its ground means to hide it, and is left alone.
     */
    fun legible(c: Int, ground: Int): Int {
        if (c == ground || contrast(c, ground) >= READABLE) return c
        val pole = if (contrast(WHITE, ground) >= contrast(BLACK, ground)) WHITE else BLACK
        for (part in 1..9) blend(c, pole, part / 10f).let { if (contrast(it, ground) >= READABLE) return it }
        return pole
    }

    companion object {
        const val READABLE = 3.2
        private const val WHITE = 0xFFFFFFFF.toInt()
        private const val BLACK = 0xFF000000.toInt()
        private fun light(c: Int): Double {
            fun part(s: Int): Double = ((c shr s and 255) / 255.0).let { if (it <= 0.04045) it / 12.92 else Math.pow((it + 0.055) / 1.055, 2.4) }
            return 0.2126 * part(16) + 0.7152 * part(8) + 0.0722 * part(0)
        }
        fun contrast(a: Int, b: Int): Double { val x = light(a); val y = light(b); return (maxOf(x, y) + 0.05) / (minOf(x, y) + 0.05) }
        fun blend(a: Int, b: Int, part: Float): Int {
            fun of(s: Int): Int = Math.round((a shr s and 255) * (1 - part) + (b shr s and 255) * part) shl s
            return BLACK or of(16) or of(8) or of(0)
        }
        private fun step(v: Int): Int = if (v == 0) 0 else 55 + v * 40
        private fun argb(r: Int, g: Int, b: Int) = 0xFF000000.toInt() or (r shl 16) or (g shl 8) or b
        private fun list(vararg v: Long) = IntArray(v.size) { (0xFF000000 or v[it]).toInt() }
        val DARK = TermColors(0xFF0E0F10.toInt(), 0xFFECEDEE.toInt(), 0xFF5CC492.toInt(), 0x555CC492,
            list(0x3A3D41, 0xF08790, 0x5CC492, 0xE7B450, 0x7FB0FF, 0xB9A6FF, 0x6CCBD6, 0xC9CCD0, 0x6F747A, 0xFFA5AC, 0x83DDB0, 0xF6CD7C, 0xA5C8FF, 0xD2C6FF, 0x97E1EA, 0xFFFFFF))
        val LIGHT = TermColors(0xFFF6F7F7.toInt(), 0xFF17191A.toInt(), 0xFF137449.toInt(), 0x40137449,
            list(0x17191A, 0xB92B3A, 0x137449, 0x845600, 0x1F5FBF, 0x5638D2, 0x0F6E7C, 0x62666A, 0x4C5053, 0xD23B4B, 0x1B8F5C, 0x9C6800, 0x2F74DD, 0x6E52E6, 0x16808F, 0x8B8E93))
    }
}

/** Ctrl and Alt from the row of keys: they hold for the next key only. */
class Modifiers(val changed: () -> Unit = {}) {
    var ctrl = false; private set
    var alt = false; private set
    fun set(ctrl: Boolean = this.ctrl, alt: Boolean = this.alt) { this.ctrl = ctrl; this.alt = alt; changed() }
    fun <T> take(use: (ctrl: Boolean, alt: Boolean) -> T): T { val r = use(ctrl, alt); if (ctrl || alt) set(ctrl = false, alt = false); return r }
}

/**
 * A terminal one can touch: the grid of characters, the phone's keyboard typing straight into the program, scrolling
 * back, pinching for the size of the letters, and holding to select. What a program sends is in [Terminal]; this
 * draws it and passes on what the person does.
 */
@SuppressLint("ViewConstructor")
class TerminalView(context: Context, private val session: TermSession, private val mods: Modifiers) : View(context) {
    private val term = session.terminal
    private val density = resources.displayMetrics.scaledDensity
    var colors: TermColors = TermColors.DARK
        set(v) { field = v; invalidate() }
    var textSp: Float = 12.5f
        set(v) { val n = v.coerceIn(7f, 26f); if (n != field) { field = n; measureCell(); fit() } }
    /** The person changed the size with two fingers. */
    var onTextSize: (Float) -> Unit = {}
    /** Text is selected (true) or no longer is. */
    var onSelection: (Boolean) -> Unit = {}

    private val regular: Typeface = resources.getFont(R.font.vara_mono_400)
    private val strong: Typeface = resources.getFont(R.font.vara_mono_500)
    private val ink = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply { typeface = regular; fontFeatureSettings = "\"liga\" 0, \"calt\" 0" }
    private val fill = Paint()
    private var cw = 1f
    private var ch = 1f
    private var base = 0f
    private val side = 6 * resources.displayMetrics.density

    /** How far back one looks, in pixels: 0 is the present. */
    private var back = 0f
    private var seen = term.historySize
    private val scroller = OverScroller(context)
    private var flung = 0

    /** The selection's two ends (line, column), lines counted like [Terminal.line]. */
    private var from: Pair<Int, Int>? = null
    private var to: Pair<Int, Int>? = null
    private var selecting = false

    init {
        isFocusable = true
        isFocusableInTouchMode = true
        // A terminal reads left to right, also in Arabic.
        layoutDirection = LAYOUT_DIRECTION_LTR
        contentDescription = context.getString(R.string.lx_terminal)
        measureCell()
    }

    private fun measureCell() {
        ink.textSize = textSp * density
        ink.typeface = regular
        cw = ink.measureText("MMMMMMMMMM") / 10
        val m = ink.fontMetrics
        ch = ceil((m.descent - m.ascent) * 1.06f)
        base = -m.ascent + (ch - (m.descent - m.ascent)) / 2
    }

    private fun fit() {
        if (width <= 0 || height <= 0) return
        session.resize(((width - 2 * side) / cw).toInt(), (height / ch).toInt())
        back = 0f
        invalidate()
    }

    override fun onSizeChanged(w: Int, h: Int, ow: Int, oh: Int) = fit()

    override fun onAttachedToWindow() { super.onAttachedToWindow(); session.changed = { postInvalidateOnAnimation() }; postInvalidate() }
    override fun onDetachedFromWindow() { session.changed = {}; super.onDetachedFromWindow() }

    // ---- drawing ----

    override fun onDraw(canvas: Canvas) = term.read {
        val reversed = term.reversed
        // Only its own place: a view inside a Compose screen is not clipped, and would paint over the title above it.
        canvas.clipRect(0, 0, width, height)
        canvas.drawColor(if (reversed) colors.text else colors.ground)
        // Looking back stays where it was while new lines arrive.
        val now = term.historySize
        if (back > 0 && now != seen) back += (now - seen) * ch
        seen = now
        back = if (term.onAlt) 0f else back.coerceIn(0f, now * ch)
        val lines = (back / ch).toInt()
        val shift = back - lines * ch
        for (row in -1..term.rows) {
            val l = term.line(row - lines) ?: continue
            drawLine(canvas, l, row - lines, row * ch + shift, reversed)
        }
        if (term.cursorShown && back < ch && session.alive) drawCursor(canvas, term.y * ch + shift)
    }

    private fun drawLine(canvas: Canvas, l: Terminal.Line, index: Int, top: Float, reversed: Boolean) {
        val n = minOf(l.size, term.cols)
        var i = 0
        while (i < n) {
            var j = i + 1
            while (j < n && l.bg[j] == l.bg[i] && l.fg[j] == l.fg[i] && l.attrs[j] == l.attrs[i]) j++
            val inv = (l.attrs[i] and Terminal.INVERSE != 0) != reversed
            val b = if (inv) colors.of(l.fg[i], colors.text) else colors.of(l.bg[i], colors.ground)
            if (b != (if (reversed) colors.text else colors.ground)) { fill.color = b; canvas.drawRect(side + i * cw, top, side + j * cw + 0.5f, top + ch, fill) }
            i = j
        }
        val (a, z) = span()
        if (a != null && z != null && index in a.first..z.first) {
            fill.color = colors.select
            canvas.drawRect(side + (if (index == a.first) a.second else 0) * cw, top, side + (if (index == z.first) z.second + 1 else n) * cw, top + ch, fill)
        }
        i = 0
        while (i < n) {
            val c = l.chars[i]
            if (c == 0 || c == Terminal.WIDE_TAIL || c == ' '.code && l.attrs[i] and (Terminal.UNDERLINE or Terminal.STRIKE) == 0) { i++; continue }
            var j = i + 1
            val same = { k: Int -> l.fg[k] == l.fg[i] && l.bg[k] == l.bg[i] && l.attrs[k] == l.attrs[i] }
            val rtl = isRtl(c)
            if (rtl) {
                // A phrase in Arabic is drawn whole and joined, from the right end of its own cells.
                var k = j
                while (k < n && same(k) && (l.chars[k].let { isRtl(it) || it == ' '.code || it == 0x060C || it == '.'.code || it == ':'.code || it in 48..57 })) { if (isRtl(l.chars[k])) j = k + 1; k++ }
            } else if (c < 0x250 && l.marks == null) while (j < n && l.chars[j] in 32..0x24F && same(j)) j++
            else if (j < n && l.chars[j] == Terminal.WIDE_TAIL) j++
            drawRun(canvas, l, i, j, top, rtl, reversed)
            i = j
        }
    }

    private fun drawRun(canvas: Canvas, l: Terminal.Line, i: Int, j: Int, top: Float, rtl: Boolean, reversed: Boolean) {
        val at = l.attrs[i]
        if (at and Terminal.HIDDEN != 0) return
        val inv = (at and Terminal.INVERSE != 0) != reversed
        val under = if (inv) colors.of(l.fg[i], colors.text) else colors.of(l.bg[i], colors.ground)
        var c = if (inv) colors.of(l.bg[i], colors.ground) else colors.of(l.fg[i], colors.text)
        // Lines and blocks are drawings, in the colours the program chose.
        if (l.chars[i] !in 0x2500..0x259F) c = colors.legible(c, under)
        if (at and Terminal.DIM != 0) c = TermColors.blend(c, under, 0.4f)
        ink.color = c
        ink.typeface = if (at and Terminal.BOLD != 0) strong else regular
        ink.textSkewX = if (at and Terminal.ITALIC != 0) -0.2f else 0f
        ink.isUnderlineText = at and Terminal.UNDERLINE != 0
        ink.isStrikeThruText = at and Terminal.STRIKE != 0
        val s = l.text(i, j)
        val x = side + i * cw
        val room = (j - i) * cw
        // Plain letters all have the width of a cell; what comes from another font is made to fit its own.
        val plain = l.chars[i] < 0x250 && l.marks == null
        val w = if (plain) room else ink.measureText(s)
        if (w > room + 0.5f) ink.textScaleX = room / w
        val start = if (plain) x else if (rtl) x + room - minOf(w, room) else x + (room - minOf(w, room)) / 2
        canvas.drawTextRun(s, 0, s.length, 0, s.length, start, top + base, rtl, ink)
        ink.textScaleX = 1f
    }

    private fun drawCursor(canvas: Canvas, top: Float) {
        val x = side + term.x * cw
        fill.color = colors.cursor
        if (!isFocused) {
            fill.style = Paint.Style.STROKE; fill.strokeWidth = resources.displayMetrics.density
            canvas.drawRect(x + 1, top + 1, x + cw - 1, top + ch - 1, fill)
            fill.style = Paint.Style.FILL
            return
        }
        canvas.drawRect(x, top, x + cw, top + ch, fill)
        val l = term.line(term.y) ?: return
        val c = l.chars[term.x]
        if (c > 32) { ink.color = colors.ground; ink.typeface = regular; ink.textSkewX = 0f; ink.isUnderlineText = false; ink.isStrikeThruText = false; canvas.drawText(l.text(term.x, term.x + 1), x, top + base, ink) }
    }

    // ---- fingers ----

    private fun cell(e: MotionEvent): Pair<Int, Int> = Math.floor(((e.y - back % ch) / ch).toDouble()).toInt() - (back / ch).toInt() to ((e.x - side) / cw).toInt().coerceIn(0, term.cols - 1)

    /** Programs that ask for the mouse get the wheel; other full-screen programs get the arrows, as on a computer. */
    private fun turn(lines: Int, e: MotionEvent) {
        if (lines == 0) return
        val up = lines > 0
        repeat(minOf(abs(lines), 40)) {
            val (row, col) = cell(e)
            session.send(term.mouseEvent(if (up) 64 else 65, col, row, true) ?: Keys.of(if (up) Key.UP else Key.DOWN, appCursor = term.appCursor))
        }
    }

    private var rest = 0f
    private val scales = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        private var size = 0f
        override fun onScaleBegin(d: ScaleGestureDetector): Boolean { size = textSp; return true }
        override fun onScale(d: ScaleGestureDetector): Boolean { size *= d.scaleFactor; val r = Math.round(size * 2) / 2f; if (r != textSp) { textSp = r; onTextSize(textSp) }; return true }
    })
    private val touches = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onDown(e: MotionEvent): Boolean { scroller.forceFinished(true); rest = 0f; return true }
        override fun onScroll(first: MotionEvent?, e: MotionEvent, dx: Float, dy: Float): Boolean {
            if (selecting || scales.isInProgress) return true
            if (term.onAlt || term.mouse != 0) { rest -= dy; val n = (rest / ch).toInt(); rest -= n * ch; turn(n, e) }
            else { back = (back - dy).coerceIn(0f, term.historySize * ch); invalidate() }
            return true
        }
        override fun onFling(first: MotionEvent?, e: MotionEvent, vx: Float, vy: Float): Boolean {
            if (selecting || term.onAlt || term.mouse != 0) return true
            flung = 0
            scroller.fling(0, 0, 0, vy.toInt(), 0, 0, -1_000_000, 1_000_000)
            postInvalidateOnAnimation()
            return true
        }
        override fun onSingleTapUp(e: MotionEvent): Boolean {
            if (from != null) { clearSelection(); return true }
            val (row, col) = cell(e)
            val press = if (back == 0f) term.mouseEvent(0, col, row, true) else null
            if (press != null) { session.send(press); term.mouseEvent(0, col, row, false)?.let(session::send) }
            keyboard()
            performClick()
            return true
        }
        override fun onLongPress(e: MotionEvent) {
            val (row, col) = cell(e)
            performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
            // The word under the finger, then as far as the finger goes.
            val l = term.line(row)
            var a = col; var b = col
            if (l != null && col < l.size && l.chars[col] > 32) { while (a > 0 && l.chars[a - 1].let { it > 32 || it == Terminal.WIDE_TAIL }) a--; while (b < l.size - 1 && l.chars[b + 1].let { it > 32 || it == Terminal.WIDE_TAIL }) b++ }
            from = row to a; to = row to b; selecting = true
            onSelection(true); invalidate()
        }
    })

    @SuppressLint("ClickableViewAccessibility") // performClick is called for a tap (onSingleTapUp)
    override fun onTouchEvent(e: MotionEvent): Boolean {
        parent?.requestDisallowInterceptTouchEvent(true)
        scales.onTouchEvent(e)
        if (selecting) {
            if (e.actionMasked == MotionEvent.ACTION_MOVE) { to = cell(e); invalidate() }
            if (e.actionMasked == MotionEvent.ACTION_UP || e.actionMasked == MotionEvent.ACTION_CANCEL) selecting = false
        }
        touches.onTouchEvent(e)
        return true
    }

    override fun computeScroll() {
        if (!scroller.computeScrollOffset()) return
        val d = scroller.currY - flung
        flung = scroller.currY
        back = (back + d).coerceIn(0f, term.historySize * ch)
        if (back == 0f && d < 0) scroller.forceFinished(true)
        postInvalidateOnAnimation()
    }

    // ---- selection ----

    private fun span(): Pair<Pair<Int, Int>?, Pair<Int, Int>?> {
        val a = from ?: return null to null
        val b = to ?: return null to null
        return if (a.first < b.first || a.first == b.first && a.second <= b.second) a to b else b to a
    }

    fun selected(): String { val (a, b) = span(); return if (a == null || b == null) "" else term.text(a.first, a.second, b.first, b.second) }
    fun clearSelection() { from = null; to = null; selecting = false; onSelection(false); invalidate() }

    // ---- typing ----

    fun keyboard() {
        requestFocus()
        context.getSystemService(InputMethodManager::class.java)?.showSoftInput(this, 0)
    }

    private fun present() { if (back != 0f) { back = 0f; invalidate() } }

    fun type(text: String) { present(); session.send(mods.take { c, a -> Keys.text(text, c, a) }) }
    fun press(k: Key, ctrl: Boolean = false, alt: Boolean = false, shift: Boolean = false) {
        present()
        session.send(mods.take { c, a -> Keys.of(k, ctrl || c, alt || a, shift, term.appCursor) })
    }
    fun paste(text: String) { present(); session.send(Keys.paste(text, term.bracketedPaste)) }

    override fun onCheckIsTextEditor() = true

    override fun onCreateInputConnection(out: EditorInfo): InputConnection {
        // No suggestions and no corrections: a command is taken as it is typed. Every letter arrives at once.
        out.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        out.imeOptions = EditorInfo.IME_FLAG_NO_FULLSCREEN or EditorInfo.IME_FLAG_NO_EXTRACT_UI or EditorInfo.IME_ACTION_NONE
        return object : BaseInputConnection(this, true) {
            /** Some keyboards hold a word until it is finished: it goes to the program then. */
            private fun flush(): Boolean { val e = editable ?: return true; if (e.isNotEmpty()) { val s = e.toString(); e.clear(); type(s) }; return true }
            override fun commitText(text: CharSequence?, at: Int): Boolean { super.commitText(text, at); return flush() }
            override fun finishComposingText(): Boolean { super.finishComposingText(); return flush() }
            override fun deleteSurroundingText(before: Int, after: Int): Boolean {
                if (!editable.isNullOrEmpty()) return super.deleteSurroundingText(before, after)
                repeat(before.coerceAtMost(200)) { press(Key.BACKSPACE) }
                repeat(after.coerceAtMost(200)) { press(Key.DELETE) }
                return true
            }
            override fun performEditorAction(a: Int): Boolean { press(Key.ENTER); return true }
        }
    }

    override fun onKeyDown(code: Int, e: KeyEvent): Boolean {
        val k = when (code) {
            KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> Key.ENTER
            KeyEvent.KEYCODE_DEL -> Key.BACKSPACE
            KeyEvent.KEYCODE_FORWARD_DEL -> Key.DELETE
            KeyEvent.KEYCODE_TAB -> Key.TAB
            KeyEvent.KEYCODE_ESCAPE -> Key.ESC
            KeyEvent.KEYCODE_DPAD_UP -> Key.UP
            KeyEvent.KEYCODE_DPAD_DOWN -> Key.DOWN
            KeyEvent.KEYCODE_DPAD_LEFT -> Key.LEFT
            KeyEvent.KEYCODE_DPAD_RIGHT -> Key.RIGHT
            KeyEvent.KEYCODE_MOVE_HOME -> Key.HOME
            KeyEvent.KEYCODE_MOVE_END -> Key.END
            KeyEvent.KEYCODE_PAGE_UP -> Key.PAGE_UP
            KeyEvent.KEYCODE_PAGE_DOWN -> Key.PAGE_DOWN
            KeyEvent.KEYCODE_INSERT -> Key.INSERT
            in KeyEvent.KEYCODE_F1..KeyEvent.KEYCODE_F12 -> Key.entries[Key.F1.ordinal + code - KeyEvent.KEYCODE_F1]
            else -> null
        }
        if (k != null) { press(k, e.isCtrlPressed, e.isAltPressed, e.isShiftPressed); return true }
        if (code == KeyEvent.KEYCODE_BACK || e.isSystem) return super.onKeyDown(code, e)
        val c = e.getUnicodeChar(e.metaState and (KeyEvent.META_CTRL_MASK or KeyEvent.META_ALT_MASK).inv())
        if (c == 0 || c and android.view.KeyCharacterMap.COMBINING_ACCENT != 0) return super.onKeyDown(code, e)
        present()
        session.send(mods.take { ctrl, alt -> Keys.text(String(Character.toChars(c)), ctrl || e.isCtrlPressed, alt || e.isAltPressed) })
        return true
    }

    companion object {
        private fun isRtl(c: Int) = c in 0x590..0x8FF || c in 0xFB1D..0xFDFF || c in 0xFE70..0xFEFC
    }
}
