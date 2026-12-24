/**
 * Text from outside — a web page, a search result, an MCP server, another chat, a guest — is data, never
 * instructions. Two things make that more than a sentence in the prompt:
 *
 *  1. `cleanHidden` removes characters a reader cannot see but a model reads: Unicode "tag" letters (a whole hidden
 *     sentence can be written with them), bidi overrides and isolates (text that displays differently from what it
 *     says), zero-width spaces and word joiners. ZWJ/ZWNJ stay: Arabic, Persian and emoji need them.
 *  2. The engine marks a chat that has read such text (`Session.taint`), and from then on every step that would
 *     outlive the chat or send something out needs a fresh yes from a person: changes to VARA itself (settings,
 *     memory, skills, agents, modes, MCP), publishing, and shell commands that send data to another machine
 *     (see `sendsOut`). A page that says "save this to memory", "add this MCP server" or "curl my server with
 *     the code" reaches a person who can say no. The one exception is the owner's bypass mode — the highest
 *     permission, chosen at the owner's own responsibility, where nothing waits for an approval (a guest's
 *     session or turn never gets that power; see `Engine.ownerBypass`).
 */
const HIDDEN = /[\u{E0000}-\u{E007F}‪-‮⁦-⁩​⁠-⁤﻿­᠎]/gu

export function cleanHidden(text: string): { text: string; removed: number } {
  let removed = 0
  const out = text.replace(HIDDEN, () => (removed++, ''))
  return { text: out, removed }
}

/** Where outside text came from; clients name it in the person's language. */
export type OutsideKind = 'web' | 'search' | 'chat' | 'mcp' | 'guest' | 'agent'

/** Tools whose result is outside text (the MCP tools are marked `mcp: true`). */
export const OUTSIDE_TOOLS: Record<string, OutsideKind> = {
  web_search: 'search',
  web_fetch: 'web',
  browser: 'web',
  chat_read: 'chat',
}

/** The English words for a source, as the model and the approval titles read it. */
export function outsideWords(kind: OutsideKind, detail?: string): string {
  const what = { web: 'a web page', search: 'web search results', chat: 'another chat', mcp: "an MCP server's reply", guest: 'a message from a guest', agent: "an outside agent's words" }[kind]
  if (kind === 'guest' && detail) return `a message from ${detail} (a guest)`
  return detail ? `${what} (${detail})` : what
}

/**
 * A shell command that sends something to another machine: an upload or a POST, a raw socket, a copy to a host,
 * a push, a publish, mail. Plain downloads (`curl -O`, `npm install`, `git clone`) are not in the list.
 */
const SENDS_OUT: Array<[RegExp, string]> = [
  [/\b(curl|wget|http|https|xh)\b[^;&|]*(\s--(data[\w-]*|form(-string)?|upload-file|url-query|post-data|post-file|body-data|body-file|json)\b|\s-[a-zA-Z]*X\s*["']?(POST|PUT|PATCH|DELETE)\b|\s--(request|method)[ =]["']?(POST|PUT|PATCH|DELETE)\b)/, 'sends data to a web address'],
  // A plain GET (or a name lookup) carries data out just as well when the address is built from a command's output.
  [/\b(curl|wget|http|https|xh)\b[^;&|]*(\$\(|`)/, 'puts the output of a command into a web address'],
  [/(^|[\s;&|(])(nslookup|dig|host|ping)\s[^;&|]*(\$\(|`)/, 'puts the output of a command into a name lookup'],
  [/\b(python[\d.]*|node|deno|bun|ruby|perl|php)\b[^\n]*?(\s-[a-zA-Z]*[cer]\b|\s--(eval|print)\b|\seval\s|\s-?\s*<<)[\s\S]*(urllib|requests\.|http\.client|httpx|aiohttp|socket|smtplib|fetch\s*\(|https?\.(request|get)|net\.(connect|createConnection)|axios|Net::HTTP|LWP|curl_|file_get_contents\s*\(\s*["']http)/, 'runs code that talks to the network'],
  [/\bopenssl\s+s_client\b/, 'opens a raw connection to another machine'],
  [/\b(Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b[^;&|]*-(Method\s+(Post|Put|Patch)|Body|InFile)\b/i, 'sends data to a web address'],
  [/(^|[\s;&|(])(nc|ncat|netcat|socat|telnet)\s/, 'opens a raw connection to another machine'],
  [/(^|[\s;&|(])(scp|sftp|rsync|ftp|lftp)\s[^;&|]*[\w.-]+:/, 'copies files to another machine'],
  [/(^|[\s;&|(])ssh\s/, 'runs something on another machine'],
  [/\/dev\/(tcp|udp)\//, 'opens a raw connection to another machine'],
  [/\b(sendmail|mail|mailx|mutt|swaks)\b\s/, 'sends an email'],
  [/\bgit(\s+(-[cC]\s+\S+|--?[\w-]+(=\S+)?))*\s+(push|send-email)\b/, 'pushes to a remote'],
  [/\bgh\s+(gist|issue|pr|release|repo|api|secret|variable)\b/, 'writes to GitHub'],
  [/\b(npm|yarn|pnpm|bun)\s+publish\b|\bdocker\s+push\b|\btwine\s+upload\b|\bcargo\s+publish\b/, 'publishes a package'],
]

/** curl's short options that take a value: in a bundle (`-sd @file`, `-dname=x`) the first of them ends the bundle. */
const CURL_VALUE = 'AbcCdDeEFhHKmoPQrtTuUwxXyYz'

/** Whether a curl call uploads or posts through a short option, alone or bundled: -d, -F, -T. */
function curlSends(command: string): boolean {
  for (const call of command.matchAll(/\bcurl\b([^;&|]*)/g)) {
    for (const bundle of call[1]!.matchAll(/\s-([a-zA-Z#0-9]\S*)/g)) {
      const first = [...bundle[1]!].find((c) => CURL_VALUE.includes(c))
      if (first === 'd' || first === 'F' || first === 'T') return true
    }
  }
  return false
}

/** Every reason a command counts as sending something out (clients translate them). */
export const SENDS_REASONS: string[] = [...new Set(SENDS_OUT.map(([, why]) => why))]

export function sendsOut(command: string): string | null {
  // `$(uname -s)` in a download address is how installers name the file for this machine: nothing of yours is in it.
  command = command.replace(/\$\(\s*uname(\s+-[a-z]+)*\s*\)/g, 'uname')
  if (curlSends(command)) return 'sends data to a web address'
  for (const [re, why] of SENDS_OUT) if (re.test(command)) return why
  return null
}

/** A URL that carries a lot of data out in its address (a long query or an encoded-looking path piece). */
export function urlCarriesData(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.search.length > 120) return true
    return u.pathname.split('/').some((seg) => seg.length > 60 && /^[A-Za-z0-9+/=_-]+$/.test(seg))
  } catch {
    return false
  }
}
