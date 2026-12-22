package io.github.lahkiri.vara.mobile.term

/**
 * The screen of a terminal: the bytes a program writes go in, a grid of characters comes out. It speaks what
 * "xterm-256color" promises (cursor movement, colours, scrolling regions, the second screen of vim, htop and less,
 * mouse, bracketed paste), so ordinary programs run as on a computer. Pure: no Android, tested on recordings of real
 * programs whose screens tmux drew as well (TerminalTest).
 *
 * One thread feeds it while another draws: every public call holds the lock.
 */
class Terminal(cols: Int, rows: Int, private val reply: (String) -> Unit = {}) {
    /** One line of the grid. A character two cells wide keeps [WIDE_TAIL] in its second cell. */
    class Line(val size: Int) {
        val chars = IntArray(size)
        val fg = IntArray(size) { DEFAULT }
        val bg = IntArray(size) { DEFAULT }
        val attrs = IntArray(size)
        /** Accents and joiners that belong to a cell, by column. */
        var marks: HashMap<Int, String>? = null
        /** The text went on in the next line only because this one was full. */
        var wrapped = false

        fun blank(from: Int, to: Int, back: Int) {
            for (i in maxOf(0, from) until minOf(size, to)) { chars[i] = 0; fg[i] = DEFAULT; bg[i] = back; attrs[i] = 0; marks?.remove(i) }
        }

        fun copyCell(from: Line, i: Int, to: Int) {
            chars[to] = from.chars[i]; fg[to] = from.fg[i]; bg[to] = from.bg[i]; attrs[to] = from.attrs[i]
            val m = from.marks?.get(i)
            if (m != null) (marks ?: HashMap<Int, String>().also { marks = it })[to] = m else marks?.remove(to)
        }

        /** The last cell that holds something, plus one. */
        fun used(): Int { var n = size; while (n > 0 && chars[n - 1] == 0) n--; return n }

        fun text(from: Int = 0, to: Int = size): String = buildString {
            for (i in from until minOf(to, size)) {
                val c = chars[i]
                if (c == WIDE_TAIL) continue
                if (c == 0) append(' ') else appendCodePoint(c)
                marks?.get(i)?.let(::append)
            }
        }
    }

    var cols = cols; private set
    var rows = rows; private set
    /** Grows with every change, so a view knows when to draw. */
    @Volatile var version = 0L; private set
    var title = ""; private set
    var bell = 0; private set

    private var main = Array(rows) { Line(cols) }
    private var alt = Array(rows) { Line(cols) }
    private var screen = main
    private val history = ArrayDeque<Line>()

    var x = 0; private set
    var y = 0; private set
    /** The last column was written: the next character starts the next line. */
    private var wrapNext = false
    private var top = 0
    private var bottom = rows - 1
    private var tabs = tabStops(cols)

    private var fg = DEFAULT
    private var bg = DEFAULT
    private var attrs = 0
    private var last = 0

    private class Saved(val x: Int, val y: Int, val fg: Int, val bg: Int, val attrs: Int, val origin: Boolean, val g0: Boolean, val g1: Boolean, val shift: Boolean, val wrapNext: Boolean)
    private var savedMain: Saved? = null
    private var savedAlt: Saved? = null

    private var origin = false
    private var autowrap = true
    private var insert = false
    private var newline = false
    /** Line-drawing characters in place of small letters, for the two character sets. */
    private var g0 = false
    private var g1 = false
    private var shift = false

    var cursorShown = true; private set
    /** Arrow keys are sent the way full-screen programs ask for. */
    var appCursor = false; private set
    var appKeypad = false; private set
    var reversed = false; private set
    var bracketedPaste = false; private set
    /** 0 none, 1000 presses, 1002 drags too, 1003 every movement. */
    var mouse = 0; private set
    private var mouseSgr = false
    val onAlt: Boolean get() = screen === alt
    val historySize: Int get() = synchronized(this) { history.size }

    // ---- what a view reads ----

    /** Line [i]: 0 is the top of the screen, negative numbers go back into what scrolled away. */
    fun line(i: Int): Line? = synchronized(this) { if (i >= 0) screen.getOrNull(i) else if (onAlt) null else history.getOrNull(history.size + i) }

