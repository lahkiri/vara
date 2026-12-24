import { readHidden } from '../security/hidden-input.js'
import { GithubProblem } from './account.js'
import { isRepo } from './connect.js'
import { github } from './index.js'

/** `vara github`: the same sign-in as the card, where there is no page to put a card on. */
export async function githubCommand(args: string[]): Promise<void> {
  const [what, repo] = args.filter((a) => !a.startsWith('--'))
  const access = args.includes('--write') ? 'write' : 'read'
  try {
    if (what === 'disconnect') {
      const { ended } = await github.signOut()
      return console.log(ended === 'yes' ? 'Disconnected. GitHub refuses the old key from now on.' : 'Disconnected here. It could not be confirmed that GitHub ended the key: look at github.com/settings/applications.')
    }
    if (what === 'close') return void (repo && (await github.openRepo(repo, null)), await show())
    if (what && what !== 'connect') throw new GithubProblem('vara github [connect owner/name [--write] | close owner/name | disconnect]', 'invalid')
    if (!what) return await show()
    if (!repo || !isRepo(repo)) throw new GithubProblem('Name the repository: vara github connect owner/name [--write]', 'invalid')
    let st = await github.status()
    if (st.state === 'off') {
      if (st.signIn) {
        st = await github.start()
        console.log(`Open ${st.url} and type this code: ${st.code}`)
        while (st.state === 'waiting') {
          await new Promise((r) => setTimeout(r, 2_000))
          st = await github.status()
        }
        if (st.state === 'off') throw new GithubProblem(st.failed === 'denied' ? 'You said no on GitHub. Nothing was connected.' : 'The sign-in did not finish. Try again.', 'signed_out')
      } else {
        console.log(`Open this page. It is filled in: pick ${repo} under "Repository access", press Generate, copy the key.\n\n  ${st.keyUrl[access]}\n`)
        st = await github.useKey(await readHidden('Paste the key (it is not shown): '))
      }
    }
    if (st.state === 'choose') return console.log(`Signed in as ${st.login}. Now choose ${repo} here, then run this again: ${st.installUrl}`)
    await github.openRepo(repo, access)
    await show()
  } catch (e) {
    console.error((e as Error).message)
    process.exitCode = 1
  }
}

async function show(): Promise<void> {
  const st = await github.status()
  if (st.state === 'off' || st.state === 'waiting') return console.log('GitHub is not connected. vara github connect owner/name')
  console.log(`GitHub, as ${st.login}`)
  for (const r of st.open) console.log(`  ${r.name.padEnd(40)} ${r.access === 'write' ? 'read, and push after a yes' : 'read only'}`)
  if (!st.open.length) console.log('  no repository is open to VARA: vara github connect owner/name')
}
