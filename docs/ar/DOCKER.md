<div dir="rtl">

# ‏VARA في دوكر

[English](../DOCKER.md) · **العربية**

يعمل الوكيل في حاوية على مجلد واحد تعطيه له، وتفتحه أنت في المتصفح. والحاوية سياج جيد أيضًا: لا يصل شيء يشغّله الوكيل إلى بقية الجهاز.

تحتاج دوكر مع Compose 2.24 أو أحدث (`docker compose version`)، وgit، ونحو 1 GB من المساحة.

## ابدأ

<div dir="ltr">

```bash
git clone https://github.com/lahkiri/vara.git && cd vara/deploy
cp vara.env.example .env
mkdir -p workspace && sudo chown 1000:1000 workspace
docker compose up -d --build
docker compose logs vara
```

</div>

يعرض السجل **رابط دخول مرة واحدة**. افتحه على الجهاز نفسه: `http://127.0.0.1:7777/#token=…`. ثم أضف نموذجًا من الإعدادات ← النماذج وابدأ. ويتذكرك متصفحك بعدها.

**الحاوية على خادم؟** المنفذ مفتوح لذلك الجهاز وحده، عن قصد. من حاسوبك:

<div dir="ltr">

```bash
ssh -L 7777:127.0.0.1:7777 you@your-server      # ثم افتح الرابط
```

</div>

ولعنوان خاص بك مع HTTPS انظر [الأسفل](#نطاقك-مع-https).

## اعمل على مشروعك

يعمل الوكيل افتراضيًا في `deploy/workspace`. ولتعطيه مجلدًا آخر أضف هذا إلى `deploy/.env` وشغّل من جديد:

<div dir="ltr">

```bash
VARA_WORKSPACE=/home/me/my-project
```

</div>

يعمل VARA بالمستخدم 1000 لا بالجذر، فيجب أن يكون المجلد لذلك المستخدم (`id -u` يعرض رقمك). وللالتزامات أضف اسمك إلى `.env` أيضًا:

<div dir="ltr">

```bash
GIT_AUTHOR_NAME=Your Name
GIT_AUTHOR_EMAIL=you@example.com
GIT_COMMITTER_NAME=Your Name
GIT_COMMITTER_EMAIL=you@example.com
```

</div>

## أدوات أكثر في الداخل

في الصورة Node.js وnpm وgit وripgrep وعميل SSH. ولا يستطيع الوكيل تثبيت حزم النظام بنفسه: ليس جذرًا، والصورة للقراءة فقط. أضفها مرة:

<div dir="ltr">

```bash
docker build -t vara:local - <<'EOF'
FROM vara:local
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/*
USER node
EOF
docker compose up -d
```

</div>

وبعد التحديث ابنِ الصورة من جديد وكرّر هذا.

## أوامر كل يوم

شغّلها داخل `deploy/`:

| تريد أن | اكتب |
| --- | --- |
| ترى ما يقوله | `docker compose logs -f vara` |
| تفحص التثبيت | `docker compose exec vara vara doctor --server` |
| تشغّل مهمة واحدة | `docker compose exec vara vara run "explain this project"` |
| تحفظ مفتاحًا بلا متصفح | `docker compose exec vara vara secret set OPENAI_API_KEY` |
| توقف وتشغّل | `docker compose stop`، و`docker compose up -d` |
| تحدّث | `git pull && docker compose up -d --build` |
| تزيل الحاوية وتبقي البيانات | `docker compose down` |
| تزيل كل شيء، والجلسات والمفاتيح معه | `docker compose down --volumes` |

**ضاع رابط الدخول.** اصنع جديدًا، ويتوقف القديم:

<div dir="ltr">

```bash
docker compose stop
docker compose run --rm vara serve --rotate-token      # انسخ الرابط ثم Ctrl+C
docker compose up -d
```

</div>

## بياناتك

الجلسات والإعدادات والمفاتيح المشفّرة في المجلد `vara_vara-data` الذي يديره دوكر، ويبقى مع التحديثات. ولنسخه احتياطيًا:

<div dir="ltr">

```bash
docker compose stop
docker run --rm -v vara_vara-data:/data -v "$PWD":/out busybox tar czf /out/vara-data.tgz -C /data .
docker compose up -d
```

</div>

والمفتاح الذي يفتح الخزنة في داخله أيضًا: عامل ذلك الملف ككلمة مرور.

## نطاقك مع HTTPS

1. اجعل اسم نطاق يشير إلى الخادم.
2. في `deploy/.env`: ‏`VARA_PUBLIC_HOST=vara.example.com` و`VARA_TRUST_PROXY=1`. ثم `docker compose up -d`.
3. ضع وسيطًا أمامه على الجهاز نفسه: [Caddyfile](../../deploy/Caddyfile) هو الأقصر ويجلب الشهادة وحده؛ و[nginx.conf](../../deploy/nginx.conf) إن كنت تستعمل nginx. وغيّر الاسم في الملف.

ثم افتح `https://vara.example.com/#token=…` بالرمز الذي في رابطك. وسبب كل سطر في الوسيط في [النشر §5](DEPLOYMENT.md).

لا تغيّر سطر المنفذ إلى `"7777:7777"`: يضع ذلك صفحة دخول بلا تشفير على الإنترنت.

## من دون Compose

<div dir="ltr">

```bash
docker build -t vara .
docker run -d --name vara -p 127.0.0.1:7777:7777 -v vara-data:/data -v "$PWD":/workspace vara
docker logs vara
```

</div>

شغّله في مجلد المستودع نفسه. ويضيف Compose نظامًا للقراءة فقط وبلا صلاحيات زائدة وحدًا للسجلات، ففضّله لكل ما يبقى.

## مشاكل

| المشكلة | ما العمل |
| --- | --- |
| ‏«Permission denied» في `/workspace` | المجلد ليس للمستخدم 1000: ‏`sudo chown -R 1000:1000 <folder>` |
| لا تُفتح الصفحة من حاسوب آخر | عن قصد: استعمل نفق SSH، أو نطاقًا مع HTTPS |
| لا رابط في السجل | يظهر في أول تشغيل فقط. اصنع جديدًا، [أعلاه](#أوامر-كل-يوم) |
| تقول الصفحة إن اسم المضيف غير مسموح | اجعل `VARA_PUBLIC_HOST` الاسم الذي في شريط العنوان، بلا `https://` |
| لا يفهم `env_file` | ‏Compose قديم: حدّثه إلى 2.24 أو أحدث |
| يفشل `apt-get` أو `npm install -g` في الداخل | [أدوات أكثر في الداخل](#أدوات-أكثر-في-الداخل) |
| تعيد الحاوية التشغيل مرارًا | ‏`docker compose logs vara`: السطر الأخير يقول السبب |

## ما فُحص

كل ما في «ابدأ»، والرابط الضائع، والنسخ الاحتياطي، والأدوات الإضافية، و«من دون Compose»، والوسيطان، يعمل كما هو مكتوب هنا في [فحص خاص به](../../.github/workflows/server.yml) على لينكس (x64)، كلما تغيّر شيء يعتمد عليه. أما Docker Desktop على ويندوز وماك، وخوادم ARM، فتستعمل الملفات نفسها ولم نجرّبها.

وكل الإعدادات في [النشر §2](DEPLOYMENT.md).

</div>