    fun <T> read(block: () -> T): T = synchronized(this) { block() }

    /** The screen as plain lines, for tests and for reading aloud. */
    fun text(): String = synchronized(this) { screen.joinToString("\n") { it.text().trimEnd() } }

    /** The words between two points, as one would copy them: lines that only wrapped are joined. */
    fun text(fromLine: Int, fromCol: Int, toLine: Int, toCol: Int): String = synchronized(this) {
        buildString {
            for (i in fromLine..toLine) {
                val l = line(i) ?: continue
                val a = if (i == fromLine) fromCol else 0
                val b = if (i == toLine) minOf(toCol + 1, l.size) else l.size
                val s = l.text(a, b)
                if (i == toLine) append(s.trimEnd()) else if (l.wrapped) append(s) else append(s.trimEnd()).append('\n')
            }
        }
    }

    // ---- bytes to characters ----

    private var need = 0
    private var code = 0
    private var least = 0

    fun feed(bytes: ByteArray, from: Int = 0, length: Int = bytes.size) = synchronized(this) {
        for (i in from until from + length) byte(bytes[i].toInt() and 0xFF)
        version++
    }

    fun feed(s: String) = feed(s.toByteArray(Charsets.UTF_8))

    private fun byte(b: Int) {
        if (need > 0) {
            if (b and 0xC0 == 0x80) {
                code = (code shl 6) or (b and 0x3F)
                if (--need == 0) char(if (code < least || code > 0x10FFFF || code in 0xD800..0xDFFF) 0xFFFD else code)
                return
            }
            need = 0
            char(0xFFFD)
        }
        when {
            b < 0x80 -> char(b)
            b in 0xC2..0xDF -> { need = 1; code = b and 0x1F; least = 0x80 }
            b in 0xE0..0xEF -> { need = 2; code = b and 0x0F; least = 0x800 }
            b in 0xF0..0xF4 -> { need = 3; code = b and 0x07; least = 0x10000 }
            else -> char(0xFFFD)
        }
    }

    // ---- characters to actions ----

    private enum class State { GROUND, ESC, CHARSET, HASH, SKIP, CSI, OSC, OSC_ESC, STRING, STRING_ESC }
    private var state = State.GROUND
    private var charsetSlot = 0
    private val params = ArrayList<IntArray>()
    private val number = StringBuilder()
    private var prefix = 0
    private var middle = 0
    private val osc = StringBuilder()

    private fun char(c: Int) {
        when (state) {
            State.OSC -> { if (c == 7) endOsc() else if (c == 0x1B) state = State.OSC_ESC else if (c == 0x18 || c == 0x1A) state = State.GROUND else if (osc.length < 4096) osc.appendCodePoint(c); return }
            State.OSC_ESC -> { endOsc(); if (c != '\\'.code) { state = State.ESC; escape(c) }; return }
            State.STRING -> { if (c == 0x1B) state = State.STRING_ESC else if (c == 0x18 || c == 0x1A || c == 7) state = State.GROUND; return }
            State.STRING_ESC -> { state = State.GROUND; if (c != '\\'.code) { state = State.ESC; escape(c) }; return }
            else -> Unit
        }
        if (c < 0x20) return control(c)
        if (c == 0x7F) return
        when (state) {
            State.GROUND -> if (c !in 0x80..0x9F) put(c)
            State.ESC -> escape(c)
            State.CHARSET -> { val draw = c == '0'.code; if (charsetSlot == 0) g0 = draw else if (charsetSlot == 1) g1 = draw; state = State.GROUND }
            State.HASH -> { if (c == '8'.code) { for (l in screen) for (i in 0 until l.size) { l.blank(i, i + 1, DEFAULT); l.chars[i] = 'E'.code } }; state = State.GROUND }
            State.SKIP -> state = State.GROUND
            State.CSI -> csi(c)
            else -> Unit
        }
    }

    private fun control(c: Int) {
        when (c) {
            7 -> bell++
            8 -> { if (x > 0) x--; wrapNext = false }
            9 -> { x = nextTab(x); wrapNext = false }
            10, 11, 12 -> { index(); if (newline) x = 0; wrapNext = false }
            13 -> { x = 0; wrapNext = false }
            14 -> shift = true
            15 -> shift = false
            0x18, 0x1A -> state = State.GROUND
            0x1B -> state = State.ESC
        }
    }

