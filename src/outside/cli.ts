import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { loadConfig, persistConfig, type VaraConfig } from '../config/config.js'
import { audit } from '../security/audit.js'
import { scrubSystem } from '../security/redact.js'
import { disabledFeatures } from '../server/features.js'
import { commandLine, envProblem, findOutside, outsideNameProblem, type OutsideAgent } from './agents.js'
import { checkAgent, type Checked } from './check.js'
import { removeCopy } from './copy.js'
import { containerArgs, DEFAULT_IMAGE, hasContainers, outsideEnv, outsideHome, programFound } from './launch.js'
import { agentFrom, fetchBinary, loadRegistry, removeBinary, type RegistryEntry } from './registry.js'

/** `vara outside`: the coding agents of other makers that VARA may give work to. The same list as Settings → Outside agents. */
const USAGE = `Usage:
  vara outside                              the agents you added
  vara outside find [word] [--fresh]        the public list of agents (Agent Client Protocol registry)
  vara outside add <id> [--name <name>]     add one from that list
  vara outside add <name> -- <command> …    add any program that speaks the protocol
  vara outside check <name>                 start it once and see what it answers
  vara outside login <name>                 sign in to it
  vara outside remove <name>`

/** Said wherever one is added. What is true of the rights and of the subscription is not made softer. */
const HONEST = `It is a program of another maker, and VARA has not reviewed it. It works on a copy of your project, but a copy is no prison:
the program runs with the rights of your account and can read what you can read. Only a container (--container) keeps your other files out of its reach.
What it reads goes to the service it uses. It works on your own account there. Some companies do not allow a subscription to be
used through other programs: whether yours does is in its terms, and VARA does not know.`

const flag = (args: string[], name: string): string | undefined => {
  const i = args.indexOf(name)
  return i < 0 ? undefined : args[i + 1]?.startsWith('-') ? '' : (args[i + 1] ?? '')
}

async function yes(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) throw new Error('Nobody is here to answer. Look at the command above, then run this again with --yes.')
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return /^(y|yes|ن|نعم)$/i.test((await rl.question(`${question} [y/N] `)).trim())
  } finally {
    rl.close()
  }
}

const save = async (c: VaraConfig, agents: Record<string, OutsideAgent>): Promise<void> => persistConfig({ ...c, outside: { ...c.outside, agents } })

export async function outsideCommand(args: string[]): Promise<void> {
  if (disabledFeatures().has('outside')) throw new Error('This host does not allow outside agents.')
  const [sub = 'list', what] = args
  const c = await loadConfig()
  const mine = c.outside.agents
  if (sub === 'list') {
    if (!Object.keys(mine).length) return void console.log('No outside agents yet. See what there is: vara outside find')
    for (const [name, a] of Object.entries(mine)) {
      console.log(`@${name}  ${a.title}${a.registry ? `  ${a.registry.version}` : ''}  [${a.isolation === 'container' ? `container ${a.image}` : 'on a copy'}]${programFound(a.isolation === 'container' ? 'docker' : a.command) ? '' : '  (its program was not found)'}`)
      console.log(`    ${commandLine(a)}`)
    }
    console.log('\nIn a chat, write @name and the work.')
    return
  }
  if (sub === 'find') {
    const list = await loadRegistry(args.includes('--fresh') ? { fresh: true } : {})
    const word = what && !what.startsWith('-') ? what.toLowerCase() : ''
    const hits = list.entries.filter((e) => !word || `${e.id} ${e.name} ${e.by} ${e.description}`.toLowerCase().includes(word))
    for (const e of hits) {
      const how = [e.npx && 'npx', e.uvx && 'uvx', e.binary && `download${e.binary.sha256 ? '' : ', no checksum'}`, !e.npx && !e.uvx && !e.binary && 'not for this computer'].filter(Boolean).join(' or ')
      console.log(`${e.id.padEnd(22)} ${e.name} ${e.version}  ·  ${e.by || 'maker not named'}  ·  ${e.license || 'licence not named'}  ·  ${how}`)
      if (e.description) console.log(`${' '.repeat(23)}${e.description}`)
    }
    console.log(`\n${hits.length} of ${list.entries.length} agents, read ${list.at.slice(0, 16).replace('T', ' ')} from the public registry. Being on it is no review by VARA.\nAdd one: vara outside add <id>`)
    return
  }
  if (sub === 'add') return add(c, args.slice(1))
  if (!['check', 'login', 'remove'].includes(sub)) throw new Error(USAGE)
  const f = what ? findOutside(mine, what) : null
  if (!f) throw new Error(what ? `There is no outside agent named ${what}. Yours: ${Object.keys(mine).join(', ') || 'none'}` : USAGE)
  if (sub === 'check') return void report(f.name, await checkAgent(f.name, f.agent))
  if (sub === 'login') return login(f.name, f.agent, args.slice(2).find((a) => !a.startsWith('-')))
  await save(c, Object.fromEntries(Object.entries(mine).filter(([n]) => n !== f.name)))
  if (f.agent.how === 'binary' && f.agent.registry) await removeBinary(f.agent.registry.id)
  audit({ who: 'owner', what: 'disconnected', kind: 'connect', text: `Removed the outside agent ${f.name}`, result: 'done' })
  console.log(`Removed ${f.name}. Its own sign-in is its own: sign out in that program if you want that gone too.`)
}

