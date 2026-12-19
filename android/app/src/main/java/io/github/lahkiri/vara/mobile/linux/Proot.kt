package io.github.lahkiri.vara.mobile.linux

import java.io.File

/**
 * Builds the command that runs a program inside the Linux folder with proot (no root, no changes to Android).
 * Pure: everything comes in as arguments, so it is tested on the computer.
 *
 * proot ships inside the app as lib*.so files in the native library folder: Android only lets an app run files
 * from there (targetSdk 29+ forbids running anything the app wrote itself). See android/native/README.md.
 */
data class ProotPaths(
    /** The app's native library folder (ApplicationInfo.nativeLibraryDir). */
    val libDir: File,
    /** The unpacked Linux system. */
    val rootfs: File,
    /** proot's scratch folder (must be writable by the app). */
    val tmp: File,
    /** Stand-ins for /proc files Android hides from apps (null: the real one is readable). */
    val fakeProc: Map<String, File> = emptyMap(),
)

object Proot {
    const val PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

    /** The environment proot itself needs. */
    fun env(p: ProotPaths): Map<String, String> {
        val e = linkedMapOf(
            "PROOT_TMP_DIR" to p.tmp.path,
            "PROOT_LOADER" to File(p.libDir, "libproot-loader.so").path,
            // libproot.so needs libtalloc.so, which sits next to it.
            "LD_LIBRARY_PATH" to p.libDir.path,
        )
        val l32 = File(p.libDir, "libproot-loader32.so")
        if (l32.exists()) e["PROOT_LOADER_32"] = l32.path
        return e
    }

    /**
     * argv for `sh -lc <script>` inside the system, as root (faked), in /root, with a clean environment plus [vars].
     * Values in [vars] are passed as separate argv entries, never through a shell, so they cannot inject commands.
     */
    fun command(p: ProotPaths, script: String, vars: Map<String, String> = emptyMap(), cwd: String = "/root"): List<String> {
        val a = arrayListOf(
            File(p.libDir, "libproot.so").path,
            "--kill-on-exit",
            "--link2symlink",
            "--sysvipc",
            "-0",
            "-r", p.rootfs.path,
            "-b", "/dev",
            "-b", "/proc",
            "-b", "/sys",
            "-b", "/dev/urandom:/dev/random",
            "-b", "${File(p.rootfs, "tmp").path}:/dev/shm",
        )
        for ((target, file) in p.fakeProc.toSortedMap()) a += listOf("-b", "${file.path}:$target")
        a += listOf("-w", cwd, "/usr/bin/env", "-i")
        val base = linkedMapOf(
            "HOME" to "/root",
            "USER" to "root",
            "PATH" to PATH,
            "TERM" to "xterm-256color",
            "LANG" to "C.UTF-8",
            "TMPDIR" to "/tmp",
        )
        for ((k, v) in base + vars) {
            require(Regex("^[A-Za-z_][A-Za-z0-9_]*$").matches(k)) { "bad variable name: $k" }
            require('\u0000' !in v) { "bad value for $k" }
            a += "$k=$v"
        }
        a += listOf("/bin/sh", "-lc", script)
        return a
    }

    /** Single-quote [s] for a POSIX shell. */
    fun quote(s: String): String = "'" + s.replace("'", "'\\''") + "'"

    /** /proc files apps cannot read on recent Android, and harmless stand-ins (what proot-distro does too). */
    val FAKE_PROC: Map<String, String> = mapOf(
        "/proc/loadavg" to "0.12 0.07 0.02 2/165 765\n",
        "/proc/stat" to "cpu  1957 0 2877 93280 262 342 254 0 0 0\ncpu0 31 0 226 12027 82 10 4 0 0 0\nintr 0\nctxt 0\nbtime 0\nprocesses 0\nprocs_running 1\nprocs_blocked 0\n",
        "/proc/uptime" to "124.08 932.80\n",
        "/proc/version" to "Linux version 6.1.0 (vara@android) #1 SMP PREEMPT\n",
        "/proc/vmstat" to "nr_free_pages 136970\n",
    )
}
