# VARA and OpenCode: the same model, the same bugs, the same judge

**English** · [العربية](ar/BENCHMARK-OPENCODE.md)

Six real bugs, three attempts each, one inexpensive model for both agents (DeepSeek V4.1 Flash), 22 and 23 December 2026. Tests that neither agent ever saw decided who had solved what.

| | VARA 0.9.1 | OpenCode 1.19.6 |
|---|---:|---:|
| **Bugs solved** | **17 of 18** | 15 of 18 |
| Said it was done, and was not | **1** | 3 |
| Cost of all runs, at list price | $0.27 | **$0.20** |
| Cost per solved bug | $0.016 | **$0.013** |
| Model requests | 327 | **199** |
| Minutes per run, median | 8.7 | **5.6** |

**In short:** VARA solved two more and was wrong about being done less often. OpenCode was cheaper and faster. With this model either one fixes a bug for less than two cents.

## Task by task

| Task | VARA | OpenCode | Cost: VARA | Cost: OpenCode |
|---|---:|---:|---:|---:|
| py-interpreter | 3 of 3 | 3 of 3 | $0.023 | $0.010 |
| gemini-tool-calls | 2 of 3 | 0 of 3 | $0.021 | $0.015 |
| long-prompt-cap | 3 of 3 | 3 of 3 | $0.037 | $0.025 |
| doctor-verdict | 3 of 3 | 3 of 3 | $0.048 | $0.027 |
| stop-restart | 3 of 3 | 3 of 3 | $0.068 | $0.061 |
| append-only-state | 3 of 3 | 3 of 3 | $0.072 | $0.063 |

## The round VARA lost

The day before, VARA 0.9.0 had lost:

| | VARA 0.9.0 | OpenCode 1.19.6 |
|---|---:|---:|
| Bugs solved | 13 of 18 | **15 of 18** |
| Said it was done, and was not | **1** | 2 |
| Cost of all runs, at list price | $0.64 | **$0.21** |
| Model requests | 669 | **198** |
| Minutes per run, median | 16.0 | **8.4** |

The records of that round said why, and 0.9.1 fixes it:

- **It forgot.** VARA shortened its memory a little at every step and read the same lines again: about two thirds of its calls. It now shortens rarely and in one go.
- **It threw the model's thinking away.** Models such as DeepSeek need their thinking back at the next step. Without it the model began again each time and wrote about ten times as much on the hardest task.
- **It gave up.** A broken connection or a server error ended the run. The request is now sent again.

Against itself, VARA went from 13 to 17 solved, at 42% of the cost and in 54% of the time.

## Read this before you quote a number

- **It is a small test.** Eighteen runs each, on bugs of one TypeScript project. Two solved bugs more is a direction, not a verdict, and both of them are in one task.
- **The project is VARA itself.** The bugs are real ones from its history. The agents got the code as it was before each fix, without that history.
- **VARA was improved after we had seen it fail on these tasks.** The fixes are general and none of them knows a task, but a fair second look needs tasks nobody has tuned for. That is next.
- **The judge is stricter than the report in one task.** One of the three hidden tests of `gemini-tool-calls` covers a case that its bug report does not mention. All four failed runs of the table above failed there, one of VARA's and three of OpenCode's.
- **OpenCode was run again on two tasks, in its favour.** We had set its longest answer to 8,192 tokens, and that had ended two of its runs. We lifted the limit and repeated all three attempts of both tasks: `stop-restart` went from 1 of 3 to 3 of 3. The table has the new runs, the old ones are in `results/void/`. In the first round the same limit had ended one more run, which was not repeated.
- **VARA also had a check command** (`--verify "npx tsc --noEmit"`), a feature of its own. The task text asks both agents to make that command pass.
- **The price is a list price.** The runs went through a free gateway that is slow at times; its waiting is in the minutes of both.

## How it was run

Each run had a GitHub machine of its own (Ubuntu), a fresh copy of the project and an empty home folder. Neither agent had the internet tools. Both reached the model through [a meter](../bench/2026-12-opencode/meter.mjs) that holds the key and writes down the usage the model's own answers report. Before each run the judge had to refuse the bug and accept the real fix. After it, the hidden tests and `tsc` had to pass; what the agent said about itself did not count.

The tasks and their reports are those of [the comparison with Claude Code](BENCHMARK.md#the-tasks). Prices per million tokens: $0.15 in, $0.003 from the cache, $0.60 out.

**Everything is in [`bench/2026-12-opencode`](../bench/2026-12-opencode/):** the scripts, and for each run the result, every request and the change the agent made. `node bench/2026-12-opencode/summarize.mjs v0.9.0 v0.9.1` prints these tables, and a test compares this page with them.
