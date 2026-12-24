import { hasText, type Key, type Lang } from './i18n'
import type { PendingApproval } from './types'

type T = (k: Key, v?: Record<string, string | number>) => string

/**
 * The host says why a command needs a yes in English (src/tools/permissions.ts, src/security/). These are the same
 * reasons in Arabic; one without a line here is shown as the host wrote it. tests/approval-words.test.ts checks that
 * none is missing.
 */
export const REASONS_AR: Record<string, string> = {
  'deletes a folder and everything in it': 'يحذف مجلدًا وكل ما فيه',
  'deletes every file it finds': 'يحذف كل ملف يجده',
  'throws away uncommitted changes': 'يتخلص من تغييرات لم تُحفظ في Git',
  'deletes files git does not track': 'يحذف ملفات لا يتتبعها Git',
  'rewrites or deletes branches on the remote': 'يعيد كتابة فروع أو يحذفها على الخادم',
  'deletes saved work': 'يحذف عملًا محفوظًا',
  'rewrites history on the remote': 'يعيد كتابة التاريخ على الخادم',
  'runs as administrator': 'يعمل بصلاحيات المدير',
  'changes permissions on a whole tree': 'يغيّر صلاحيات مجلد كامل بما فيه',
  'runs a script straight from the internet': 'يشغّل نصًا برمجيًا من الإنترنت مباشرة',
  'deletes something that cannot be brought back': 'يحذف شيئًا لا يمكن استعادته',
  'turns the firewall off': 'يوقف جدار الحماية',
  'stops other programs': 'يوقف برامج أخرى',
  'stops services or the machine': 'يوقف خدمات أو الجهاز',
  'deletes containers, images or volumes': 'يحذف حاويات أو صورًا أو أقراصًا',
  'deletes database data': 'يحذف بيانات من قاعدة البيانات',
  'copies files to another machine': 'ينسخ ملفات إلى جهاز آخر',
  'opens a raw connection to another machine': 'يفتح اتصالًا مباشرًا بجهاز آخر',
  'publishes a package': 'ينشر حزمة',
  'pushes to a remote': 'يدفع إلى خادم بعيد',
  'puts the output of a command into a name lookup': 'يضع ناتج أمر في استعلام عن اسم',
  'puts the output of a command into a web address': 'يضع ناتج أمر في عنوان ويب',
  'runs code that talks to the network': 'يشغّل كودًا يتصل بالشبكة',
  'runs something on another machine': 'يشغّل شيئًا على جهاز آخر',
  'sends an email': 'يرسل بريدًا',
  'sends data to a web address': 'يرسل بيانات إلى عنوان ويب',
  'writes to GitHub': 'يكتب على GitHub',
  'names your home folder': 'يذكر مجلد المنزل',
  "leaves this chat's folder": 'يخرج من مجلد هذه الجلسة',
}

const RUN = /^Run a command that (?:it )?(.+)$/

