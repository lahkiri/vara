/**
 * Development host for the web interface: a real VaraHost + HTTP server with a scripted
 * "model", so the UI can be built and checked without an API key or any cost.
 *
 *   npm run dev:ui          → prints the owner link; open it in a browser
 *
 * The fake model streams markdown (headings, lists, code, a table), calls real tools in a
 * temporary folder, and answers greetings like a chat. Everything else is the real thing.
 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AssistantTurn, Provider, ProviderEvent, ProviderRequest } from '../src/llm/provider.js'

// The data folder must be chosen BEFORE any VARA module loads (paths are fixed at import time),
// so a dev run can never touch the real ~/.vara. Hence the dynamic imports below.
const work = mkdtempSync(join(tmpdir(), 'vara-dev-'))
writeFileSync(join(work, 'README.md'), '# demo project\n\nA tiny folder the fake agent can read and edit.\n')
process.env['VARA_HOME'] = join(work, '.vara-home')
const { DEFAULT_CONFIG } = await import('../src/config/config.js')
const { ensureProviders } = await import('../src/config/providers.js')
const { McpHub } = await import('../src/mcp/hub.js')
const { ensureStore } = await import('../src/core/store.js')
const { AccessStore, presetGrant } = await import('../src/server/access.js')
const { VaraHost } = await import('../src/server/host.js')
const { newOwnerToken, startServer } = await import('../src/server/http.js')
const { Manager } = await import('../src/server/manage.js')

const LONG = `## How this project is organised

The folder holds a **small demo**. Here is what I found:

- \`README.md\` — the introduction
- \`src/\` — *(not created yet)*
- tests — none

### A quick check

| File | Lines | Status |
| :-- | --: | :-: |
| README.md | 3 | ok |
| notes.txt | 1 | new |

\`\`\`ts
export function greet(name: string): string {
  return \`hello, \${name}\`
}
\`\`\`

> Tip: ask me to *create* a file and I will verify it before I say I am done.

أستطيع أيضاً الرد بالعربية: هذه **فقرة عربية** للتأكد من أن الاتجاه صحيح.`

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

class FakeProvider implements Provider {
  id = 'openai' as const
  async *chat(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    const last = req.messages.filter((m) => !m.content.startsWith('[STATE]')).at(-1)
    const userText = [...req.messages].reverse().find((m) => m.role === 'user' && !m.content.startsWith('['))?.content.toLowerCase() ?? ''
    const say = async function* (text: string): AsyncIterable<ProviderEvent> {
      for (let i = 0; i < text.length; i += 14) {
        yield { type: 'text', delta: text.slice(i, i + 14) }
        await sleep(18)
      }
    }
    let turn: AssistantTurn
    // A sub-agent of the demo swarm: it takes a few seconds, looks at the folder once, then reports.
    const isChild = userText.includes('team plan (you are')
    if (isChild && last?.role !== 'tool') {
      await sleep(1200 + Math.floor(Math.random() * 1800))
      turn = { content: '', toolCalls: [{ id: `l${Date.now()}${Math.floor(Math.random() * 1000)}`, name: 'list_dir', arguments: JSON.stringify({ path: '.' }) }] }
    } else if (isChild) {
      await sleep(900)
      const text = 'Finding: the folder holds README.md and notes.txt. Nothing is broken.'
      yield* say(text)
      turn = { content: text, toolCalls: [] }
    } else if (/swarm|parallel|بالتوازي|sub-?agents/.test(userText) && !req.messages.some((m) => m.toolCalls?.some((c) => c.name === 'delegate'))) {
      const text = "I'll split this across four sub-agents and merge what they find."
      yield* say(text)
      turn = {
        content: text,
        toolCalls: [
          {
            id: `d${Date.now()}`,
            name: 'delegate',
            arguments: JSON.stringify({
              tasks: [
                { id: 'scan', title: 'Scan the project layout', role: 'researcher', prompt: 'List the files in the project folder and say what each one is for.' },
                { id: 'notes', title: 'Look for notes and TODOs', role: 'researcher', prompt: 'Search the project folder for notes, TODO markers or loose files.' },
                { id: 'review', title: 'Review the README', role: 'reviewer', dependsOn: ['scan'], prompt: 'Read the README and report anything unclear or out of date.' },
                { id: 'wrap', title: 'Write the summary', role: 'reviewer', dependsOn: ['review', 'notes'], prompt: 'Summarise what the earlier agents found in three sentences.' },
              ],
            }),
          },
        ],
      }
    } else if (last?.role === 'tool') {
      const name = req.messages.findLast?.((m) => m.role === 'assistant' && m.toolCalls?.length)?.toolCalls?.[0]?.name
      if (name === 'write_file') {
        yield* say('Created and checked the file. Marking the work as done.')
        turn = { content: 'Created and checked the file. Marking the work as done.', toolCalls: [{ id: `c${Date.now()}`, name: 'complete', arguments: JSON.stringify({ summary: 'Created notes.txt with the requested text', verificationPlan: 'read the file back', verifiedRequirements: ['1'] }) }] }
      } else {
        const text = 'Done — that is everything I needed.'
        yield* say(text)
        turn = { content: text, toolCalls: [] }
      }
    } else if (/^(hi|hello|hellp|hey|مرحبا|اهلا)/.test(userText) || userText.length < 6) {
      const text = 'Hi! I am **VARA**. I can explain the code, fix bugs, or keep watching something for you. What should we do?'
      yield* say(text)
      turn = { content: text, toolCalls: [] }
    } else if (/create|add|write|اكتب|انشئ/.test(userText)) {
      const text = "I'll create `notes.txt` now."
      yield* say(text)
      turn = { content: text, toolCalls: [{ id: `w${Date.now()}`, name: 'write_file', arguments: JSON.stringify({ path: 'notes.txt', content: 'hello from VARA\n' }) }] }
    } else {
      yield* say(LONG)
      turn = { content: LONG, toolCalls: [] }
    }
    yield { type: 'done', result: turn }
  }
}

await ensureStore()
let config = ensureProviders({ ...DEFAULT_CONFIG, provider: { ...DEFAULT_CONFIG.provider, model: 'demo-model' } })
const keys = new Map<string, string>()
const access = new AccessStore(join(work, 'host'))
const hub = new McpHub()
let providerVersion = 0
const host = new VaraHost({ config: () => config, provider: () => new FakeProvider(), hub, access, cwd: work, providerVersion: () => providerVersion })
const manager = new Manager({
  config: () => config,
  apply: async (next) => {
    config = next
    providerVersion++
  },
  hub,
  cwd: work,
  // The "provider" offers a few models; one of them is broken so the red state can be seen.
  discover: async () => [
    { id: 'demo-model', contextWindow: 128_000 },
    { id: 'demo-large', contextWindow: 1_000_000 },
    { id: 'o3-mini', contextWindow: 200_000, reasoning: true },
    { id: 'demo-retired', contextWindow: 32_000 },
  ],
  check: async (_ep, model) => {
    await sleep(500)
    return model === 'demo-retired' ? { status: 'fail', detail: 'HTTP 404 — the model has been retired', latencyMs: 500 } : { status: 'ok', detail: 'answered in 500ms', latencyMs: 500 }
  },
  endpoint: async (entry) => ({ type: entry.type, baseUrl: entry.baseUrl, apiKey: 'dev' }),
  saveKey: async (name, value) => void keys.set(name, value),
  deleteKey: async (name) => keys.delete(name),
  secretNames: async () => [...keys.keys()],
  keyState: async (entry) => (entry.keyless ? 'not needed' : keys.has(entry.apiKeySecret) ? 'vault' : 'none'),
  mapLimit: async (items, _limit, fn) => Promise.all(items.map(fn)),
})
const ownerToken = process.env['VARA_DEV_TOKEN'] ?? newOwnerToken()
// Bind and allowed hosts are configurable so the interface can be opened from another device (or a
// proxied preview origin) without editing tracked files: VARA_DEV_BIND=0.0.0.0 VARA_DEV_HOST=host.example.
const server = await startServer({
  host,
  manager,
  ownerToken,
  port: Number(process.env['PORT'] ?? 7788),
  bind: process.env['VARA_DEV_BIND'] ?? '127.0.0.1',
  allowedHosts: (process.env['VARA_DEV_HOST'] ?? '').split(',').map((h) => h.trim()).filter(Boolean),
  onError: (e) => console.error('[dev-host] error', e),
})

const guest = access.createInvite(presetGrant('collaborator'), { label: 'demo', ttlMs: 3_600_000, maxUses: 5 })
const shownHost = process.env['VARA_DEV_HOST']?.split(',')[0]?.trim() || '127.0.0.1'
console.log(`\nVARA dev host (fake model) — folder ${work}`)
console.log(`  owner : http://${shownHost}:${server.port}/#token=${ownerToken}`)
console.log(`  guest : http://${shownHost}:${server.port}/join/${guest.token}`)
process.on('SIGINT', () => void host.closeAll().then(() => process.exit(0)))
