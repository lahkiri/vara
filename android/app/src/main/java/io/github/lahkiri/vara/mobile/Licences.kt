package io.github.lahkiri.vara.mobile

/**
 * Everything in this app that others wrote, with the licence it comes under. The texts are files inside the app
 * (`assets/licenses`), so they are there without a network; tests/licences.test.ts compares this list with what ships.
 */
data class Licence(val name: String, val licence: String, val files: List<String>, val version: String? = null)

object Licences {
    val ALL = listOf(
        Licence("VARA", "MIT", listOf("MIT-VARA.txt")),
        Licence("proot", "GPL-2.0-or-later", listOf("GPL-2.0.txt"), "5.1.107.105"),
        // The LGPL is a set of additions to the GPL: neither is whole without the other.
        Licence("talloc", "LGPL-3.0-or-later", listOf("LGPL-3.0.txt", "GPL-3.0.txt"), "2.5.0"),
        Licence("libandroid-shmem", "BSD-3-Clause", listOf("BSD-3-Clause-libandroid-shmem.txt"), "0.7"),
        Licence("AndroidX, Jetpack Compose, Kotlin, kotlinx.coroutines", "Apache-2.0", listOf("Apache-2.0.txt")),
        Licence("IBM Plex Sans", "SIL OFL 1.1", listOf("OFL-IBM-Plex-Sans.txt")),
        Licence("IBM Plex Mono", "SIL OFL 1.1", listOf("OFL-IBM-Plex-Mono.txt")),
        Licence("IBM Plex Sans Arabic", "SIL OFL 1.1", listOf("OFL-IBM-Plex-Sans-Arabic.txt")),
    )

    /** The page this very version came from: the source of proot, talloc and libandroid-shmem is attached to it. */
    fun source(version: String): String = "https://github.com/lahkiri/vara/releases/tag/v$version"
}
