package io.github.lahkiri.vara.mobile

import io.github.lahkiri.vara.mobile.engine.AnthropicClient
import io.github.lahkiri.vara.mobile.engine.ImageRef
import io.github.lahkiri.vara.mobile.engine.LocalStore
import io.github.lahkiri.vara.mobile.engine.Msg
import io.github.lahkiri.vara.mobile.engine.OpenAiClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class AttachmentsTest {
    private fun pick(name: String, size: Long, mime: String? = null) = PickedFile("content://x/$name", name, size, mime)

    @Test fun limitsAreHonestAndEnforced() {
        assertEquals(null, Attachments.refusal(listOf(pick("a.zip", 1024))))
        assertEquals(null, Attachments.refusal((1..Attachments.MAX_COUNT).map { pick("f$it", Attachments.MAX_BYTES) }))
        assertEquals("too_many", Attachments.refusal((0..Attachments.MAX_COUNT).map { pick("f$it", 10) }))
        assertEquals("too_big", Attachments.refusal(listOf(pick("big.mp4", Attachments.MAX_BYTES + 1))))
        assertEquals("empty", Attachments.refusal(listOf(pick("empty", 0))))
    }

    @Test fun aMessageOfOnlyAPictureIsNeverAnEmptyBubble() {
        assertEquals("\u2022 cat.png", Attachments.withNames("", listOf("cat.png")))
        assertEquals("look\n\u2022 cat.png\n\u2022 a.pdf", Attachments.withNames("look", listOf("cat.png", "a.pdf")))
        assertEquals("look", Attachments.withNames("look", emptyList()))
        assertEquals("\u2022 cat.png", Attachments.displayText("(see the attached files)\n\n[attached files]\n<image id=\"0123456789abcdef.png\" name=\"cat.png\"/>"))
    }

    @Test fun sniffingTrustsBytesNotNames() {
        val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47) + ByteArray(20)
        assertEquals("image/png", Attachments.sniffImage(png))
        assertEquals(null, Attachments.sniffImage("MZ\u0000\u0000".toByteArray()))
        assertEquals("application/zip", Attachments.sniffBinary(byteArrayOf(0x50, 0x4b, 3, 4) + ByteArray(20)))
        assertEquals("video/mp4", Attachments.sniffBinary(ByteArray(4) + "ftypisom".toByteArray() + ByteArray(20)))
    }

    @Test fun lightStoreKeepsBinaryWithHonestNoteAndTextInlined() {
        val root = Files.createTempDirectory("vara-light-attach").toFile()
        val zip = byteArrayOf(0x50, 0x4b, 3, 4) + ByteArray(40) { 7 }
        val (stored, note) = LightAttachments.store(root, "code.zip", zip)
        assertFalse(stored.image)
        assertEquals("application/zip", stored.mime)
        assertTrue(File(root, stored.relPath).readBytes().contentEquals(zip))
        assertTrue(note.contains(stored.relPath))
        assertTrue(note.contains("cannot unzip"))
        assertTrue(note.contains("not sent to you as media"))

        val (_, textNote) = LightAttachments.store(root, "notes.txt", "hello".toByteArray())
        assertTrue(textNote.contains("<file name=\"notes.txt\">"))
        assertTrue(textNote.contains("hello"))
    }

    @Test fun lightImageIsRecordedAndEncodedForVisionProviders() {
        val root = Files.createTempDirectory("vara-light-img").toFile()
        val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47) + ByteArray(20) { 1 }
        val (stored, _) = LightAttachments.store(root, "shot.png", png)
        assertTrue(stored.image)
        assertEquals("image/png", stored.mime)

        val img = ImageRef(stored.relPath, stored.mime, stored.name, "QUJD")
        val history = listOf(Msg.User("look", listOf(img)))
        val openai = OpenAiClient("gpt-4o", { "k" }).requestBody("s", history, emptyList()).toString()
        assertTrue(openai.contains("data:image/png;base64,QUJD"))
        val anthropic = AnthropicClient("claude-x", { "k" }).requestBody("s", history, emptyList()).toString()
        assertTrue(anthropic.contains("\"media_type\":\"image/png\""))
        assertTrue(Attachments.visionLikely("gpt-4o"))
        assertFalse(Attachments.visionLikely("some-text-model"))
    }

    @Test fun imageRefsSurviveTheLogWithoutBase64() {
        val msg = Msg.User("look", listOf(ImageRef("attachments/abc.png", "image/png", "shot.png", "QUJD")))
        val json = LocalStore.msgJson(msg)
        assertFalse(json.toString().contains("QUJD"))
        val back = LocalStore.msgFrom(json) as Msg.User
        assertEquals("attachments/abc.png", back.images[0].path)
        assertEquals(null, back.images[0].data)
    }

    @Test fun displayTextHidesMarkersAndBodies() {
        val content = "please check\n\n[attached files]\n<attachment id=\"aaaaaaaaaaaaaaaa.zip\" name=\"code.zip\" mime=\"application/zip\" size=\"44\"/>\n<file name=\"notes.txt\">\nsecret body\n</file>"
        val shown = Attachments.displayText(content)
        assertTrue(shown.contains("please check"))
        assertTrue(shown.contains("code.zip"))
        assertTrue(shown.contains("notes.txt"))
        assertFalse(shown.contains("<attachment"))
        assertFalse(shown.contains("secret body"))
    }
}
