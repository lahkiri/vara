<div dir="rtl">

# المرجع

[English](../REFERENCE.md) · **العربية**

كل الأوامر والمفاتيح ومتغيّرات البيئة. ويقارن اختبار هذه الصفحة بالكود (`tests/reference-doc.test.ts`)، فلا شيء هنا ناقص أو مُختلق.

## في واجهة الطرفية

اكتب رسالتك، أو `/` لأمر. وفي المتصفح الأوامر نفسها. ‏`@file` يضيف ملفًا، و`@Name` ينادي أحد وكلائك، و`/name` يستعمل مهارة.

| الأمر | ما يفعله |
| --- | --- |
| `/new [message]` | ابدأ جلسة جديدة في تبويب خاص بها |
| `/palette` | ابحث عن أمر أو إعداد أو جلسة (`Ctrl K`) |
| `/sessions [--all]` | جلسات هذا المجلد، أو كل المجلدات |
| `/resume <id>` | افتح جلسة محفوظة |
| `/mode plan\|build\|<custom>` | تخطيط (قراءة فقط) أو تنفيذ أو وضع من صنعك |
| `/permissions ask\|risky\|auto\|bypass` | اسأل قبل كل أمر، أو الخطرة فقط، أو لا شيء، أو التجاوز (لا يسأل عن شيء؛ على مسؤوليتك) |
| `/kind auto\|task\|goal` | دع VARA يفهم كل رسالة (auto)، أو ثبّتها على مهمة أو هدف |
| `/providers` | المزوّدون ومفاتيحهم |
| `/provider <name> [model]` | استعمل مزوّدًا آخر |
| `/model [model-id]` | استعمل نموذجًا آخر |
| `/models` | نماذج كل المزوّدين، وأيها يعمل |
| `/context` | كم امتلأت المحادثة |
| `/settings` | كل الإعدادات (`Ctrl O`) |
| `/theme <name>` | غيّر الألوان |
| `/mcp` | خوادم MCP: أدوات من برامج أخرى |
| `/agents [cancel <id\|all> \| report \| list]` | وكلاء هذه الجلسة؛ أوقف واحدًا أو الجميع |
| `/connectors [add <id>]` | اتصالات جاهزة: GitHub وNotion وSentry وغيرها |
| `/think [off\|low\|medium\|high]` | مقدار تفكير النموذج، إن كان يسمح بالاختيار |
| `/gateway [telegram\|discord\|slack] [pair\|unpair]` | Telegram وDiscord وSlack: الحالة والربط |
| `/undo [n]` | تراجع عن آخر التغييرات في الملفات |
| `/diff` | كل تغييرات هذه الجلسة سطرًا سطرًا؛ و`U` يتراجع عن الملف المختار |
| `/checkpoints` | التغييرات التي يستطيع `/undo` إرجاعها |
| `/compact` | اختصر المحادثة الآن؛ ويمكنك قول ما يبقى |
| `/autocompact` | الاختصار التلقائي قرب امتلاء النافذة، ومن أي نسبة |
| `/cost [details]` | تكلفة الشهر وهذه الجلسة |
| `/limit [5000000 tokens per 5h \| $20 per month \| percent 37 \| eco on\|off \| off]` | حدّك: شاهده أو حدّده |
| `/savings` | ما وفّره VARA، وكيف يُحسب |
| `/route [floor <tier> \| <tier> <model> [provider] \| on\|off]` | أي نموذج يؤدي أي عمل، وأقل ما تقبله |
| `/attach <file>` | أضف صورة أو PDF أو ملفًا نصيًا إلى الرسالة التالية |
| `/preview [start <command> \| stop \| logs]` | شغّل المشروع وشاهده |
| `/export [file]` | احفظ المحادثة في ملف |
| `/skills [new <name> \| proposals \| show\|approve\|reject <id>]` | مهاراتك، والجديدة، وما اقترحه VARA |
| `/memory [add\|edit\|remove\|on\|off]` | ملاحظات تبقى بين الجلسات |
| `/skill <name> [about]` | استعمل مهارة الآن |
| `/status` | التقدّم وحدود هذا التشغيل |
| `/evidence` | الفحوص التي سجّلها VARA |
| `/last` | كل مخرجات آخر خطوة |
| `/pause` | أوقف العمل مؤقتًا (`Esc`) |
| `/enable <skill\|server>` | شغّل مهارة أو خادم MCP لهذه الجلسة |
| `/disable <skill\|server>` | أطفئها لهذه الجلسة |
| `/approve [id]` | وافق على ما ينتظر (`y`) |
| `/deny [id]` | ارفض (`n`) |
| `/stop` | أنهِ الجلسة |
| `/quit` | احفظ واخرج |
| `/help [word]` | الأوامر والمفاتيح؛ وكلمة تضيّق القائمة |

