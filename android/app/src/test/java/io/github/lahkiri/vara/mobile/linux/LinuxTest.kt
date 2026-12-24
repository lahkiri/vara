package io.github.lahkiri.vara.mobile.linux

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files

/** A tiny tar writer for the tests (ustar headers, optional GNU long names). */
private class TarBuilder {
    private val out = ByteArrayOutputStream()

    private fun header(name: String, type: Char, size: Long, mode: Int = 0b110_100_100, link: String = ""): ByteArray {
        val h = ByteArray(512)
        fun put(s: String, off: Int, len: Int) { val b = s.toByteArray(); System.arraycopy(b, 0, h, off, minOf(b.size, len)) }
        put(name, 0, 100)
        put(String.format("%07o", mode), 100, 8)
        put(String.format("%07o", 0), 108, 8)
        put(String.format("%07o", 0), 116, 8)
        put(String.format("%011o", size), 124, 12)
        put(String.format("%011o", 0), 136, 12)
        h[156] = type.code.toByte()
        put(link, 157, 100)
        put("ustar", 257, 6)
        put("00", 263, 2)
        for (i in 148 until 156) h[i] = ' '.code.toByte()
        val sum = h.sumOf { it.toInt() and 0xff }
        put(String.format("%06o", sum) + "\u0000 ", 148, 8)
        return h
    }

    private fun data(b: ByteArray) { out.write(b); val pad = (512 - b.size % 512) % 512; out.write(ByteArray(pad)) }

    fun file(name: String, text: String, mode: Int = 0b110_100_100) = apply {
        val b = text.toByteArray()
        if (name.length > 100) { val n = name.toByteArray() + 0; out.write(header("././@LongLink", 'L', n.size.toLong())); data(n) }
        out.write(header(name.take(100), '0', b.size.toLong(), mode)); data(b)
    }
    fun dir(name: String) = apply { out.write(header(name, '5', 0, 0b111_101_101)) }
    fun symlink(name: String, target: String) = apply { out.write(header(name, '2', 0, link = target)) }
    fun hardlink(name: String, target: String) = apply { out.write(header(name, '1', 0, link = target)) }
    fun bytes(): ByteArray { out.write(ByteArray(1024)); return out.toByteArray() }
}

class TarTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun extract(t: TarBuilder, strip: Int = 0): File {
        val dest = tmp.newFolder("root")
        Tar.extract(ByteArrayInputStream(t.bytes()), dest, strip)
        return dest
    }

    @Test fun unpacksFilesFoldersLinksAndModes() {
        val d = extract(TarBuilder().dir("bin/").file("bin/busybox", "#!", 0b111_101_101).symlink("bin/sh", "busybox").hardlink("bin/ash", "bin/busybox").file("etc/motd", "hi"))
        assertEquals("hi", File(d, "etc/motd").readText())
        assertTrue(File(d, "bin/busybox").canExecute())
        assertFalse(File(d, "etc/motd").canExecute())
        assertTrue(Files.isSymbolicLink(File(d, "bin/sh").toPath()))
        assertEquals("busybox", Files.readSymbolicLink(File(d, "bin/sh").toPath()).toString())
        assertEquals("#!", File(d, "bin/ash").readText())
    }

    @Test fun longNames() {
        val long = "usr/lib/" + "a".repeat(150) + "/file.txt"
        val d = extract(TarBuilder().file(long, "x"))
        assertEquals("x", File(d, long).readText())
    }

    @Test fun stripComponentsLikeTar() {
        val d = extract(TarBuilder().dir("node-v22.1.0-linux-arm64/").file("node-v22.1.0-linux-arm64/bin/node", "elf", 0b111_101_101).symlink("node-v22.1.0-linux-arm64/bin/npm", "../lib/node_modules/npm/bin/npm-cli.js"), strip = 1)
        assertEquals("elf", File(d, "bin/node").readText())
        assertTrue(Files.isSymbolicLink(File(d, "bin/npm").toPath()))
    }

    // ---- refusals: nothing may be written outside the folder ----

    @Test fun refusesParentPaths() {
        assertThrows(Tar.Refused::class.java) { extract(TarBuilder().file("../evil", "x")) }
        assertFalse(File(tmp.root, "evil").exists())
        assertThrows(Tar.Refused::class.java) { Tar.clean("a/../../b") }
    }

    @Test fun refusesAbsolutePaths() {
        assertThrows(Tar.Refused::class.java) { extract(TarBuilder().file("/tmp/evil-vara-test", "x")) }
        assertFalse(File("/tmp/evil-vara-test").exists())
    }

    @Test fun refusesWritingThroughALinkThatLeaves() {
        val outside = tmp.newFolder("outside")
        assertThrows(Tar.Refused::class.java) { extract(TarBuilder().symlink("esc", outside.path).file("esc/pwned", "x")) }
        assertFalse(File(outside, "pwned").exists())
        val outside2 = tmp.newFolder("outside2")
        assertThrows(Tar.Refused::class.java) {
            val d = tmp.newFolder("root2")
            Tar.extract(ByteArrayInputStream(TarBuilder().symlink("up", "..").file("up/outside2/pwned", "x").bytes()), d)
        }
        assertFalse(File(outside2, "pwned").exists())
    }

    @Test fun refusesHardLinksOutside() {
        assertThrows(Tar.Refused::class.java) { extract(TarBuilder().hardlink("pw", "../../etc/passwd")) }
    }

    @Test fun cleanNormalises() {
        assertEquals("a/b", Tar.clean("./a//b/"))
        assertNull(Tar.clean("./"))
    }
}

class SourcesTest {
    private val yaml = """
        ---
        -
          title: "Netboot"
          flavor: alpine-netboot
          file: alpine-netboot-3.25.1-aarch64.tar.gz
          sha256: 1111111111111111111111111111111111111111111111111111111111111111
        -
          title: "Mini root filesystem"
          flavor: alpine-minirootfs
          file: alpine-minirootfs-3.25.1-aarch64.tar.gz
          sha256: 2a4f0a3c8d6b9e1f5a7c3e2d1b0a9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a
        -
          flavor: alpine-uboot
          file: alpine-uboot.tar.gz
          sha256: 3333333333333333333333333333333333333333333333333333333333333333
    """.trimIndent()

    @Test fun alpineMinirootfs() {
        assertEquals("alpine-minirootfs-3.25.1-aarch64.tar.gz" to "2a4f0a3c8d6b9e1f5a7c3e2d1b0a9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a", Sources.parseAlpine(yaml))
        assertNull(Sources.parseAlpine("- flavor: alpine-minirootfs\n  file: x.tar.gz\n  sha256: nothex"))
    }

    @Test fun ubuntuPicksTheNewestPointRelease() {
        val h = "a".repeat(64); val h2 = "b".repeat(64)
        val sums = Sources.parseSums("$h *ubuntu-base-24.04-base-arm64.tar.gz\n$h2 *ubuntu-base-24.04.3-base-arm64.tar.gz\n$h *ubuntu-base-24.04.3-base-amd64.tar.gz\njunk line")
        assertEquals("ubuntu-base-24.04.3-base-arm64.tar.gz" to h2, Sources.pickUbuntu(sums, "arm64"))
        assertNull(Sources.pickUbuntu(sums, "riscv64"))
    }

    @Test fun nodeTarball() {
        val h = "c".repeat(64)
        val sums = Sources.parseSums("$h  node-v22.12.0-linux-arm64.tar.xz\n$h  node-v22.12.0-linux-arm64.tar.gz\n$h  node-v22.12.0-linux-armv7l.tar.gz")
        assertEquals("node-v22.12.0-linux-arm64.tar.gz" to h, Sources.pickNode(sums, "arm64"))
    }

