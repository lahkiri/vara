import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import React from 'react'
import { render, cleanup } from 'ink-testing-library'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import type { Provider, ProviderRequest, ProviderEvent, AssistantTurn } from '../src/llm/provider.js'
import { DEFAULT_CONFIG, type VaraConfig } from '../src/config/config.js'
import { App } from '../src/tui/App.js'
import { applyTheme, theme } from '../src/tui/theme.js'

/**
 * Component-level regression tests for the TUI — the layer where the incident
 * actually happened (unit tests stayed green the whole time). Keys are fed the
 * way a terminal delivers them: a lone "\r" is Enter, a multi-character chunk
 * is a paste.
 */

const ENTER = '\r'
const ESC = '\x1b'
const TAB = '\t'
const CTRL_K = '\x0b'
const CTRL_N = '\x0e'
const CTRL_W = '\x17'
const CTRL_G = '\x07'
const CTRL_O = '\x0f'
const RIGHT = '\x1b[C'

// A folder of its own: this repository has an AGENTS.md, so VARA would first ask whether to trust it.
const folder = mkdtempSync(join(tmpdir(), 'vara-tui-'))
vi.spyOn(process, 'cwd').mockReturnValue(folder)
afterAll(() => {
  vi.restoreAllMocks()
  rmSync(folder, { recursive: true, force: true })
})

afterEach(() => {
  cleanup()
  applyTheme('vara')
})

const settle = () => new Promise((r) => setTimeout(r, 70))

/** Scripted provider: yields scripted turns in order. When the script runs
 * out it "thinks" forever and never answers — the engine then stays running
 * until the session is paused or its tab is closed (as with a stuck model).
 * The freeze is deliberate: no abort can unpick it, so a closed tab can
 * never leak events into the restored session (the exact R7 regression). */
class FakeProvider implements Provider {
  id = 'openai' as const
  constructor(private readonly script: AssistantTurn[]) {}
  async *chat(_req: ProviderRequest): AsyncIterable<ProviderEvent> {
    const turn = this.script.shift()
    if (!turn) {
      yield { type: 'text', delta: 'thinking…' }
      await new Promise<void>(() => {})
      return
    }
    if (turn.content) yield { type: 'text', delta: turn.content }
    yield { type: 'done', result: turn }
  }
}

const testConfig: VaraConfig = {
  ...DEFAULT_CONFIG,
  provider: { ...DEFAULT_CONFIG.provider, model: 'test-model' },
  defaultVerifyCommand: 'node -e "process.exit(0)"',
}

const completeTurn: AssistantTurn = {
  content: 'Everything is in place.',
  toolCalls: [
    {
      id: 'c1',
      name: 'complete',
      arguments: JSON.stringify({ summary: 'Done', verificationPlan: 'node exit 0', verifiedRequirements: ['1'] }),
    },
  ],
}

async function renderHome(provider: Provider, config: VaraConfig = testConfig) {
  const instance = render(<App session={null} provider={provider} config={config} autoStart={false} />)
  await vi.waitFor(() => expect(instance.lastFrame()).toContain('? for the keys'))
  // The first frame renders before React's passive effects run — and ink
  // attaches its stdin 'readable' listener inside an effect. Writing keys
  // before that silently drops them, so let effects flush first.
  await settle()
  return instance
}

