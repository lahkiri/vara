package io.github.lahkiri.vara.mobile.term

/** A program on a terminal of its own (src/main/cpp/pty.c). File descriptors and process ids, nothing else. */
internal object Pty {
    init { System.loadLibrary("varapty") }

    /** [command] and [vars] ("NAME=value") are passed as they are, never through a shell. Throws IOException. */
    @JvmStatic external fun open(command: Array<String>, vars: Array<String>, cols: Int, rows: Int, pid: IntArray): Int
    @JvmStatic external fun size(fd: Int, cols: Int, rows: Int)
    @JvmStatic external fun read(fd: Int, into: ByteArray): Int
    @JvmStatic external fun write(fd: Int, data: ByteArray): Boolean
    @JvmStatic external fun wait(pid: Int): Int
    @JvmStatic external fun hangup(pid: Int)
    @JvmStatic external fun close(fd: Int)
}
