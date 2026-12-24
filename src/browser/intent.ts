/**
 * "Open a browser", in the person's own words. Decided here so that it opens at once: a model may go looking for one on
 * the machine first. A miss is harmless (the model has the browser as a tool); only plain requests count.
 */
const WISH = [
  /(?:^|[^\p{L}])(?:open|start|launch|run|use|bring up|fire up|give me|get me|show me|try(?: to)?(?: use)?|i (?:want|need))\s+(?:(?:up|me|a|an|the|your|vara'?s|real|web|new|agent'?s|using|use|open)\s+){0,4}browser(?![\p{L}-])/iu,
  /(?:^|[^\p{L}])(?:شغ?ّ?ل(?:ي|لي|وا|ولي)?|[اأإ]?فتح(?:ي|لي|يلي)?|تشغّ?ل(?:ي|لي)?|تفتح(?:ي|لي)?|[اأ]?بدأ|[اأ]?ستعمل(?:ي)?|[اأ]?ستخدم(?:ي)?|هات(?:ي)?|[اأ]بغ[ىي]|[اأ]بي|[اأ]ريد|بدي|عايز|حاب)\s+(?:(?:لي|لنا|الـ|تشغل|تفتح)\s+){0,2}(?:ال|بال)?(?:متصفح|براوزر|براوسر|browser)(?:ًا|ا|ك)?(?![\p{L}])/iu,
  // The bare word, with or without what to open in it: "browser google".
  /^(?:the |your |ال)?(?:browser|متصفح|براوزر)(?:ك)?(?=$|\s+(?:[\p{L}\d-]+\.)*[\p{L}\d-]+$)/iu,
]
/** Something called browser in the work itself, or a no. */
const NOT = /browser(?:'s)?[ -](?:console|dev ?tools|tests?|support|extension|plugin|cache|history|storage|bug|game|compat\w*|window size|api|agent|tab bar|error)|\bin (?:the|a|my|your) browser\b|\b(?:don'?t|do not|without|never)\b|لا ت|بدون|في المتصفح|بالمتصفح|كود المتصفح|إضافة متصفح/iu

export interface BrowserWish {
  /** Nothing else was asked: VARA answers by itself. */
  only: boolean
}

export function browserWish(text: string): BrowserWish | null {
  const t = text.trim().replace(/\s+/g, ' ')
  if (!t || t.length > 600 || NOT.test(t)) return null
  const hit = WISH.map((re) => re.exec(t)).find(Boolean)
  // Asked for first; further on it is a detail of other work.
  if (!hit || hit.index > 40) return null
  const rest = t
    .replace(hit[0], ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !/^(?:please|pls|can|could|would|you|i|want|to|for|me|now|just|hey|hi|vara|and|a|the|here|من|فضلك|لو|سمحت|ابي|أبي|ابغى|اريد|أريد|بدي|ممكن|لي|هل|تقدر|تقدري|الآن|الان|يا|هنا|بس|طيب)$/iu.test(w))
  return { only: rest.length === 0 }
}

/** What VARA says when that was all. */
export const browserOpen = (arabic: boolean, window: boolean): string =>
  arabic
    ? window
      ? 'المتصفح مفتوح في نافذة خاصة به. قل لي ماذا أفعل فيه، أو استعمله بنفسك.'
      : 'المتصفح مفتوح بجانب المحادثة. قل لي ماذا أفعل فيه، أو استلم التحكم بنفسك.'
    : window
      ? 'The browser is open in a window of its own. Tell me what to do in it, or use it yourself.'
      : 'The browser is open next to the chat. Tell me what to do in it, or take control yourself.'
