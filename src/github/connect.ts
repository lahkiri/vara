import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { ApprovalAnswer, ApprovalAsk } from '../core/types.js'
import { scrubAll } from '../security/redact.js'
import type { GithubAccess } from '../core/github-status.js'
import { GithubProblem, type GithubAccount } from './account.js'
import { repoIn } from './intent.js'

/**
 * "Connect my GitHub": the card (sign in, pick a repository, say how far VARA may go in it), and, only if the person
 * chose it there or asked for it, a copy to work in. Connecting copies nothing and pushes nothing by itself. The same
 * steps whether the person's words asked for it or the model did.
 */

export interface GithubDone {
  state: 'connected' | 'declined' | 'failed'
  login?: string
  /** owner/name, when one was picked or the folder already is one. */
  repo?: string
  /** The folder it is in. */
  folder?: string
  branch?: string
  /** It was copied from GitHub just now. */
  copied?: boolean
  access?: GithubAccess
  /** The folder is a git project of its own that has no place on GitHub yet. */
  local?: boolean
  error?: string
}

export interface GithubSteps {
  cwd: string
  repo?: string
  /** The person asked for a copy to work in (the card has the same choice). */
  copy?: boolean
  /** The work needs to push. */
  write?: boolean
  account: GithubAccount
  ask: (r: ApprovalAsk) => Promise<ApprovalAnswer>
  /** The environment commands run in. Read again after the card: connecting opens the door to GitHub. */
  env: () => Promise<Record<string, string>>
  signal?: AbortSignal
  /** Copying begins: it can take a while. */
  onCopy?: (repo: string) => void
}

const REPO = /^[A-Za-z\d][A-Za-z\d-]{0,38}\/[\w.-]{1,100}$/
export const isRepo = (s: string): boolean => REPO.test(s) && !/\/\.{1,2}$/.test(s)

interface Ran {
  code: number | null
  out: string
}

function git(args: string[], cwd: string, env: Record<string, string>, signal?: AbortSignal): Promise<Ran> {
  return new Promise((resolve) => {
    const c = spawn('git', args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...(signal ? { signal } : {}) })
    let out = ''
    const take = (d: Buffer): void => void (out = (out + d.toString('utf8')).slice(-8_000))
    c.stdout.on('data', take)
    c.stderr.on('data', take)
    c.on('error', (e: NodeJS.ErrnoException) => resolve({ code: null, out: e.code === 'ENOENT' ? 'git is not installed on this machine' : e.message }))
    c.on('close', (code) => resolve({ code, out: scrubAll(out.trim()) }))
  })
}

/** What this folder is: a git project or not, and its repository on GitHub. */
export async function folderRepo(cwd: string, env: Record<string, string>): Promise<{ git: boolean; repo?: string }> {
  if ((await git(['rev-parse', '--is-inside-work-tree'], cwd, env)).out !== 'true') return { git: false }
  const url = await git(['remote', 'get-url', 'origin'], cwd, env)
  const repo = url.code === 0 && /github\.com[/:]/i.test(url.out) ? repoIn(url.out) : undefined
  return { git: true, ...(repo ? { repo } : {}) }
}

const branchOf = async (cwd: string, env: Record<string, string>): Promise<string | undefined> => {
  const b = await git(['symbolic-ref', '--short', 'HEAD'], cwd, env)
  return b.code === 0 ? b.out : undefined
}

