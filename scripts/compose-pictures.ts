/**
 * The pictures of the README that are put together from others: the row of phone screens, and the banner over each part.
 * Every screen in them is a real one: the browser's and the terminal's from docs/img (capture-screens.ts,
 * capture-terminal.ts), the app's from its own screenshot tests.
 *
 *   SCREENS=<folder of the CI artifact vara-mobile-screens> npx tsx scripts/compose-pictures.ts
 *     → docs/img/app.png, app-ar.png, docs/brand/banners/part-*.png
 */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openBrowser, sleep } from './demo-browser.js'

const screens = process.env['SCREENS']
if (!screens) throw new Error('SCREENS=<folder with the app\'s screenshots> is needed')
const files = readdirSync(screens)
const phone = (name: string, lang: string): string => {
  const f = files.find((x) => x.includes(`ScreenShots_${name}[${lang}-true]`))
  if (!f) throw new Error(`no screenshot "${name}" in ${screens}`)
  return pathToFileURL(resolve(screens, f)).href.replaceAll('[', '%5B').replaceAll(']', '%5D')
}
const img = (name: string): string => pathToFileURL(resolve('docs', 'img', name)).href
const page = (lang: string, css: string, body: string): string => `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><meta charset="utf-8"><link rel="stylesheet" href="${pathToFileURL(resolve('ui', 'src', 'fonts.css')).href}">
<style>*{margin:0;box-sizing:border-box}html,body{background:transparent;overflow:hidden}body{font-family:'IBM Plex Sans','IBM Plex Sans Arabic',sans-serif;color:#ECEDEE}${css}</style>${body}`

const PARTS = {
  proof: {
    en: ['Done means proven', 'What had to be true, what changed for it, and the check that shows it. What nobody checked is listed too.'],
    ar: ['المنجز هو المُثبت', 'ما يجب أن يصحّ، وما تغيّر لأجله، والفحص الذي يبيّنه. وما لم يفحصه أحد مذكور أيضًا.'],
  },
  places: {
    en: ['Start here, go on there', 'One agent in the terminal, the browser and on Android. The same sessions, the same words.'],
    ar: ['ابدأ هنا وأكمل هناك', 'وكيل واحد في الطرفية والمتصفح وأندرويد. الجلسات نفسها والكلمات نفسها.'],
  },
  yours: {
    en: ['You decide what it may do', 'Allow, ask or never, for each kind of action. The rules hold inside the tools, not in the prompt.'],
    ar: ['أنت تقرر ما يُسمح له به', 'اسمح أو اسأل أو أبدًا، لكل نوع من الأفعال. والقواعد داخل الأدوات نفسها، لا في التعليمات.'],
  },
} as const

const BANNER = `body{width:1280px;height:400px;background:#151617;position:relative}
.w{position:absolute;inset-inline-start:72px;inset-block:0;width:456px;display:flex;flex-direction:column;justify-content:center;gap:14px}
h1{font-size:37px;line-height:1.18;font-weight:600;letter-spacing:0}p{font-size:19px;line-height:1.55;color:#ABADB1}
.s{position:absolute;inset-inline-start:572px;inset-inline-end:0;top:44px;bottom:0;overflow:hidden}
.s img{position:absolute;border-radius:12px;box-shadow:0 0 0 1px #2E3033,0 18px 50px rgba(0,0,0,.45)}`

const b = await openBrowser()
const dir = mkdtempSync(join(tmpdir(), 'vara-compose-'))
const shoot = async (html: string, w: number, h: number, file: string, scale = 2): Promise<void> => {
  const f = join(dir, 'p.html')
  writeFileSync(f, html)
  await b.viewport(w, h, scale)
  await b.go(pathToFileURL(f).href, 700)
  await b.evaluate('document.fonts.ready.then(() => true)')
  await sleep(200)
  await b.save(file, true)
}
try {
  for (const lang of ['en', 'ar'] as const) {
    const suffix = lang === 'ar' ? '-ar' : ''
    const row = ['home', 'chatComputer', 'chatAgents', 'chatProven'].map((n) => `<img src="${phone(n, lang)}">`).join('')
    await shoot(page(lang, 'body{display:flex;gap:16px;width:1364px}img{width:329px;border-radius:16px;display:block;box-shadow:inset 0 0 0 1px #2E3033}', row), 1364, 748, join('docs', 'img', `app${suffix}.png`))
    const side = lang === 'ar' ? 'right' : 'left'
    // The text of the web interface is on the side its language starts from, so the crop follows it.
    const shots: Record<keyof typeof PARTS, string> = {
      proof: `<img src="${img(lang === 'ar' ? 'web-ar.png' : 'web-proof.png')}" style="width:1400px;${lang === 'ar' ? 'left:0' : 'right:0'};top:-46px">`,
      places: `<img src="${img('term-proof.png')}" style="width:470px;${side}:0;top:36px"><img src="${img(lang === 'ar' ? 'web-ar.png' : 'web-home.png')}" style="width:560px;${side}:150px;top:0"><img src="${phone('home', lang)}" style="width:176px;${side}:500px;top:26px;border-radius:14px">`,
      yours: `<img src="${img('web-permissions.png')}" style="width:1010px;right:0;top:-54px">`,
    }
    for (const [name, words] of Object.entries(PARTS) as Array<[keyof typeof PARTS, (typeof PARTS)[keyof typeof PARTS]]>)
      await shoot(page(lang, BANNER, `<div class="w"><h1>${words[lang][0]}</h1><p>${words[lang][1]}</p></div><div class="s">${shots[name]}</div>`), 1280, 400, join('docs', 'brand', 'banners', `part-${name}${suffix}.png`))
  }
} finally {
  await b.close()
  rmSync(dir, { recursive: true, force: true })
}
