package io.github.lahkiri.vara.mobile.linux

/**
 * The Linux systems the phone can run, and where their official files are. Each download is checked against the
 * SHA-256 published next to it by the same project (Alpine's release index, Ubuntu's SHA256SUMS, Node.js's
 * SHASUMS256.txt), fetched over HTTPS. Nothing is mirrored by VARA.
 */
enum class Distro(val id: String, val label: String) {
    /** Small (about 4 MB to download, about 100 MB with Node.js and git): the default on phones with little room. */
    ALPINE("alpine", "Alpine Linux"),
    /** The familiar one (apt, glibc): about 30 MB to download, about 250 MB with Node.js and git. */
    UBUNTU("ubuntu", "Ubuntu 24.04");

    companion object {
        fun of(id: String?): Distro? = entries.firstOrNull { it.id == id }
    }
}

/** A file to download and the SHA-256 it must have. */
data class Source(val url: String, val sha256: String)

object Sources {
    /** Android ABI → each project's name for it. Null: not offered on this phone. */
    fun alpineArch(abi: String): String? = when (abi) { "arm64-v8a" -> "aarch64"; "armeabi-v7a" -> "armv7"; "x86_64" -> "x86_64"; else -> null }
    fun ubuntuArch(abi: String): String? = when (abi) { "arm64-v8a" -> "arm64"; "armeabi-v7a" -> "armhf"; "x86_64" -> "amd64"; else -> null }
    fun nodeArch(abi: String): String? = when (abi) { "arm64-v8a" -> "arm64"; "armeabi-v7a" -> "armv7l"; "x86_64" -> "x64"; else -> null }

    fun alpineIndex(arch: String) = "https://dl-cdn.alpinelinux.org/alpine/latest-stable/releases/$arch/latest-releases.yaml"
    fun alpineFile(arch: String, file: String) = "https://dl-cdn.alpinelinux.org/alpine/latest-stable/releases/$arch/$file"
    const val UBUNTU_DIR = "https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/"
    const val NODE_DIR = "https://nodejs.org/dist/latest-v22.x/"

    /** The minirootfs entry of Alpine's latest-releases.yaml: its file name and SHA-256. */
    fun parseAlpine(yaml: String): Pair<String, String>? {
        var inMini = false
        var file: String? = null
        var sha: String? = null
        for (raw in yaml.lines()) {
            val line = raw.trim()
            if (line.startsWith("-")) {
                if (inMini && file != null && sha != null) break
                inMini = false; file = null; sha = null
            }
            val l = line.removePrefix("-").trim()
            when {
                l.startsWith("flavor:") -> inMini = l.substringAfter(':').trim() == "alpine-minirootfs"
                l.startsWith("file:") -> file = l.substringAfter(':').trim()
                l.startsWith("sha256:") -> sha = l.substringAfter(':').trim()
            }
        }
        return if (inMini && file != null && sha != null && SHA.matches(sha) && file.endsWith(".tar.gz")) file to sha else null
    }

    /** Lines of `<sha256>  <file>` (SHA256SUMS, SHASUMS256.txt). */
    fun parseSums(text: String): Map<String, String> = text.lines().mapNotNull { l ->
        val m = Regex("^([0-9a-fA-F]{64})\\s+\\*?(\\S+)$").find(l.trim()) ?: return@mapNotNull null
        m.groupValues[2] to m.groupValues[1].lowercase()
    }.toMap()

    /** The newest Ubuntu Base tarball for [arch] in SHA256SUMS (24.04, 24.04.1 … pick the highest point release). */
    fun pickUbuntu(sums: Map<String, String>, arch: String): Pair<String, String>? = sums.entries
        .filter { Regex("^ubuntu-base-24\\.04(\\.\\d+)?-base-$arch\\.tar\\.gz$").matches(it.key) }
        .maxByOrNull { Regex("24\\.04\\.(\\d+)").find(it.key)?.groupValues?.get(1)?.toInt() ?: 0 }
        ?.let { it.key to it.value }

    fun pickNode(sums: Map<String, String>, arch: String): Pair<String, String>? =
        sums.entries.firstOrNull { Regex("^node-v22\\.\\d+\\.\\d+-linux-$arch\\.tar\\.gz$").matches(it.key) }?.let { it.key to it.value }

    private val SHA = Regex("^[0-9a-f]{64}$")
}