### المفاتيح

| المفتاح | ما يفعله |
| --- | --- |
| `Enter` | أرسل |
| `Ctrl` `J` | سطر جديد |
| `Tab` | تخطيط أو تنفيذ |
| `Esc` | أوقف العمل مؤقتًا، أو ارجع |
| `Ctrl` `K` | ابحث عن أي شيء |
| `Ctrl` `N` | جلسة جديدة |
| `Ctrl` `O` | الإعدادات |
| `Ctrl` `B` | اللوحة الجانبية |
| `Alt` `←` `→` | التبويب السابق أو التالي |
| `Ctrl` `W` | أغلق التبويب |
| `PgUp` `PgDn` | مرّر |
| `Ctrl` `G` | إلى أحدث سطر |
| `?` | كل المفاتيح |

في المتصفح: `Ctrl K` يبحث عن أي شيء، و`Ctrl .` يُظهر العمل بجانب المحادثة أو يخفيه، و`Y` و`N` يجيبان ما ينتظر.

## في سطر الأوامر

| الأمر | ما يفعله |
| --- | --- |
| `vara` | افتح VARA في هذا المجلد؛ و`-c` يعيد فتح آخر جلسة |
| `vara ui` | افتحه في المتصفح. ‏`--lan`: ولأجهزة شبكتك أيضًا. ‏`--share`: رابط عام مؤقت |
| `vara setup` | أضف مزوّدًا واختر نموذجًا |
| `vara run "<task>"` | مهمة واحدة بلا واجهة. ‏`--plan` و`--goal` و`--cwd <مجلد>` و`--verify "<أمر>"` و`--publish` و`--yes` (اسمح بالأوامر الخطرة) و`--trust-project` و`--provider` و`--model` |
| `vara send <id> "<message>"` | أكمل جلسة محفوظة بلا واجهة |
| `vara sessions` | جلسات هذا المجلد؛ و`--all`: كل المجلدات |
| `vara resume <id>` | أعد فتح جلسة؛ و`--headless`: بلا واجهة |
| `vara acp` | ‏VARA داخل محرر أو برنامج آخر يتحدث Agent Client Protocol ‏([الإعداد](INTEGRATIONS.md)) |
| `vara mcp-serve` | ‏VARA أدواتٍ لبرنامج يتحدث MCP ‏([الإعداد](INTEGRATIONS.md)) |
| `vara outside` | وكلاء برمجيون من صانعين آخرين لعمل تعطيهم إياه ([المزيد](INTEGRATIONS.md)) |
| `vara serve` | تشغيل كخدمة على خادم ([المزيد](DEPLOYMENT.md)) |
| `vara settings` | شاشة الإعدادات |
| `vara providers` | المزوّدون والمفاتيح وأي النماذج يعمل |
| `vara providers price <model> <in> <out>` | كم يكلّف نموذج، بالدولار لكل مليون توكن، حين لا ينشر أحد سعره. ‏`off` ينساه |
| `vara secret set\|list\|delete <NAME>` | المفاتيح والرموز في الخزنة المشفّرة |
| `vara config show\|init` | اطبع ملف الإعدادات، أو اكتب ملفًا افتراضيًا |
| `vara connectors list\|add\|remove` | الاتصالات الجاهزة |
| `vara gateway <name> setup` | Telegram أو Discord أو Slack ([المزيد](GATEWAY.md)) |
| `vara skills proposals\|show\|approve\|reject` | المهارات التي اقترحها VARA |
| `vara memory list\|add\|edit\|remove` | الملاحظات التي تبقى بين الجلسات |
| `vara schedule` | عمل يتكرر ([المزيد](AUTOMATION.md)) |
| `vara invite --preset <role>` | رابط لشخص: `viewer` أو `participant` أو `collaborator` |
| `vara guests` | من له وصول؛ و`revoke <id>` ينهيه |
| `vara github` | ربط GitHub للمستودعات التي تختارها؛ `connect` و`close` و`disconnect` |
| `vara devices` | الهواتف المربوطة؛ و`pair` يضيف واحدًا |
| `vara doctor` | افحص التثبيت وأن مفتاحك يعمل |
| `vara update` | ثبّت أحدث نسخة. ‏`--check` و`--beta` و`--rollback` |
| `vara eval` | قِس محرّك التكلفة ([المزيد](EVAL.md)) |
| `vara help <command>` | كل شيء عن أمر واحد |

