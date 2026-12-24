import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { ApprovalAnswer, ApprovalAsk } from '../core/types.js'
import { scrubAll } from '../security/redact.js'
import { GithubProblem, type GithubAccount } from './account.js'
import { repoIn } from './intent.js'

/**
 * "Connect my GitHub", from the wish to a folder that can be worked in: the card (sign in, pick a repository), the copy,
 * and a check that GitHub really answers for it. The same steps whether the person's words asked for it or the model did.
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
  /** The folder is a git project of its own that has no place on GitHub yet. */
  local?: boolean
  error?: string
}

export interface GithubSteps {
  cwd: string
  repo?: string
  account: GithubAccount
  ask: (r: ApprovalAsk) => Promise<ApprovalAnswer>
  /** The environment commands run in (the account's own is added here). */
  env: Record<string, string>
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
  const here = await folderRepo(s.cwd, s.env)
  const wanted = s.repo && isRepo(s.repo) ? s.repo : undefined
  let st = await s.account.status()
  let repo = wanted ?? here.repo
  if (st.state !== 'connected' || !repo) {
    const a = await s.ask({
      action: 'github_connect',
      title: st.state === 'connected' ? 'Choose a GitHub repository' : 'Connect GitHub',
      detail: '',
      editable: true,
      editLabel: 'owner/name',
      editValue: repo ?? '',
      facts: [{ label: 'network', text: 'github.com' }],
      github: { ...(repo ? { repo } : {}) },
    })
    st = await s.account.status()
    if (!a.approved) return { state: 'declined', ...(st.login ? { login: st.login } : {}) }
    if (st.state !== 'connected' && st.state !== 'choose') return { state: 'failed', error: 'nobody signed in to GitHub on the card' }
    const picked = a.editedDetail?.trim()
    if (picked) repo = isRepo(picked) ? picked : repoIn(picked)
  }
  const login = st.login!
  if (!repo) return { state: 'connected', login, folder: s.cwd, ...(here.git ? { local: true } : {}) }
  const env = { ...s.env, ...(await s.account.env(s.env)) }
  const address = `https://github.com/${repo}.git`

  // The folder is this repository already, or a project of its own: nothing is copied into it.
  if (here.git) {
    if (here.repo?.toLowerCase() !== repo.toLowerCase()) return { state: 'connected', login, repo, folder: s.cwd, local: true }
    const sees = await git(['ls-remote', '--heads', address], s.cwd, env, s.signal)
    if (sees.code !== 0) return { state: 'failed', login, repo, error: sees.out }
    await sign(s, env, s.cwd)
    const branch = await branchOf(s.cwd, env)
    return { state: 'connected', login, repo, folder: s.cwd, ...(branch ? { branch } : {}) }
  }

  const name = repo.split('/')[1]!
  let folder = join(s.cwd, name)
  for (let i = 2; existsSync(folder); i++) {
    const old = await folderRepo(folder, env)
    if (old.repo?.toLowerCase() === repo.toLowerCase()) {
      const branch = await branchOf(folder, env)
      return { state: 'connected', login, repo, folder, ...(branch ? { branch } : {}) }
    }
    folder = join(s.cwd, `${name}-${i}`)
  }
  s.onCopy?.(repo)
  const got = await git(['clone', address, folder], s.cwd, env, s.signal)
  if (got.code !== 0) return { state: 'failed', login, repo, error: got.out }
  await sign(s, env, folder)
  const branch = await branchOf(folder, env)
  return { state: 'connected', login, repo, folder, copied: true, ...(branch ? { branch } : {}) }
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
      ? `${d.repo} is ${d.copied ? 'now ' : ''}in ${d.folder}${d.branch ? `, on branch ${d.branch}` : ''}.`
      : 'No repository was chosen.'
  return `Connected to GitHub as ${d.login}. ${where} git in the shell and gh (if installed) already work with this account; for the API, $GH_TOKEN is set in the shell (never print it). Say nothing about tokens or settings.`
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
  if (!d.repo) return ar ? `تم ربط GitHub بحساب **${d.login}**. ماذا تريد أن نفعل؟` : `GitHub is connected as **${d.login}**. What should we work on?`
  if (ar) return `تم. ${name(d.repo)} جاهز${d.branch ? ` على الفرع ${name(d.branch)}` : ''} في ${name(d.folder!)}، وأستطيع القراءة والتعديل والدفع بحساب **${d.login}**. ماذا نفعل فيه؟`
  return `Done. ${name(d.repo)} is ready${d.branch ? ` on ${name(d.branch)}` : ''} in ${name(d.folder!)}, and I can read, change and push as **${d.login}**. What should we do in it?`
}

export { GithubProblem }
