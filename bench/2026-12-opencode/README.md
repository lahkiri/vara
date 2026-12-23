# VARA and OpenCode, December 2026

The report, with what these numbers can and cannot say, is [docs/BENCHMARK-OPENCODE.md](../../docs/BENCHMARK-OPENCODE.md).

| File | What |
|---|---|
| `run.mjs` | one attempt of one agent on one bug, then the judge |
| `meter.mjs` | between the agent and the model: holds the key, writes down the usage, keeps no text |
| `summarize.mjs` | the tables, from the results |
| `results/v0.9.0`, `results/v0.9.1` | every attempt: the verdict (`.json`), each request (`.ledger.jsonl`), the change the agent made (`.patch`) |
| `results/void` | six OpenCode attempts that ran with an answer limit this harness had set; repeated without it |

The tasks are those of [`../2026-12-claude-code/tasks.mjs`](../2026-12-claude-code/tasks.mjs). To run one yourself, with your own key:

```bash
METER_URL=https://openrouter.ai/api/v1 METER_MODEL=deepseek/deepseek-v4.1-flash-1214 DEMO_API_KEY=… node meter.mjs /tmp/ledger.jsonl &
node run.mjs vara py-interpreter 1 <this repository, full history> <vara>/dist/cli.js /tmp/ledger.jsonl /tmp/out
```
