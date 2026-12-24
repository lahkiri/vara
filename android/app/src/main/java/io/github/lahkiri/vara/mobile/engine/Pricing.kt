package io.github.lahkiri.vara.mobile.engine

/**
 * Prices per million tokens for the models this app knows (Anthropic's published first-party rates, recorded
 * 2026-11). Any other model has no price here: its cost is unknown (null), never zero — the same rule as VARA's
 * core. Cache reads are 10% of input and cache writes 125% (5-minute cache), as published.
 */
object Pricing {
    data class Price(val input: Double, val output: Double, val longInput: Double? = null, val longOutput: Double? = null, val longAbove: Long = Long.MAX_VALUE)

    private val table = mapOf(
        "claude-fable-5-2" to Price(8.0, 40.0),
        "claude-opus-5-5" to Price(4.0, 20.0),
        "claude-opus-5" to Price(5.0, 25.0),
        "claude-opus-4-8" to Price(5.0, 25.0),
        "claude-sonnet-5-5" to Price(2.0, 10.0),
        "claude-sonnet-5" to Price(2.0, 10.0),
        "claude-sonnet-4-6" to Price(3.0, 15.0),
        // Haiku 5.5: prompts over 100K tokens are billed at the higher rate.
        "claude-haiku-5-5" to Price(0.10, 0.50, 0.50, 2.50, 100_000),
        "claude-haiku-4-5" to Price(1.0, 5.0),
    )

    fun of(model: String): Price? = table[model]

    /** Dollars for one call, or null when the model or the usage is unknown. */
    fun cost(model: String, u: Usage?, price: Price? = of(model)): Double? {
        val p = price ?: return null
        if (u == null) return null
        val prompt = u.input + u.cacheRead + u.cacheWrite
        val long = prompt > p.longAbove
        val inRate = (if (long) p.longInput else null) ?: p.input
        val outRate = (if (long) p.longOutput else null) ?: p.output
        return (u.input * inRate + u.cacheRead * inRate * 0.1 + u.cacheWrite * inRate * 1.25 + u.output * outRate) / 1_000_000.0
    }
}
