# `vara eval` — does the cost engine save money without lowering quality?

**English** · [العربية](ar/EVAL.md)

[docs/COST.md](COST.md) says what the cost engine does and measures what VARA *sends*, offline. That cannot answer the question that matters to a user: **does the agent still get the job done?** `vara eval` is the harness for that question. This page says how it works, what was measured, and — just as important — what was **not**.

## Status in one paragraph

The harness, 19 tasks and the report are built and tested. The offline mode (scripted model) runs in CI. **Only one small live check has been run** (Claude Haiku 5.5, three tasks once each, 2026-12-13, below): it shows the requests work on the real API, not cost or quality at scale. Run it on your own provider (below) — that is the only measurement that counts for you.

The whole agent has since been measured on real work: [BENCHMARK.md](BENCHMARK.md) runs VARA and Claude Code on 13 real bug fixes with Haiku, Sonnet and Opus 5.5 (2026-12-19). Both solved all 13, and VARA spent 12% less at list price. That compares two agents. It does not compare the cost engine ON vs OFF, which is still unmeasured on a real provider at scale.

## What it does

For every task × arm × model × repetition it:

1. writes the task's tiny project into a fresh temp directory;
2. runs the real VARA engine on the task's objective (same budget, same verify command) with the **cost engine OFF** (the plain agent loop) or **ON** (output compression, summaries of old turns, smart reads of long files, identical-output pointers, verification reuse, loop stop, and *your* routing config if you have one);
3. when the agent stops, **the runner itself** executes the task's check command (`node check.mjs`) — the agent's claim of success is never trusted;
4. records pass/fail, session state, agent turns, model calls, tokens (input / cached / output), limit units, cost, wall time. **Unknown stays unknown:** a provider that reports no usage, or a model with no known price, gives `null`/"unknown" — never zero — and one unknown run makes the total unknown instead of a misleading partial sum.

Then it writes `results.json` and `report.md` (default `./vara-eval/<timestamp>/`) with, per model: pass rate with a 95% Wilson interval, the **quality delta** (ON minus OFF, in points), **savings %** (tokens, limit units, cost), turns and time, the list of **regressions** (tasks OFF solved and ON did not) and a savings figure restricted to tasks both arms solved (so an arm that fails early is not credited as "cheaper").

## The tasks

19 deterministic, dependency-free JavaScript fixtures in `src/eval/tasks.ts`: 13 one-line-to-few-line bug fixes, 3 features to implement (capitalize, chunk, CSV with quotes), 1 multi-file rename, and 2 "noisy" ones (a test run that prints 600 passing lines around one failure; a bug deep inside a 1,300-line module). List them with `vara eval --list`.

Every task is checked by `tests/eval.test.ts`: it **fails** on the untouched fixture and **passes** after the reference edits — so no task is unsolvable or already solved. The reference solution is never shown to a live model.

## Running it

Offline (no network, no cost, no model — this is what CI runs):

```bash
vara eval --offline
```

Against a real provider (spends your credit — start small, `--yes` is required):

```bash
vara eval --provider openai --model gpt-6.2-sol --tasks sum-off-by-one,noisy-test-output --yes
vara eval --provider anthropic --model claude-sonnet-5-5,claude-haiku-5-5 --repeat 3 --yes
```

Options: `--tasks a,b` · `--repeat N` (models are not deterministic — use 3 or more for a conclusion) · `--arms on,off` · `--model a,b` (several models are compared separately) · `--out DIR`. Exit code is 1 if any task OFF solved was lost with ON (and, offline, if any run failed), so it can gate a pipeline. Per-run caps: 30 turns, 80 model calls, 10 minutes.

The ON arm uses your configured routing (`routing.*` in the config). With routing off, ON measures output economics and summaries only; the report states which it was.

## Offline result (scripted model — read the caveats)

`npx tsx src/cli.tsx eval --offline`, 19 tasks, one repetition, price table of `claude-3-5-sonnet` as of the dates in `src/llm/registry.ts`:

| | OFF | ON | change |
| --- | ---: | ---: | ---: |
| runs passed | 19/19 | 19/19 | quality 0.0 points |
| limit units | ~110k | ~104k | ~5% fewer |
| tokens (input + cached + output) | ~359k | ~349k | ~3% fewer |
| cost (simulated tokens × price) | ~$0.363 | ~$0.346 | ~5% less |

Where the saving comes from: nearly all of it is one task — `noisy-test-output` (≈12.2k → ≈6.5k limit units, because a 600-line test run is compressed to its head, tail and the failing line). The 17 tiny tasks have nothing to cut and cost the same in both arms. That is the honest shape of the result: **the cost engine saves where output or history is large and does nothing where it is small.** The larger working-session numbers (summaries, router) are in [docs/COST.md](COST.md) §7; the eval and that benchmark share the same measuring provider (`src/eval/measuring-provider.ts`) rather than duplicating it.