    @Test fun archNames() {
        assertEquals("aarch64", Sources.alpineArch("arm64-v8a"))
        assertEquals("armhf", Sources.ubuntuArch("armeabi-v7a"))
        assertEquals("x64", Sources.nodeArch("x86_64"))
        assertNull(Sources.alpineArch("mips"))
    }
}

class ProotTest {
    private val p = ProotPaths(File("/lib/app"), File("/data/linux/alpine/rootfs"), File("/data/linux/tmp"), mapOf("/proc/stat" to File("/data/linux/proc/stat")))

    @Test fun runsInsideTheFolderAsFakedRoot() {
        val a = Proot.command(p, "echo hi", mapOf("VARA_OWNER_TOKEN" to "tok; rm -rf /"))
        assertEquals("/lib/app/libproot.so", a[0])
        assertTrue(a.containsAll(listOf("--kill-on-exit", "--link2symlink", "-0")))
        assertEquals("/data/linux/alpine/rootfs", a[a.indexOf("-r") + 1])
        assertTrue("/data/linux/proc/stat:/proc/stat" in a)
        assertEquals(listOf("/bin/sh", "-lc", "echo hi"), a.takeLast(3))
        // A value is one argv entry for env, never shell text.
        assertTrue("VARA_OWNER_TOKEN=tok; rm -rf /" in a)
        assertEquals(1, a.count { it.contains("rm -rf") })
    }

    @Test fun refusesBadVariableNames() {
        assertThrows(IllegalArgumentException::class.java) { Proot.command(p, "x", mapOf("A=B C" to "1")) }
    }

    @Test fun envPointsAtTheBundledLoader() {
        val e = Proot.env(p)
        assertEquals("/lib/app/libproot-loader.so", e["PROOT_LOADER"])
        assertEquals("/lib/app", e["LD_LIBRARY_PATH"])
        assertEquals("/data/linux/tmp", e["PROOT_TMP_DIR"])
    }

    @Test fun quotes() {
        assertEquals("'it'\\''s'", Proot.quote("it's"))
    }
}

class UpdatesTest {
    private val h = "d".repeat(64)

    @Test fun parsesTheManifest() {
        val m = Updates.parse("""{"app":"vara","tag":"v0.7.1-beta.3","version":"0.7.1-beta.3","prerelease":true,"versionCode":70100003,"apk":{"name":"vara-mobile-0.7.1-beta.3.apk","sha256":"$h","size":10},"core":{"name":"vara.mjs","sha256":"$h","size":5},"notes":"n"}""")
        assertEquals("v0.7.1-beta.3", m.tag)
        assertEquals(70100003L, m.versionCode)
        assertEquals("https://github.com/lahkiri/vara/releases/download/v0.7.1-beta.3/vara.mjs", m.url(m.core!!))
    }

    @Test fun refusesUnsafeOrForeignManifests() {
        assertThrows(IllegalArgumentException::class.java) { Updates.parse("""{"app":"other","tag":"v1.0.0","version":"1.0.0","versionCode":1}""") }
        assertThrows(IllegalArgumentException::class.java) { Updates.parse("""{"app":"vara","tag":"../../x","version":"1","versionCode":1}""") }
        val m = Updates.parse("""{"app":"vara","tag":"v1.0.0","version":"1.0.0","versionCode":1,"apk":{"name":"../evil.apk","sha256":"$h"},"core":{"name":"vara.mjs","sha256":"short"}}""")
        assertNull(m.apk)
        assertNull(m.core)
    }