describe('TUI — start screen', () => {
  it('needs nothing typed: shows the prompt, what a message becomes, the mode and the permissions', async () => {
    const { lastFrame, unmount } = await renderHome(new FakeProvider([]))
    const f = lastFrame()!
    expect(f).toContain('Describe a task')
    expect(f).toContain('VARA decides what each message is')
    expect(f).toContain('Build')
    expect(f).toContain('Ask when risky')
    expect(f).toContain('test-model')
    unmount()
  })

  it('Tab switches the draft between Plan and Build, shown at the foot', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write(TAB)
    await vi.waitFor(() => expect(lastFrame()).toContain('  Plan    '))
    stdin.write(TAB)
    await vi.waitFor(() => expect(lastFrame()).toContain('  Build    '))
    unmount()
  })

  it('Ctrl+K opens the palette, Esc closes it, and typing still works afterwards', async () => {
    // The dead-keyboard bug: before the fix, Ctrl+K swallowed every key while
    // showing nothing — Tab, Enter and typing all appeared broken after it.
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write(CTRL_K)
    await vi.waitFor(() => expect(lastFrame()).toContain('find a command, setting or session'))
    stdin.write(ESC)
    await vi.waitFor(() => expect(lastFrame()).not.toContain('find a command, setting or session'))
    stdin.write('still typing')
    await vi.waitFor(() => expect(lastFrame()).toContain('still typing'))
    unmount()
  })

  it('typed text shows in the box; a multi-character chunk is a paste, not a submit', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write('fix the failing tests')
    await vi.waitFor(() => expect(lastFrame()).toContain('fix the failing tests'))
    stdin.write(' plus more')
    await vi.waitFor(() => expect(lastFrame()).toContain('fix the failing tests plus more'))
    unmount()
  })

  it('Ctrl+G cycles automatic, task, goal, and "/" commands work before a session exists', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write(CTRL_G)
    await vi.waitFor(() => expect(lastFrame()).toContain('a task, ends when it is proven'))
    stdin.write(CTRL_G)
    await vi.waitFor(() => expect(lastFrame()).toContain('a goal, goes on until you stop it'))
    stdin.write('/kind auto')
    await vi.waitFor(() => expect(lastFrame()).toContain('/kind auto'))
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('kind → AUTO'))
    stdin.write('/sessions')
    await vi.waitFor(() => expect(lastFrame()).toContain('/sessions'))
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('type part of a name'))
    await settle()
    stdin.write(ESC)
    await vi.waitFor(() => expect(lastFrame()).not.toContain('type part of a name'))
    unmount()
  })

  it('an empty Enter does nothing, and a very short message is a valid message (no raw validation JSON)', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([{ content: 'Hi there!', toolCalls: [] }]))
    stdin.write(ENTER)
    await settle()
    expect(lastFrame()).not.toContain('too_small')
    stdin.write('hi')
    await vi.waitFor(() => expect(lastFrame()).toContain('hi'))
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('Hi there!'), { timeout: 15_000 })
    expect(lastFrame()).not.toContain('too_small')
    unmount()
  })
})

describe('TUI — conversation vs work', () => {
  it('a greeting gets one reply, the title says it is answered, and the agent does not repeat itself', async () => {
    const provider = new FakeProvider([{ content: 'Hello! What should we work on?', toolCalls: [] }])
    const { lastFrame, stdin, unmount } = await renderHome(provider)
    stdin.write('hellp')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('Hello! What should we work on?'), { timeout: 15_000 })
    await vi.waitFor(() => expect(lastFrame()).toContain('hellp  answered'))
    // Give a (buggy) engine time to re-ask: the script is empty, so a second
    // request would show the provider's "thinking…" placeholder.
    await new Promise((r) => setTimeout(r, 300))
    expect(lastFrame()).not.toContain('thinking…')
    unmount()
  })
})

