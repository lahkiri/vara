<div dir="rtl">

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/banners/readme-ar-dark.png">
    <img src="docs/brand/banners/readme-ar-light.png" alt="VARA، وكيل البرمجة الذي يُثبت عمله" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/lahkiri/vara/releases/latest"><img alt="أحدث نسخة" src="https://img.shields.io/github/v/release/lahkiri/vara?label=version&color=1FA366"></a>
  <a href="https://github.com/lahkiri/vara/actions/workflows/ci.yml"><img alt="الفحوص" src="https://img.shields.io/github/actions/workflow/status/lahkiri/vara/ci.yml?branch=main&label=checks"></a>
  <a href="LICENSE"><img alt="رخصة MIT" src="https://img.shields.io/badge/licence-MIT-8B8E93"></a>
  <img alt="ويندوز وماك ولينكس وأندرويد" src="https://img.shields.io/badge/runs%20on-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux%20%C2%B7%20Android-8B8E93">
</p>

<p align="center"><a href="README.md">English</a> · <b>العربية</b></p>

وكيل برمجة تشغّله أنت، اسمه VARA. قل ما تريد بكلماتك: يقرأ المشروع، ويُجري التعديل، ويشغّل الفحوص، ثم يُريك أيّها نجح فعلًا. يعمل مع مزوّد النماذج الذي تختاره وبمفتاحك أنت، وهو مجاني ومفتوح المصدر.

<p align="center"><img src="docs/img/web-ar.png" alt="VARA في المتصفح بالعربية: المحادثة، وبجانبها الإثبات نقطة نقطة" width="100%"></p>

## احصل عليه

**ويندوز.** افتح PowerShell والصق هذا ثم اضغط Enter:

<div dir="ltr">

```powershell
irm https://raw.githubusercontent.com/lahkiri/vara/main/install.ps1 | iex
```

</div>

**ماك** (معالج Apple) **ولينكس** (x64). في الطرفية:

<div dir="ltr">

```sh
curl -fsSL https://raw.githubusercontent.com/lahkiri/vara/main/install.sh | sh
```

</div>

