package io.github.lahkiri.vara.mobile.term

/** What a key sends to the program in the terminal. Pure, tested in TerminalTest. */
enum class Key { UP, DOWN, RIGHT, LEFT, HOME, END, PAGE_UP, PAGE_DOWN, INSERT, DELETE, ENTER, TAB, ESC, BACKSPACE, F1, F2, F3, F4, F5, F6, F7, F8, F9, F10, F11, F12 }

object Keys {
    private const val ESC = "\u001b"

    /** [appCursor]: the program asked for the arrows of a full-screen program (vim, less). */
    fun of(k: Key, ctrl: Boolean = false, alt: Boolean = false, shift: Boolean = false, appCursor: Boolean = false): String {
        val mod = 1 + (if (shift) 1 else 0) + (if (alt) 2 else 0) + (if (ctrl) 4 else 0)
        fun letter(c: Char, plain: String = "$ESC[$c") = if (mod == 1) plain else "$ESC[1;$mod$c"
        fun tilde(n: Int) = if (mod == 1) "$ESC[$n~" else "$ESC[$n;$mod~"
        return when (k) {
            Key.UP -> letter('A', if (appCursor) "${ESC}OA" else "$ESC[A")
            Key.DOWN -> letter('B', if (appCursor) "${ESC}OB" else "$ESC[B")
            Key.RIGHT -> letter('C', if (appCursor) "${ESC}OC" else "$ESC[C")
            Key.LEFT -> letter('D', if (appCursor) "${ESC}OD" else "$ESC[D")
            Key.HOME -> letter('H', if (appCursor) "${ESC}OH" else "$ESC[H")
            Key.END -> letter('F', if (appCursor) "${ESC}OF" else "$ESC[F")
            Key.INSERT -> tilde(2)
            Key.DELETE -> tilde(3)
            Key.PAGE_UP -> tilde(5)
            Key.PAGE_DOWN -> tilde(6)
            Key.ENTER -> (if (alt) ESC else "") + "\r"
            Key.TAB -> if (shift) "$ESC[Z" else (if (alt) ESC else "") + "\t"
            Key.ESC -> (if (alt) ESC else "") + ESC
            Key.BACKSPACE -> (if (alt) ESC else "") + if (ctrl) "\b" else "\u007f"
            Key.F1 -> letter('P', "${ESC}OP")
            Key.F2 -> letter('Q', "${ESC}OQ")
            Key.F3 -> letter('R', "${ESC}OR")
            Key.F4 -> letter('S', "${ESC}OS")
            Key.F5 -> tilde(15)
            Key.F6 -> tilde(17)
            Key.F7 -> tilde(18)
            Key.F8 -> tilde(19)
            Key.F9 -> tilde(20)
            Key.F10 -> tilde(21)
            Key.F11 -> tilde(23)
            Key.F12 -> tilde(24)
        }
    }

    /** Typed text. With Ctrl held, a letter becomes its control character (Ctrl+C is 3). A new line is Enter. */
    fun text(s: String, ctrl: Boolean = false, alt: Boolean = false): String {
        val plain = s.replace("\r\n", "\r").replace('\n', '\r')
        if (!ctrl && !alt) return plain
        val first = plain.firstOrNull() ?: return ""
        val c = if (ctrl) control(first)?.toString() ?: first.toString() else first.toString()
        return (if (alt) ESC else "") + c + plain.drop(1)
    }

    fun control(c: Char): Char? = when (c) {
        in 'a'..'z' -> c - 96
        in '@'..'_' -> c - 64
        ' ', '2' -> '\u0000'
        '3' -> '\u001b'
        '4' -> '\u001c'
        '5' -> '\u001d'
        '6' -> '\u001e'
        '7', '/', '-' -> '\u001f'
        '8', '?' -> '\u007f'
        else -> null
    }

    /** Pasted text says that it is pasted when the program wants to know, so a shell does not run it line by line. */
    fun paste(s: String, bracketed: Boolean): String {
        val clean = s.replace("\r\n", "\n").filter { it == '\n' || it == '\t' || it >= ' ' }.replace("\u007f", "")
        return if (bracketed) "$ESC[200~" + clean.replace('\n', '\r') + "$ESC[201~" else clean.replace('\n', '\r')
    }
}
