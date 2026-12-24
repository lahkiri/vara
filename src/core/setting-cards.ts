/**
 * What a setting is called on the card that asks to change it, in the person's language. The key alone
 * ("agent.webSearch.fetch") says nothing to most people, and a yes to something unclear is not a yes.
 * tests/self-control.test.ts holds this list equal to the settings the agent may change.
 */
type Two = readonly [en: string, ar: string]

export const SETTING_NAMES: Record<string, Two> = {
  'agent.autoIntent': ['Understand what each message asks for', 'فهم ما تطلبه كل رسالة'],
  'agent.defaultMode': ['How new chats start', 'كيف تبدأ المحادثات الجديدة'],
  'agent.cheapModel': ['The cheaper model for small steps', 'النموذج الأرخص للخطوات الصغيرة'],
  'agent.browser': ["The agent's own browser", 'متصفح الوكيل'],
  'agent.webSearch.enabled': ['Searching the web', 'البحث في الويب'],
  'agent.webSearch.fetch': ['Reading web pages as text', 'قراءة صفحات الويب نصًا'],
  'agent.webSearch.maxResults': ['Results of one web search', 'نتائج البحث الواحد في الويب'],
  'agent.webSearch.maxPageChars': ['How much of a web page is read', 'كم يُقرأ من صفحة الويب'],
  'agent.webSearch.cacheMinutes': ['Minutes a web page is remembered', 'دقائق تذكّر صفحة الويب'],
  'agent.webSearch.perMinute': ['Web requests a minute', 'طلبات الويب في الدقيقة'],
  'agent.otherChats': ['Reading your other chats', 'قراءة محادثاتك الأخرى'],
  'agent.otherFiles': ['Reading the files of your other chats', 'قراءة ملفات محادثاتك الأخرى'],
  'agent.ownFolder': ['A folder of its own for every new chat', 'مجلد خاص لكل محادثة جديدة'],
  'agent.approvalTimeoutMin': ['Minutes a card waits for your answer', 'دقائق انتظار البطاقة لإجابتك'],
  'context.windowTokens': ['Memory of a chat (tokens), for every model', 'ذاكرة المحادثة (توكن) لكل النماذج'],
  'context.maxOutputTokens': ['Room kept for an answer (tokens)', 'المساحة المحجوزة للإجابة (توكن)'],
  'context.summarize': ['Summing up old parts of long chats', 'تلخيص الأجزاء القديمة من المحادثات الطويلة'],
  'context.autoCompact': ['Shortening a full chat by itself', 'اختصار المحادثة الممتلئة تلقائيًا'],
  'context.autoCompactAt': ['How full a chat is before it is shortened (0.5 to 0.95)', 'مقدار امتلاء المحادثة قبل اختصارها (0.5 إلى 0.95)'],
  'context.toolOutputChars': ["How much of a tool's output the model sees", 'كم يرى النموذج من مخرجات الأداة'],
  'context.smartRead': ['Reading large files by their outline first', 'قراءة الملفات الكبيرة من مخططها أولًا'],
  'routing.enabled': ['Choosing a model by how hard a step is', 'اختيار النموذج حسب صعوبة الخطوة'],
  'routing.floor': ['The weakest model allowed for work', 'أضعف نموذج مسموح للعمل'],
  'routing.escalateOnFailure': ['A stronger model after failures', 'نموذج أقوى بعد الفشل'],
  'limits.unit': ['What the spending limit counts', 'ما الذي يعدّه حد الإنفاق'],
  'limits.amount': ['The spending limit', 'حد الإنفاق'],
  'limits.window.kind': ['The period of the spending limit', 'فترة حد الإنفاق'],
  'limits.window.hours': ['Hours of a rolling spending period', 'ساعات فترة الإنفاق المتحركة'],
  'limits.autoEco': ['Saving by itself near the limit', 'التوفير تلقائيًا قرب الحد'],
  'limits.ecoAt': ['Percent of the limit where saving starts', 'النسبة من الحد التي يبدأ عندها التوفير'],
  'limits.stop': ['Stopping work at the limit', 'إيقاف العمل عند الحد'],
  'swarm.maxTasks': ['Helpers one piece of work may start', 'المساعدون الذين يبدؤهم عمل واحد'],
  'swarm.maxParallel': ['Helpers at the same time', 'المساعدون في الوقت نفسه'],
  'swarm.maxModelCalls': ['Model requests for a team of helpers', 'طلبات النموذج لفريق المساعدين'],
  'swarm.maxCostUsd': ['Cost limit for a team of helpers (USD)', 'حد تكلفة فريق المساعدين (دولار)'],
  'budgets.task.maxTurns': ['Steps a task may take', 'خطوات المهمة الواحدة'],
  'budgets.task.maxModelCalls': ['Model requests a task may make', 'طلبات النموذج في المهمة'],
  'budgets.task.maxMinutes': ['Minutes a task may take', 'دقائق المهمة الواحدة'],
  'budgets.goal.maxTurns': ['Steps a goal may take', 'خطوات الهدف الواحد'],
  'budgets.goal.maxModelCalls': ['Model requests a goal may make', 'طلبات النموذج في الهدف'],
  'budgets.goal.maxMinutes': ['Minutes a goal may take', 'دقائق الهدف الواحد'],
  'memory.enabled': ['Notes kept between chats', 'ملاحظات تبقى بين المحادثات'],
  'memory.maxTokens': ['Room for notes in each request (tokens)', 'مساحة الملاحظات في كل طلب (توكن)'],
  'skills.propose': ['Proposing new skills after long work', 'اقتراح مهارات جديدة بعد العمل الطويل'],
  'schedule.enabled': ['Work at set times', 'العمل المجدول'],
  'schedule.maxJobs': ['How many scheduled jobs there may be', 'أكبر عدد للأعمال المجدولة'],
  'schedule.maxRunMinutes': ['Minutes a scheduled run may take', 'دقائق التشغيل المجدول الواحد'],
  'schedule.minIntervalMinutes': ['Shortest time between scheduled runs (minutes)', 'أقصر مدة بين التشغيلات المجدولة (دقائق)'],
  'updates.check': ['Looking for new versions', 'البحث عن إصدارات جديدة'],
  'updates.intervalMinutes': ['Minutes between looking for new versions', 'الدقائق بين مرات البحث عن إصدار جديد'],
  'updates.channel': ['Which versions are offered', 'أي الإصدارات تُعرض'],
  'ui.theme': ['Colours of the terminal', 'ألوان الطرفية'],
  'ui.fullscreen': ['Full screen in the terminal', 'ملء الشاشة في الطرفية'],
  'ui.mouse': ['The mouse in the terminal', 'الفأرة في الطرفية'],
  'ui.sidebar': ['The side panel of the terminal', 'اللوحة الجانبية في الطرفية'],
  'ui.sections.session': ['Side panel: the chat', 'اللوحة الجانبية: المحادثة'],
  'ui.sections.context': ['Side panel: how full the chat is', 'اللوحة الجانبية: امتلاء المحادثة'],
  'ui.sections.requirements': ['Side panel: what must be true', 'اللوحة الجانبية: ما يجب أن يتحقق'],
  'ui.sections.files': ['Side panel: files', 'اللوحة الجانبية: الملفات'],
  'ui.sections.cost': ['Side panel: cost', 'اللوحة الجانبية: التكلفة'],
  'ui.sections.budget': ['Side panel: limits', 'اللوحة الجانبية: الحدود'],
  'ui.sections.skills': ['Side panel: skills', 'اللوحة الجانبية: المهارات'],
  'ui.sections.agents': ['Side panel: helpers', 'اللوحة الجانبية: المساعدون'],
  'ui.showThinking': ["The model's thinking in the terminal", 'تفكير النموذج في الطرفية'],
  'ui.toolDetails': ['Details of each step in the terminal', 'تفاصيل كل خطوة في الطرفية'],
}

