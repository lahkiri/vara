package io.github.lahkiri.vara.mobile.term

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TerminalTest {
    private fun res(name: String): ByteArray = javaClass.getResourceAsStream("/term/$name")!!.readBytes()

    /** Recordings of real programs (vim, htop, less, nano, tmux, top, bash): the screen must be the one tmux drew from the same bytes. */
    @Test fun realProgramsLookAsInTmux() {
        for (name in listOf("vim-60x34", "less-60x34", "nano-80x24", "bash-60x34", "wide-60x34", "progress-80x24", "htop-60x34", "top-60x34", "tmux-60x34")) {
            val (cols, rows) = name.substringAfterLast('-').split('x').map { it.toInt() }
            val want = String(res("$name.txt"), Charsets.UTF_8).trimEnd()
            // In one piece, and cut anywhere: a character or a command may arrive in halves.
            for (piece in listOf(1_000_000, 7, 1)) {
                val t = Terminal(cols, rows)
                val b = res("$name.bin")
                var i = 0
                while (i < b.size) { t.feed(b, i, minOf(piece, b.size - i)); i += piece }
                assertEquals("$name in pieces of $piece", want, t.text().trimEnd())
            }
        }
    }

    @Test fun fullScreenProgramsLeaveTheShellAsItWas() {
        val t = Terminal(20, 4)
        t.feed("one\r\ntwo\r\n$ ")
        t.feed("\u001b[?1049h\u001b[2J\u001b[Hvim here")
        assertTrue(t.onAlt)
        assertEquals("vim here", t.text().trimEnd())
        t.feed("\u001b[?1049l")
        assertEquals("one\ntwo\n$", t.text().trimEnd())
        assertEquals(2 to 2, t.x to t.y)
    }

    @Test fun whatScrollsAwayIsKeptAndCopiedWithoutTheWraps() {
        val t = Terminal(10, 3)
        t.feed("a line that is longer than ten\r\nshort\r\nend\r\n$ ")
        assertEquals("short\nend\n$", t.text())
        assertEquals(3, t.historySize)
        assertEquals("a line that is longer than ten\nshort", t.text(-3, 0, 0, 9))
        // The second screen keeps nothing: scrolling in less must not fill the history.
        t.feed("\u001b[?1049h" + "x\r\n".repeat(20) + "\u001b[?1049l")
        assertEquals(3, t.historySize)
    }

    @Test fun turningThePhoneWrapsTheTextAgain() {
        val t = Terminal(10, 4)
        t.feed("0123456789abcdef\r\nnext\r\n$ ls")
        t.resize(20, 4)
        assertEquals("0123456789abcdef\nnext\n$ ls", t.text().trimEnd())
        assertEquals(4 to 2, t.x to t.y)
        t.resize(8, 4)
        assertEquals("01234567\n89abcdef\nnext\n$ ls", t.text())
        assertEquals(4 to 3, t.x to t.y)
        // The keyboard takes half the screen: the line being written stays in sight, the rest scrolls away.
        t.resize(8, 2)
        assertEquals("next\n$ ls", t.text())
        t.resize(8, 4)
        assertEquals("01234567\n89abcdef\nnext\n$ ls", t.text())
        t.feed("!")
        assertEquals("$ ls!", t.text().lines().last())
    }

    @Test fun wideCharactersAndAccentsSurviveANewWidth() {
        val t = Terminal(6, 5)
        t.feed("ab你好cd é")
        assertEquals("ab你好", t.text().lines()[0])
        t.resize(5, 5)
        assertEquals("ab你\n好cd\né", t.text().trimEnd())
        t.resize(12, 5)
        assertEquals("ab你好cd é", t.text().trimEnd())
    }

    @Test fun coloursAndWeights() {
        val t = Terminal(40, 2)
        t.feed("\u001b[1;31ma\u001b[0m\u001b[38;5;208mb\u001b[48;2;1;2;3mc\u001b[38:2::9:8:7md\u001b[0;7;4me\u001b[mf")
        val l = t.line(0)!!
        assertEquals(1, l.fg[0]); assertEquals(Terminal.BOLD, l.attrs[0])
        assertEquals(208, l.fg[1]); assertEquals(0, l.attrs[1])
        assertEquals(Terminal.TRUE or 0x010203, l.bg[2])
        assertEquals(Terminal.TRUE or 0x090807, l.fg[3])
        assertEquals(Terminal.INVERSE or Terminal.UNDERLINE, l.attrs[4])
        assertEquals(Terminal.DEFAULT, l.fg[5]); assertEquals(0, l.attrs[5])
    }

    @Test fun programsGetTheirAnswers() {
        val out = StringBuilder()
        val t = Terminal(80, 24) { out.append(it) }
        t.feed("\u001b[5;7H\u001b[6n\u001b[c\u001b[?2004\$p\u001b[?2004h\u001b[?2004\$p")
        assertEquals("\u001b[5;7R\u001b[?62;22c\u001b[?2004;2\$y\u001b[?2004;1\$y", out.toString())
        assertTrue(t.bracketedPaste)
        t.feed("\u001b]0;npm install\u0007")
        assertEquals("npm install", t.title)
    }

    @Test fun badBytesDoNotStopIt() {
        val t = Terminal(20, 3)
        t.feed(byteArrayOf(0x41, 0xFF.toByte(), 0xC3.toByte(), 0x28, 0xED.toByte(), 0xA0.toByte(), 0x80.toByte(), 0x42))
        assertEquals("A��(�B", t.text().trimEnd())
        t.feed("\u001b[999999999999;99999999999H\u001b[99999@\u001b[99999P\u001b[99999L\u001b[99999S\u001b[99999bz\u001b[5;2r\u001b[;;;;;;m")
        val r = java.util.Random(7)
        repeat(300) { val b = ByteArray(200); r.nextBytes(b); t.feed(b); if (it % 20 == 0) t.resize(2 + r.nextInt(60), 2 + r.nextInt(30)) }
        t.feed("\u001bcok")
        assertEquals("ok", t.text().trimEnd())
    }

    @Test fun keys() {
        assertEquals("\u001b[A", Keys.of(Key.UP))
        assertEquals("\u001bOA", Keys.of(Key.UP, appCursor = true))
        assertEquals("\u001b[1;5C", Keys.of(Key.RIGHT, ctrl = true, appCursor = true))
        assertEquals("\u001b[3~", Keys.of(Key.DELETE))
        assertEquals("\u001b[Z", Keys.of(Key.TAB, shift = true))
        assertEquals("\u0003", Keys.text("c", ctrl = true))
        assertEquals("\u001b", Keys.text("[", ctrl = true))
        assertEquals("\u001bb", Keys.text("b", alt = true))
        assertEquals("مرحبا", Keys.text("مرحبا"))
        assertEquals("ls\r", Keys.text("ls\n"))
    }

    @Test fun pastedTextCannotRunByItself() {
        assertEquals("\u001b[200~a\rb\u001b[201~", Keys.paste("a\r\nb", bracketed = true))
        // A page cannot end the paste early and have the rest run.
        assertFalse(Keys.paste("x\u001b[201~rm -rf /\n", bracketed = true).dropLast(6).contains("\u001b[201~"))
        assertEquals("a\rb", Keys.paste("a\nb", bracketed = false))
    }

    @Test fun theMouseIsHeardOnlyWhenAskedFor() {
        val t = Terminal(80, 24)
        assertNull(t.mouseEvent(0, 3, 4, true))
        t.feed("\u001b[?1000h\u001b[?1006h")
        assertEquals("\u001b[<64;4;5M", t.mouseEvent(64, 3, 4, true))
        assertEquals("\u001b[<0;4;5m", t.mouseEvent(0, 3, 4, false))
        t.feed("\u001b[?1000l")
        assertNull(t.mouseEvent(0, 3, 4, true))
    }
}