    private fun escape(c: Int) {
        state = State.GROUND
        when (c.toChar()) {
            '[' -> { state = State.CSI; params.clear(); number.setLength(0); prefix = 0; middle = 0 }
            ']' -> { state = State.OSC; osc.setLength(0) }
            'P', 'X', '^', '_' -> state = State.STRING
            '(' -> { charsetSlot = 0; state = State.CHARSET }
            ')' -> { charsetSlot = 1; state = State.CHARSET }
            '*', '+', '-', '.', '/' -> { charsetSlot = 2; state = State.CHARSET }
            '#' -> state = State.HASH
            '%', ' ' -> state = State.SKIP
            '7' -> save()
            '8' -> restore()
            'D' -> { index(); wrapNext = false }
            'E' -> { index(); x = 0; wrapNext = false }
            'M' -> { if (y == top) scrollDown(1) else if (y > 0) y--; wrapNext = false }
            'H' -> tabs[x] = true
            'c' -> reset()
            '=' -> appKeypad = true
            '>' -> appKeypad = false
        }
    }

    private fun endOsc() {
        state = State.GROUND
        val kind = osc.toString().substringBefore(';', "")
        val value = osc.toString().substringAfter(';', "")
        when (kind) {
            "0", "2" -> title = value.take(200)
            // Programs ask what the background is, to choose colours that can be read on it.
            "10" -> if (value == "?") reply("\u001b]10;rgb:ecec/eded/eeee\u001b\\")
            "11" -> if (value == "?") reply("\u001b]11;rgb:0e0e/0f0f/1010\u001b\\")
        }
    }

    private fun csi(c: Int) {
        when (c) {
            in '0'.code..'9'.code, ':'.code -> { if (number.length < 40) number.append(c.toChar()); return }
            ';'.code -> { endParam(); return }
            in '<'.code..'?'.code -> { prefix = c; return }
            in 0x20..0x2F -> { middle = c; return }
        }
        if (number.isNotEmpty() || params.isNotEmpty()) endParam()
        state = State.GROUND
        if (c in 0x40..0x7E) run(c.toChar())
    }

    private fun endParam() {
        if (params.size < 32) params += number.split(':').map { it.toIntOrNull()?.coerceAtMost(9999) ?: -1 }.toIntArray()
        number.setLength(0)
    }

    /** Parameter [i], or [other] when it is missing or zero. */
    private fun p(i: Int, other: Int = 1): Int = params.getOrNull(i)?.get(0)?.takeIf { it > 0 } ?: other
    private fun raw(i: Int): Int = params.getOrNull(i)?.get(0)?.coerceAtLeast(0) ?: 0

