# VARA vs Claude Code, 2026-12-19: harness and raw results

The report is [docs/BENCHMARK.md](../../docs/BENCHMARK.md) ([العربية](../../docs/ar/BENCHMARK.md)).

- `tasks.mjs`: the 7 tasks (fix commit, hidden tests, issue text) and the footer both agents got.
- `bench.mjs`: `snap` builds the snapshots and checks the judge. `run <vara|cc> <model> <task> <rep> <cap>` runs one agent and judges it.
- `meter-proxy.mjs`: holds the API key, forwards to the API, prices every answer's `usage`, and enforces the per-run and total caps.
- `proxy-ledger.jsonl`: one line per metered request (status, usage, cost; no message text, no key).
- `results/*.json`: one file per run, with the verdict, tokens, cost, tool-call audit and the agent's patch (`diff`).
- `results/void/`: the three VARA Sonnet runs stopped by the first, too-strict proxy hold (see the report).
- `summary.json`, `summarize.mjs`: the tables in the report.

Paths at the top of `bench.mjs` and `meter-proxy.mjs` point to the machine it ran on; change them before you run it.