describe('TUI — session lifecycle', () => {
  it('Enter creates a session with the mode shown on screen; PLAN refuses to fake a completion', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([completeTurn]))
    stdin.write(TAB) // choose Plan before submitting
    await vi.waitFor(() => expect(lastFrame()).toContain('  Plan    '))
    stdin.write('make the thing work')
    await vi.waitFor(() => expect(lastFrame()).toContain('make the thing work'))
    stdin.write(ENTER)
    // The session view replaces the start screen: the objective, the user
    // block and the chosen mode are all visible.
    await vi.waitFor(() => expect(lastFrame()).not.toContain('Describe a task'))
    expect(lastFrame()).toContain('make the thing work')
    await vi.waitFor(() => expect(lastFrame()).toContain('  Plan    '))
    // The model still tries to finish: PLAN mode must refuse it VISIBLY
    // (complete is not read-only) — never pretend to a verification it
    // cannot run. The engine then keeps thinking (script exhausted).
    await vi.waitFor(() => expect(lastFrame()).toContain('Plan mode is read-only'), { timeout: 15_000 })
    expect(lastFrame()).not.toContain('Proven')
    // Tab now toggles the ACTIVE session's mode, visibly in the note+header.
    stdin.write(TAB)
    await vi.waitFor(() => expect(lastFrame()).toContain('mode → BUILD'))
    expect(lastFrame()).toContain('  Build    ')
    unmount()
  })

  it('Ctrl+N opens the start screen as a new tab with nothing required; Esc returns to the session and its draft', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([completeTurn]))
    stdin.write('first objective aaa create')
    await vi.waitFor(() => expect(lastFrame()).toContain('first objective aaa create'))
    stdin.write(ENTER)
    // The engine runs the scripted turn: real verification, real report.
    await vi.waitFor(() => expect(lastFrame()).toContain('Proven'), { timeout: 10_000 })
    expect(lastFrame()).toContain('proven, 1 of 1')

    stdin.write('draft for later')
    await vi.waitFor(() => expect(lastFrame()).toContain('draft for later'))
    stdin.write(CTRL_N)
    // The start screen, not a forced questionnaire: empty prompt, kind/mode
    // chips, recent sessions, a "+ New" tab.
    await vi.waitFor(() => expect(lastFrame()).toContain('Describe a task'))
    expect(lastFrame()).not.toContain('draft for later')
    expect(lastFrame()).toContain('+ New')
    await settle()
    stdin.write(ESC)
    await vi.waitFor(() => expect(lastFrame()).toContain('Proven'))
    await vi.waitFor(() => expect(lastFrame()).toContain('draft for later'))
    unmount()
  })

  it('Ctrl+W closes the running tab, stops its engine, and returns to the previous session', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([completeTurn]))
    stdin.write('first objective aaa create')
    await vi.waitFor(() => expect(lastFrame()).toContain('first objective aaa create'))
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('Proven'), { timeout: 10_000 })

    // Second session — its model never answers, so it stays running.
    stdin.write(CTRL_N)
    await vi.waitFor(() => expect(lastFrame()).toContain('Describe a task'))
    await settle()
    stdin.write('second objective bbb create')
    await vi.waitFor(() => expect(lastFrame()).toContain('second objective bbb create'))
    stdin.write(ENTER)
    // Created and attached: the new session's view takes over while it runs.
    await vi.waitFor(() => expect(lastFrame()).toContain('thinking…'), { timeout: 15_000 })

    stdin.write(CTRL_W) // closes the RUNNING tab
    // Wait for the close to finish (slow machines take longer), not for a fixed time:
    // the tab disappears and the first session is back.
    await vi.waitFor(() => expect(lastFrame()).not.toContain('second objective bbb'), { timeout: 15_000 })
    expect(lastFrame()).toContain('first objective aaa create')
    // The closed session's engine must not keep writing into the view that
    // replaced it — its text may never reappear in the restored transcript.
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(lastFrame()).not.toContain('second objective bbb')
    unmount()
  })
})

describe('TUI — command palette in a session', () => {
  it('Ctrl+K opens the palette over the session and Esc restores the transcript', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([completeTurn]))
    stdin.write('create the palette objective')
    await vi.waitFor(() => expect(lastFrame()).toContain('create the palette objective'))
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('Proven'), { timeout: 10_000 })

    stdin.write(CTRL_K)
    await vi.waitFor(() => expect(lastFrame()).toContain('find a command, setting or session'))
    stdin.write(ESC)
    await vi.waitFor(() => expect(lastFrame()).not.toContain('find a command, setting or session'))
    // The transcript is back, intact.
    expect(lastFrame()).toContain('Proven')
    unmount()
  })
})

describe('TUI — providers and models', () => {
  it('/providers opens the manager on the start screen; Esc closes it and typing still works', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write('/providers')
    await vi.waitFor(() => expect(lastFrame()).toContain('/providers'))
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('+ Your own'))
    expect(lastFrame()).toContain('+ Anthropic')
    await settle() // the overlay's own key subscription attaches after its first frame
    stdin.write(ESC)
    await vi.waitFor(() => expect(lastFrame()).not.toContain('+ Your own'))
    stdin.write('typing works again')
    await vi.waitFor(() => expect(lastFrame()).toContain('typing works again'))
    unmount()
  })

  it('/models lists the current provider models; /provider rejects unknown names', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write('/models')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('Models'))
    expect(lastFrame()).toContain('test-model')
    await settle()
    stdin.write(ESC)
    await vi.waitFor(() => expect(lastFrame()).not.toContain('Models of'))
    stdin.write('/provider nope')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('usage: /provider <name>'))
    unmount()
  })
})