    private fun run(f: Char) {
        if (prefix == '?'.code) {
            when (f) {
                'h' -> for (m in params) mode(m[0], true)
                'l' -> for (m in params) mode(m[0], false)
                'n' -> if (raw(0) == 6) reply("\u001b[?${y + 1};${x + 1}R")
                'J' -> eraseScreen(raw(0))
                'K' -> eraseLine(raw(0))
                'p' -> if (middle == '$'.code) reply("\u001b[?${raw(0)};${asked(raw(0))}\$y")
            }
            return
        }
        if (prefix == '>'.code) { if (f == 'c') reply("\u001b[>41;354;0c"); return }
        if (prefix != 0) return
        if (middle != 0) {
            if (middle == '!'.code && f == 'p') soften()
            return
        }
        // After the last column is written the cursor stands past the line: erasing to its end takes nothing away.
        if (f !in "mbhlnctKJ") wrapNext = false
        when (f) {
            '@' -> insertCells(p(0))
            'A' -> y = maxOf(if (y >= top) top else 0, y - p(0))
            'B', 'e' -> y = minOf(if (y <= bottom) bottom else rows - 1, y + p(0))
            'C', 'a' -> x = minOf(cols - 1, x + p(0))
            'D' -> x = maxOf(0, x - p(0))
            'E' -> { y = minOf(if (y <= bottom) bottom else rows - 1, y + p(0)); x = 0 }
            'F' -> { y = maxOf(if (y >= top) top else 0, y - p(0)); x = 0 }
            'G', '`' -> x = (p(0) - 1).coerceIn(0, cols - 1)
            'H', 'f' -> goto(p(0) - 1, p(1) - 1)
            'I' -> repeat(p(0).coerceAtMost(cols)) { x = nextTab(x) }
            'J' -> eraseScreen(raw(0))
            'K' -> eraseLine(raw(0))
            'L' -> if (y in top..bottom) { shiftDown(y, p(0)); x = 0 }
            'M' -> if (y in top..bottom) { shiftUp(y, p(0), false); x = 0 }
            'P' -> deleteCells(p(0))
            'S' -> shiftUp(top, p(0), top == 0 && !onAlt)
            'T' -> if (params.size <= 1) scrollDown(p(0))
            'X' -> { cutWide(x); cutWide(x + p(0)); screen[y].blank(x, x + p(0), bg) }
            'Z' -> repeat(p(0).coerceAtMost(cols)) { x = previousTab(x) }
            'b' -> if (last != 0) repeat(p(0).coerceAtMost(cols * rows)) { put(last) }
            'c' -> if (raw(0) == 0) reply("\u001b[?62;22c")
            'd' -> goto(p(0) - 1, x)
            'g' -> if (raw(0) == 0) tabs[x] = false else if (raw(0) == 3) tabs.fill(false)
            'h' -> for (m in params) if (m[0] == 4) insert = true else if (m[0] == 20) newline = true
            'l' -> for (m in params) if (m[0] == 4) insert = false else if (m[0] == 20) newline = false
            'm' -> style()
            'n' -> if (raw(0) == 5) reply("\u001b[0n") else if (raw(0) == 6) reply("\u001b[${(if (origin) y - top else y) + 1};${x + 1}R")
            'r' -> {
                val a = p(0) - 1
                val b = (params.getOrNull(1)?.get(0)?.takeIf { it > 0 } ?: rows).coerceAtMost(rows) - 1
                if (a < b) { top = a; bottom = b; goto(0, 0) }
            }
            's' -> save()
            'u' -> restore()
            't' -> if (raw(0) == 18) reply("\u001b[8;$rows;${cols}t")
        }
    }

    private fun asked(m: Int): Int {
        val on = when (m) { 1 -> appCursor; 6 -> origin; 7 -> autowrap; 25 -> cursorShown; 1000, 1002, 1003 -> mouse == m; 1006 -> mouseSgr; 1049, 47, 1047 -> onAlt; 2004 -> bracketedPaste; else -> return 0 }
        return if (on) 1 else 2
    }

    private fun mode(m: Int, on: Boolean) {
        when (m) {
            1 -> appCursor = on
            5 -> reversed = on
            6 -> { origin = on; goto(0, 0) }
            7 -> { autowrap = on; if (!on) wrapNext = false }
            25 -> cursorShown = on
            47, 1047 -> second(on, clear = m == 1047)
            1048 -> if (on) save() else restore()
            1049 -> if (on) { save(); second(true, clear = true) } else { second(false, clear = false); restore() }
            1000, 1002, 1003 -> mouse = if (on) m else 0
            1006 -> mouseSgr = on
            2004 -> bracketedPaste = on
        }
    }

    private fun second(on: Boolean, clear: Boolean) {
        if (on) { screen = alt; if (clear) for (l in alt) { l.blank(0, cols, DEFAULT); l.wrapped = false } } else screen = main
        wrapNext = false
    }