/** What the card asks, in the person's language, as a question. */
export function approvalTitle(r: Pick<PendingApproval, 'title' | 'kind' | 'packages' | 'action'>, t: T, lang: Lang): string {
  const [head, after] = r.title.split(' — ', 2) as [string, string?]
  const tail = after && /this chat read|asked after/.test(after) ? ` ${t('gate_after')}` : ''
  // The three questions of an outside agent (src/outside/run.ts).
  const give = /^Give work to (\S+)$/.exec(head)
  if (give) return t('gate_outsideRun', { p: `\u2068${give[1]}\u2069` }) + tail
  const bring = /^Bring back (\d+) files? from (\S+)$/.exec(head)
  if (bring) return t(bring[1] === '1' ? 'gate_outsideBringOne' : 'gate_outsideBring', { n: bring[1]!, p: `\u2068${bring[2]}\u2069` }) + tail
  const asks = /^([A-Za-z][\w-]*) asks: (.+)$/.exec(head)
  if (asks) return t('gate_outsideAsks', { p: `\u2068${asks[1]}\u2069`, q: approvalTitle({ ...r, title: asks[2]!, action: '' }, t, lang) }) + tail
  if (r.kind === 'install' && r.packages?.length) return (r.packages.length === 1 ? t('gate_install', { p: `⁨${r.packages[0]}⁩` }) : t('gate_installs', { n: r.packages.length })) + tail
  if (r.action === 'browser.handover') return t('gate_browser')
  const push = r.action === 'github_push' ? /^(Push to|Delete (.+) on) (\S+)$/.exec(head) : null
  if (push) return t(push[2] ? 'gate_unbranch' : 'gate_push', { p: `\u2068${push[3]}\u2069`, b: `\u2068${push[2] ?? ''}\u2069` }) + tail
  const open = r.action === 'github_connect' ? /^Open (\S+) to VARA$/.exec(head) : null
  if (r.action === 'github_connect') return open ? t('gate_githubOpen', { p: `\u2068${open[1]}\u2069` }) : t('gate_github')
  if (r.kind === 'publish') return t('gate_publish') + tail
  if (r.kind === 'commands') return t('gate_command') + tail
  if (r.kind === 'files') return t(/^Delete /.test(head) ? 'gate_delete' : 'gate_change', { p: `⁨${head.replace(/^(Delete|Change) /, '').split('/').pop()}⁩` }) + tail
  const model = r.action === 'model_use' ? /^Use (.+) from (.+)$/.exec(head) : null
  if (model) return t('gate_model', { m: `⁨${model[1]}⁩`, p: `⁨${model[2]}⁩` }) + tail
  const link = r.action === 'connector_add' ? /^Connect "(.+)" to read (only|and write)$/.exec(head) : null
  if (link) return t(link[2] === 'only' ? 'gate_connectRead' : 'gate_connectWrite', { p: `⁨${link[1]}⁩` }) + tail
  const why = RUN.exec(head)?.[1]
  if (why) {
    const place = /^(names a private file|reaches outside this chat's folder) \((.+)\)$/.exec(why)
    if (place) return t(place[1]!.startsWith('names') ? 'gate_private' : 'gate_outside', { p: `⁨${place[2]}⁩` }) + tail
    const said = lang === 'ar' ? (REASONS_AR[why] ?? why) : why
    return t('gate_run', { why: said }) + tail
  }
  return r.title
}

export function factText(f: NonNullable<PendingApproval['facts']>[number], t: T): string {
  if (f.key === 'whyAsked') return t('fx_whyAsked', { q: `\u2068${f.text.replace(/^You asked: /, '')}\u2069` })
  if (f.key && hasText(`fx_${f.key}`) && !['model', 'install', 'git'].includes(f.key)) return t(`fx_${f.key}` as Key)
  if (f.key === 'model') return t('fx_model', { m: `⁨${/now it is (.+)$/.exec(f.text)?.[1] ?? ''}⁩` })
  if (f.label === 'touches' && f.key) return t(`fx_${f.key}` as Key)
  if (f.label === 'network' && f.key === 'install') return t('fx_network', { h: `⁨${f.text.split(', and whatever')[0]}⁩` })
  if (f.label === 'network' && f.key === 'git') return t('fx_git')
  return f.text
}

/** The same for a list of sessions, where only the host's English title is at hand. */
export function askedTitle(title: string, t: T, lang: Lang): string {
  const base = { title, action: '' }
  const many = /^Install (\d+) packages\b/.exec(title)
  if (many) return t('gate_installs', { n: many[1]! })
  const one = /^Install (\S+?)(?: — .*)?$/.exec(title)
  if (one) return approvalTitle({ ...base, kind: 'install', packages: [one[1]!] }, t, lang)
  if (/^Push or publish\b/.test(title)) return approvalTitle({ ...base, kind: 'publish' }, t, lang)
  if (/^Your turn in the browser\b/.test(title)) return t('gate_browser')
  if (/^(Change|Delete) \S/.test(title)) return approvalTitle({ ...base, kind: 'files' }, t, lang)
  if (/^Run a command(?: — .*)?$/.test(title)) return approvalTitle({ ...base, kind: 'commands' }, t, lang)
  return approvalTitle(base, t, lang)
}
