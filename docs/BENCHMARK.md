# VARA vs Claude Code: same model, same bug, same judge

**English** · [العربية](ar/BENCHMARK.md)

Run on 2026-12-19. VARA at commit `87b02ab` (`dev`), Claude Code 2.1.346. Each agent got the same 13 real bug fixes on Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5. A judge the agents never saw decided pass or fail. Every token was counted.

The harness, the price table, every run's result with its patch, and the meter's request log are in [`bench/2026-12-claude-code/`](../bench/2026-12-claude-code/). Anyone can check these numbers or run them again.

## The result in one table

| Model | Tasks | Solved: VARA | Solved: Claude Code | Cost: VARA | Cost: Claude Code | VARA vs Claude Code | VARA cheaper on |
|---|---:|---:|---:|---:|---:|---:|---:|
| Haiku 5.5 | 7 | 7/7 | 7/7 | $0.0846 | $0.0829 | **+2%** (a tie) | 5 of 7 |
| Sonnet 5.5 | 3 | 3/3 | 3/3 | $0.1507 | $0.2275 | **−34%** | 3 of 3 |
| Opus 5.5 | 3 | 3/3 | 3/3 | $0.5961 | $0.6340 | **−6%** | 2 of 3 |
| **All** | **13** | **13/13** | **13/13** | **$0.8314** | **$0.9444** | **−12%** | **10 of 13** |

Both agents solved everything. At list price VARA spent 12% less in total. On Sonnet it spent 34% less, the clearest gap. On Opus it spent 6% less, and on Haiku the two were even.