async function add(c: VaraConfig, args: string[]): Promise<void> {
  const cut = args.indexOf('--')
  const own = cut >= 0 ? args.slice(0, cut) : args
  const first = own[0]
  if (!first || first.startsWith('-')) throw new Error(USAGE)
  let agent: OutsideAgent
  let entry: RegistryEntry | undefined
  if (cut >= 0) {
    const [command, ...rest] = args.slice(cut + 1)
    if (!command) throw new Error('What starts it? vara outside add <name> -- <command> [args]')
    agent = { title: first, how: 'custom', command, args: rest, env: {}, isolation: 'copy', addedAt: '' }
    if (scrubSystem(commandLine(agent)) !== commandLine(agent)) throw new Error('That looks like a key. It would be kept in the settings and shown on every card: let the agent sign in by itself instead.')
  } else {
    entry = (await loadRegistry()).entries.find((e) => e.id === first)
    if (!entry) throw new Error(`"${first}" is not in the public list (vara outside find). For your own command: vara outside add ${first} -- <command>`)
    const how = flag(own, '--with')
    if (how !== undefined && how !== 'npx' && how !== 'uvx' && how !== 'binary') throw new Error('--with npx, uvx or binary')
    const a = agentFrom(entry, how)
    if (typeof a === 'string') throw new Error(a)
    agent = a
  }
  const image = flag(own, '--container')
  if (image !== undefined) {
    if (agent.how === 'binary') throw new Error('A downloaded program is made for this computer, not for a container.')
    if (!(await hasContainers())) throw new Error('Docker does not answer on this computer.')
    const use = image || DEFAULT_IMAGE[agent.how]
    if (!use) throw new Error('Name the image it runs in: --container <image>')
    agent = { ...agent, isolation: 'container', image: use }
  }
  const name = flag(own, '--name') || first.slice(0, 24)
  const problem = outsideNameProblem(name, c)
  if (problem) throw new Error(problem)

  console.log(`${agent.title}${entry ? `  ${entry.version}\nMade by: ${entry.by || 'not named'}\nLicence: ${entry.license || 'not named'}${entry.licenseUrl ? `  ${entry.licenseUrl}` : ''}` : ''}`)
  console.log(`\nThis command will run on this computer${agent.isolation === 'container' ? `, in a container from ${agent.image}` : ''}:\n\n  ${commandLine(agent)}\n`)
  if (agent.how === 'binary') console.log(`First VARA downloads it from:\n\n  ${entry!.binary!.archive}\n\n${entry!.binary!.sha256 ? 'The list has a checksum for it, which VARA compares.' : 'The list has NO checksum for it: only the secure connection vouches for the file.'}\n`)
  console.log(`${HONEST}\n`)
  if (!own.includes('--yes') && !(await yes(`Add @${name}?`))) return void console.log('Nothing was added.')
  if (agent.how === 'binary') {
    let shown = 0
    const r = await fetchBinary(entry!, { onProgress: (done, total) => (process.stdout.isTTY && Date.now() - shown > 500 ? ((shown = Date.now()), void process.stdout.write(`\r  ${Math.round(done / 1e6)}${total ? ` of ${Math.round(total / 1e6)}` : ''} MB `)) : undefined) })
    console.log(`\nDownloaded${r.checked ? ', and the checksum is right' : ' (there was no checksum to compare)'}.`)
  }
  await save(c, { ...c.outside.agents, [name]: { ...agent, addedAt: new Date().toISOString() } })
  audit({ who: 'owner', what: 'connected', kind: 'connect', text: `Added the outside agent ${name}: ${commandLine(agent)}${agent.isolation === 'container' ? ' (in a container)' : ''}`, result: 'done' })
  console.log(`Added. In a chat, write @${name} and the work.\nSee whether it starts and is signed in: vara outside check ${name}`)
}

