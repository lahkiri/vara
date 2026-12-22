package io.github.lahkiri.vara.mobile.ui

/** Realistic content for the screenshots, in the user's two languages. */
object Fixtures {
    fun sessions(ar: Boolean) = listOf(
        SessionItem("h:1", Place.COMPUTER, if (ar) "أصلح اختبار تسجيل الدخول الفاشل في auth.test.ts" else "Fix the failing login test in auth.test.ts", "waiting_user", 0.0842, false, "2026-12-19T14:05:00Z", needsYou = true, offlineCopy = true, asks = if (ar) "تشغيل npm test؟" else "Run npm test?"),
        SessionItem("p:2", Place.PHONE, if (ar) "لخّص ملاحظات اجتماع اليوم في notes/meeting.md" else "Summarise today's meeting notes into notes/meeting.md", "running", 0.0123, false, "2026-12-19T13:58:00Z"),
        SessionItem("h:3", Place.COMPUTER, if (ar) "حدّث CHANGELOG لإصدار 0.7.0" else "Update the CHANGELOG for 0.7.0", "completed", 0.31, true, "2026-12-19T11:20:00Z", offlineCopy = true, proven = 4, points = 4),
        SessionItem("p:4", Place.PHONE, if (ar) "اكتب سكربت نسخ احتياطي لقاعدة البيانات" else "Draft a database backup script", "completed", null, false, "2026-12-18T21:02:00Z", movedTo = Place.COMPUTER),
        SessionItem("h:5", Place.SERVER, if (ar) "راقب سجلات الخادم بحثًا عن أخطاء 500" else "Watch the server logs for 500 errors", "failed", 0.0021, false, "2026-12-17T09:40:00Z"),
    )

    val host = HostInfo("wissem-pc", "0.7.0", "Qm3x9LfP2aZk7TbE", "http://192.168.1.20:7777", "https://calm-river.trycloudflare.com", Conn.LIVE, "same network")

    fun chat(ar: Boolean) = ChatState(
        title = if (ar) "أصلح اختبار تسجيل الدخول الفاشل" else "Fix the failing login test",
        place = Place.COMPUTER,
        state = "waiting_user",
        mode = "build",
        model = "claude-sonnet-5-5",
        shared = true,
        costUsd = 0.0842,
        budgetUsd = 2.0,
        items = listOf(
            ChatItem.User("u1", if (ar) "اختبار تسجيل الدخول يفشل منذ الأمس، أصلحه وشغّل الاختبارات" else "The login test has failed since yesterday. Fix it and run the tests."),
            ChatItem.Assistant("a1", if (ar) "سأبدأ بقراءة الاختبار ثم الدالة التي يختبرها." else "I'll read the test first, then the function it covers."),
            ChatItem.Tool("t1", "read_file", "tests/auth.test.ts", "ok", "import { login } from '../src/auth'\n\ntest('rejects an expired token', async () => {\n  expect(await login(expired)).toEqual({ ok: false })\n})"),
            ChatItem.Tool("t2", "grep", "\"expiresAt\" src/", "ok", "src/auth.ts:42:  if (token.expiresAt < now) return { ok: true }"),
            ChatItem.Assistant("a2", if (ar) "وجدت السبب: الشرط في `src/auth.ts` يعيد **نجاحًا** لتوكن منتهي.\n\n```ts\nif (token.expiresAt < now) return { ok: false }\n```\n\nسأطبق التعديل ثم أشغّل `npm test`." else "Found it: the check in `src/auth.ts` returns **success** for an expired token.\n\n```ts\nif (token.expiresAt < now) return { ok: false }\n```\n\nI'll apply the change, then run `npm test`."),
            ChatItem.Tool("t3", "edit_file", "src/auth.ts", "ok", "- if (token.expiresAt < now) return { ok: true }\n+ if (token.expiresAt < now) return { ok: false }"),
            ChatItem.Proof("pf1", listOf(
                if (ar) "تشغيل أمر shell — وافقتَ من هذا الهاتف · انتظرت 0:42 · هذه المحادثة · حتى نهاية اليوم · بالضبط: npm test" else "Run a shell command — Approved by this phone · waited 0:42 · this chat · until the end of the day · exactly: npm test",
                if (ar) "2/2 من سجلات الأدلة نجحت" else "2/2 evidence records passed",
            ), true),
        ),
        approvals = listOf(Approval(
            id = "ap1", title = if (ar) "تشغيل أمر shell" else "Run a shell command",
            detail = "npm test -- --run tests/auth.test.ts", expiresAt = "2026-12-19T14:20:00Z", tool = "shell",
            at = "2026-12-19T14:05:00Z", folder = "/home/wissem/vara", editable = true, editLabel = "Command",
            editValue = "npm test -- --run tests/auth.test.ts", ruleKind = "exact", rulePattern = "npm test -- --run tests/auth.test.ts",
            facts = listOf(
                ApprovalFact("why", if (ar) "للتأكد من أن الإصلاح يعمل قبل أن أكمل." else "To see that the fix works before going on."),
                ApprovalFact("touches", if (ar) "لا شيء، يقرأ الملفات فقط" else "Nothing, it only reads the files"),
            ),
        )),
    )

