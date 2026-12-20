package io.github.lahkiri.vara.mobile.linux

import java.io.BufferedInputStream
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.zip.GZIPInputStream

/**
 * A real Linux on the phone (no root): an official Alpine or Ubuntu system unpacked into the app's own folder and
 * run with proot. Inside it runs the same VARA the computer runs (`vara serve`, from the release's vara.mjs), with
 * the whole project: shell, npm, git, MCP, skills, permission modes. The app reaches it on 127.0.0.1 only, with a
 * random owner token kept sealed on the phone.
 *
 * Everything the user installs inside stays inside: `apk add` / `apt install` / `npm i -g` work as on a computer.
 * Programs that need a real kernel feature proot cannot fake (Docker, systemd, mounting disks) do not work, and
 * a full-screen terminal (vim, htop) is not offered by the app's simple terminal.
 */
class LinuxEnv(
    /** Native library folder (proot lives there). */
    val libDir: File,
    /** The app's private folder for Linux (files/linux). */
    val home: File,
    /** The phone's ABIs, best first (Build.SUPPORTED_ABIS). */
    val abis: List<String>,
    /** Where the owner token is kept (sealed by the Keystore on the phone). */
    private val tokens: TokenStore,
) {
    interface TokenStore {
        fun get(): String?
        fun put(token: String)
    }

    enum class Phase { NONE, INSTALLING, READY, STARTING, RUNNING, FAILED }

    data class Status(
        val phase: Phase,
        val distro: Distro? = null,
        val step: String = "",
        val done: Long = 0,
        val total: Long = -1,
        val error: String? = null,
        val coreTag: String? = null,
    )

    @Volatile var status: Status = Status(Phase.NONE)
        private set
    private val listeners = CopyOnWriteArrayList<(Status) -> Unit>()
    private val logLines = ArrayDeque<String>()
    @Volatile private var server: Process? = null
    @Volatile private var cancel = false

    fun listen(l: (Status) -> Unit) { listeners += l }
    fun unlisten(l: (Status) -> Unit) { listeners -= l }
    fun log(): List<String> = synchronized(logLines) { logLines.toList() }

    private fun set(s: Status) { status = s; listeners.forEach { it(s) } }
    private fun say(line: String) {
        synchronized(logLines) { logLines.addLast(line.take(2000)); while (logLines.size > 600) logLines.removeFirst() }
        listeners.forEach { it(status) }
    }

    /** proot is in this install of the app (Android unpacked the native libraries). */
    val bundled: Boolean get() = File(libDir, "libproot.so").exists()
    /** The phone's processor is one VARA has Linux builds for. */
    val abiSupported: Boolean get() = abis.any { it in SUPPORTED }
    val abi: String? get() = if (bundled) abis.firstOrNull { it in SUPPORTED } else null
    private val marker get() = File(home, "installed.properties")
    fun rootfs(d: Distro) = File(home, "${d.id}/rootfs")
    val port = PORT
    val baseUrl = "http://127.0.0.1:$PORT"

    /** What is installed, read from the marker the installer writes last (so a half install never counts). */
    fun installed(): Pair<Distro, String?>? {
        if (!marker.isFile) return null
        val p = java.util.Properties().apply { marker.inputStream().use { load(it) } }
        val d = Distro.of(p.getProperty("distro")) ?: return null
        if (!File(rootfs(d), "opt/vara/vara.mjs").isFile) return null
        return d to p.getProperty("core")
    }

    fun refresh() {
        if (status.phase == Phase.INSTALLING || status.phase == Phase.STARTING) return
        val i = installed()
        set(when {
            i == null -> Status(Phase.NONE)
            server?.isAlive == true -> Status(Phase.RUNNING, i.first, coreTag = i.second)
            else -> Status(Phase.READY, i.first, coreTag = i.second)
        })
    }

    fun paths(d: Distro) = ProotPaths(libDir, rootfs(d), File(home, "tmp").apply { mkdirs() }, fakeProc())

    private fun fakeProc(): Map<String, File> {
        val dir = File(home, "proc").apply { mkdirs() }
        val out = LinkedHashMap<String, File>()
        for ((path, text) in Proot.FAKE_PROC) {
            val readable = try { File(path).readBytes(); true } catch (_: Exception) { false }
            if (readable) continue
            val f = File(dir, path.substringAfterLast('/'))
            if (!f.isFile) f.writeText(text)
            out[path] = f
        }
        return out
    }

    fun cancelInstall() { cancel = true }

    /**
     * Download, check, unpack and set up [d], then the agent core from [channel]. Blocking: call from a worker
     * thread. Safe to run again after a failure: finished downloads are reused when their SHA-256 still matches.
     */
    fun install(d: Distro, channel: Updates.Channel) {
        cancel = false
        if (!bundled) return fail(d, "proot is missing from this install of the app (${libDir.path}); reinstall the APK")
        val abi = abi ?: return fail(d, "this phone's processor (${abis.joinToString()}) is not supported")
        try {
            stop()
            set(Status(Phase.INSTALLING, d, "Looking up the official ${d.label} files"))
            val dl = File(home, "downloads").apply { mkdirs() }
            val (src, file) = when (d) {
                Distro.ALPINE -> {
                    val arch = Sources.alpineArch(abi)!!
                    val (name, sha) = Sources.parseAlpine(Fetch.text(Sources.alpineIndex(arch))) ?: throw IOException("Alpine's release list has no minirootfs for $arch")
                    Source(Sources.alpineFile(arch, name), sha) to File(dl, name)
                }
                Distro.UBUNTU -> {
                    val arch = Sources.ubuntuArch(abi)!!
                    val (name, sha) = Sources.pickUbuntu(Sources.parseSums(Fetch.text(Sources.UBUNTU_DIR + "SHA256SUMS")), arch) ?: throw IOException("Ubuntu Base 24.04 has no file for $arch")
                    Source(Sources.UBUNTU_DIR + name, sha) to File(dl, name)
                }
            }
            say("download ${src.url}\nsha256 ${src.sha256}")
            download(d, "Downloading ${d.label}", src, file)
            val root = rootfs(d)
            set(Status(Phase.INSTALLING, d, "Unpacking ${d.label}"))
            marker.delete()
            root.deleteRecursively()
            root.mkdirs()
            val st = GZIPInputStream(BufferedInputStream(file.inputStream(), 1 shl 16)).use { Tar.extract(it, root) { s -> set(status.copy(done = s.files.toLong(), total = -1)) } }
            say("unpacked ${st.files} files, ${st.dirs} folders, ${st.links} links")
            prepare(d, root)

            set(Status(Phase.INSTALLING, d, "Installing Node.js and git"))
            when (d) {
                Distro.ALPINE -> run(d, "apk update && apk add --no-progress nodejs npm git bash curl ca-certificates openssh-client")
                Distro.UBUNTU -> {
                    run(d, "export DEBIAN_FRONTEND=noninteractive; apt-get update && apt-get install -y --no-install-recommends ca-certificates git curl xz-utils openssh-client")
                    val arch = Sources.nodeArch(abi)!!
                    val (name, sha) = Sources.pickNode(Sources.parseSums(Fetch.text(Sources.NODE_DIR + "SHASUMS256.txt")), arch) ?: throw IOException("Node.js 22 has no build for $arch")
                    val nodeFile = File(dl, name)
                    download(d, "Downloading Node.js", Source(Sources.NODE_DIR + name, sha), nodeFile)
                    set(Status(Phase.INSTALLING, d, "Unpacking Node.js"))
                    GZIPInputStream(BufferedInputStream(nodeFile.inputStream(), 1 shl 16)).use { Tar.extract(it, File(root, "usr/local"), strip = 1) }
                }
            }
            run(d, "node --version && npm --version && git --version")
            val tag = installCore(d, channel)
            marker.writeText("distro=${d.id}\ncore=$tag\n")
            File(dl, file.name).delete()
            set(Status(Phase.READY, d, coreTag = tag))
            say("ready: ${d.label}, VARA $tag")
        } catch (e: Exception) {
            fail(d, e.message ?: e.toString())
        }
    }

    /** Fetch vara.mjs for [channel] (checked against update.json) into /opt/vara. Returns the release tag. */
    fun installCore(d: Distro, channel: Updates.Channel): String {
        set(status.copy(step = "Downloading the VARA agent (${channel.id})"))
        val m = Updates.latest(channel)
        val core = m.core ?: throw IOException("release ${m.tag} has no vara.mjs")
        say("core ${m.tag} ${core.sha256}")
        val dest = File(rootfs(d), "opt/vara/vara.mjs")
        val tmp = File(home, "downloads/vara-${m.tag}.mjs")
        download(d, "Downloading the VARA agent ${m.tag}", Source(m.url(core), core.sha256), tmp)
        dest.parentFile!!.mkdirs()
        tmp.copyTo(dest, overwrite = true)
        tmp.delete()
        run(d, "node /opt/vara/vara.mjs --version")
        return m.tag
    }

    /** Update the agent core in place (the server restarts if it was running). */
    fun updateCore(channel: Updates.Channel) {
        val (d, _) = installed() ?: return
        val wasRunning = server?.isAlive == true
        try {
            stop()
            set(Status(Phase.INSTALLING, d, "Updating the VARA agent"))
            val tag = installCore(d, channel)
            marker.writeText("distro=${d.id}\ncore=$tag\n")
            set(Status(Phase.READY, d, coreTag = tag))
            if (wasRunning) start()
        } catch (e: Exception) {
            fail(d, e.message ?: e.toString())
        }
    }

    private fun prepare(d: Distro, root: File) {
        File(root, "etc").mkdirs()
        // Android has no /etc/resolv.conf for programs inside to read: use public resolvers.
        File(root, "etc/resolv.conf").apply { delete(); writeText("nameserver 1.1.1.1\nnameserver 8.8.8.8\n") }
        File(root, "etc/hosts").writeText("127.0.0.1 localhost\n::1 localhost ip6-localhost ip6-loopback\n")
        for (dir in listOf("tmp", "root/work", "opt/vara")) File(root, dir).mkdirs()
        File(root, "tmp").setWritable(true, false)
        if (d == Distro.UBUNTU) {
            // apt switches to the _apt user to download, which proot cannot do: stay "root" (faked).
            File(root, "etc/apt/apt.conf.d").mkdirs()
            File(root, "etc/apt/apt.conf.d/99-vara").writeText("APT::Sandbox::User \"root\";\nAcquire::Retries \"3\";\n")
        }
    }

    private fun download(d: Distro, step: String, src: Source, file: File) {
        set(Status(Phase.INSTALLING, d, step))
        Fetch.file(src, file, { done, total -> set(status.copy(done = done, total = total)) }, { cancel })
    }

    /** Run a shell line inside [d], streaming its output to the log. Throws when it fails. */
    fun run(d: Distro, script: String, vars: Map<String, String> = emptyMap()) {
        say("$ $script")
        val p = process(d, script, vars)
        p.inputStream.bufferedReader().forEachLine { say(it) }
        val code = p.waitFor()
        if (code != 0) throw IOException("\"${script.take(60)}\" failed (exit $code); see the log")
    }

    /** A process inside [d] with stdout and stderr merged. The caller reads and waits for it. */
    fun process(d: Distro, script: String, vars: Map<String, String> = emptyMap(), cwd: String = "/root"): Process {
        val p = paths(d)
        val pb = ProcessBuilder(Proot.command(p, script, vars, cwd)).redirectErrorStream(true)
        pb.environment().clear()
        pb.environment().putAll(Proot.env(p))
        return pb.start()
    }

    /** The owner token for the server inside: made once, kept sealed, never shown. */
    fun token(): String = tokens.get() ?: newToken().also { tokens.put(it) }

    /** Start `vara serve` inside and wait until it answers. Blocking. */
    fun start() {
        val (d, tag) = installed() ?: return
        if (server?.isAlive == true) return set(Status(Phase.RUNNING, d, coreTag = tag))
        set(Status(Phase.STARTING, d, "Starting VARA", coreTag = tag))
        try {
            val script = "mkdir -p /root/work && exec node /opt/vara/vara.mjs serve --local --port $PORT --cwd /root/work"
            val p = process(d, script, mapOf("VARA_OWNER_TOKEN" to token(), "VARA_LOG" to "text", "VARA_ALLOW_NO_PROVIDER" to "1", "VARA_RUNTIME" to RUNTIME))
            server = p
            Thread({ p.inputStream.bufferedReader().forEachLine { say(it) }; say("VARA stopped (exit ${runCatching { p.exitValue() }.getOrNull()})"); refresh() }, "vara-linux-log").start()
            val end = System.currentTimeMillis() + 90_000
            while (System.currentTimeMillis() < end) {
                if (!p.isAlive) throw IOException("VARA exited during start; see the log")
                if (health()) return set(Status(Phase.RUNNING, d, coreTag = tag))
                Thread.sleep(500)
            }
            throw IOException("VARA did not answer within 90 seconds; see the log")
        } catch (e: Exception) {
            stop()
            fail(d, e.message ?: e.toString())
        }
    }

    fun health(): Boolean = try {
        val c = URL("$baseUrl/api/health").openConnection() as HttpURLConnection
        c.connectTimeout = 1000; c.readTimeout = 2000
        try { c.responseCode == 200 } finally { c.disconnect() }
    } catch (_: IOException) { false }

    fun stop() {
        server?.let { p ->
            p.destroy()
            if (!p.waitFor(3, java.util.concurrent.TimeUnit.SECONDS)) p.destroyForcibly()
        }
        server = null
        if (status.phase == Phase.RUNNING) refresh()
    }

    val running: Boolean get() = server?.isAlive == true

    /** Remove the system and everything installed in it (the token stays, so links keep working after a reinstall). */
    fun remove() {
        stop()
        marker.delete()
        for (d in Distro.entries) File(home, d.id).deleteRecursively()
        File(home, "downloads").deleteRecursively()
        set(Status(Phase.NONE))
    }

    fun bytes(): Long = home.walkBottomUp().filter { it.isFile && !java.nio.file.Files.isSymbolicLink(it.toPath()) }.sumOf { it.length() }

    private fun fail(d: Distro?, why: String) {
        say("error: $why")
        set(Status(Phase.FAILED, d, error = why))
    }

    companion object {
        const val PORT = 7791
        /** Tells the VARA inside that it runs in Linux on this phone (it then never points to a computer menu). */
        const val RUNTIME = "android-linux"
        val SUPPORTED = setOf("arm64-v8a", "armeabi-v7a", "x86_64")

        fun newToken(): String {
            val b = ByteArray(32)
            SecureRandom().nextBytes(b)
            return Base64.getUrlEncoder().withoutPadding().encodeToString(b)
        }
    }
}
