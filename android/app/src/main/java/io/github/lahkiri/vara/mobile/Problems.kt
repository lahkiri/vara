package io.github.lahkiri.vara.mobile

import android.content.Context
import io.github.lahkiri.vara.mobile.linux.LinuxLink
import org.json.JSONObject

/** A failure in the person's words: what happened, what to do about it, and the exact message for whoever wants it. */
data class Said(val title: String, val help: String? = null, val detail: String? = null) {
    /** The same in one line, for a message that leaves by itself. */
    val line: String get() = if (help != null && detail == null) help else title
}

/** The kind of a failure as the host names it (core/problem.ts), with its exact message. */
data class Problem(val code: String, val detail: String? = null)

/**
 * The words of each kind, the same ones the browser uses. A host too old to name the kind sends only the HTTP
 * status and its message; the kind then comes from the status, as the host itself would do it.
 */
object Problems {
    val WORDS: Map<String, Pair<Int, Int?>> = mapOf(
        "no_credit" to (R.string.pb_no_credit to R.string.pb_no_credit_h),
        "key_refused" to (R.string.pb_key_refused to R.string.pb_key_refused_h),
        "model_gone" to (R.string.pb_model_gone to R.string.pb_model_gone_h),
        "provider_busy" to (R.string.pb_provider_busy to R.string.pb_provider_busy_h),
        "provider_down" to (R.string.pb_provider_down to R.string.pb_provider_down_h),
        "provider_silent" to (R.string.pb_provider_silent to R.string.pb_provider_silent_h),
        "wrong_provider" to (R.string.pb_wrong_provider to R.string.pb_wrong_provider_h),
        "wrong_address" to (R.string.pb_wrong_address to R.string.pb_wrong_address_h),
        "context_full" to (R.string.pb_context_full to R.string.pb_context_full_h),
        "declined" to (R.string.pb_declined to R.string.pb_declined_h),
        "you_paused" to (R.string.pb_you_paused to null),
        "limit" to (R.string.pb_limit to null),
        "budget" to (R.string.pb_budget to null),
        "oauth_app" to (R.string.pb_oauth_app to R.string.pb_oauth_app_h),
        "signin_again" to (R.string.pb_signin_again to R.string.pb_signin_again_h),
        "program_missing" to (R.string.pb_program_missing to R.string.pb_program_missing_h),
        "tool_down" to (R.string.pb_tool_down to R.string.pb_tool_down_h),
        "signed_out" to (R.string.pb_signed_out to R.string.pb_signed_out_h),
        "session_gone" to (R.string.pb_session_gone to R.string.pb_session_gone_h),
        "folder_gone" to (R.string.pb_folder_gone to R.string.pb_folder_gone_h),
        "folder_wide" to (R.string.pb_folder_wide to R.string.pb_folder_wide_h),
        "gone" to (R.string.pb_gone to null),
        "not_allowed" to (R.string.pb_not_allowed to R.string.pb_not_allowed_h),
        "off_here" to (R.string.pb_off_here to null),
        "working" to (R.string.pb_working to R.string.pb_working_h),
        "too_large" to (R.string.pb_too_large to null),
        "invalid" to (R.string.pb_invalid to null),
        "secret_in_chat" to (R.string.pb_secret_in_chat to R.string.pb_secret_in_chat_h),
        "too_many" to (R.string.pb_too_many to R.string.pb_too_many_h),
        "invite_unknown" to (R.string.pb_invite_unknown to R.string.pb_invite_unknown_h),
        "invite_used" to (R.string.pb_invite_used to R.string.pb_invite_used_h),
        "invite_expired" to (R.string.pb_invite_expired to R.string.pb_invite_expired_h),
        "no_network" to (R.string.pb_no_network to R.string.pb_no_network_h),
        "no_link" to (R.string.pb_no_link to R.string.pb_no_link_h),
        "unknown" to (R.string.pb_unknown to null),
        "offline" to (R.string.pb_offline to R.string.pb_offline_h),
    )

    /** Kinds whose exact message is the useful part: it names the field or the step to change. */
    private val SPOKEN = setOf("invalid", "unknown", "gone", "off_here")

    fun of(status: Int): String = when (status) {
        401 -> "signed_out"
        403 -> "not_allowed"
        404, 410 -> "gone"
        409 -> "working"
        413 -> "too_large"
        429 -> "too_many"
        400, 415, 422 -> "invalid"
        else -> "unknown"
    }

    /** [about] is the provider the failure is about, when it is about one. */
    fun say(c: Context, p: Problem, about: String? = null): Said {
        val code = if (p.code in WORDS) p.code else "unknown"
        val (title, help) = WORDS.getValue(code)
        val name = about?.ifBlank { null } ?: c.getString(R.string.pb_provider)
        val raw = p.detail?.trim()?.ifEmpty { null }
        val words = c.getString(title, name)
        return when {
            code == "invalid" && raw != null && raw.length <= 220 -> Said(raw)
            code in SPOKEN && raw != null && raw.length <= 220 -> Said(words, raw)
            else -> Said(words, help?.let { c.getString(it, name) }, raw)
        }
    }

    /** What went wrong with a call, whoever refused it. */
    fun of(c: Context, e: Throwable): Said = when {
        e is HttpError && e.status == 410 -> Said(c.getString(R.string.pb_signed_out), c.getString(R.string.pb_signed_out_h))
        e is HttpError -> say(c, Problem(e.code ?: of(e.status), e.message))
        e is LinuxLink.Refused -> say(c, Problem(e.code ?: of(e.status), e.message))
        e is java.net.SocketTimeoutException || e is java.net.ConnectException || e is java.net.UnknownHostException -> Said(c.getString(R.string.err_unreachable))
        else -> Said(e.message?.ifBlank { null } ?: c.getString(R.string.err_generic))
    }

    /** The provider a refused key belongs to, when the host could tell. */
    fun provider(body: String): String? = runCatching { JSONObject(body) }.getOrNull()?.optString("provider")?.ifBlank { null }

    /** The host's answer to a refused call: its message and, on newer hosts, the kind. */
    fun read(status: Int, body: String): Pair<String, String?> {
        val o = runCatching { JSONObject(body) }.getOrNull()
        return (o?.optString("error")?.ifBlank { null } ?: "HTTP $status") to o?.optString("code")?.ifBlank { null }
    }
}