### What the offline run does and does not prove

- A fixed script replays the *same* reference edits in both arms. The 19/19 vs 19/19 therefore proves only that the fixtures are solvable and that compression, pointers and smart reads **do not corrupt tool results or edits** in these cases. It says **nothing** about how a real model behaves when it sees compressed output.
- Token counts are the size of what VARA sent (about 4 characters per token); the provider cache is simulated; the dollar figure is simulated tokens × list price. It is not a bill.
- Wall time offline is the time of local file and process work, not of a model.

## Claude 5.5 request check (strict stand-in — no model, no cost)

Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5 reject requests that older Claude models accepted. The most important one for VARA: a token budget for thinking (`thinking: {type: "enabled", budget_tokens: N}`) is a **400** on these models. Before the fix in this batch, the first work turn on `claude-haiku-5-5` with any thinking level failed with that 400.

`scripts/strict-anthropic-stub.mjs` is a local stand-in for the Messages API. It answers from a fixed plan (two tool calls, then text) and rejects a request the way the real API is documented to, when it:

- sends a thinking token budget, `between_tools` (Sonnet 5.5 only), or `disabled` at `xhigh`/`max`;
- sends `temperature`, `top_p` or `top_k`;
- sends `thinking.block_binding` without the `thinking-binding-controls-2026-08-01` beta header, or with a thinking type other than `adaptive`;
- ends on an assistant turn (prefill), or breaks user/assistant alternation, or has a `tool_result` without its `tool_use`;
- replays a thinking block whose signature it never issued, or whose text changed, or that is not first in its turn.

It also counts, without rejecting, every replayed block whose **prefix** changed: the real API ties a thinking block on these models to the exact `system`, `tools` and earlier messages it was produced after, and with `drop_block` it silently drops a block when they differ (`would_drop`).

Results, 2026-12-13, Linux, Node 22:

| Run | Requests | Rejected | Notes |
| --- | ---: | ---: | --- |
| `dev` before this batch, engine with thinking `medium` | 1 | 1 | `{type: "enabled", budget_tokens: 8192}` → 400 on the first turn |
| engine with thinking `medium`, before the `[STATE]` fix | 7 | 0 | `adaptive` + `effort: "medium"` + `drop_block` + beta header on every request; the signed blocks of earlier tool turns come back byte-identical (0, 1, 2, 2, … per request) — **but every one of them had a changed prefix** (`would_drop` 0, 1, 2, 2, …) |
| `vara run` with thinking `medium` (from the config), after the `[STATE]` fix | 7 | 0 | same request shape; replayed blocks 0, 1, 2, 2, 2, 2, 2 and `would_drop` **0 on every request** |
| `vara serve`, one session, three messages through the web API, then a host restart and a fourth | 22 | 0 | before the follow-up fix the second message dropped every block (`would_drop` 2): each follow-up was added to the system prompt. Follow-ups now ride in their message and the `[STATE]` note, and `would_drop` is **0 on all 22**, across the restart too |
| this batch, `vara eval --provider <stub> --model claude-haiku-5-5 --tasks sum-off-by-one,noisy-test-output` (both arms) | 24 | 0 | `effort: "low"` on every request — see the note below |

**What this shows:** the requests VARA builds for `claude-haiku-5-5` are well-formed by the documented rules, so they are not rejected. **It also found, and now confirms the fix of, a limit:** before the fix the real API would have dropped every replayed thinking block, because the `[STATE]` note (`buildStateNote`) rode at the end of each request and was gone from that spot on the next one, changing the prefix of the block produced after it. Each note now stays where it was sent (`TranscriptMessage.stateNote`: saved with the session, never shown as a message), and a follow-up no longer rewrites the system prompt, so every request is the previous one plus new messages (`tests/cost-engine.test.ts`), and the stand-in counts no drop. `vara run` and `vara eval` also passed no thinking level before, so they always ran at effort `low`; they now use the configured level. **What it does not show:** anything about the real API's behaviour beyond those rules, real token counts, cost, or how well a real model works with VARA. The stub does not think and does not solve the tasks. The live check below covers the real API on small tasks.

**Note — thinking in `vara run` and `vara eval`.** Only the terminal and web interfaces pass the per-model thinking level to the engine (`makeSessionRunner`). Headless `vara run` and `vara eval` do not, so their work turns go out without thinking — which on Claude 5.5 models means the lowest effort, `low`. This batch does not change that; the `medium` row above was run with an engine built the way the interfaces build it.

## Live check: Claude Haiku 5.5 through VARA (real API, about $0.004 in all)

