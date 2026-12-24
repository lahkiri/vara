/**
 * Did the person ask to connect GitHub? Decided here, in words, so that the card comes at once and always: it does not
 * depend on which model is in use, and costs nothing. A miss is harmless (the model has the same card as a tool); a
 * false hit would put a card in somebody's way, so only short, plain requests count.
 */
const HUB = String.raw`(?:git ?hub|جي?ت ?ها?ب|[قغگك]ي?ت ?ها?ب)`
const REPO = String.raw`(?:repos?(?:itor(?:y|ies))?|(?:ال)?(?:مستودع|ريبو|رِيبو|repo)(?:ي|ات|اتي|ه|نا)?)`
const DO_EN = String.raw`(?:connect|link|hook up|sync|log ?in(?:to)?|sign ?in(?:to)?|authori[sz]e|set ?up|integrate|attach|access|import)(?:ing|ed)?`
const DO_AR = String.raw`(?:تربط(?: ?لي)?|[اأ]?ربط(?:لي|ه|ها)?|تربط(?:لي)?|ن?ربط|[اأ]?وصّ?ل(?:لي|ني)?|توصيل|شبّ?ك|[اأ]?ضف|سجّ?ل (?:ال)?دخول(?:ي)?|ادخل(?:ني)?)`
const MINE = String.raw`(?:(?:لي|to|with|my|the|a|this|our|vara|account|حساب(?:ي)?|مع|بـ?|لـ?|على|من|في|الى|إلى|ب|ل|private|it|up|هذا|git)\s+){0,4}`
const AR_PRE = String.raw`(?:ب|ل|ال|بال|لل|و)?`

const ASKS = [
  new RegExp(String.raw`(?:^|[^\p{L}])${DO_EN}\s+${MINE}(?:${HUB}|${REPO})(?![\p{L}-])`, 'iu'),
  new RegExp(String.raw`(?:^|[^\p{L}])${DO_AR}\s+${MINE}${AR_PRE}(?:${HUB}|${REPO})(?![\p{L}])`, 'iu'),
  new RegExp(String.raw`(?:^|[^\p{L}])(?:use|open|work on|work in|pull|clone|get|bring|افتح|اسحب|انسخ|هات|استنسخ|اشتغل على)\s+my\s+(?:private\s+)?(?:${HUB}|${REPO})(?![\p{L}-])`, 'iu'),
  new RegExp(String.raw`(?:^|[^\p{L}])(?:افتح|اسحب|انسخ|هات|استنسخ|اشتغل على)\s+${MINE}${AR_PRE}(?:مستودعي|مستودعاتي|ريبوي|الريبو حقي|الريبو تبعي)(?![\p{L}])`, 'iu'),
]
/** Work on somebody's product, a no, or a question about something else: not a wish to connect this VARA. */
const NOT = /\b(?:don'?t|do not|without|never|button|footer|header|navbar|readme|badge|icon|page|component|oauth|api|endpoint|workflow|action|feature|users?|login form|sign[- ]?in form)\b|لا ت|بدون|زر |أيقونة|ايقونة|صفحة|تذييل|المستخدمين/iu

/** `owner/name` out of an address or the words themselves. */
export function repoIn(text: string): string | undefined {
  const m = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?(?=[\s/?#)"'،,]|$)/i.exec(text) ?? /(?:^|\s)([a-z\d](?:[a-z\d-]{0,38})\/[\w.-]{1,100})(?=[\s?!،,.]|$)/i.exec(text)
  return m?.[1]?.replace(/\.$/, '')
}

export interface GithubWish {
  repo?: string
  /** They want its files here ("clone", "open"), not only the connection. */
  copy?: true
  /** Nothing else was asked: VARA answers by itself once it is connected. */
  only: boolean
}

export function githubWish(text: string): GithubWish | null {
  const t = text.trim().replace(/\s+/g, ' ')
  if (!t || t.length > 240 || NOT.test(t)) return null
  const hit = ASKS.map((re) => re.exec(t)).find(Boolean)
  if (!hit) return null
  const repo = repoIn(t)
  const rest = t
    .replace(hit[0], ' ')
    .replace(repo ?? '\u0000', ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !/^(?:please|pls|can|could|you|i|want|need|to|how|do|for|me|my|the|a|trying|try|now|let'?s|hey|hi|vara|account|and|من|فضلك|لو|سمحت|ابي|أبي|ابغى|اريد|أريد|بدي|عايز|كيف|ممكن|لي|هل|تقدر|الآن|الان|على|في|مع|git|github|repo|repository|hub|جيت|هاب)$/iu.test(w))
  const copy = /\b(?:clone|pull|open|work (?:on|in)|bring|get)\b|انسخ|استنسخ|اسحب|افتح|هات|اشتغل/i.test(hit[0])
  return { ...(repo ? { repo } : {}), ...(copy ? { copy: true as const } : {}), only: rest.length <= 2 }
}