const VALUES: Record<string, Two> = {
  true: ['on', 'مشغّل'],
  false: ['off', 'متوقف'],
  null: ['none', 'بلا'],
  '': ['none', 'بلا'],
  plan: ['reading only', 'قراءة فقط'],
  build: ['may change files', 'يجوز تغيير الملفات'],
  off: ['off', 'متوقف'],
  workspace: ['those of the same workspace', 'محادثات مساحة العمل نفسها'],
  all: ['all of them', 'كلها'],
  stable: ['tested releases', 'الإصدارات المختبرة'],
  beta: ['every test version', 'كل الإصدارات التجريبية'],
  none: ['nothing', 'لا شيء'],
  tokens: ['tokens', 'التوكن'],
  usd: ['US dollars', 'الدولار'],
  percent: ['percent of your plan', 'نسبة من خطتك'],
  rolling: ['a rolling number of hours', 'عدد ساعات متحرك'],
  day: ['a day', 'يوم'],
  week: ['a week', 'أسبوع'],
  month: ['a month', 'شهر'],
  cheap: ['the cheap one', 'الأرخص'],
  standard: ['the ordinary one', 'العادي'],
  strong: ['the strong one', 'الأقوى'],
}

export function sayValue(v: unknown, ar: boolean): string {
  if (v === undefined) return ar ? 'تلقائي' : 'automatic'
  const known = VALUES[String(v)]
  return known ? known[ar ? 1 : 0] : String(v)
}

/** The card: what changes, from what to what, and the exact key for whoever wants it. */
export function settingCard(key: string, now: unknown, next: unknown, lang?: string): { title: string; detail: string } {
  const ar = lang === 'ar'
  const name = SETTING_NAMES[key]?.[ar ? 1 : 0] ?? key
  const [a, b] = [sayValue(now, ar), sayValue(next, ar)]
  return ar
    ? { title: `تغيير إعداد: ${name}`, detail: `الآن: ${a}\nبعد موافقتك: ${b}\nالإعداد: ${key}` }
    : { title: `Change a setting: ${name}`, detail: `Now: ${a}\nAfter your yes: ${b}\nSetting: ${key}` }
}

/** Several settings of one wish on one card. */
export function settingsCard(list: Array<{ key: string; now: unknown; next: unknown }>, lang?: string): { title: string; detail: string } {
  const cards = list.map((x) => settingCard(x.key, x.now, x.next, lang))
  if (cards.length === 1) return cards[0]!
  const ar = lang === 'ar'
  return {
    title: ar ? (cards.length === 2 ? 'تغيير إعدادين' : `تغيير ${cards.length} إعدادات`) : `Change ${cards.length} settings`,
    detail: list.map((x, i) => `${SETTING_NAMES[x.key]?.[ar ? 1 : 0] ?? x.key}\n${cards[i]!.detail}`).join('\n\n'),
  }
}
