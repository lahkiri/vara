import { execFileSync } from 'node:child_process'
import { readFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { browserWish } from '../src/browser/intent.js'
import { DEFAULT_CONFIG } from '../src/config/config.js'
import { classifyIntent } from '../src/core/intent.js'
import { browserOn } from '../src/server/features.js'
import { makeBrowserTool } from '../src/tools/browser-tool.js'
import { completeTool } from '../src/tools/control-tools.js'
import { fitArgs } from '../src/tools/fit-args.js'
import { authorize } from '../src/tools/permissions.js'
import { ALL_TOOLS, toolsFor } from '../src/tools/registry.js'
import type { Tool, ToolContext } from '../src/tools/types.js'
import { translate, type Key } from '../ui/src/i18n'

/** What went wrong on people's own machines with 0.9.2-beta.61, each as it was found. */

describe('a waiting card never takes the page down', () => {
  // The words of a card's lines travel by name: a name the page does not know made it go black until the card was answered.
  const named = execFileSync('git', ['grep', '-hoE', "key: [^,}]*'(why|touches|network|leaves|undo|outside|github)[A-Za-z]+'[^,}]*", '--', 'src'], { encoding: 'utf8' })
  const keys = [...new Set([...named.matchAll(/'((?:why|touches|network|leaves|undo|outside|github)[A-Za-z]+)'/g)].map((m) => m[1]!))]
  it('every line VARA can put on a card has its words in English and Arabic, on the page and in the app', () => {
    expect(keys).toContain('touchesBrowser')
    const app = readFileSync('android/app/src/main/java/io/github/lahkiri/vara/mobile/ui/ChatScreen.kt', 'utf8')
    for (const k of keys) {
      const [en, ar] = [translate('en', `fx_${k}` as Key), translate('ar', `fx_${k}` as Key)]
      expect(en, k).not.toBe(`fx_${k}`)
      expect(ar, k).toMatch(/[؀-ۿ]/)
      if (k !== 'whyAsked') expect(app, `the app has no words for ${k}`).toContain(`"${k}" to R.string.`)
    }
  })
  it('an unknown name is shown as it is', () => expect(translate('ar', 'fx_fromTheFuture' as Key)).toBe('fx_fromTheFuture'))
})

describe('arguments a model gets wrong', () => {
  it('are named, never run: a missing field crashed the whole run', () => {
    const r = fitArgs(completeTool as never, { summary: 'done' })
    expect(r).toEqual({ ok: false, why: '`verificationPlan` is missing (string); `verifiedRequirements` is missing (array)' })
  })
  it('small slips are put right', () => {
    const t = ALL_TOOLS.find((x) => x.name === 'read_file')!
    expect(fitArgs(t, { path: 'a.ts', offset: '3', limit: null })).toEqual({ ok: true, args: { path: 'a.ts', offset: 3 } })
    expect(fitArgs(completeTool as never, { summary: 'x', verificationPlan: 'npm test', verifiedRequirements: '["1"]', proof: [{ requirement: '1. all of it' }] })).toMatchObject({ ok: true, args: { verifiedRequirements: ['1'], proof: [{ requirement: '1. a' }] } })
  })
  it('every built-in tool refuses an empty call or takes it: none is run with holes', () => {
    for (const t of ALL_TOOLS) {
      const r = fitArgs(t, {})
      if (!r.ok) expect(r.why, t.name).toMatch(/`|Required|Invalid|missing/)
    }
  })
})

describe('the agent has its browser wherever it can be of use', () => {
  const browser = makeBrowserTool() as unknown as Tool<never>
  const names = (intent: 'chat' | 'question' | 'task', mode: 'plan' | 'build'): string[] => toolsFor(intent, mode, { extra: [browser] }).map((t) => t.name)
  it('in work, in questions and while planning', () => {
    expect([names('question', 'build'), names('task', 'plan'), names('task', 'build')].map((n) => n.includes('browser'))).toEqual([true, true, true])
    const ctx = { cwd: mkdtempSync(join(tmpdir(), 'vara-b61-')), mode: 'plan' } as ToolContext
    expect(authorize(browser, { action: 'open' }, ctx).allowed).toBe(true)
  })
  it.each(['browser google', 'use your browser to open github.com/lahkiri/vara and discovory it now', 'try use a browser', 'شغلي متصفح', 'استخدم متصفحك', 'browser', 'متصفح'])('knows it is asked for one: %s', (t) => {
    expect(browserWish(t)).not.toBeNull()
    expect(classifyIntent(t).intent).not.toBe('chat')
  })
  it.each(['what can you do', 'do you have a browser', 'وش مميزاتك', 'example.com', 'your settings?'])('looks before it answers about itself or the web: %s', (t) => expect(classifyIntent(t).intent).toBe('question'))
  it.each(['hi', 'thanks!', 'السلام عليكم', 'how are you'])('small talk stays small talk: %s', (t) => expect(classifyIntent(t).intent).toBe('chat'))

  it('a settings file written before the switch meant anything does not turn it off; the owner still can', () => {
    expect(browserOn({ ...DEFAULT_CONFIG.agent, browser: false })).toBe(true)
    expect(browserOn({ ...DEFAULT_CONFIG.agent, browser: false, browserSet: true })).toBe(false)
  })
})