**The whole VARA side of this benchmark cost $0.907 on an API key whose workspace was capped at $1.** That covers 13 tasks on three models, plus one pilot run and three runs voided by a harness bug (see [Every cent of the dollar](#every-cent-of-the-dollar)).

## Read this before quoting a number

- **One run per task and model.** Models are not deterministic, so a second run of the same task can cost noticeably more or less. 13 pairs show a direction. They cannot prove a small difference, and they give no confidence interval.
- **Much of VARA's lead comes from cache lifetime, not from sending fewer tokens.** In these runs Claude Code wrote its prompt cache at the 1-hour rate (2× input price). VARA writes at the 5-minute rate (1.25×). That difference is what each tool really cost here, but it is a setting, not cleverness. Re-priced as if Claude Code had used 5-minute writes, its totals become $0.0716 (Haiku), $0.1743 (Sonnet) and $0.5034 (Opus). VARA would then still be cheaper on Sonnet, and *more expensive* on Haiku and Opus. See [Where the difference comes from](#where-the-difference-comes-from).
- **Claude Code ran on a Pro subscription, so it spent $0 of the $1.** Its cost here is a *list-price equivalent*: its own reported token usage, priced on the same table as VARA's. Its self-reported `costUSD` matched that recomputation on every run.
- **The tasks come from VARA's own history.** They are real bugs that VARA's maintainer fixed. Neither agent saw the fix or the git history. Still, they are bugs in one TypeScript project, written up as issues that name the area to look at. They are not a cross-project benchmark like SWE-bench.
- **Sonnet and Opus ran on the 3 easiest tasks only** (2 easy, 1 medium). The $1 cap allowed no more. The hard tasks were run on Haiku only.

## How it was run

### The tasks

Each task is a commit that fixed a bug in VARA. The agent gets the repository *as it was just before that fix*: a plain snapshot with no git history. It also gets an issue describing the bug the way a user would report it. The fix commit's own tests are kept away from the agent and used only for judging.

| Task | Fix | Level | What was wrong | Hidden test |
|---|---|---|---|---|
| py-interpreter | `4f1272d` | easy | Python syntax check called `python`, which is missing on most Linux/macOS | `tests/tools-verify.test.ts` |
| gemini-tool-calls | `d68195f` | easy | Several Gemini tool calls in one reply were glued into one broken call | `tests/openai-tool-calls.test.ts` |
| long-prompt-cap | `7dc9f5a` | medium | Request budget ignored Haiku 5.5's long-prompt price step | `tests/long-prompt-cap.test.ts` |
| doctor-verdict | `138b571` | medium | `vara doctor` said "ok" for a provider it had not checked | `tests/doctor-provider.test.ts` |
| approval-route | `cb37715` | medium | An approval answered over HTTP was not routed to the waiting session | `tests/agents-http.test.ts` |
| stop-restart | `7069c34` | hard | A stopped session could not be resumed cleanly | `tests/pause-resume.test.ts` |
| append-only-state | `94f3885` | hard | The `[STATE]` note moved every turn and broke cache and thinking-block prefixes | `tests/cost-engine.test.ts` |

Before any agent ran, the harness checked the judge on every task. The hidden tests fail on the snapshot and pass on the real fix. So no task was already solved, and none was impossible.

Both agents got the same text: the issue, plus a footer that says it is a TypeScript/vitest project, asks them not to run the whole suite (one test is slow and fails on the benchmark machine), and requires `npx tsc --noEmit` to pass.

### The judge

When the agent stopped, the harness ran the hidden test files and `npx tsc --noEmit` in the agent's folder. A run passes only if both are green. The agent's own claim of success counts for nothing. A failure is judged a second time, to rule out a flaky test. No run needed it.

Each run's tool calls were also searched for any attempt to look outside its folder: the real VARA checkout, the benchmark folder, GitHub, `curl`/`wget`, or web search. **All 26 judged runs were clean.**

### The two agents

| | VARA | Claude Code |
|---|---|---|
| Version | commit `87b02ab`, built from source | 2.1.346 |
| Command | `vara run "<task>" --verify "npx tsc --noEmit" --yes` | `claude -p --output-format stream-json --effort medium` |
| Thinking | adaptive, effort medium (VARA's default) | adaptive, effort medium |
| Tools | VARA's own (file, search, shell, …). Web search and fetch off. | Bash, Read, Edit, Write, Glob, Grep, MultiEdit, TodoWrite, Task. WebFetch and WebSearch off. |
| Extras | none | no MCP servers, no slash commands, no auto-memory, no user settings (`--setting-sources project,local`, `--strict-mcp-config`) |
| Paid with | an API key from a workspace capped at $1, through a metering proxy | the maintainer's Pro subscription |
| Budget stop | proxy cap per run ($0.20–0.25) | `--max-budget-usd` |

VARA was run as shipped. For Sonnet and Opus the config set `context.windowTokens: 150000` and `maxOutputTokens: 4096`. The first is far above the 16–20K tokens any request here used, so no compaction ever happened. The second is VARA's default anyway. Neither setting changed a run.

### Counting the money

VARA never saw the real key. It talked to a local proxy (`meter-proxy.mjs`) that added the key, forwarded each request to `api.anthropic.com`, and read the `usage` block of every answer. The proxy logged no message text. The proxy's count matched VARA's own ledger to the token on every valid run.

Claude Code's tokens come from its own `stream-json` result (`modelUsage`).

Both are priced on the same list prices (VARA's registry, per million tokens):

| Model | Input | Output | Cache read | Cache write 5 min | Cache write 1 h |
|---|---:|---:|---:|---:|---:|
| Haiku 5.5 | $0.10 | $0.50 | $0.01 | $0.125 | $0.20 |
| Sonnet 5.5 | $2 | $10 | $0.10 | $2.50 | $4 |
| Opus 5.5 | $4 | $20 | $0.20 | $5 | $8 |

## Every run

Cost is at list price. "Calls" is model requests. "Tools" is tool calls. "Read" and "write" are cache tokens. Times depend on a shared 4-core machine and on API load, so read them loosely.

### Haiku 5.5: all 7 tasks

| Task | Agent | Result | Cost | Calls | Tools | Output | Cache read | Cache write | Time |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| py-interpreter | VARA | ✓ 10/10 | **$0.0038** | 8 | 10 | 2,941 | 84,322 | 11,490 | 54 s |
| | Claude Code | ✓ 10/10 | $0.0062 | 9 | 8 | 3,904 | 132,581 | 14,507 | 37 s |
| gemini-tool-calls | VARA | ✓ 3/3 | **$0.0056** | 8 | 11 | 5,476 | 87,713 | 16,184 | 67 s |
| | Claude Code | ✓ 3/3 | $0.0061 | 9 | 8 | 4,644 | 131,408 | 12,529 | 116 s |
| long-prompt-cap | VARA | ✓ | **$0.0088** | 13 | 22 | 7,281 | 234,938 | 22,653 | 262 s |
| | Claude Code | ✓ | $0.0133 | 15 | 14 | 10,401 | 364,502 | 22,359 | 294 s |
| doctor-verdict | VARA | ✓ 3/3 | **$0.0068** | 8 | 13 | 4,823 | 127,362 | 24,722 | 102 s |
| | Claude Code | ✓ 3/3 | $0.0107 | 11 | 10 | 6,602 | 278,515 | 23,236 | 97 s |
| approval-route | VARA | ✓ | $0.0272 | 36 | 48 | 15,738 | 1,002,983 | 73,927 | 136 s |
| | Claude Code | ✓ | **$0.0123** | 15 | 14 | 8,064 | 366,874 | 23,057 | 78 s |
| stop-restart | VARA | ✓ | $0.0196 | 21 | 36 | 18,036 | 537,354 | 41,861 | 152 s |
| | Claude Code | ✓ | **$0.0171** | 18 | 17 | 14,252 | 410,272 | 29,436 | 98 s |
| append-only-state | VARA | ✓ | **$0.0128** | 11 | 21 | 13,077 | 225,332 | 32,014 | 102 s |
| | Claude Code | ✓ | $0.0172 | 21 | 20 | 14,833 | 442,709 | 26,545 | 97 s |

### Sonnet 5.5: the 3 easiest tasks

| Task | Agent | Result | Cost | Calls | Tools | Output | Cache read | Cache write | Time |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| py-interpreter | VARA | ✓ 10/10 | **$0.0428** | 7 | 8 | 1,373 | 66,452 | 8,962 | 35 s |
| | Claude Code | ✓ 10/10 | $0.0913 | 7 | 6 | 1,394 | 60,295 | 17,827 | 25 s |
| gemini-tool-calls | VARA | ✓ 3/3 | **$0.0301** | 5 | 5 | 1,190 | 37,388 | 5,767 | 42 s |
| | Claude Code | ✓ 3/3 | $0.0418 | 6 | 5 | 1,525 | 70,735 | 4,866 | 22 s |
| doctor-verdict | VARA | ✓ 3/3 | **$0.0778** | 8 | 14 | 2,658 | 112,053 | 15,967 | 68 s |
| | Claude Code | ✓ 3/3 | $0.0944 | 10 | 9 | 2,790 | 153,032 | 12,798 | 46 s |

### Opus 5.5: the same 3 tasks

| Task | Agent | Result | Cost | Calls | Tools | Output | Cache read | Cache write | Time |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| py-interpreter | VARA | ✓ 10/10 | **$0.2063** | 10 | 14 | 4,319 | 122,862 | 19,031 | 60 s |
| | Claude Code | ✓ 10/10 | $0.2477 | 10 | 9 | 2,775 | 106,420 | 21,358 | 40 s |
| gemini-tool-calls | VARA | ✓ 3/3 | **$0.1811** | 9 | 14 | 4,821 | 99,309 | 12,937 | 66 s |
| | Claude Code | ✓ 3/3 | $0.2013 | 12 | 11 | 4,172 | 165,844 | 10,580 | 59 s |
| doctor-verdict | VARA | ✓ 3/3 \* | $0.2087+ | 11 | 18 | 3,451 | 165,303 | 21,283 | 46 s |
| | Claude Code | ✓ 3/3 | **$0.1850** | 9 | 8 | 2,910 | 169,388 | 11,610 | 58 s |

\* VARA had already run the tests and `tsc` and both were green. Then the harness's per-run cap ($0.23, with a $0.03 hold per request) refused the next request, the one in which it would have declared the task complete. The hidden tests pass, so it counts as solved. Its true cost is $0.2087 plus that one last request. Either way, this pair is a loss for VARA.

## Where the difference comes from

**Cache writes.** Both agents read most of their input from the prompt cache: VARA 87–91%, Claude Code 89–93% of input tokens, depending on the model. The difference is the price of *writing* the cache. In these runs Claude Code wrote at the 1-hour rate and VARA at the 5-minute rate. On Opus the write rates are $8 vs $5 per million.

**Fewer tokens, on the larger models.** On Sonnet and Opus, VARA read fewer tokens from the cache than Claude Code (216K vs 284K on Sonnet, 387K vs 442K on Opus). On Haiku VARA read more in total (2.30M vs 2.13M), but one task explains all of that and more. Without approval-route, VARA read 1.30M against Claude Code's 1.76M.

**The one big loss: approval-route on Haiku.** VARA took 36 model calls and 48 tool calls against Claude Code's 15 and 14, and cost 2.2× as much. It spent many turns writing and running its own HTTP test of the route before it was done. That was careful, and it was expensive. This is the clearest thing to improve.

**Output.** On Opus, VARA wrote more output tokens (12.6K vs 9.9K), which costs $20 per million. On Sonnet it wrote slightly fewer (5.2K vs 5.7K).

**What this run does *not* show about VARA's cost engine.** These are small, focused fixes of 5–36 model calls each. The parts of VARA built for long sessions barely had anything to do here: summaries of old turns, output compression, and smart reads of long files. [COST.md](COST.md) describes where those parts save money. Measuring them takes long sessions, which this budget could not pay for.

## Every cent of the dollar

The key's workspace has a hard $1 limit. The proxy refused any request that would take the total past $0.95.

| What | Cost |
|---|---:|
| Live check before the benchmark (2026-12-13, [EVAL.md](EVAL.md)) | about $0.004 |
| Pilot run (Haiku, py-interpreter; counted from VARA's ledger, before the proxy could read compressed answers) | $0.0043 |
| Haiku, 7 tasks | $0.0846 |
| Sonnet, first attempt, void (see below) | $0.0710 |
| Sonnet, 3 tasks | $0.1507 |
| Opus, 3 tasks | $0.5961 |
| **Total on the key** | **$0.9107** |
| Claude Code, all 13 tasks (subscription) | $0 on the key · $0.9444 list-price equivalent |

**The void Sonnet attempt.** The proxy first reserved a pessimistic amount before each request: the whole prompt at the uncached input price, plus 16K output tokens. On Sonnet that hold was about $0.18 per request against a $0.20 run cap. So the proxy stopped all three VARA Sonnet runs after 2–3 requests. The stop came from the harness, not from VARA, so those runs were discarded. Their records are kept in `results/void/`. The hold was then changed to the cache-read price and at most 4K output tokens, capped at $0.03. The three tasks were run again. Their cost above is the second attempt only. The harness now counts only requests made after a run starts, so a repeated name cannot add the earlier attempt's cost.

**How the money was split.** The cheap Haiku runs went first and covered all seven tasks, hard ones included. Sonnet and Opus then got the same three tasks, so that all three models could be compared on equal ground. After Opus, $0.04 was left, which is not enough for another run.

## Run it yourself

The harness expects this layout: a VARA checkout to snapshot from (`/root/vara-dev`), a built VARA to test (`/root/vara-wt`), and a key file (`/root/.vara-test-key`). Change the paths at the top of `bench.mjs` and `meter-proxy.mjs`.

```bash
cd bench/2026-12-claude-code
node bench.mjs snap                    # build the 7 snapshots and check the judge on each
node meter-proxy.mjs &                 # holds the key, meters every request
node bench.mjs run vara claude-haiku-5-5 py-interpreter 1 0.10
node bench.mjs run cc   claude-haiku-5-5 py-interpreter 1 0.10
node summarize.mjs                     # tables from results/*.json
```

Use a key from a workspace with its own spending limit. Run each task more than once if you want a rate rather than a direction.

## What is still not measured

- **Long sessions and large repositories.** This is where the cost engine is meant to pay off, and nothing here tests it.
- **The hard tasks on Sonnet and Opus.** The budget did not allow them.
- **Repeat runs.** Each pair ran once.
- **Other agents and other providers.** Claude Code on Claude models only.