describe('TUI — settings, themes, skills, help', () => {
  it('vara settings opens straight on the settings screen', async () => {
    const { lastFrame, unmount } = render(<App session={null} provider={new FakeProvider([])} config={testConfig} autoStart={false} openSettings />)
    await vi.waitFor(() => expect(lastFrame()).toContain('Settings'))
    expect(lastFrame()).toContain('Messaging apps')
    unmount()
  })

  it('Ctrl+O opens settings; → on Theme switches the live palette; Esc closes', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write(CTRL_O)
    await vi.waitFor(() => expect(lastFrame()).toContain('Settings'))
    await settle()
    stdin.write('theme') // letters search every page
    await vi.waitFor(() => expect(lastFrame()).toContain('Dark'))
    await settle()
    stdin.write(RIGHT)
    await vi.waitFor(() => expect(theme.name).toBe('light'))
    await settle()
    stdin.write(ESC) // clears the search
    await vi.waitFor(() => expect(lastFrame()).toContain('type to find a setting'))
    await settle()
    stdin.write(ESC)
    await vi.waitFor(() => expect(lastFrame()).not.toContain('Settings'))
    unmount()
  })

  it('/theme <name> applies a theme; an unknown name lists the choices', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write('/theme nord')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('theme → Nord'))
    expect(theme.name).toBe('nord')
    stdin.write('/theme nope')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('usage: /theme <name>'))
    unmount()
  })

  it('/skills lists the built-in skills', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write('/skills')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('code-review'))
    expect(lastFrame()).toContain('debug')
    unmount()
  })

  it('/help groups the commands, filters as you type, and Esc closes it', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write('/help')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('type to filter'))
    expect(lastFrame()).toContain('Sessions')
    await settle()
    stdin.write('undo')
    await vi.waitFor(() => expect(lastFrame()).toMatch(/2 of \d+ commands/))
    expect(lastFrame()).toContain('/checkpoints')
    expect(lastFrame()).not.toContain('/theme')
    stdin.write(ESC)
    await vi.waitFor(() => expect(lastFrame()).not.toContain('type to filter'))
    unmount()
  })

  it('/help <word> opens already filtered', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write('/help cost')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('/savings'))
    expect(lastFrame()).not.toContain('/resume')
    unmount()
  })
})

describe('TUI — scrolling', () => {
  it('mouse reports are never typed into the prompt', async () => {
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write('\x1b[<64;10;5M')
    stdin.write('\x1b[<0;10;5M')
    await settle()
    expect(lastFrame()).not.toContain('<64')
    expect(lastFrame()).not.toContain('[<0')
    unmount()
  })
})

describe('TUI — resuming a session with a long last answer', () => {
  it('shows the answer (its end) instead of an empty transcript', async () => {
    const { createSession, CreateSessionInput } = await import('../src/core/session.js')
    const session = createSession(CreateSessionInput.parse({ objective: 'hi', cwd: process.cwd(), auto: true }), testConfig)
    const long = Array.from({ length: 80 }, (_, i) => `- line number ${i + 1} of a very long answer`).join('\n')
    session.transcript.push(
      { role: 'user', content: 'hi', at: new Date().toISOString() },
      { role: 'assistant', content: long, at: new Date().toISOString() },
    )
    session.state = 'ready'
    const { lastFrame, unmount } = render(<App session={session} provider={new FakeProvider([])} config={testConfig} autoStart={false} />)
    await vi.waitFor(() => expect(lastFrame()).toContain('resumed session'))
    // Contiguous lines, none squeezed out, and the resume note stays visible.
    for (const n of [79, 78, 77, 76, 75]) expect(lastFrame()).toContain(`line number ${n} of`)
    expect(lastFrame()).toContain('line number 80')
    unmount()
  })
})

describe('TUI — attachments and preview commands', () => {
  it('/attach stages a file for the next message and says what will happen; /preview works without a session', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'vara-tuiatt-'))
    const png = join(dir, 'shot.png')
    writeFileSync(png, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(30, 3)]))
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write(`/attach ${png}`)
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('attached shot.png'))
    expect(lastFrame()).toContain('cannot view') // the test model has no vision (the note wraps)
    stdin.write('/attach')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('waiting for your next message: shot.png'))
    unmount()
  })
})

describe('TUI — permission modes (/permissions)', () => {
  it('chosen on the start screen, the next session runs in that mode and saves it; a wrong value is refused', async () => {
    const { listSessions, loadSession } = await import('../src/core/store.js')
    const saved = async () => {
      const row = (await listSessions()).find((x) => x.objective === 'tidy the readme')
      return row ? loadSession(row.id) : null
    }
    const { lastFrame, stdin, unmount } = await renderHome(new FakeProvider([]))
    stdin.write('/permissions sometimes')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('usage: /permissions ask | risky | auto | bypass'))
    stdin.write('/permissions bypass')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('permissions → BYPASS for the next session'))
    stdin.write('tidy the readme')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(async () => {
      expect((await saved())?.config.permissions).toBe('bypass')
    }, { timeout: 10_000 })
    // In the session it changes that session.
    stdin.write('/permissions ask')
    await settle()
    stdin.write(ENTER)
    await vi.waitFor(() => expect(lastFrame()).toContain('permissions → ASK: every command asks first'))
    await vi.waitFor(async () => {
      expect((await saved())?.config.permissions).toBe('ask')
    })
    unmount()
  })
})