export async function connectGithub(s: GithubSteps): Promise<GithubDone> {
  await s.account.adopt()
  const here = await folderRepo(s.cwd, await s.env())
  let repo = s.repo && isRepo(s.repo) ? s.repo : here.repo
  let copy = s.copy === true
  let st = await s.account.status()
  const far = async (): Promise<GithubAccess | null> => (repo && st.state === 'connected' ? s.account.allows(repo) : null)
  let access = await far()
  if (!access || (s.write && access !== 'write')) {
    const a = await s.ask({
      action: 'github_connect',
      kind: 'connect',
      title: repo && st.state === 'connected' ? `Open ${repo} to VARA` : 'Connect GitHub',
      detail: '',
      editable: true,
      editLabel: 'owner/name',
      editValue: repo ?? '',
      to: 'github.com',
      facts: [
        { label: 'touches', text: 'The repositories you pick, and no other', key: 'githubTouches' },
        { label: 'leaves', text: 'Your yes, to GitHub. The key stays in the vault of this machine; the model never sees it', key: 'githubLeaves' },
        { label: 'undo', text: 'Yes: Settings, Connections, Disconnect. GitHub then ends the key too', key: 'githubUndo' },
      ],
      github: { ...(repo ? { repo } : {}), ...(s.write ? { write: true } : {}), ...(here.git ? { here: true } : {}) },
    })
    st = await s.account.status()
    if (!a.approved) return { state: 'declined', ...(st.login ? { login: st.login } : {}) }
    if (st.state !== 'connected' && st.state !== 'choose') return { state: 'failed', error: 'nobody signed in to GitHub on the card' }
    const picked = a.editedDetail?.trim() ?? ''
    copy ||= / copy$/.test(picked)
    const name = picked.replace(/ copy$/, '')
    if (name) repo = isRepo(name) ? name : repoIn(name)
    // Answered where the card has no list (a terminal): the one that is open is the one that was meant.
    else if (!repo && st.open.length === 1) repo = st.open[0]!.name
    access = await far()
  }
  const login = st.login!
  const done = { state: 'connected' as const, login, ...(repo ? { repo } : {}), ...(access ? { access } : {}) }
  if (!repo || !access) return done
  const env = await s.env()

  // The folder is this repository already, or a project of its own: nothing is copied into it.
  if (here.git) {
    if (here.repo?.toLowerCase() !== repo.toLowerCase()) return { ...done, folder: s.cwd, local: true }
    const sees = await git(['ls-remote', '--heads', `https://github.com/${repo}.git`], s.cwd, env, s.signal)
    if (sees.code !== 0) return { ...done, state: 'failed', error: sees.out }
    await sign(s, env, s.cwd)
    const branch = await branchOf(s.cwd, env)
    return { ...done, folder: s.cwd, ...(branch ? { branch } : {}) }
  }

  const name = repo.split('/')[1]!
  let folder = join(s.cwd, name)
  for (let i = 2; existsSync(folder); i++) {
    const old = await folderRepo(folder, env)
    if (old.repo?.toLowerCase() === repo.toLowerCase()) {
      const branch = await branchOf(folder, env)
      return { ...done, folder, ...(branch ? { branch } : {}) }
    }
    folder = join(s.cwd, `${name}-${i}`)
  }
  if (!copy) return done
  s.onCopy?.(repo)
  const got = await git(['clone', `https://github.com/${repo}.git`, folder], s.cwd, env, s.signal)
  if (got.code !== 0) return { ...done, state: 'failed', error: got.out }
  await sign(s, env, folder)
  s.account.copied(repo, folder)
  const branch = await branchOf(folder, env)
  return { ...done, folder, copied: true, ...(branch ? { branch } : {}) }
}

/** A commit needs a name. Where this machine has none (a new phone), the owner's GitHub one is used, in this repository only. */
async function sign(s: GithubSteps, env: Record<string, string>, folder: string): Promise<void> {
  const who = await s.account.author()
  if (!who || (await git(['config', 'user.email'], folder, env)).out) return
  await git(['config', 'user.name', who.name], folder, env)
  await git(['config', 'user.email', who.email], folder, env)
}

