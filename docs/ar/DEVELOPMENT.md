<div dir="rtl">

# دليل التطوير — VARA

[English](../DEVELOPMENT.md) · **العربية**

وثيقة **عميقة**: كيف تطوّر المشروع بأمان دون كسر ما يعمل. إن أردت فقط تشغيل الأداة ارجع إلى [README](../../README.ar.md)، وإن أردت فهم البنية إلى [ARCHITECTURE](ARCHITECTURE.md).

---

## 1. البيئة والتهيئة

<div dir="ltr">

```bash
npm install          # Node >= 20 (الـ CI يشغّل Node 20 و22 على Ubuntu وWindows وmacOS)
npm run check        # البوابة الكاملة: typecheck + test + build
npm link             # يوفّر الأمر `vara` عالمياً للتجربة اليدوية
```

</div>

أوامر فردية:

| الأمر | الوظيفة |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` للتطبيق ولـ `ui/` |
| `npm test` | `vitest run` (الافتراضي: الوضع أحادي التشغيل) |
| `npm run dev [args]` | تشغيل من المصدر مباشرة عبر `tsx` — لتطوير VARA نفسه بلا إعادة بناء (مثال: `npm run dev run "مهمة"`) |
| `npm run dev:ui` | مضيف تطوير بنموذج **مُمثَّل** ومجلد بيانات مؤقت، لبناء واجهة المتصفح واختبارها بلا مفتاح ولا تكلفة؛ يطبع رابطَي المالك والضيف |
| `npm run build:ui` | تجميع `ui/` في `src/server/ui-assets.ts` (مُولَّد ومتجاهَل في git؛ يعمل تلقائياً قبل typecheck وtest وbuild وdev) |
| `npm run test:watch` | مراقبة أثناء التطوير |
| `npm run build` | بناء `dist/` |
| `npm run check` | البوابة الثلاثية — **إلزامية قبل كل push** |

**لا git commit قبل أن تكون `npm run check` خضراء بالكامل.** الفشل يُبلَّغ كما هو — لا يُخفى ولا يُجمَّد.

---

## 2. خريطة المشروع

<div dir="ltr">

```
src/
  cli.tsx          نقاط الدخول: TUI / run / resume / sessions / ui / serve / invite / guests / setup / providers / secret / config / doctor
  doctor.tsx       `vara doctor`
  runtime.ts       يبني المزوّد ويحلّ المفاتيح (الخزنة ثم البيئة)
  version.ts       الإصدار يُحقن وقت البناء
  core/
    types.ts       كل الأنواع — مصدر الحقيقة. أي تغيير هنا ينتشر؛ راجع كل المستخدمين.
    engine.ts      الحلقة الواحدة، الميزانية، الإثبات، رفض الإكمال الكاذب (أكبر ملف — تعامل بحذر)
    intent.ts      مصنّف رسائل حتمي (عربي + إنجليزي)
    prompt.ts      رسالة النظام
    session.ts     إنشاء الجلسة + تحقق مدخلات zod
    store.ts       لقطة الحالة + سجل الأحداث على القرص
    runner.ts      إقلاع المحرك مع إيقاف نظيف
    runner-factory.ts  المكان الوحيد الذي يربط الجلسة بالمزوّد والمهارات والميزانيات وMCP
    skills.ts  builtin-skills.ts   اكتشاف SKILL.md والمهارات التسع عشرة المدمجة
    context.ts     تقدير الرموز ونافذة السياق
  tools/
    types.ts       عقد الأداة (Tool<T>) وتحويل zod → JSON Schema
    registry.ts    كل الأدوات + `toolsForMode(plan|build)`
    permissions.ts authorize() — الممر الوحيد لكل تنفيذ
    shelf.ts       أدوات تنتظر حتى تُطلب (`find_tool` و`use_tool`)
    fs-tools.ts  shell-tool.ts  git-tools.ts  control-tools.ts  search.ts  …
  llm/
    provider.ts    عقد المزوّد + createProvider + عقد أحداث البث
    openai.ts  anthropic.ts  retry.ts  sse.ts
    registry.ts    سجل النماذج: نافذة السياق + التسعير
    usage.ts  cost.ts      تطبيع الاستهلاك؛ والتكلفة لا تخمّن أبداً (null بدل 0)
    capabilities.ts        أي النماذج تفكّر وكيف
    presets.ts  discovery.ts   قوالب المزوّدين؛ سحب النماذج واختبارها
  mcp/             client.ts (stdio + HTTP)، hub.ts، input.ts
  security/        vault.ts (AES-256-GCM)، redact.ts (scrubAll)
  config/          config.ts (zod)، providers.ts (عمليات المزوّدين الصرفة)، paths.ts (VARA_HOME)، refs.ts
  server/          access.ts، host.ts، http.ts، manage.ts، commands.ts، ui-assets.ts (مُولَّد)
  tui/             App.tsx + keymap.ts (السياسة الوحيدة للمفاتيح) + مكوّنات العرض