تنتهي `vara run` و`vara send` و`vara resume --headless` بـ`0` تم، و`1` فشل، و`3` ينتظرك، و`4` متوقف أو منقطع. وبلا واجهة لا أحد ليوافق، فتُرفض الأوامر الخطرة ما لم تضف `--yes`، ولا تُستعمل تعليمات المجلد نفسه إلا مع `--trust-project` أو بعد أن وثقت به.

## متغيّرات البيئة

مفتاح نموذجك يذهب إلى الخزنة (`vara setup`) أو إلى المتغيّر الذي يستعمله مزوّدك مثل `ANTHROPIC_API_KEY`.

| المتغيّر | بدونه | ما يفعله |
| --- | --- | --- |
| `VARA_HOME` | `~/.vara` | أين يحفظ VARA الإعدادات والجلسات والخزنة |
| `VARA_CHATS` | `~/vara-chats` | مجلدات الجلسات التي بدأت حيث لا يعمل VARA (مجلد المنزل أو النظام) |
| `VARA_OPENCODE` | يجده بنفسه | برنامج OpenCode الذي يستعمل VARA نماذجه، بمساره |
| `VARA_BROWSER` | يجده بنفسه | المتصفح الذي يستعمله الوكيل، بمساره |
| `VARA_BROWSER_DOOR` | مُطفأ | يضبطه تطبيق الهاتف لـ VARA في لينكس الخاص به: عنوان محرك الويب في الهاتف نفسه، يُستعمل بدل Chrome |
| `VARA_BROWSER_HEADED` | مُطفأ | `1`: لمتصفح الوكيل نافذة خاصة به على شاشة هذا الجهاز |
| `VARA_NO_UPDATE_CHECK` | مُطفأ | `1`: لا يسأل أبدًا عن نسخة أحدث |
| `VARA_NO_PACKAGE_CHECK` | مُطفأ | `1`: لا يفحص الحزم مقابل قائمة الحزم الخبيثة المعروفة قبل التثبيت |
| `VARA_REPO` | `lahkiri/vara` | أين يبحث التحديث والمثبّت، لمن لديه نسخة متفرعة |
| `VARA_VERSION` | الأحدث | للمثبّت: هذه النسخة بدل الأحدث |
| `VARA_INSTALL_DIR` | `~/.local/share/vara` | للمثبّت: مكان البرنامج |
| `VARA_BIN_DIR` | `~/.local/bin` | للمثبّت: مكان الأمر `vara` |

### للخادم

يستعملها `vara serve`، ولأكثرها خيار بالمعنى نفسه ([تشغيل VARA في أي مكان](DEPLOYMENT.md)).