    /** Colours and weights. Truecolour comes as 38;2;r;g;b and as 38:2::r:g:b. */
    private fun style() {
        if (params.isEmpty()) { fg = DEFAULT; bg = DEFAULT; attrs = 0; return }
        var i = 0
        while (i < params.size) {
            val g = params[i]
            when (val n = maxOf(0, g[0])) {
                0 -> { fg = DEFAULT; bg = DEFAULT; attrs = 0 }
                1 -> attrs = attrs or BOLD
                2 -> attrs = attrs or DIM
                3 -> attrs = attrs or ITALIC
                4 -> attrs = if (g.getOrElse(1) { 1 } == 0) attrs and UNDERLINE.inv() else attrs or UNDERLINE
                5, 6 -> attrs = attrs or BLINK
                7 -> attrs = attrs or INVERSE
                8 -> attrs = attrs or HIDDEN
                9 -> attrs = attrs or STRIKE
                21 -> attrs = attrs or UNDERLINE
                22 -> attrs = attrs and (BOLD or DIM).inv()
                23 -> attrs = attrs and ITALIC.inv()
                24 -> attrs = attrs and UNDERLINE.inv()
                25 -> attrs = attrs and BLINK.inv()
                27 -> attrs = attrs and INVERSE.inv()
                28 -> attrs = attrs and HIDDEN.inv()
                29 -> attrs = attrs and STRIKE.inv()
                in 30..37 -> fg = n - 30
                39 -> fg = DEFAULT
                in 40..47 -> bg = n - 40
                49 -> bg = DEFAULT
                in 90..97 -> fg = n - 82
                in 100..107 -> bg = n - 92
                38, 48, 58 -> {
                    val c: Int?
                    if (g.size > 1) {
                        c = if (g[1] == 5) g.getOrNull(2)?.takeIf { it in 0..255 } else if (g[1] == 2 && g.size >= 5) rgb(g[g.size - 3], g[g.size - 2], g[g.size - 1]) else null
                    } else if (raw(i + 1) == 5) { c = raw(i + 2).takeIf { it <= 255 }; i += 2 }
                    else if (raw(i + 1) == 2) { c = rgb(raw(i + 2), raw(i + 3), raw(i + 4)); i += 4 }
                    else c = null
                    if (c != null) if (n == 38) fg = c else if (n == 48) bg = c
                }
            }
            i++
        }
    }

    // ---- the grid ----

    private fun put(code: Int) {
        val c = if ((if (shift) g1 else g0) && code in 0x60..0x7E) DRAWING[code - 0x60].code else code
        val w = widthOf(c)
        if (w == 0) return mark(c)
        if (wrapNext && autowrap) { screen[y].wrapped = true; x = 0; index() }
        wrapNext = false
        if (w == 2 && x == cols - 1) {
            if (!autowrap || cols < 2) return
            screen[y].blank(x, cols, bg); screen[y].wrapped = true; x = 0; index()
        }
        if (insert) insertCells(w)
        val l = screen[y]
        cutWide(x); if (x + w < cols) cutWide(x + w)
        l.blank(x, x + w, bg)
        l.chars[x] = c; l.fg[x] = fg; l.attrs[x] = attrs
        if (w == 2) { l.chars[x + 1] = WIDE_TAIL; l.fg[x + 1] = fg; l.attrs[x + 1] = attrs }
        last = code
        x += w
        if (x >= cols) { x = cols - 1; wrapNext = autowrap }
    }

    /** An accent or joiner goes on the character before it. */
    private fun mark(c: Int) {
        var at = if (wrapNext) x else x - 1
        if (at < 0) return
        val l = screen[y]
        if (l.chars[at] == WIDE_TAIL && at > 0) at--
        if (l.chars[at] == 0) return
        val m = l.marks ?: HashMap<Int, String>().also { l.marks = it }
        val had = m[at] ?: ""
        if (had.length < 16) m[at] = had + String(Character.toChars(c))
    }

    /** Half of a wide character cannot stay when the other half goes. */
    private fun cutWide(at: Int) {
        val l = screen[y]
        if (at in 1 until l.size && l.chars[at] == WIDE_TAIL) { l.blank(at - 1, at + 1, l.bg[at - 1]) }
    }

    private fun goto(row: Int, col: Int) {
        y = if (origin) (row + top).coerceIn(top, bottom) else row.coerceIn(0, rows - 1)
        x = col.coerceIn(0, cols - 1)
        wrapNext = false
    }

    private fun index() { if (y == bottom) shiftUp(top, 1, top == 0 && !onAlt) else if (y < rows - 1) y++ }

    private fun scrollDown(n: Int) = shiftDown(top, n)

    /** Lines from [from] to the bottom of the region move up by [n]; what leaves the top may be [kept]. */
    private fun shiftUp(from: Int, n: Int, kept: Boolean) {
        val k = n.coerceAtMost(bottom - from + 1)
        for (i in 0 until k) if (kept) { history.addLast(screen[from + i]); if (history.size > HISTORY) history.removeFirst() }
        for (i in from..bottom - k) screen[i] = screen[i + k]
        for (i in bottom - k + 1..bottom) screen[i] = Line(cols).also { it.blank(0, cols, bg) }
    }

