package io.github.lahkiri.vara.mobile.ui

import org.json.JSONObject

/**
 * How the agent's steps read in the chat: a human title for each tool ("Read file", not `read_file`), one short
 * detail (the path, the command, the topic), never raw JSON; and consecutive steps folded into one group whose
 * failures stay visible without a tap.
 */
object ToolRows {
    private val TITLES: Map<String, Pair<String, String>> = mapOf(
        "read_file" to ("Read file" to "قراءة ملف"),
        "write_file" to ("Write file" to "كتابة ملف"),
        "edit_file" to ("Edit file" to "تعديل ملف"),
        "delete_file" to ("Delete file" to "حذف ملف"),
        "list_dir" to ("List folder" to "عرض مجلد"),
        "glob" to ("Find files" to "بحث عن ملفات"),
        "grep" to ("Search text" to "بحث في النصوص"),
        "shell" to ("Run command" to "تشغيل أمر"),
        "process" to ("Background process" to "عملية في الخلفية"),
        "git_status" to ("Git status" to "حالة git"),
        "git_diff" to ("Git changes" to "تغييرات git"),
        "git_log" to ("Git history" to "سجل git"),
        "git_commit" to ("Commit" to "حفظ في git"),
        "github_connect" to ("GitHub" to "GitHub"),
        "gh" to ("GitHub" to "GitHub"),
        "web_search" to ("Web search" to "بحث في الويب"),
        "web_fetch" to ("Read web page" to "قراءة صفحة ويب"),
        "browser" to ("Browser" to "المتصفح"),
        "desktop" to ("Desktop" to "سطح المكتب"),
        "vara_system" to ("VARA settings" to "إعدادات VARA"),
        "setting_change" to ("Change setting" to "تغيير إعداد"),
        "model_use" to ("Change model" to "تغيير النموذج"),
        "mode_manage" to ("Modes" to "الأوضاع"),
        "switch_mode" to ("Switch mode" to "تبديل الوضع"),
        "skill" to ("Use skill" to "استخدام مهارة"),
        "skill_write" to ("Write skill" to "كتابة مهارة"),
        "skill_toggle" to ("Turn skill on/off" to "تشغيل/إيقاف مهارة"),
        "skill_delete" to ("Delete skill" to "حذف مهارة"),
        "skill_propose" to ("Propose skill" to "اقتراح مهارة"),
        "mcp_manage" to ("MCP servers" to "خوادم MCP"),
        "connector_manage" to ("Connectors" to "الموصلات"),
        "memory" to ("Memory" to "الذاكرة"),
        "chat_read" to ("Read another chat" to "قراءة محادثة أخرى"),
        "chat_share" to ("Note for another chat" to "ملاحظة لمحادثة أخرى"),
        "session_search" to ("Search chats" to "بحث في المحادثات"),
        "delegate" to ("Sub-agents" to "وكلاء فرعيون"),
        "todo" to ("Plan" to "الخطة"),
        "complete" to ("Finish" to "إنهاء"),
        "escalate" to ("Stronger model" to "نموذج أقوى"),
        "ask_user" to ("Question" to "سؤال"),
        "repo_map" to ("Project map" to "خريطة المشروع"),
        "read_symbol" to ("Read symbol" to "قراءة رمز"),
        "tool_output" to ("Earlier output" to "مخرجات سابقة"),
        "preview" to ("Preview" to "معاينة"),
    )

    /** "Read file" / "قراءة ملف"; an unknown tool (an MCP server's) by its own name, spaced: "docs search". */
    fun title(name: String, ar: Boolean): String {
        TITLES[name]?.let { return if (ar) it.second else it.first }
        return name.substringAfterLast("__").replace('_', ' ').trim().ifEmpty { name }
    }

    private val KEYS = listOf("path", "command", "file", "url", "query", "pattern", "topic", "name", "id", "action", "mode", "key", "text", "prompt", "summary")

    /**
     * One short detail from a step's arguments: the first of path / command / url / query / topic… that is set,
     * else the first short text value; never the JSON itself. `vara_system` reads "session abc123", "skill review".
     */
    fun detail(name: String, args: Any?): String {
        val o = when (args) {
            is JSONObject -> args
            is String -> if (args.trimStart().startsWith("{")) try { JSONObject(args) } catch (_: Exception) { null } else return clip(args)
            else -> null
        } ?: return ""
        if (name == "vara_system") {
            val topic = o.optString("topic")
            val what = o.optString("name").ifEmpty { o.optString("id") }.ifEmpty { o.optString("folder") }
            return clip(listOf(topic, what).filter { it.isNotEmpty() }.joinToString(" "))
        }
        // What it did there and where: "click [4]", "open example.com". What was typed is not repeated.
        if (name == "browser") return clip(listOf(o.optString("action"), listOf("url", "reason", "key").firstNotNullOfOrNull { k -> o.optString(k).ifBlank { null } } ?: if (o.has("id")) "[${o.optString("id")}]" else "").filter { it.isNotEmpty() }.joinToString(" "))
        for (k in KEYS) o.optString(k).takeIf { it.isNotBlank() && !it.trimStart().startsWith("{") && !it.trimStart().startsWith("[") }?.let { return clip(it) }
        for (k in o.keys()) (o.opt(k) as? String)?.takeIf { it.isNotBlank() }?.let { return clip(it) }
        return ""
    }

    private fun clip(s: String): String = s.replace(Regex("\\s+"), " ").trim().let { if (it.length > 120) it.take(119) + "…" else it }

    /** What the chat list shows: single items, or a run of two or more consecutive steps as one group. */
    sealed interface Shown {
        val key: String
        data class One(val item: ChatItem) : Shown { override val key get() = item.key }
        data class Steps(val tools: List<ChatItem.Tool>) : Shown {
            override val key get() = "g:" + tools.first().key
            val failed get() = tools.filter { it.status == "failed" || it.status == "denied" }
            val running get() = tools.any { it.status == "running" }
        }
    }

    fun group(items: List<ChatItem>): List<Shown> {
        val out = ArrayList<Shown>()
        var run = ArrayList<ChatItem.Tool>()
        fun flush() {
            if (run.size >= 2) out += Shown.Steps(run) else run.forEach { out += Shown.One(it) }
            run = ArrayList()
        }
        for (it in items) if (it is ChatItem.Tool) run += it else { flush(); out += Shown.One(it) }
        flush()
        return out
    }
}