| المتغيّر | بدونه | ما يفعله |
| --- | --- | --- |
| `VARA_PORT` | 7777 | المنفذ |
| `VARA_BIND` | `127.0.0.1` | العنوان الذي يستمع عليه |
| `VARA_CWD` | هذا المجلد | المجلد الذي يعمل فيه |
| `VARA_FOLDER_ROOT` | لا شيء | لا تعمل أي جلسة خارج هذا المجلد |
| `VARA_PUBLIC_HOST` | لا شيء | الاسم الذي يخدمه وسيطك |
| `VARA_TRUST_PROXY` | مُطفأ | `1`: صدّق الوسيط بشأن من يسأل |
| `VARA_GITHUB_CLIENT_ID` | الخاص بـVARA | تطبيق GitHub خاص بك لتسجيل الدخول برمز (معرّفه client id) |
| `VARA_GITHUB_APP` | الخاص بـVARA | اسم ذلك التطبيق في عنوانه، لصفحة اختيار المستودعات |
| `VARA_GITHUB_API` | يضبطه VARA | في أوامر الجلسة: واجهة GitHub للمستودعات المفتوحة، بلا مفتاح |
| `VARA_FRAME_ANCESTORS` | لا شيء | الصفحات التي يُسمح لها بعرض VARA في إطار |
| `VARA_OWNER_TOKEN` | يُصنع لك | سرّك أنت، كقيمة |
| `VARA_OWNER_TOKEN_FILE` | لا شيء | نفسه من ملف (أفضل) |
| `VARA_REMEMBER_DAYS` | 90 | كم يومًا يبقى المتصفح داخلًا بلا استعمال؛ و`0`: لا يبقى |
| `VARA_LANG` | لغة المتصفح | `en` أو `ar`، للمتصفحات التي لم تختر |
| `VARA_THEME` | `vara` | المظهر، بالطريقة نفسها |
| `VARA_DISABLE` | لا شيء | ميزات تُترك: `team` و`gateways` و`tunnel` و`desktop` و`browser` و`providers` و`mcp` و`connectors` و`folder` و`subagents` و`goals` و`expert` و`workspaces` و`schedule` |
| `VARA_ALLOW_NO_PROVIDER` | مُطفأ | `1`: ابدأ بلا مفتاح نموذج وأضفه من المتصفح |
| `VARA_LOG` | `text` | `text` أو `json` أو `journal` |
| `VARA_HOST_NOTE_FILE` | لا شيء | ملاحظة عن هذا المضيف تُضاف إلى ما يُقال للوكيل |
| `VARA_RUNTIME` | يجده بنفسه | أين يعمل هذا الـVARA (يضبطه تطبيق أندرويد للينكس الخاص به) |

### لتقديم VARA داخل منتج آخر

| المتغيّر | بدونه | ما يفعله |
| --- | --- | --- |
| `VARA_BRAND` | لا شيء | اسم المنتج بدل VARA |
| `VARA_OPERATOR` | لا شيء | من يشغّله |
| `VARA_SUBJECT` | `project` | ما يُسمّى به مجلد الشخص |
| `VARA_SIGNIN_URL` | لا شيء | أين يذهب زائر بلا رابط |
| `VARA_PLAN_URL` | لا شيء | العنوان الذي يقول ما بقي من الخطة |
| `VARA_PLAN_KEY_ENV` | لا شيء | اسم المتغيّر الذي فيه مفتاحه |
| `VARA_CAP_TASK_CALLS` | 300 | أكثر طلبات النموذج في مهمة واحدة |
| `VARA_CAP_TASK_TURNS` | 60 | أكثر الخطوات |
| `VARA_CAP_TASK_MINUTES` | 60 | أطول مدة |

## الملفات

| أين | ماذا |
| --- | --- |
| `~/.vara/config.json` | الإعدادات؛ لا مفتاح فيها أبدًا، بل أسماء المفاتيح فقط |
| `~/.vara/sessions/` | كل جلسة: محادثتها وسجلّها المرقّم والملفات كما كانت قبل كل تغيير |
| `~/.vara/skills/`, `.vara/skills/` | مهاراتك: في كل مكان، أو في مشروع واحد |
| `~/.vara/memory/`, `.vara/memory.md` | الملاحظات: عنك، أو عن مشروع واحد |
| `AGENTS.md`, `VARA.md`, `CLAUDE.md` | تعليمات المشروع نفسه، تُستعمل بعد أن تثق بالمجلد |

</div>