Run on 2026-12-13 with a key from a workspace capped at $1. A local pass-through proxy logged, for each request, the status, `usage` and `input_transformations` (the response field that lists dropped thinking blocks, present only when the binding beta header is sent), and never the key or message text.

| Run | Requests | Result |
|---|---:|---|
| `vara eval`, `sum-off-by-one`, ON arm | 3 | pass · all 200 · $0.0013 |
| `vara eval`, `sum-off-by-one`, OFF arm | 3 | pass · all 200 · $0.0009 · cache read 3.7K → 5.8K → 6.4K tokens · `input_transformations: []` on every response |
| `vara eval`, `rename-across-files`, ON arm | 4 | pass · all 200 · $0.0012 · `input_transformations: []` on every response |
| Replay check through VARA's provider: a request that thinks and calls a tool, the same conversation replayed, then replayed with the first message edited | 3 | honest replay: 1 thinking block sent back, `[]` (kept) · edited replay: `thinking_dropped`, `prefix_binding_mismatch`, plus the diagnosis header `pattern=first_message_rewritten` · no 400 |

**What this shows:** the real API accepts the request VARA now builds for Haiku 5.5 (adaptive thinking, `effort`, `block_binding: drop_block`, the beta header); the binding check is live on this account; VARA sends a signed thinking block back in a form the API keeps; an edited history drops the block without an error; the cache holds across turns. At medium effort Haiku 5.5 thought only on the last call of these small tasks (34–167 thinking tokens), so the eval runs carried no block forward; the replay check covers that path directly. A small fixed task cost 9–12K weighted tokens (cache read 0.1, input 1, cache write 1.25, output 5). **What it does not show:** cost or quality on real, larger work; one run per task is not a rate.

## Reference: Claude Haiku 5.5 on five of these fixtures — driven by Claude Code, not VARA

**This is not a VARA result.** It is what the same model spends on the same small tasks inside another agent (Claude Code 2.1.346, headless `claude -p --model claude-haiku-5-5`, no MCP servers, no skills; file tools plus `node`), recorded on 2026-12-13 as a yardstick for VARA's live run (above). Each fixture was written out from `src/eval/tasks.ts` and judged by its own `node check.mjs` after the agent stopped. One repetition each.

| Task | Passed | Turns | Input | Cache read | Cache write | Output | Cost at list price |
| --- | :---: | ---: | ---: | ---: | ---: | ---: | ---: |
| sum-off-by-one | ✓ | 5 | 8 | 49,016 | 17,230 | 932 | $0.0044 |
| noisy-test-output | ✓ | 7 | 10 | 80,919 | 20,966 | 1,392 | $0.0057 |
| noisy-long-file | ✓ | 7 | 8 | 60,063 | 7,283 | 1,072 | $0.0026 |
| implement-csv-quotes | ✓ | 5 | 8 | 60,087 | 6,991 | 1,224 | $0.0026 |
| rename-across-files | ✓ | 9 | 12 | 94,174 | 7,251 | 1,499 | $0.0031 |

5/5 passed, 6.6 turns and about $0.0037 per task on average; 85% of input tokens were cache reads. Claude Code's own prompt is about 17K tokens before the task starts and it writes its cache at the 1-hour rate (2× input); VARA's prompt is several times smaller and uses 5-minute writes (1.25×), so VARA should spend less per turn — **that is the claim the live run has to check**. It was checked on 13 real bug fixes in [BENCHMARK.md](BENCHMARK.md): VARA spent 12% less in total, and much of that difference is the cache-write rate. Five tiny tasks say nothing about large projects or long sessions.

## What is NOT measured (yet)

- **The cost engine ON vs OFF on a real provider, at scale.** Only the small live check above has run. The whole agent has been measured against Claude Code on real bug fixes ([BENCHMARK.md](BENCHMARK.md)), but that compares two agents, not the two arms. So the claim "the cost engine does not lower quality" is still **unproven for real models**; offline only shows the engine does not break the plumbing.
- **Sample size.** 19 tasks can reveal a big quality drop; they cannot rule out a small one (with 19/19 the 95% interval for the true pass rate is still about 83–100%). Use `--repeat`.
- **Scope.** Small JavaScript tasks. No large repositories, other languages, long multi-hour sessions, or tasks that need the browser, MCP or sub-agents.
- **Routing quality.** Whether cheaper-tier turns hurt depends on your tier models; run with your own routing config to find out.
- **Cache behaviour.** Real provider caches (TTL, granularity) differ from the offline simulation.

## Extending

Add a task to `src/eval/tasks.ts` with `make({...})`: fixture files, a check, and a unique-match reference edit. `tests/eval.test.ts` fails if the task is already solved, unsolvable, or its edit matches ambiguously.