    private fun shiftDown(from: Int, n: Int) {
        val k = n.coerceAtMost(bottom - from + 1)
        for (i in bottom downTo from + k) screen[i] = screen[i - k]
        for (i in from until from + k) screen[i] = Line(cols).also { it.blank(0, cols, bg) }
    }

    private fun insertCells(n: Int) {
        val l = screen[y]
        cutWide(x)
        for (i in cols - 1 downTo x + n) l.copyCell(l, i - n, i)
        l.blank(x, x + n, bg)
        if (l.chars[cols - 1] != WIDE_TAIL && widthOf(l.chars[cols - 1]) == 2) l.blank(cols - 1, cols, bg)
    }

    private fun deleteCells(n: Int) {
        val l = screen[y]
        cutWide(x); cutWide(x + n)
        for (i in x until cols - n) l.copyCell(l, i + n, i)
        l.blank(maxOf(x, cols - n), cols, bg)
    }

    private fun eraseLine(how: Int) {
        val l = screen[y]
        when (how) { 0 -> { if (!wrapNext) { cutWide(x); l.blank(x, cols, bg) }; l.wrapped = false }; 1 -> { cutWide(x + 1); l.blank(0, x + 1, bg) }; 2 -> { l.blank(0, cols, bg); l.wrapped = false } }
    }

    private fun eraseScreen(how: Int) {
        when (how) {
            0 -> { eraseLine(0); for (i in y + 1 until rows) wipe(i) }
            1 -> { for (i in 0 until y) wipe(i); eraseLine(1) }
            2 -> for (i in 0 until rows) wipe(i)
            3 -> history.clear()
        }
    }

    private fun wipe(i: Int) { screen[i].blank(0, cols, bg); screen[i].wrapped = false }

    private fun save() {
        val s = Saved(x, y, fg, bg, attrs, origin, g0, g1, shift, wrapNext)
        if (onAlt) savedAlt = s else savedMain = s
    }

    private fun restore() {
        val s = (if (onAlt) savedAlt else savedMain) ?: Saved(0, 0, DEFAULT, DEFAULT, 0, false, false, false, false, false)
        x = s.x.coerceAtMost(cols - 1); y = s.y.coerceAtMost(rows - 1)
        fg = s.fg; bg = s.bg; attrs = s.attrs; origin = s.origin; g0 = s.g0; g1 = s.g1; shift = s.shift; wrapNext = s.wrapNext
    }

    private fun soften() {
        origin = false; autowrap = true; insert = false; cursorShown = true; appCursor = false; appKeypad = false
        top = 0; bottom = rows - 1; fg = DEFAULT; bg = DEFAULT; attrs = 0; g0 = false; g1 = false; shift = false; wrapNext = false
    }

    private fun reset() {
        soften()
        newline = false; reversed = false; bracketedPaste = false; mouse = 0; mouseSgr = false
        screen = main
        for (l in main) { l.blank(0, cols, DEFAULT); l.wrapped = false }
        for (l in alt) { l.blank(0, cols, DEFAULT); l.wrapped = false }
        tabs = tabStops(cols)
        savedMain = null; savedAlt = null
        x = 0; y = 0
    }

    /** Empty the screen and what scrolled away, the prompt's line kept at the top. */
    fun clear() = synchronized(this) {
        history.clear()
        if (!onAlt) {
            val keep = main[y]
            for (i in main.indices) main[i] = Line(cols)
            main[0] = keep; y = 0
        }
        version++
    }

    private fun nextTab(from: Int): Int { for (i in from + 1 until cols) if (tabs[i]) return i; return cols - 1 }
    private fun previousTab(from: Int): Int { for (i in from - 1 downTo 0) if (tabs[i]) return i; return 0 }

    // ---- a new size ----