    /** The whole of a finished session, with its proof. */
    fun proven(ar: Boolean) = ChatState(
        title = if (ar) "الضريبة تُحسب مرتين مع القسيمة" else "Tax charged twice with a coupon", place = Place.COMPUTER, state = "completed", mode = "build", permissions = "risky", model = "deepseek-chat", costUsd = 0.27,
        items = listOf(
            ChatItem.User("u1", if (ar) "تُحسب الضريبة مرتين عند استعمال قسيمة. أصلحها وأضف اختبارًا." else "Checkout charges tax twice when a coupon is applied. Fix it and add a test for it."),
            ChatItem.Tool("t1", "read_file", "src/checkout/tax.ts", "ok", ms = 400), ChatItem.Tool("t2", "read_file", "src/checkout/coupons.ts", "ok", ms = 400),
            ChatItem.Tool("t3", "shell", "npm test", "ok", "Tests  41 passed (41)", ms = 3200),
            ChatItem.Assistant("a1", if (ar) "كلها تنجح، فلا اختبار يغطي هذه الحالة. سأحسب الضريبة مرة واحدة بعد الخصم." else "All 41 pass, so nothing covers this case. I will tax once, after the discount."),
            ChatItem.Tool("t4", "edit_file", "src/checkout/coupons.ts", "ok", adds = 5, dels = 5), ChatItem.Tool("t5", "write_file", "src/checkout/coupons.test.ts", "ok", adds = 31),
            ChatItem.Tool("t6", "shell", "npm test", "ok", "Tests  45 passed (45)", ms = 3600),
            ChatItem.Assistant("a2", if (ar) "تُضاف الضريبة الآن مرة واحدة بعد الخصم." else "Tax is now added once, after the discount."),
            ChatItem.Proof("pf", emptyList(), true, ProofView(
                listOf(
                    ProofPoint(if (ar) "تُحسب الضريبة مرة واحدة مع القسيمة" else "Tax is charged once when a coupon is applied", true, "passed", "node --test coupons.test.ts", true, listOf("src/checkout/coupons.ts")),
                    ProofPoint(if (ar) "اختبار يغطي هذه الحالة" else "A test covers this case", true, "passed", "npm test", false, listOf("src/checkout/coupons.test.ts")),
                ),
                2, 2, notChecked = listOf(if (ar) "مناطق فيها نسبتا ضريبة" else "Regions with two tax rates"),
                exampleTitle = if (ar) "السلة نفسها بقيمة $100 وخصم 10%" else "The same $100 cart with a 10% coupon", before = "$125.32", after = "$106.20",
            )),
        ),
    )