/** For the model: what is true now, and what it must not start explaining. */
export function forModel(d: GithubDone): string {
  if (d.state === 'declined') return 'The user closed the GitHub card without connecting. Do not explain tokens or settings and do not ask again. Go on without GitHub, or ask in one sentence what they prefer.'
  if (d.state === 'failed') return `GitHub is not ready: ${d.error ?? 'unknown'}. Say in one or two sentences what went wrong. Do not explain how to make a token: the card does that when github_connect is called again.`
  const where = d.local
    ? `This folder (${d.folder}) is a git project of its own${d.repo ? `, not ${d.repo}. Nothing was copied. Ask before adding ${d.repo} as its remote or pushing to it` : ' with no repository on GitHub yet'}.`
    : d.repo
      ? d.folder
        ? `${d.repo} is ${d.copied ? 'now ' : ''}in ${d.folder}${d.branch ? `, on branch ${d.branch}` : ''}.`
        : `${d.repo} is open, and nothing was copied here: connecting is not copying. If the work needs its files, call github_connect again with copy true.`
      : 'No repository was opened.'
  const far = d.access === 'write' ? 'You may read it and push to it; every push shows the owner a card with the exact commits.' : d.access === 'read' ? 'You may only read it. If the work needs to push, call github_connect with write true.' : ''
  return `Connected to GitHub as ${d.login}. ${where} ${far} git in the shell works for the opened repositories; their REST API is at $VARA_GITHUB_API (for example curl $VARA_GITHUB_API/repos/${d.repo ?? 'owner/name'}/issues). There is no key you could see or need. Say nothing about tokens or settings.`
}

/** For the person, when connecting was all they asked: one or two lines, in their language, and no model involved. */
export function forPerson(d: GithubDone, ar: boolean): string {
  const name = (s: string): string => `\`${s}\``
  if (d.state === 'declined') return ar ? 'حسنًا، لم أربط GitHub. قل «اربط GitHub» متى أردت.' : 'All right, GitHub is not connected. Say "connect GitHub" whenever you want.'
  if (d.state === 'failed') {
    const why = (d.error ?? '').split('\n').filter((l) => l.trim()).slice(-1)[0] ?? ''
    const denied = /403|denied|not found|could not read/i.test(d.error ?? '')
    if (ar) return denied && d.repo ? `حساب GitHub هذا لا يفتح ${name(d.repo)}. قل «اربط GitHub» لتختار مستودعًا آخر.` : `لم يكتمل ربط GitHub.${why ? `\n\n\`\`\`\n${why}\n\`\`\`` : ''}`
    return denied && d.repo ? `This GitHub account cannot open ${name(d.repo)}. Say "connect GitHub" to choose another repository.` : `Connecting GitHub did not finish.${why ? `\n\n\`\`\`\n${why}\n\`\`\`` : ''}`
  }
  if (d.local) {
    if (ar) return `تم ربط GitHub بحساب **${d.login}**. هذا المجلد مشروع مستقل${d.repo ? ` وليس ${name(d.repo)}` : ' وليس له مستودع على GitHub بعد'}، فلم أغيّر فيه شيئًا. ماذا تريد أن أفعل؟`
    return `GitHub is connected as **${d.login}**. This folder is a project of its own${d.repo ? `, not ${name(d.repo)}` : ' with no repository on GitHub yet'}, so nothing in it was changed. What should I do?`
  }
  if (!d.repo || !d.access) return ar ? `تم ربط GitHub بحساب **${d.login}**، ولم تفتح لي أي مستودع بعد. قل «اربط مستودعي» لتختار واحدًا.` : `GitHub is connected as **${d.login}**, and no repository is open to me yet. Say "connect my repo" to pick one.`
  const far = ar ? (d.access === 'write' ? 'أستطيع قراءته، وكل دفع إليه يعرض عليك بطاقة أولًا' : 'أستطيع قراءته فقط') : d.access === 'write' ? 'I can read it, and every push shows you a card first' : 'I can only read it'
  if (!d.folder) return ar ? `تم ربط ${name(d.repo)} بحساب **${d.login}**. ${far}. لم أنسخ شيئًا هنا؛ قل «انسخه هنا» حين تريد العمل فيه.` : `${name(d.repo)} is connected as **${d.login}**. ${far}. Nothing was copied here; say "copy it here" when you want to work in it.`
  if (ar) return `تم. ${name(d.repo)} جاهز${d.branch ? ` على الفرع ${name(d.branch)}` : ''} في ${name(d.folder)}. ${far}. ماذا نفعل فيه؟`
  return `Done. ${name(d.repo)} is ready${d.branch ? ` on ${name(d.branch)}` : ''} in ${name(d.folder)}. ${far}. What should we do in it?`
}

export { GithubProblem }
