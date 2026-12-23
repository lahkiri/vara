# What comes next

**English** · [العربية](ar/ROADMAP.md)

What is still open, in order, and what is deliberately not planned. What is already done is in the [changelog](../CHANGELOG.md); how to work on any of this is in [CONTRIBUTING](../CONTRIBUTING.md). There are no dates here.

## Before 1.0

1. **More people's machines.** VARA is installed and tested on Windows, macOS, Linux, Docker, a systemd server and an Android emulator with every change that touches them, and its owner uses it daily. What only other people can add: more phones, ARM servers, desktop control on macOS and Linux, and messaging apps and sign-ins against the live services. A report from your machine is the most useful contribution there is.
2. **Numbers for the app.** Cold start, memory and battery on a cheap phone (`android/tools/measure.sh` writes the report), then fixes for what they show.
3. **More tasks, more models.** VARA has been compared with [Claude Code](BENCHMARK.md) and [OpenCode](BENCHMARK-OPENCODE.md) on real bugs of one TypeScript project. Next: other projects and languages, longer work, and more models, always with every number published. The same runs will show what each skill and the team of agents add.
4. **Fewer requests.** VARA checks more than others, and pays for it. The same accuracy for less is the clearest thing to improve.

## Open, each with its reason

| What | Why it is not done |
| --- | --- |
| Moving a session between two computers | Who owns it during the move, and how its log, files and waiting approvals follow, is not settled |
| A phone session's files moving with it to the computer | Needs an upload route with its own limits; today only the file names move |
| More than one computer per phone | The app keeps one pairing |
| Scanning the pairing code inside the app | Kept out to avoid adding a large library; the phone's camera app opens the link instead |
| Reaching a computer without a tunnel from another company | VARA runs no server of its own on purpose; any answer must keep keys and execution on your machine |
| Remembering the provider with each session | A session stores the model's name; resumed under another provider that does not know it, you have to choose again |
| Sign-in for more services | Each service's own documentation has to be read before it is listed |
| Pages the agent reads as a source of danger | Origin rules, approvals and hidden secrets limit the harm a hostile page can do; no defence on the model's side is complete |
| A goal that starts itself again | `vara schedule` starts a new run at set times; a goal re-examined inside one session needs a design for its limits first |

## Not planned

- An account, a cloud of ours, or a paid tier. VARA is open source and runs on your machine with your key.
- Collecting usage data.
- Publishing, pushing or releasing without a person saying yes.

If you need something that is not here, [open an issue](https://github.com/lahkiri/vara/issues) that says what you were trying to do. A change to `engine.ts`, `permissions.ts` or `vault.ts` starts with an issue; those three files are where VARA's promises are kept.
