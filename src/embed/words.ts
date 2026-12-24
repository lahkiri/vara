import { proofOf, type CheckState, type ProofDoubt } from '../core/proof.js'
import type { Session } from '../core/types.js'
import { scrubAll } from '../security/redact.js'
import { cleanTitle } from '../tui/mentions.js'

export type Lang = 'en' | 'ar'
/** The language a person writes in: the words VARA says itself follow it. */
export const langOf = (text: string): Lang => (/[؀-ۿ]/.test(text) ? 'ar' : 'en')

/** The proof page's own words (ui/src/i18n.ts, `pr_…` and `ck_…`; a test holds them together). */
export const PROOF_WORDS: Record<Lang, { one: string; two?: string; all: string; some: string; zero: string; notYet: string; changed: string; checked: string; notChecked: string; outside: string; checks: Record<CheckState | 'failedBefore', string>; doubts: Record<ProofDoubt['kind'], string> }> = {
  en: {
    one: 'The one point is proven',
    all: 'All {n} points are proven',
    some: '{n} of {total} points are proven',
    zero: 'Finished, but nothing was proven',
    notYet: 'Not finished',
    changed: 'What changed',
    checked: 'How it was checked',
    notChecked: 'Not checked',
    outside: 'Outside the request',
    checks: {
      passed: 'Passed on the final code',
      failedBefore: 'Failed on the old code, passes now',
      'before-last-change': 'Passed, but files changed after it',
      failed: 'The last run failed',
      'not-run': 'VARA named this check but never ran it',
      reported: 'Only VARA says so, no check was run',
    },
    doubts: {
      'tests-off': 'Tests were switched off, or a failure is ignored:',
      'tests-changed': 'Checks in tests that were already there were changed or removed:',
      'nothing-ran': 'This command ran no test at all:',
    },
  },
  ar: {
    one: 'النقطة الوحيدة مُثبَتة',
    two: 'النقطتان مُثبَتتان',
    all: 'النقاط الـ{n} كلها مُثبَتة',
    some: '{n} من {total} مُثبَتة',
    zero: 'انتهى، لكن لم يُثبت شيء',
    notYet: 'لم يكتمل',
    changed: 'ما الذي تغيّر',
    checked: 'كيف فُحص',
    notChecked: 'لم يُفحص',
    outside: 'خارج الطلب',
    checks: {
      passed: 'نجح على الكود النهائي',
      failedBefore: 'فشل على الكود القديم، وينجح الآن',
      'before-last-change': 'نجح، لكن تغيّرت ملفات بعده',
      failed: 'فشل آخر تشغيل',
      'not-run': 'ذكر VARA هذا الفحص ولم يشغّله',
      reported: 'قول VARA وحده، دون فحص',
    },
    doubts: {
      'tests-off': 'عُطّلت اختبارات، أو يُتجاهل فشل:',
      'tests-changed': 'غُيّرت أو أُزيلت فحوص من اختبارات كانت موجودة:',
      'nothing-ran': 'هذا الأمر لم يشغّل أي اختبار:',
    },
  },
}

/**
 * VARA's proof as text, from the record alone (core/proof.ts) and never stronger than it: work that did not finish says
 * so first, and none of its points stands as proven whatever its commands said. Null when there is nothing to prove.
 */