    /**
     * The keyboard opened, the phone was turned or the letters changed size. Lines that only wrapped are wrapped again
     * at the new width, so nothing is cut; the second screen is redrawn by its program.
     */
    fun resize(newCols: Int, newRows: Int) = synchronized(this) {
        if (newCols == cols && newRows == rows || newCols < 2 || newRows < 2) return@synchronized
        val mainY = if (onAlt) (savedMain?.y ?: 0) else y
        val mainX = if (onAlt) (savedMain?.x ?: 0) else if (wrapNext) x + 1 else x
        val (cx, cy) = rewrap(newCols, newRows, mainX, mainY)
        alt = Array(newRows) { i -> Line(newCols).also { n -> alt.getOrNull(i)?.let { o -> for (c in 0 until minOf(o.size, newCols)) n.copyCell(o, c, c) } } }
        val wasAlt = onAlt
        cols = newCols; rows = newRows
        top = 0; bottom = newRows - 1
        tabs = tabStops(newCols)
        if (wasAlt) {
            screen = alt
            savedMain = savedMain?.let { Saved(cx.coerceAtMost(newCols - 1), cy, it.fg, it.bg, it.attrs, it.origin, it.g0, it.g1, it.shift, false) }
            x = x.coerceAtMost(newCols - 1); y = y.coerceAtMost(newRows - 1)
        } else { screen = main; x = cx.coerceAtMost(newCols - 1); y = cy }
        wrapNext = false
        version++
    }

    private fun rewrap(newCols: Int, newRows: Int, cx: Int, cy: Int): Pair<Int, Int> {
        var last = rows - 1
        while (last > cy && main[last].used() == 0) last--
        val old = history.toList() + main.take(last + 1)
        val at = history.size + cy
        val out = ArrayList<Line>()
        var nx = 0
        var ny = 0
        var i = 0
        while (i < old.size) {
            // One line as it was written: every piece of it that wrapped, and the last one.
            var end = i
            while (end < old.size - 1 && old[end].wrapped) end++
            var line = Line(newCols)
            var col = 0
            for (j in i..end) {
                val l = old[j]
                val n = maxOf(if (j < end) l.size else l.used(), if (j == at) minOf(cx, l.size) else 0)
                for (c in 0 until n) {
                    if (l.chars[c] == WIDE_TAIL) continue
                    val w = if (c + 1 < l.size && l.chars[c + 1] == WIDE_TAIL) 2 else 1
                    // The last cell stays empty when a wide character did not fit in it: it is no part of the text.
                    if (j < end && c == l.size - 1 && l.chars[c] == 0 && old[j + 1].let { it.size > 1 && it.chars[1] == WIDE_TAIL }) continue
                    if (col + w > newCols) { line.wrapped = true; out += line; line = Line(newCols); col = 0 }
                    if (j == at && c == cx) { nx = col; ny = out.size }
                    line.copyCell(l, c, col)
                    if (w == 2) line.copyCell(l, c + 1, col + 1)
                    col += w
                }
                if (j == at && cx >= n) { if (col >= newCols) { nx = newCols - 1; ny = out.size } else { nx = col; ny = out.size } }
            }
            out += line
            i = end + 1
        }
        // The screen shows the end of it, and never less than the line the cursor is in.
        val first = maxOf(0, minOf(out.size - newRows, ny))
        history.clear()
        for (j in maxOf(0, first - HISTORY) until first) history.addLast(out[j])
        main = Array(newRows) { j -> out.getOrNull(first + j) ?: Line(newCols) }
        return nx to ny - first
    }

    // ---- the mouse, for programs that ask for it ----

    /** A press, release or wheel turn at a cell, as the program asked to hear it; null when it did not ask. */
    fun mouseEvent(button: Int, col: Int, row: Int, press: Boolean): String? {
        if (mouse == 0) return null
        val cx = col.coerceIn(0, cols - 1) + 1
        val cy = row.coerceIn(0, rows - 1) + 1
        if (mouseSgr) return "\u001b[<$button;$cx;$cy${if (press) 'M' else 'm'}"
        if (cx > 223 || cy > 223) return null
        return "\u001b[M" + (32 + if (press) button else 3).toChar() + (32 + cx).toChar() + (32 + cy).toChar()
    }

