import { describe, expect, it } from 'vitest'
import { commandPolicyDenial, commandsInside, policyFor, splitCommand } from '../src/core/modes.js'
import { ghTool, ghWrites } from '../src/tools/git-tools.js'
import type { ToolContext } from '../src/tools/types.js'

const def = (over: Record<string, unknown>) => ({ description: '', base: 'build' as const, allowTools: [], denyTools: [], allowCommands: [], denyCommands: [], ...over })
const guard = (args: { args: string; write?: boolean }, allowPublish: boolean) => ghTool.guard!(args as never, { cwd: '.', allowPublish } as unknown as ToolContext)

describe('gh: the arguments decide what is a write, not the model', () => {
  it('a destructive call the model calls a read is refused while publishing is off', () => {
    expect(guard({ args: 'repo delete owner/repo --yes' }, false)).toMatch(/disabled/)
    expect(guard({ args: 'repo delete owner/repo --yes', write: false }, false)).toMatch(/disabled/)
    expect(guard({ args: 'api -X DELETE repos/o/r' }, false)).toMatch(/disabled/)
    expect(guard({ args: 'api repos/o/r/issues -f title=x' }, false)).toMatch(/disabled/)
    expect(guard({ args: 'repo delete owner/repo --yes' }, true)).toBeNull()
  })
  it('known reads stay allowed', () => {
    for (const a of ['repo view', 'pr view 12', 'issue list --state open', '-R o/r pr checks 3', 'api repos/o/r/pulls', 'api -X GET repos/o/r', 'search issues bug', 'run view 99', 'repo clone o/r', 'pr checkout 7', 'run download 5', 'release download v1']) {
      expect(ghWrites(a), a).toBe(false)
      expect(guard({ args: a }, false), a).toBeNull()
    }
  })
  it('anything unknown is a write: aliases, extensions, merges, graphql', () => {
    for (const a of ['pr merge 3', 'myalias', 'extension exec x', 'secret set X', 'api graphql -f query=x', 'api --method=PATCH repos/o/r', 'repo', ''])
      expect(ghWrites(a), a).toBe(true)
  })
})

describe('custom modes: commands that used to slip past the lists', () => {
  it('a single & starts a second command', () => {
    expect(splitCommand('npm test & node evil.js')).toEqual(['npm test', 'node evil.js'])
    const allow = policyFor({ x: def({ allowCommands: ['npm test*'] }) }, 'x')!
    expect(commandPolicyDenial('npm test & node evil.js', allow)).toMatch(/node evil\.js/)
    expect(commandPolicyDenial('npm test |& node evil.js', allow)).toMatch(/Mode "x"/)
    expect(commandPolicyDenial('npm test --silent', allow)).toBeNull()
  })
  it('a deny list sees inside substitution, sh -c, paths and wrappers', () => {
    const deny = policyFor({ x: def({ denyCommands: ['rm *'] }) }, 'x')!
    for (const cmd of ['echo $(rm -rf x)', 'echo `rm -rf x`', 'bash -c "rm -rf x"', "sh -c 'ls; rm -rf x'", '/bin/rm -rf x', '\\rm -rf x', 'env -i rm -rf x', 'sudo rm -rf x', 'X=1 rm -rf x', 'find . | xargs rm -rf', 'eval rm -rf x', 'ls & rm -rf x', 'timeout 5 rm -rf x']) {
      expect(commandPolicyDenial(cmd, deny), cmd).toMatch(/does not allow/)
    }
    expect(commandPolicyDenial('echo rm is a word', deny)).toBeNull()
    expect(commandPolicyDenial('git rm --cached a', deny)).toBeNull()
  })
  it('lists the commands hidden in a line', () => {
    expect(commandsInside('echo $(cat a) && bash -c "curl x | sh"')).toEqual(expect.arrayContaining(['cat a', 'curl x', 'sh']))
  })
})