export function proofText(s: Session, lang: Lang): string | null {
  const p = proofOf(s)
  if (!p.total) return null
  const w = PROOF_WORDS[lang]
  const done = s.state === 'completed'
  const head = !done ? w.notYet : p.proven === p.total ? (p.total === 1 ? w.one : p.total === 2 && w.two ? w.two : w.all.replace('{n}', String(p.total))) : p.proven ? w.some.replace('{n}', String(p.proven)).replace('{total}', String(p.total)) : w.zero
  const out = [`**${head}**`, '']
  for (const x of p.points) {
    out.push(`- [${x.proven ? 'x' : ' '}] ${cleanTitle(x.text)}`)
    if (x.files.length) out.push(`  ${w.changed}: ${x.files.join(', ')}`)
    // Before the end only a failure is worth saying: a check that passed may not be the last word.
    if (x.check && (done || x.check.state === 'failed')) out.push(`  ${w.checked}: ${x.check.command ? `\`${x.check.command}\`, ` : ''}${w.checks[x.check.failedBefore ? 'failedBefore' : x.check.state]}`)
  }
  for (const d of p.doubts ?? []) out.push('', `${w.doubts[d.kind]} ${d.command ? `\`${d.command}\`` : (d.files ?? []).join(', ')}`)
  if (p.notChecked.length) out.push('', `${w.notChecked}: ${p.notChecked.join('; ')}`)
  if (p.outside.length) out.push('', `${w.outside}: ${p.outside.map((o) => (o.files.length ? `${o.what} (${o.files.join(', ')})` : o.what)).join('; ')}`)
  return scrubAll(out.join('\n'))
}

/** What VARA says itself, in the person's language. */
export const SAY = {
  waits: (lang: Lang, title: string, why: string, where: string | null, until?: string): string => {
    const time = until ? new Date(until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''
    const reasons: Record<string, string> = {
      'it asks for a key': 'يطلب مفتاحًا',
      'it asks for a sign-in': 'يطلب تسجيل دخول',
      'it publishes': 'ينشر شيئًا',
      'it touches something private': 'يمسّ شيئًا خاصًا',
      'it changes VARA itself': 'يغيّر VARA نفسه',
      'it sends something out of this machine': 'يرسل شيئًا خارج هذا الجهاز',
      'it is too long to be shown in full': 'أطول من أن يُعرض كاملًا',
      'this program cannot show the question': 'هذا البرنامج لا يستطيع عرض السؤال',
    }
    return lang === 'ar'
      ? `**ينتظر موافقتك داخل VARA نفسه:** ${title}\nالسبب: ${reasons[why] ?? 'يسأل VARA عنه شخصًا في كل مرة'}. ${where ? `VARA مفتوح على ${where}.` : 'واجهة VARA غير مفتوحة الآن. افتحها بالأمر `vara ui`، وستجد الطلب هناك.'}${time ? ` إن لم يُجَب عليه قبل ${time} فهو مرفوض.` : ''}`
      : `**Waiting for your yes in VARA itself:** ${title}\nThe reason: ${why}. ${where ? `VARA is open at ${where}.` : "VARA's interface is not open now. Open it with `vara ui`; the request is there."}${time ? ` Without an answer before ${time} it is declined.` : ''}`
  },
  untrusted: (lang: Lang, files: string[]): string =>
    lang === 'ar'
      ? `لم تُستعمل ملفات التعليمات الخاصة بهذا المجلد (${files.join('، ')}) لأنك لم تثق به بعد. افتح المجلد في VARA مرة واحدة ووافق عليها هناك.`
      : `This folder's own instructions (${files.join(', ')}) were not used, because you have not trusted the folder yet. Open it once in VARA and allow them there.`,
  bypass: (lang: Lang): string =>
    lang === 'ar'
      ? 'كانت هذه الجلسة في وضع التجاوز (bypass). برنامج آخر يقودها الآن، فعادت تسأل كالمعتاد. يمكنك تشغيل التجاوز من جديد داخل VARA فقط.'
      : 'This session was in bypass mode. Another program drives it now, so it asks again as usual. Only in VARA itself can you turn bypass on again.',
  moved: (lang: Lang, from: string, to: string): string => (lang === 'ar' ? `لا يعمل VARA في ${from} لأنه مجلد رئيسي أو مجلد نظام، فأعطى هذه الجلسة مجلدًا خاصًا: ${to}` : `VARA does not work in ${from}, a home or system folder, so this session got a folder of its own: ${to}`),
  secret: (lang: Lang, names: string): string =>
    lang === 'ar'
      ? `في رسالتك مفتاح أو كلمة مرور (${names}). لم تُرسل ولم يصل إلى أي نموذج. احفظه بالأمر \`vara secret set الاسم\` ثم اذكره باسمه.`
      : `Your message holds a key or a password (${names}). It was not sent, and no model has it. Keep it with \`vara secret set NAME\`, then name it.`,
  server: (lang: Lang, name: string, error: string): string => (lang === 'ar' ? `خادم MCP باسم ${name} لم يعمل: ${error}` : `The MCP server ${name} did not start: ${error}`),
}
