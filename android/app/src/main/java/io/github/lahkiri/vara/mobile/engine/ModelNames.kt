package io.github.lahkiri.vara.mobile.engine

/**
 * What a key and a model id say by themselves, the same rules as the host's (src/llm/prove.ts);
 * tests/presets-app.test.ts keeps the two equal.
 */
object ModelNames {
    /** Keys that carry their owner's name. A bare `sk-…` belongs to nobody we can name. */
    val OWNERS = listOf(
        "^sk-ant-" to "anthropic",
        "^sk-or-" to "openrouter",
        "^sk-(?:proj|svcacct|admin)-" to "openai",
        "^gsk_" to "groq",
        "^xai-" to "xai",
        "^AIza" to "gemini",
    )

    fun keyOwner(key: String): String? = OWNERS.firstOrNull { Regex(it.first).containsMatchIn(key.trim()) }?.second

    /** Models that answer with something else than words: an agent cannot work with them. */
    const val NOT_CHAT = """(?:^|[/\-_.:])(?:embed(?:ding|dings)?|text-embedding|bge|e5|gte|rerank(?:er)?|whisper|transcribe|tts|speech|audio|realtime|dall-?e|imagen?|images?|flux|sdxl|stable-diffusion|veo|sora|video|moderation|guard|ocr)(?:$|[/\-_.:\d])"""
    private val notChat = Regex(NOT_CHAT, RegexOption.IGNORE_CASE)
    fun isChat(id: String): Boolean = !notChat.containsMatchIn(id)
}