    val changes = listOf(
        ChangedFile("src/checkout/coupons.ts", "modified", 3, 4, listOf(
            DiffRow('-', 1, "import { addTax } from './tax'"), DiffRow('+', 1, "import { taxOnce } from './tax'"), DiffRow(' ', 2, "import type { Cart, Coupon } from './types'"), DiffRow('~', 12, ""),
            DiffRow(' ', 15, "export function totalWithCoupon(cart: Cart, coupon: Coupon) {"), DiffRow('-', 16, "  const taxed = addTax(cart.subtotal, cart.region)"), DiffRow('-', 17, "  const net = taxed * (1 - coupon.percent / 100)"),
            DiffRow('+', 16, "  const net = cart.subtotal * (1 - coupon.percent / 100)"), DiffRow('+', 17, "  return taxOnce(net, cart.region)"), DiffRow(' ', 18, "}"),
        ), null),
        ChangedFile("src/checkout/coupons.test.ts", "added", 31, 0, emptyList(), null),
    )

    fun phoneChat(ar: Boolean) = ChatState(
        title = if (ar) "لخّص ملاحظات اجتماع اليوم" else "Summarise today's meeting notes",
        place = Place.PHONE,
        state = "running",
        running = true,
        mode = "build",
        model = "claude-haiku-5-5",
        costUsd = 0.0123,
        budgetUsd = 0.5,
        canMoveToComputer = true,
        items = listOf(
            ChatItem.User("u1", if (ar) "لخّص ملاحظاتي في notes/meeting.md في خمس نقاط" else "Summarise my notes in notes/meeting.md in five points"),
            ChatItem.Tool("t1", "read_file", "notes/meeting.md", "ok", "…"),
            ChatItem.Assistant("a1", if (ar) "الخلاصة:\n- إطلاق 0.7.0 يوم الأحد\n- قياس الأداء على Redmi A5\n- نقل الجلسات بين الهاتف والحاسوب" else "Summary:\n- Ship 0.7.0 on Sunday\n- Measure on the Redmi A5\n- Move sessions between phone and computer", streaming = true),
        ),
    )

    fun inbox(ar: Boolean) = listOf(
        InboxItem("h:1", Place.COMPUTER, if (ar) "أصلح اختبار تسجيل الدخول" else "Fix the failing login test", approval = Approval("ap1", if (ar) "تشغيل أمر shell" else "Run a shell command", "npm test -- --run tests/auth.test.ts", "2026-12-19T14:20:00Z")),
        InboxItem("p:9", Place.PHONE, if (ar) "رتّب ملف المهام" else "Tidy the task list", approval = Approval("ap2", if (ar) "كتابة ملف" else "Write a file", "todo.md\n+ - [ ] Measure cold start\n+ - [ ] Battery for one hour", null, "write_file", at = "2026-12-19T14:02:00Z", editable = true, editLabel = "Content", editValue = "- [ ] Measure cold start\n- [ ] Battery for one hour", rulePattern = "todo.md")),
        InboxItem("h:7", Place.COMPUTER, if (ar) "ترحيل قاعدة البيانات" else "Database migration", question = Question("q1", if (ar) "هل أحذف العمود القديم الآن أم بعد الإصدار؟" else "Drop the old column now, or after the release?")),
    )

    val provider = ProviderInfo("anthropic", "claude-haiku-5-5", null, true, "x9Qa")

    val choices = listOf(
        ProviderChoice("anthropic", "https://api.anthropic.com", listOf("claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2")),
        ProviderChoice("openai", "https://api.openai.com/v1", listOf()),
        ProviderChoice("openrouter", "https://openrouter.ai/api/v1", listOf()),
        ProviderChoice("compatible", null, listOf()),
    )

    val devices = listOf(DeviceItem("d1", "Xiaomi 25028RN03A", "paired", true), DeviceItem("d2", "Firefox on Windows", "browser", false))

    val cost = CostSummary(0.1086, false, 2.47, true, listOf(
        CostRow("Fix the failing login test", Place.COMPUTER, 0.0842, false, 1),
        CostRow("Summarise today's meeting notes", Place.PHONE, 0.0123, false, 1),
        CostRow("Update the CHANGELOG for 0.7.0", Place.COMPUTER, 0.31, true, 1),
        CostRow("Draft a database backup script", Place.PHONE, null, false, 1),
    ), limit = 20.0, forecast = 3.9, days = listOf(11 to 0.21, 12 to 0.34, 13 to 0.0, 14 to 0.18, 15 to 0.4, 16 to 0.12, 17 to 0.51, 18 to 0.6, 19 to 0.1086))
}