ui/                واجهة المتصفح (React): src/components وi18n.ts وcommands.ts وmd.ts وtranscript.ts والأنماط
android/           تطبيق أندرويد (Kotlin وCompose)؛ انظر docs/ar/MOBILE.md §8
design/tokens.mjs  كل لون ومقاس، مرة واحدة
tests/             انظر §4
scripts/
  build-ui.mjs          يجمّع ui/ في src/server/ui-assets.ts
  dev-host.ts           مضيف التطوير بالنموذج المُمثَّل
  package-release.mjs   حزم الإصدار المستقلة (حزمة esbuild + Node مرفق)
  live-flow-check.ts    تدفق حيّ حقيقي ضد مزوّد (انظر §4)
  live-usage-check.ts   استدعاء حيّ واحد لفحص تطبيع الاستهلاك والتسعير
  demo-host.ts          المتجر التجريبي الذي تُلتقط عليه كل صورة (وأجزاؤه demo-*.ts)
  capture-*.ts  compose-pictures.ts   صور الوثائق (بالأسفل)
  size.mjs              عدد الملفات والأسطر لكل مجلد، لأجل ARCHITECTURE §1.1
install.ps1  install.sh      المثبّتات بأمر واحد
.github/workflows/  ci.yml (3 أنظمة × Node 20/22، والتطبيق)، beta.yml (كل تغيير شيفرة على `dev`)، release.yml (كل وسم)
```

</div>

**قواعد كتابة الكود** (ملزمة):

- **لا mutation**: أنشئ كائنات جديدة (`{...obj}`)، لا تعدّل الممرَّرة.
- **ملفات صغيرة**: 200–400 سطر عادة، 800 حدّ أقصى. `App.tsx` و`engine.ts` استثناءات قائمة بأصل موثّق — لا تُطِلهما.
- **كل إدخال خارجي يمرّ على zod**: إعدادات، مدخلات مستخدم، استدعاءات نماذج.
- **لا `console.log` في `src/`** إلا في أسطح سطر الأوامر (`cli.tsx` و`doctor.tsx` و`server/commands.ts`).
- **الأخطاء تُبلَّغ برسالة تفيد المستخدم**، لا بـ `catch {}` صامت.
- ‏**unknown ≠ 0**: أي قيمة غير معروفة تبقى `null`/`unknown` في كل الطبقات حتى العرض.

---

## 3. كيف تضيف شيئاً

### أداة جديدة

1. أنشئها في الملف المناسب تحت `src/tools/` بنمط `Tool<T>` الموجود (اسم، وصف، مخطط zod، `readonly` صادق، `run`).
2. سجّلها في `tools/registry.ts` وأضفها إلى `toolsForMode` بالوضع الصحيح.
3. **إن كانت قادرة على الكتابة فلا تجعلها `readonly` أبداً** — هذا العلم هو الذي يفرض plan-mode على الأداة.
4. اختبار في `tests/`: نجاح في build، ورفض في plan، وفحص guard إن وُجد.
5. يُرسل الوصف إلى النموذج مع كل طلب: قل متى تُستعمل الأداة بأقل كلمات تؤدي الغرض.
6. حدّث جدول الأدوات في ARCHITECTURE والقائمة في REFERENCE (باللغتين؛ ويسمّي `tests/reference-doc.test.ts` ما ينقص).

### أمر TUI جديد

أضفه إلى `COMMANDS` في `src/tui/commands.ts` مع مجموعته `group` (مصدر وحيد: القائمة + `/help` + اللوحة + الإرسال)، ثم عالجه في `submit`/`runCommand` في `App.tsx`، وأضف اختباراً يكتب اسمه فعلياً في `tests/tui-app.test.tsx`.

### اختصار جديد

**لا تُسجَّل المعالج في المكوّن.** السياسة كلها في `resolveKey` (`src/tui/keymap.ts`):

1. أضف الفرع وأعد `KeyAction` محدّداً.
2. عالج الـ `KeyAction` في `App.tsx` (عبر المرآة ref إن كان يقرأ حالة).
3. أضف السطر إلى `KEYS_HELP` + التلميح المناسب في الواجهة.
4. أضف السطر إلى مصفوفة الاختصارات في `tests/keymap.test.ts` — هذه المصفوفة ليست توثيقاً، إنها خط الدفاع.

### أمر أو إعداد جديد في واجهة المتصفح

الأوامر: أضف `Cmd` حيث يستطيع الشخص استعماله (`SessionPage.tsx` لأوامر الجلسة و`App.tsx` للعامة) فيظهر فوراً في `/` ولوحة الأوامر والمساعدة. النصوص: أضف المفتاح إلى **القاموسين** في `ui/src/i18n.ts` (يفشل اختبار إن نقص مفتاح عربي). إجراء إدارة جديد: أضفه إلى `src/server/manage.ts` (للمالك فقط، عبر `update()`)، ووجّهه في `Manager.route`، وأضف حالة إلى `tests/manage.test.ts`.

### الألوان وألوان التمييز والكثافة (رموز التصميم)

ألوان واجهة المتصفح مصدرها واحد: `design/tokens.mjs`. الأسماء تقول **لماذا** يُستعمل اللون (`--c-text` و`--c-line` و`--c-bg-card`)، ويجب أن يجيب الفاتح والداكن عن كل منها. بعد التعديل شغّل `node scripts/build-tokens.mjs` فيكتب `ui/src/tokens.css`؛ ويفشل `tests/design-tokens.test.ts` إذا انحرف الملف، أو اختلف الفاتح والداكن في مفتاح، أو نزل تباين نص أي لون تمييز عن 4.5:1. ويربط `ui/src/bridge.css` أسماء متغيرات التطبيق (`--bg` و`--surface` و`--brand`…) بالرموز للثيمات الثلاثة التي يشحنها VARA (`system` و`vara` و`light`)، أما اللوحات المجتمعية في `ui/src/theme.ts` فتضبط ألوانها بنفسها. ولون التمييز (`data-accent`) والكثافة (`data-density`) سمتان على `<html>` تُختاران من الإعدادات ← المظهر وتُحفظان في `localStorage`. لا تكتب لوناً ثابتاً في ورقة أنماط: أضف رمزاً أو أعد استعمال موجود.

### صور جديدة

كل صورة في الوثائق هي الواجهة الحقيقية على متجر تجريبي؛ والمكتوب مسبقًا هو كلام النموذج فقط. لا شيء مرسوم باليد، ولا يظهر في أي صورة اسم أو مسار أو هاتف حقيقي.

<div dir="ltr">

```bash
npx tsx scripts/capture-screens.ts      # docs/img/web-*.png وdemo.gif
npx tsx scripts/capture-terminal.ts     # docs/img/term-*.png وtui.gif
SCREENS=<folder> npx tsx scripts/compose-pictures.ts   # التطبيق وبانرات README
```

</div>

‏`SCREENS` هو مرفق CI المفكوك `vara-mobile-screens` (شاشات التطبيق كما ترسمها اختباراته). و`VARA_BROWSER` يسمّي المتصفح حين لا يُعثر على واحد. و`scripts/capture-video-kit.ts <folder>` يلتقط الواجهة نفسها بدقة 4K، كاملة وطبقات، لأجل فيلم.

### نموذج جديد في السجل

في `src/llm/registry.ts` أضف `ModelSpec` بتسعير صحيح فقط إن عرفته تسعيراً **صريحاً**. تسعير مقدَّر بحذاء = انتهاك لقاعدة حقيقة التكلفة.

---

## 4. الاختبارات

### العزل — غير قابل للتفاوض

‏`tests/setup.ts` يضبط `VARA_HOME` إلى مجلد مؤقت **قبل** استيراد أي وحدة من `src/` (لأن `paths.ts` يقرأه عند الاستيراد). بدون هذا تُكتب الجلسات والمخزن في `~/.vara` الحقيقي. لا تحذف هذه الطبقة ولا تتجاوزها.

الاختبارات المعزولة وحدها كافية للبوابة — **لا تشغّل اختباراً حقيقياً ضد مزوّد مدفوع** ضمن `npm test`.

### أنماط الاختبار المُثبتة

- ‏**FakeProvider**: سكربت سلوكيات ينفد ثم "يعلّق للأبد" — المحاكاة الوحيدة الأمينة لنموذج عالق، وتمنع تسرّب أحداث جلسة مُغلقة.
- **الكتابة الفعلية للمفاتيح** (`\t`, `\r`, `\x0b`, `\x1b`, `\x0e`, `\x17`): لا تستدعي معالجاً مباشرة وتدّعي أن الاختصار يعمل — اكتب المفتاح واقرأ الشاشة.
- **اختبارات الخادم** تشغّل `startServer` حقيقياً على المنفذ 0 بمزوّد صدى ومخزن وصول مؤقت (`tests/server.test.ts` و`tests/manage.test.ts`)؛ و`Manager` يستقبل اعتمادياته مَحقونة فلا يلمس أي اختبار الشبكة ولا الخزنة.
- ‏**`vi.waitFor` للمواعيد**: القيم الافتراضية قصيرة (1s) بينما بعض الاكتمالات الحقيقية ~1.5s — ارفع المهلة صراحة حيث تحتاج.
- **فخّ متكرر**: لا تكتب مفتاحين متتاليين دون `waitFor` بينهما؛ الحالة قد لا تكون قد استقرت بعد.
- **فخّ عزل الوحدات في vitest**: الاستيراد الثابت (`import x from '...'`) والاستيراد الديناميكي (`await import('...')`) قد يقعان على **مثيلَي وحدة منفصلَين** داخل نفس الملف. عملياً: لو اختبرت `registerSecret` من الملف بينما يستورد المحرك `scrubAll`، قد لا يقرأ المحرك تسجيلك. الحل: استورد ديناميكياً كل ما يعتمد على حالة مشتركة، أو اختبر ما يلتقطه `scrubAll` (أنماط `sk-…`) لا ما سجّلته يدوياً. انظر `tests/engine.test.ts` و`tests/runtime-refs.test.ts`.

### الاختبار المرجعي للتكلفة

‏`npx tsx scripts/cost-bench.ts` يشغّل سيناريوهات مكتوبة عبر المحرك الحقيقي مع مزوّد وهمي يقيس (`tests/bench/scenarios.ts`) ويطبع جداول `docs/ar/COST.md` §7. و`tests/cost-bench.test.ts` يبقي اتجاهها كاختبارات انحدار (`VARA_BENCH_LONG=1` يضيف الجلسة ذات الـ90 استدعاء). عند تغيير أي شيء يؤثر في ما يُرسَل إلى النموذج (نص الموجّه، تشكيل مخرجات الأدوات، الضغط، التوجيه) أعد تشغيله وحدّث الأرقام في `docs/COST.md` و`docs/ar/COST.md` — الادّعاء في الوثائق يجب أن يكون رقماً طبعه السكربت. الذاكرة المؤقتة في الاختبار مُحاكاة؛ فلا تعرض أرقامه كقياسات حيّة.

### ملفات خط الدفاع — لا تُضعف

| الملف | ما يحرسه |
| --- | --- |
| `tests/keymap.test.ts` | مصفوفة الاختصارات كاملة — أي حذف اختصار يفشل هنا |
| `tests/commands.test.ts` | قائمة الأوامر و`/help` |
| `tests/tui-app.test.tsx` | تكامل دورة الحياة: إنشاء، تبويبات، لوحة، أوامر أثناء الترحيب |
| `tests/engine.test.ts` | رفض الإكمال الكاذب — أهم وعود المشروع |
| `tests/permissions.test.ts` | plan/build وسياسة الأوامر |
| `tests/redact.test.ts` `tests/vault.test.ts` | عدم تسرّب الأسرار |
| `tests/runtime-refs.test.ts` | `apiKeySecret`/`apiKeyEnv` اسمان لا مفتاحاً، ورسالة "No API key" بلا مفتاح |
| `tests/access.test.ts` `tests/server.test.ts` `tests/manage.test.ts` | صلاحيات الضيوف، التحصين، وحصر الإدارة بالمالك |

### فحوصات حيّة (اختيارية، عند الشك في سلوك المزوّد الحقيقي)

<div dir="ltr">

```powershell
$env:VARA_HOME="C:\temp\vara-live-home"   # مجلد قابل للتخلص — لا تستخدم ~/.vara
$env:VARA_LIVE_KEY_ENV="OPENAI_API_KEY"   # اسم متغيّر البيئة الذي يحمل المفتاح (الافتراضي OPENAI_API_KEY)
$env:OPENAI_API_KEY="..."                  # من مصدر آمن — لا تلصقه في ملف
$env:VARA_LIVE_BASE_URL="https://api.openai.com/v1"   # اختياري، وهذا هو الافتراضي
$env:VARA_LIVE_MODEL="gpt-4o-mini"                    # اختياري، وهذا هو الافتراضي
npx tsx scripts\live-flow-check.ts         # تدفق حقيقي كامل: أداة → تحقق → قبول
npx tsx scripts\live-usage-check.ts        # استدعاء واحد: تطبيع الاستهلاك + التسعير
```

</div>

هذه السكربتات تثبت ما لا تثبته الاختبارات المُزيفة: سلوك الـ SSE الحقيقي، صيغ الاستهلاك، ومسار التحقق الفعلي.

---

### فحوصات يدوية للتحكم الحقيقي بالنظام والمتصفح (قبل كل إصدار)

لا يقود الـ CI سطح مكتب ولا متصفحاً حقيقيين. شغّل هذه يدوياً على الأجهزة التي تصدر لها:

<div dir="ltr">

```bash
npx tsx scripts/browser-smoke.ts     # Chrome/Edge حقيقي: فتح وكتابة ونقر، ورفض كلمة المرور والدفع وعنوان البيانات، ولقطة
npx tsx scripts/desktop-smoke.ts --move   # شاشة حقيقية: لقطة، عنوان النافذة الأمامية، تحريك المؤشر (لا ينقر ولا يكتب أبداً)
```

</div>

سطح المكتب على **macOS** (يحتاج إذن Accessibility وScreen Recording لطرفيتك) و**Linux** (X11 مع `xdotool` و`scrot` أو ImageMagick) مكتوب لكنه لم يُتحقَّق: قبل ادعاء دعمه شغّل `desktop-smoke.ts` ثم جلسة قصيرة تفتح محرر نصوص وتكتب سطراً وتحفظ بـ Ctrl+S، وتأكد أن إيقاف الجلسة مؤقتاً يوقف الإجراء التالي.

---

## 5. فخاخ Ink المُوثّقة (اقرأها قبل لمس `App.tsx`)

1. **الاقتران القديم** — `useInput` يُعاد تثبيته كل رسم؛ مفتاح قد يصل قبل تسطير التأثيرات. القاعدة: **مرآة refs** تُكتب كل رسم (`overlayRef`, `escArmedRef`, `draftKindRef`, `draftModeRef`, `inputRef`)، والمعالج و`submit` يقرآن منها حصراً — لا من متغيرات الإغلاق.
2. ‏**`Esc` على مستوى التطبيق** — في `resolveKey`، لا داخل المكوّن. يعمل حتى قبل تثبيت اشتراك الأوفرلاي، و`onClose` يعيد الإغلاق بأمان.
3. **حذف تبويب يوقف الـ runner متزامناً** (`runner.pause()` sync) — المزوّد العالق لا يمنع إغلاق التبويب.
4. ‏**LSS chunk = لصق** — النص متعدد الأحرف يصل دفعة واحدة؛ لا تعالجه كأحرف متفرقة.
5. ‏**`exitOnCtrlC: false`** — ink يخرج قبل المعالج اليدوي؛ بدون هذا يُفقد حفظ الجلسة في كل خروج بـ Ctrl+C.

---

## 6. إرسال تغيير

انظر [CONTRIBUTING.ar.md](../../CONTRIBUTING.ar.md) — قواعد الفروع والـ commits والمراجعة قبل الدفع.

باختصار: فرع من `dev` لكل تغيير، ثم `npm run check`، ثم commit بـ Conventional Commits، ثم طلب دمج إلى `dev`.

---

## 7. فخاخ معروفة عند تعديل الواجهة والمحرك

- ‏**Ink يعيد رسم كل شيء إن كان الإطار بطول الطرفية** — أبقِ إطار الجلسة `rows-1`، واجعل كل صف ثابت `flexShrink={0}` (الرأس، الفاصل، صندوق الإدخال، التذييل، كتل المحادثة)، وإلا ضغطها Yoga عند فيض المحتوى (يختفي صندوق الإدخال، أو تضيع أسطر).
- **لا تعدّل مخرجات الأدوات القديمة تدريجياً** — كل تعديل في منتصف المحادثة يكسر كاش المزوّد. الضغط يتم **دفعة واحدة** (`compactIfNeeded`)، ولا تضع في رسالة النظام ما يتغيّر كل دورة (استخدم `buildStateNote`).
- **مفاتيح لوحة المفاتيح قد تصل قبل إعادة الرسم** — اقرأ الحالة من refs (`useSync`) داخل معالجات `useInput` لا من الإغلاق.
- **اختبارات Ink**: اكتب `await settle()` قبل المفتاح الأول وبعد فتح أي طبقة (اشتراكها يُركَّب بعد أول إطار).
- **نهايات الأسطر**: المستودع `eol=lf`. أي سكربت يكتب ملفات على Windows يجب أن يكتب LF.
- ‏**`vara` يشغّل `dist/`** — أعد `npm run build` بعد كل تعديل قبل أن تجرّب الأمر العالمي.
- **واجهة المتصفح المضمَّنة مُولَّدة** — `src/server/ui-assets.ts` متجاهَل في git ويُعاد بناؤه بـ `npm run build:ui` (وتلقائياً في باقي السكربتات)؛ لا تعدّله يدوياً.
- ‏**heredoc وWindows:** توليد الملفات بـ heredoc أو بنمط النص في Python قد يفسد الشرطات المائلة ونهايات الأسطر — اكتب الملفات بأداة تحرير أو بملف سكربت.

---

## 7.1 كيف تُصدر إصداراً

<div dir="ltr">

```bash
# البيتا تُنشر وحدها من dev. أما الإصدار الرسمي (انظر RELEASES.md):
# 1) ارفع الإصدار في package.json وسجّل التغيير في CHANGELOG.md (وCHANGELOG.ar.md)، وادمج dev في main (CI أخضر).
# 2) وسم ودفع الوسم — هذا كل شيء:
git tag v0.4.0 && git push origin v0.4.0
```

</div>

الـ workflow (`.github/workflows/release.yml`) يبني ويختبر ويثبّت ويرفع الحزم. **لا تعدّل الوسم بعد نشره**؛ إن فشل شيء أصلح وأصدر رقماً جديداً. تجربة محلية للحزمة: `node scripts/package-release.mjs` ثم فكّ `release/out/*` في مجلد نظيف وشغّل `vara doctor`.

---

## 8. قائمة "لا تكسرها"

قبل الادعاء بأن التغيير آمن، تأكد:

- ‏[ ] `npm run check` أخضر بالكامل (وليس نصفه).
- [ ] أي سلوك جديد/مُصلَّح له اختبار يفشل بدونه.
- [ ] لا `null` استُبدل بـ `0` في أي مسار تكلفة أو استهلاك.
- [ ] أي مخرجات جديدة من أداة/نموذج مرّت على `scrubAll`.
- [ ] لا ملف خارج نطاق التغيير أُعيد تنسيقه أو "تحسينه".
- ‏[ ] `keymap.test.ts` و`commands.test.ts` لم تُضعف إحداهما.
- [ ] الوثائق حُدِّثت باللغتين.

</div>