    companion object {
        const val DEFAULT = -1
        const val WIDE_TAIL = -1
        const val TRUE = 0x1000000
        const val HISTORY = 4000
        const val BOLD = 1
        const val DIM = 2
        const val ITALIC = 4
        const val UNDERLINE = 8
        const val BLINK = 16
        const val INVERSE = 32
        const val HIDDEN = 64
        const val STRIKE = 128
        private const val DRAWING = "◆▒␉␌␍␊°±␤␋┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·"

        private fun tabStops(cols: Int) = BooleanArray(cols) { it > 0 && it % 8 == 0 }
        private fun rgb(r: Int, g: Int, b: Int) = TRUE or (r.coerceIn(0, 255) shl 16) or (g.coerceIn(0, 255) shl 8) or b.coerceIn(0, 255)

        /** How many cells a character takes: 0 for accents and joiners, 2 for East Asian and emoji, else 1. */
        fun widthOf(c: Int): Int {
            if (c < 0x300) return if (c == 0xAD) 1 else 1
            when (Character.getType(c)) {
                Character.NON_SPACING_MARK.toInt(), Character.ENCLOSING_MARK.toInt() -> return 0
                Character.FORMAT.toInt() -> return if (c in 0x600..0x605 || c == 0x6DD) 1 else 0
            }
            if (c in 0x1160..0x11FF) return 0
            return if (WIDE.any { c in it }) 2 else 1
        }

        private val WIDE = listOf(
            0x1100..0x115F, 0x231A..0x231B, 0x2329..0x232A, 0x23E9..0x23EC, 0x23F0..0x23F0, 0x23F3..0x23F3, 0x25FD..0x25FE, 0x2614..0x2615, 0x2648..0x2653, 0x267F..0x267F, 0x2693..0x2693,
            0x26A1..0x26A1, 0x26AA..0x26AB, 0x26BD..0x26BE, 0x26C4..0x26C5, 0x26CE..0x26CE, 0x26D4..0x26D4, 0x26EA..0x26EA, 0x26F2..0x26F3, 0x26F5..0x26F5, 0x26FA..0x26FA, 0x26FD..0x26FD,
            0x2705..0x2705, 0x270A..0x270B, 0x2728..0x2728, 0x274C..0x274C, 0x274E..0x274E, 0x2753..0x2755, 0x2757..0x2757, 0x2795..0x2797, 0x27B0..0x27B0, 0x27BF..0x27BF, 0x2B1B..0x2B1C, 0x2B50..0x2B50, 0x2B55..0x2B55,
            0x2E80..0x303E, 0x3041..0x33FF, 0x3400..0x4DBF, 0x4E00..0x9FFF, 0xA000..0xA4CF, 0xA960..0xA97F, 0xAC00..0xD7A3, 0xF900..0xFAFF, 0xFE10..0xFE19, 0xFE30..0xFE6F, 0xFF00..0xFF60, 0xFFE0..0xFFE6,
            0x1F004..0x1F004, 0x1F0CF..0x1F0CF, 0x1F18E..0x1F18E, 0x1F191..0x1F19A, 0x1F200..0x1F320, 0x1F32D..0x1F335, 0x1F337..0x1F37C, 0x1F37E..0x1F393, 0x1F3A0..0x1F3CA, 0x1F3CF..0x1F3D3, 0x1F3E0..0x1F3F0, 0x1F3F4..0x1F3F4,
            0x1F3F8..0x1F43E, 0x1F440..0x1F440, 0x1F442..0x1F4FC, 0x1F4FF..0x1F53D, 0x1F54B..0x1F54E, 0x1F550..0x1F567, 0x1F57A..0x1F57A, 0x1F595..0x1F596, 0x1F5A4..0x1F5A4, 0x1F5FB..0x1F64F, 0x1F680..0x1F6C5,
            0x1F6CC..0x1F6CC, 0x1F6D0..0x1F6D2, 0x1F6D5..0x1F6D7, 0x1F6DC..0x1F6DF, 0x1F6EB..0x1F6EC, 0x1F6F4..0x1F6FC, 0x1F7E0..0x1F7EB, 0x1F7F0..0x1F7F0, 0x1F90C..0x1F93A, 0x1F93C..0x1F945, 0x1F947..0x1F9FF, 0x1FA70..0x1FAFF, 0x20000..0x3FFFD,
        )
    }
}
