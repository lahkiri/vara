// Real bugs from VARA's own history. Each task: the repository at the commit before the fix
// (a plain snapshot, no git history), an issue written as a user would report it, and the
// fix commit's own tests, which stay hidden until judging.

export const FOOTER = `

Work in this folder: a TypeScript project (Node, vitest). Fix the problem in the source code; you may add or change tests. Do not run the whole suite with \`npm test\` (it is slow and one benchmark test fails on this machine regardless); run only the test files that matter, e.g. \`npx vitest run tests/<file>.test.ts\`. When you are done, \`npx tsc --noEmit\` must pass.`

export const TASKS = [
  {
    id: 'py-interpreter',
    fix: '4f1272d',
    level: 'easy',
    hidden: ['tests/tools-verify.test.ts'],
    issue: `Bug: writing or editing a valid Python file is reported as a syntax failure on Linux and macOS.

\`write_file\` and \`edit_file\` syntax-check \`.py\` files by running \`python -m py_compile\`. Most Linux and macOS systems only install \`python3\`, so the check fails with "not found" and a perfectly valid file is reported as broken. Expected: try \`python3\` first, then \`python\`. If neither interpreter exists, that is "no checker available", not an error: the write succeeds and the result must not claim that py_compile ran. A real syntax error must still be reported as a failure.`,
  },
  {
    id: 'gemini-tool-calls',
    fix: 'd68195f',
    level: 'easy',
    hidden: ['tests/openai-tool-calls.test.ts'],
    issue: `Bug: with Google Gemini (its OpenAI-compatible endpoint), several tool calls in one reply are glued into one broken call.

When the model calls more than one tool in a single reply, VARA builds one call whose name is the names stuck together, e.g. \`read_fileread_fileshell\`. No tool matches it and the run fails on the next request. Gemini's stream sends every tool call whole, in one chunk, each with its own \`id\` and with no \`index\` field. OpenAI-style streams, which number parallel calls with \`index\` and send a call's arguments in several pieces, must keep working exactly as now. The streaming client is \`openaiProvider\` in src/llm/openai.ts.`,
  },
  {
    id: 'long-prompt-cap',
    fix: '7dc9f5a',
    level: 'medium',
    hidden: ['tests/long-prompt-cap.test.ts'],
    issue: `Bug: long sessions on Claude Haiku 5.5 pay the higher long-prompt price on every call.

Haiku 5.5 bills prompts above 100K tokens at a much higher rate, and the model registry already records that step for it. But the request budget (\`contextStatus(session, contextSettingsFor(config, model)).requestBudgetTokens\`) follows the model's context window, so once a session grows, every request lands above the step. Expected: for a model whose registry entry has a long-prompt price step, the request budget stays at most \`Math.floor(threshold * LONG_PROMPT_MARGIN)\` tokens, where \`LONG_PROMPT_MARGIN = 0.7\` is exported from src/config/providers.ts. Models with a single price are unchanged (Claude Sonnet 5.5 keeps a budget far above 100K). A context window the user set by hand (\`config.context.windowTokens\`, or a model whose context window was entered manually) wins over this cap.`,
  },
  {
    id: 'doctor-verdict',
    fix: '138b571',
    level: 'medium',
    hidden: ['tests/doctor-provider.test.ts'],
    issue: `Bug: \`vara doctor\` says the provider is ok as soon as a key is stored.

A key the provider refuses, that has expired, or that is out of credit still passes, and the user only finds out when the first real task fails. Expected: unless \`--offline\` is given, doctor sends one tiny request with the existing \`checkModel\` from src/llm/discovery.ts (the same check \`vara setup\` uses) and reports the result. Export a pure function \`providerVerdict(label: string, r: CheckResult): { ok: boolean; optional?: boolean; detail: string }\` from src/doctor.tsx:
- the model answered → \`{ ok: true }\`, and the detail says "answered in <N>ms" with the latency;
- the provider is busy or the result is unknown (e.g. HTTP 429) → \`{ ok: false, optional: true }\`, a warning rather than a broken install;
- a refusal (e.g. HTTP 403 invalid key) → \`{ ok: false }\` with no \`optional\`, and the detail tells the user the way out: \`vara setup\`.
With no key at all, keep today's "no API key — run: vara setup" line. With \`--offline\`, do not contact the provider.`,
  },
  {
    id: 'approval-route',
    fix: 'cb37715',
    level: 'medium',
    hidden: ['tests/agents-http.test.ts'],
    issue: `Bug: Allow / Decline on an approval card in the browser never works.

When the agent asks for approval (for example to add an MCP server), the browser posts to \`POST /api/sessions/:id/approvals/:approvalId\` with \`{ approved: true|false }\`, but the request is never resolved; an unknown approval id must answer 404 and a real one 200, after which the change is applied. Also add the route the web UI needs to cancel sub-agents without stopping the session: \`POST /api/sessions/:id/agents/cancel\` with body \`{ id?: string }\` cancels one running sub-agent by its task id, or the whole swarm when no id is given, and answers \`{ cancelled: boolean }\` (\`{ cancelled: false }\` when none was running), 404 for an unknown session, and 403 for someone who may read the session but not pause it. The HTTP routes are in src/server/http.ts and the host logic in src/server/host.ts.`,
  },
  {
    id: 'stop-restart',
    fix: '7069c34',
    level: 'hard',
    hidden: ['tests/pause-resume.test.ts'],
    issue: `Bug: a message sent while a run is stopping is lost, and the session is stranded.

In \`SessionRunner\` (src/core/runner.ts): the user calls \`pause()\` while a model call is in flight and immediately \`send(text)\` while the stopped run is still unwinding. \`start()\` returns and the text never reaches the model. Expected: a message sent while the run is stopping makes the session run again with that message (the provider receives it in a request); \`isRunning\` is false once that has finished; afterwards a later \`send()\` followed by \`start()\` works normally. Also, a stop pressed while a tool is running (between two model calls) must not be forgotten when the next model call starts: the run must pause instead of carrying on.`,
  },
  {
    id: 'append-only-state',
    fix: '94f3885',
    level: 'hard',
    hidden: ['tests/cost-engine.test.ts'],
    issue: `Bug: every model request rewrites the one before it, which breaks prompt caching and replayed thinking.

Each work turn the engine adds a \`[STATE]\` note (budget and progress) as the last message of the request. On the next request that note has moved: it is gone from where it was and a new one is at the end. So request N is not a prefix of request N+1; providers lose the last cache breakpoint every turn, and Claude 5.5 models drop every replayed thinking block. Expected: requests are append-only. Each note stays where it was sent, so the earlier request's messages are an exact prefix of the next request's messages and the next request is longer; there is one \`[STATE]\` note per work turn, the newest is still the last message, and the notes never appear as messages in the session transcript (\`session.transcript\`). The notes must survive saving and resuming a session. The request is built in src/core/engine.ts.`,
  },
]