    @Test fun offersOnlyANewerBuild() {
        fun m(code: Long, apk: Boolean = true) = Updates.Manifest("v1.0.0", "1.0.0", false, code, if (apk) Updates.Asset("a.apk", h, 1) else null, null, "")
        assertEquals(Updates.Verdict.NEWER, Updates.verdict(m(8000_9999), 7010001))
        assertEquals(Updates.Verdict.CURRENT, Updates.verdict(m(7010001), 7010001))
        // A beta user switching to the official channel is not offered an older build (Android would refuse it).
        assertEquals(Updates.Verdict.OLDER, Updates.verdict(m(70099), 7010001))
        assertEquals(Updates.Verdict.CURRENT, Updates.verdict(m(9_000_0000, apk = false), 1))
    }

    @Test fun betaIsTheNewestBuildWithAManifest() {
        val rel = """[
          {"tag_name":"v0.7.1-beta.2","draft":false,"assets":[{"name":"update.json"}]},
          {"tag_name":"v0.7.1-beta.10","draft":false,"assets":[{"name":"update.json"}]},
          {"tag_name":"v0.7.0","draft":false,"assets":[{"name":"update.json"}]},
          {"tag_name":"v0.8.0-beta.1","draft":true,"assets":[{"name":"update.json"}]},
          {"tag_name":"v0.9.0","draft":false,"assets":[{"name":"other.zip"}]}
        ]"""
        assertEquals("https://github.com/lahkiri/vara/releases/download/v0.7.1-beta.10/update.json", Updates.pickBeta(rel))
        assertTrue(Updates.compare(Updates.order("v0.7.1")!!, Updates.order("v0.7.1-beta.99")!!) > 0)
    }

    /** A VARA that outlived the app keeps the port: it is found by what it runs, and nothing else of the app is. */
    @Test fun findsAServerNobodyHolds() {
        val proc = java.nio.file.Files.createTempDirectory("proc").toFile()
        fun p(pid: String, line: String) = java.io.File(proc, pid).apply { mkdirs() }.let { java.io.File(it, "cmdline").writeText(line) }
        p("100", "node\u0000/opt/vara/vara.mjs\u0000serve\u0000--local")
        p("101", "io.github.lahkiri.vara.mobile")
        p("102", "node\u0000/opt/vara/vara.mjs\u0000--version")
        p("self", "node /opt/vara/vara.mjs serve")
        java.io.File(proc, "103").mkdirs() // ended while we were looking
        val env = LinuxEnv(java.io.File("lib"), java.nio.file.Files.createTempDirectory("lx").toFile(), listOf("arm64-v8a"), object : LinuxEnv.TokenStore { override fun get() = "t"; override fun put(token: String) = Unit })
        assertEquals(listOf(100), env.strays(proc))
    }

    @Test fun aTestBuildFollowsTheTestBuildsUntilThePersonChooses() {
        assertEquals("beta", Updates.channelOf("0.9.2-beta.62"))
        assertEquals("stable", Updates.channelOf("0.9.2"))
    }

    @Test fun theNewestTestBuildIsFoundAlsoWhenTheListIsRefused() {
        val feed = listOf("v0.9.1", "v0.9.2-beta.9", "v0.9.2-beta.10", "v0.9.2-beta.11", "nightly").joinToString("") { "<link href=\"https://github.com/lahkiri/vara/releases/tag/$it\"/>" }
        assertEquals(listOf("v0.9.2-beta.11", "v0.9.2-beta.10", "v0.9.2-beta.9", "v0.9.1"), Updates.tagsInFeed(feed))
        val asked = ArrayList<String>()
        val m = Updates.newestBeta { url ->
            asked += url
            when {
                url == Updates.RELEASES_API -> throw java.io.IOException("HTTP 403 for $url")
                url == Updates.FEED -> feed
                "beta.11" in url -> throw java.io.IOException("HTTP 404 for $url") // a build that broke off
                else -> """{"app":"vara","tag":"v0.9.2-beta.10","version":"0.9.2-beta.10","prerelease":true,"versionCode":902010}"""
            }
        }
        assertEquals("v0.9.2-beta.10", m.tag)
        assertEquals(4, asked.size)
    }
}