**أندرويد 8 أو أحدث.** افتح [أحدث إصدار](https://github.com/lahkiri/vara/releases/latest) على الهاتف وثبّت ملف `.apk`.

**خادم أو VPS أو دوكر.** أمر واحد ورابط دخول تفتحه من أي مكان: [الخادم](docs/ar/INSTALL.md#خادم-أو-vps) و[دوكر](docs/ar/DOCKER.md).

شيء يعترض طريقك؟ في [دليل نظامك](docs/ar/INSTALL.md) المشاكل المعروفة وما العمل: [ويندوز](docs/ar/INSTALL.md#ويندوز) و[ماك](docs/ar/INSTALL.md#ماك) و[لينكس](docs/ar/INSTALL.md#لينكس) و[أندرويد](docs/ar/INSTALL.md#أندرويد) و[من المصدر](docs/ar/INSTALL.md#من-المصدر).

<details>
<summary><b>اقرأ المثبّت أولًا، أو افحص التنزيل، أو احذف VARA</b></summary>

**اقرأه.** الملفان [install.sh](install.sh) و[install.ps1](install.ps1) قصيران: ينزّلان الحزمة من إصدارات هذا المستودع، ويقارنان بصمتها SHA-256 بملف `SHA256SUMS.txt`، ويفكّانها في مجلدك ويضيفان الأمر `vara`. ولا يطلبان صلاحيات المدير أبدًا.

**افحص بنفسك.** نزّل الحزمة و`SHA256SUMS.txt` من [أحدث إصدار](https://github.com/lahkiri/vara/releases/latest) في مجلد واحد، ثم شغّل `sha256sum --ignore-missing -c SHA256SUMS.txt` (على ماك: `shasum -a 256 vara-*`، وعلى ويندوز: `Get-FileHash vara-win-x64.zip`). يكشف هذا ملفًا تالفًا أو مستبدلًا. والقائمة تأتي من مكان الحزمة نفسه، فلا تضمن المشروع ذاته: لذلك اقرأ الشيفرة أو [ابنِه بنفسك](docs/ar/DEVELOPMENT.md).

**احذفه.** على ماك ولينكس:

<div dir="ltr">

```sh
rm -rf ~/.local/share/vara ~/.local/bin/vara
```

</div>

على ويندوز، في PowerShell:

<div dir="ltr">

```powershell
Remove-Item -Recurse "$env:LOCALAPPDATA\vara"
$app = "$env:LOCALAPPDATA\vara\vara"
$left = [Environment]::GetEnvironmentVariable('Path', 'User') -split ';' | Where-Object { $_ -ne $app }
[Environment]::SetEnvironmentVariable('Path', ($left -join ';'), 'User')
```

</div>

وعلى أندرويد احذف التطبيق: تذهب معه جلساته ومفاتيحه ولينكس الذي بداخله. أما على الحاسوب فتبقى جلساتك وإعداداتك ومفاتيحك المشفّرة في مجلد `.vara` داخل مجلد المنزل؛ فاحذفه أيضًا فقط إن أردت ألا يبقى شيء.

</details>

لا شيء آخر لتثبّته: الحزمة تحمل ما تحتاجه. ثم في نافذة طرفية جديدة:

<div dir="ltr">

```bash
vara ui        # يفتح VARA في متصفحك ويساعدك على إضافة نموذج
```

</div>

تحتاج إلى مفتاح من مزوّد نماذج (Anthropic أو OpenAI أو OpenRouter أو DeepSeek أو Gemini وغيرها)، أو إلى نموذج يعمل على حاسوبك عبر Ollama أو LM Studio، وهذا لا يكلّف شيئًا.

## ما الذي تحصل عليه

<p align="center"><img src="docs/brand/banners/part-proof-ar.png" alt="المنجز هو المُثبت: ما يجب أن يصحّ، وما تغيّر لأجله، والفحص الذي يبيّنه" width="100%"></p>

من السهل بناء وكيل يقول «انتهيت». أما VARA فيكتب في البداية ما يجب أن يصحّ، ثم يقارن كل نقطة في النهاية بسجلّه هو: هل شُغّل هذا الأمر فعلًا؟ هل نجح؟ هل كان يفشل قبل الإصلاح؟ والنقطة التي لا سجلّ لها تظهر غير مُثبتة، وكذلك ما لم يفحصه أحد.

<p align="center"><img src="docs/brand/banners/part-places-ar.png" alt="ابدأ هنا وأكمل هناك: وكيل واحد في الطرفية والمتصفح وأندرويد" width="100%"></p>

- **في الطرفية** لمن يعيش فيها: `vara`.
- **في المتصفح** ومعه التغييرات سطرًا سطرًا، والتطبيق وهو يعمل، والملفات والتكلفة بجانب المحادثة: `vara ui`.
- **على أندرويد** كتطبيق كامل: تابع جلسات حاسوبك وأجب عمّا تسأل وابدأ جلسات جديدة من أريكتك. أو استغنِ عن الحاسوب: يعمل الوكيل الكامل على الهاتف نفسه، في لينكس داخل التطبيق، بطرفية حقيقية وبلا root.

<p align="center"><img src="docs/img/app-ar.png?v=4" alt="تطبيق أندرويد: ما ينتظرك، وموافقة مع أسبابها، ووكلاء يعملون، والإثبات" width="100%"></p>

<p align="center"><img src="docs/brand/banners/part-yours-ar.png" alt="أنت تقرر ما يُسمح له به: اسمح أو اسأل أو أبدًا، لكل نوع من الأفعال" width="100%"></p>

تعديل الملفات، والأوامر الخطرة، وتثبيت الحزم، والنشر، وفتح الملفات الخاصة: لكل منها قاعدته، وكل بطاقة موافقة تقول ما الذي سيُنفَّذ ولماذا وماذا يمسّ. وكل تعديل يجريه على ملف يمكن التراجع عنه. ومفاتيحك محفوظة مشفّرة، وتُنزع مما تراه أوامره ومن كل ما يُرسل إلى النموذج.

**وأيضًا**

- **ينتبه لفاتورتك.** تكلفة كل جلسة، وحدّ للشهر، ومحرّك يتجنّب إرسال الشيء نفسه مرتين.
- **فريق حين يكبر العمل.** حتى 32 وكيلًا جنبًا إلى جنب بتقرير واحد في النهاية، ووكلاء من صنعك تناديهم بأسمائهم بـ`@`.
- **يتعلّم طريقتك.** 22 مهارة مدمجة، من إثبات الإصلاح إلى الإصدار، ومهاراتك أنت في ملفات نصية بسيطة.
- **يتصل بغيره.** GitHub وNotion وSentry وSupabase وأي خادم MCP، وTelegram وDiscord وSlack.
- **يستطيع غيرك الانضمام.** ادعُ من يشاهد أو يعمل، بالصلاحيات التي تعطيها له بالضبط.
- **العربية والإنجليزية** في كل شاشة.

## قياسه أمام غيره

أخطاء حقيقية من مشروع حقيقي، والنموذج نفسه للطرفين، واختبارات مخفية هي التي تحكم. ديسمبر 2026:

| | VARA | OpenCode |
| --- | ---: | ---: |
| **أخطاء حُلّت** | **17 من 18** | 15 من 18 |
| قال إنه أنجز ولم ينجز | **1** | 3 |
| تكلفة كل خطأ محلول | 0.016$ | **0.013$** |
| دقائق كل خطأ، الوسيط | 8.7 | **5.6** |

حلّ VARA أكثر وادّعى أقل، وكان OpenCode أرخص وأسرع. وأمام **Claude Code**، في 13 جولة متقابلة على ثلاثة نماذج Claude، حلّ الاثنان كل شيء وكلّف VARA أقل بـ12% بالأسعار المعلنة.

هذه اختبارات صغيرة، وقد خسرنا الجولة التي قبل هذه. كل محاولة منشورة، والخاسرة أيضًا، مع ما لا تستطيع الأرقام قوله: [OpenCode](docs/ar/BENCHMARK-OPENCODE.md) و[Claude Code](docs/ar/BENCHMARK.md).

**أين يعمل.** يُثبَّت كل إصدار رسمي على أجهزة ويندوز وماك ولينكس نظيفة قبل أن يُعدّ منتهيًا. ويُستعمل التطبيق على محاكي أندرويد، ويُجهَّز دوكر وخادم لينكس من دليليهما، كلما تغيّر شيء يعتمدون عليه.

## يحسن أن تعرف قبل أن تبدأ

- جودة العمل تعتمد أكثر ما تعتمد على النموذج الذي تختاره. VARA يفحص العمل، لكنه لا يجعل النموذج الضعيف قويًا.
- الحزم الجاهزة لويندوز ولينكس (x64) ولمعالجات Apple. ويشغّله لينكس ARM وماك Intel [من المصدر](docs/ar/INSTALL.md#من-المصدر).
- لم يبلغ 1.0 بعد: صُنع للاستعمال اليومي، وما زالت أشياء تتغير. وتصل النسخ الجديدة إلى [قناة البيتا](docs/ar/RELEASES.md) أولًا.

## الوثائق

| ابدأ | توسّع | افهم |
| --- | --- | --- |
| [ثبّته واستعمله على نظامك](docs/ar/INSTALL.md) | [في دوكر](docs/ar/DOCKER.md) | [كيف يعمل من الداخل](docs/ar/ARCHITECTURE.md) |
| [كل أمر ومفتاح وإعداد](docs/ar/REFERENCE.md) | [خدمةً على خادم، وخلف وسيط](docs/ar/DEPLOYMENT.md) | [مقارنته بوكلاء آخرين](docs/ar/BENCHMARK-OPENCODE.md) |
| [النماذج: مفتاح أو حساب أو OpenCode لديك](docs/ar/PROVIDERS.md) | [‏VARA داخل أدوات أخرى](docs/ar/INTEGRATIONS.md) | [ما يجوز له وما يسأل عنه](docs/ar/SECURITY.md) |
| [تطبيق أندرويد](docs/ar/MOBILE.md) | [الذاكرة والمهارات والعمل المجدول](docs/ar/AUTOMATION.md) | [كيف يوفّر المال](docs/ar/COST.md) |
| [Telegram وDiscord وSlack](docs/ar/GATEWAY.md) | [تسجيل الدخول للخدمات المتصلة](docs/ar/OAUTH.md) | [كيف يبدو ويتكلم](DESIGN.md) |
| [النسخ: الرسمية والبيتا](docs/ar/RELEASES.md) | [بحث الويب بلا خدمة مدفوعة](docs/ar/WEB-SEARCH.md) | [ما القادم](docs/ar/ROADMAP.md) |

ما الذي تغيّر نسخة بنسخة: [سجل التغييرات](CHANGELOG.ar.md).

## شارك

وجدت عطلًا أو نقصًا؟ [أخبرنا](https://github.com/lahkiri/vara/issues/new/choose). تريد تعديل الكود؟ ابدأ من [دليل المساهمة](docs/ar/CONTRIBUTING.md) و[دليل التطوير](docs/ar/DEVELOPMENT.md). وجدت ثغرة أمنية؟ [أبلغ عنها بشكل خاص](docs/ar/SECURITY.md).

الصور أعلاه هي الواجهات الحقيقية بنموذج مكتوب مسبقًا، حتى يمكن التقاطها من جديد. وتجربة بنموذج حقيقي على أندرويد في [هذا الفيديو، 34 ثانية](https://raw.githubusercontent.com/lahkiri/vara/media/film/vara-real-run-en.mp4).

[رخصة MIT](LICENSE): استعمله وعدّله وابنِ عليه، للعمل أو للمتعة. وللاسم والشعار [صفحة خاصة](docs/brand/README.md)، وما يحمله أو تعلّمه من مشاريع أخرى [مذكور مع رخصته](THIRD_PARTY_NOTICES.ar.md).

</div>