function report(name: string, r: Checked): void {
  if (r.name || r.version) console.log(`It says it is: ${[r.name, r.version].filter(Boolean).join(' ')}`)
  if (r.state === 'ready') return void console.log('It started, speaks the protocol and opened a session. Whether its account can work shows with the first piece of work.')
  process.exitCode = 1
  if (r.state === 'sign_in') {
    console.log(`It wants you to sign in first (${r.message}).\n  vara outside login ${name}`)
    for (const m of r.methods) console.log(`    ${m.name}${m.description ? `: ${m.description}` : ''}`)
  } else console.log(`It did not work: ${r.message}`)
}

async function login(name: string, agent: OutsideAgent, want?: string): Promise<void> {
  const r = await checkAgent(name, agent)
  if (r.state === 'ready' && !want) return void console.log(`${name} opens a session without a sign-in: it is signed in, or it asks only when it works. Ways it offers: ${r.methods.map((m) => m.id).join(', ') || 'none'}`)
  if (!r.methods.length) throw new Error(`${name} names no way to sign in${r.message ? ` (${r.message})` : ''}. Sign in with its own program, as its maker describes; it is started with: ${[agent.command, ...(agent.how === 'npx' ? agent.args.slice(0, 2) : agent.how === 'uvx' ? agent.args.slice(0, 1) : [])].join(' ')}`)
  let method = want ? r.methods.find((m) => m.id === want || m.name.toLowerCase() === want.toLowerCase()) : r.methods.length === 1 ? r.methods[0] : undefined
  if (!method) {
    r.methods.forEach((m, i) => console.log(`  ${i + 1}) ${m.name}${m.description ? `: ${m.description}` : ''}`))
    if (!process.stdin.isTTY) throw new Error(`Say which: vara outside login ${name} <${r.methods.map((m) => m.id).join('|')}>`)
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    method = r.methods[Number((await rl.question('Which? ').finally(() => rl.close())).trim()) - 1]
    if (!method) throw new Error('Nothing chosen.')
  }
  if (method.type === 'agent') {
    console.log(`Asking ${name} to sign in (${method.name}). It may open a browser; what it writes appears here. Ctrl-C stops it.\n`)
    let shown = ''
    const done = await checkAgent(name, agent, { method: method.id, onSaid: (t) => (t !== shown && t.startsWith(shown) ? process.stdout.write(t.slice(shown.length)) : undefined, (shown = t)) })
    console.log('')
    return report(name, done)
  }
  // The protocol: the same program with these words after it, in a terminal, and it ends when the person is signed in.
  const problem = envProblem(method.env)
  if (problem) throw new Error(problem)
  if (!process.stdin.isTTY) throw new Error('This sign-in needs a terminal.')
  const asked: OutsideAgent = { ...agent, args: [...agent.args, ...method.args], env: { ...agent.env, ...method.env } }
  console.log(`Starting its own sign-in:\n\n  ${commandLine(asked)}\n`)
  await mkdir(join(outsideHome(), 'runs'), { recursive: true, mode: 0o700 })
  const dir = await mkdtemp(join(outsideHome(), 'runs', 'login-'))
  const box = agent.isolation === 'container'
  const code = await new Promise<number | null>((done, fail) => {
    const child = box
      ? spawn('docker', containerArgs({ name, agent: asked, cwd: dir }, `vara-login-${randomBytes(4).toString('hex')}`, true), { stdio: 'inherit' })
      : spawn(asked.command, asked.args, { cwd: dir, env: outsideEnv(asked), stdio: 'inherit', shell: process.platform === 'win32' && !/\.exe$/i.test(asked.command) })
    child.on('error', fail)
    child.on('exit', done)
  }).finally(() => removeCopy(dir))
  if (code !== 0) throw new Error(`The sign-in ended without success${code === null ? '' : ` (code ${code})`}.`)
  report(name, await checkAgent(name, agent))
}
