package io.github.lahkiri.vara.mobile.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.nio.file.Files

class FileTreeTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun tree(): Pair<FileTree, File> {
        val root = tmp.newFolder("ws")
        File(root, "src/ui").mkdirs()
        File(root, "src/ui/App.kt").writeText("class App")
        File(root, "src/main.kt").writeText("fun main() {}")
        File(root, "README.md").writeText("# hi")
        File(root, "b.txt").writeText("b")
        File(root, "Assets").mkdirs()
        File(root, "node_modules/x").mkdirs()
        File(root, "node_modules/x/main.kt").writeText("skip")
        return FileTree(root) to root
    }

    /** Field test: a computer chat in the home folder showed .aws and .claude. Same rule on the phone. */
    @Test fun dotFoldersEnvAndKeyFilesAreNeverShownReadOrFound() {
        val (t, root) = tree()
        for (d in listOf(".ssh", ".aws", ".git", ".github/workflows", "deploy")) File(root, d).mkdirs()
        File(root, ".ssh/id_ed25519").writeText("PRIVATE")
        File(root, ".aws/credentials").writeText("SECRET")
        File(root, ".env").writeText("TOKEN=SECRET")
        File(root, "deploy/server.pem").writeText("PRIVATE")
        File(root, "credentials.json").writeText("{}")
        File(root, ".gitignore").writeText("dist")
        File(root, ".github/workflows/ci.yml").writeText("on: push")
        val top = t.list("").map { it.name }
        assertTrue(".github" in top && ".gitignore" in top)
        for (n in listOf(".ssh", ".aws", ".git", ".env", "credentials.json")) assertTrue(n, n !in top)
        assertEquals(emptyList<String>(), t.list("deploy").map { it.name })
        for (bad in listOf(".ssh/id_ed25519", ".aws/credentials", ".env", "deploy/server.pem", "credentials.json", ".aws")) {
            assertNull(bad, t.at(bad))
            assertNull(bad, t.text(bad))
        }
        for (q in listOf("credentials", "id_", ".env", "pem", "aws")) assertEquals(q, emptyList<String>(), t.search(q).map { it.path })
        assertEquals("on: push", t.text(".github/workflows/ci.yml")?.text)
    }

    @Test fun oneFolderAtATimeFoldersFirstThenByName() {
        val (t, _) = tree()
        assertEquals(listOf("Assets", "node_modules", "src", "b.txt", "README.md"), t.list("").map { it.name })
        assertEquals(listOf("src/ui", "src/main.kt"), t.list("src").map { it.path })
        val ui = t.list("src").first()
        assertTrue(ui.dir)
        assertEquals(1, ui.items)
        assertEquals(listOf("src/ui/App.kt"), t.list("src/ui/").map { it.path })
    }

    @Test fun nothingOutsideTheFolderIsReachable() {
        val (t, root) = tree()
        File(root.parentFile, "secret.txt").writeText("no")
        assertNull(t.at("../secret.txt"))
        assertNull(t.at("src/../../secret.txt"))
        assertNull(t.at("./README.md"))
        assertNull(t.at("missing.txt"))
        assertEquals(emptyList<Any>(), t.list("../"))
        assertNull(t.text("../secret.txt"))
        assertEquals("# hi", t.text("/README.md")?.text)
    }

    @Test fun linksAreNeverFollowedOrListed() {
        val (t, root) = tree()
        val outside = tmp.newFolder("outside").also { File(it, "key.pem").writeText("k") }
        Files.createSymbolicLink(File(root, "link").toPath(), outside.toPath())
        assertNull(t.at("link"))
        assertNull(t.at("link/key.pem"))
        assertTrue(t.list("").none { it.name == "link" })
        assertTrue(t.search("key").isEmpty())
    }

    @Test fun searchFindsByNameAnywhereButSkipsHeavyFolders() {
        val (t, _) = tree()
        assertEquals(listOf("src/main.kt"), t.search("MAIN").map { it.path })
        assertEquals(listOf("src/ui"), t.search("ui").map { it.path })
        assertEquals(listOf("src/ui/App.kt"), t.search("app.k").map { it.path })
        assertTrue(t.search("  ").isEmpty())
    }

    @Test fun binaryFilesAreNotShownAsText() {
        val (t, root) = tree()
        File(root, "blob.dat").writeBytes(byteArrayOf(1, 0, 2, 3))
        assertNull(t.text("blob.dat"))
        File(root, "big.txt").writeText("a".repeat(300))
        val big = t.text("big.txt", max = 100)!!
        assertEquals(100, big.text.length)
        assertTrue(big.truncated)
    }

    @Test fun kindsSizesAndPathSteps() {
        assertEquals("image", FileTree.kind("map.PNG"))
        assertEquals("video", FileTree.kind("clip.mp4"))
        assertEquals("binary", FileTree.kind("doc.pdf"))
        assertEquals("text", FileTree.kind("Makefile"))
        assertEquals("812 B", FileTree.size(812))
        assertEquals("2.1 KB", FileTree.size(2_140))
        assertEquals("5.4 MB", FileTree.size(5_662_310))
        assertEquals(listOf("src" to "src", "ui" to "src/ui"), FileTree.crumbs("src/ui/"))
        assertEquals("src", FileTree.parent("src/ui"))
        assertEquals("", FileTree.parent("src"))
    }
}
