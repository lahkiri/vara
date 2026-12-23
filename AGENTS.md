# For a coding agent working on VARA

VARA is an open-source coding agent (MIT) that shows proof for what it says it did. This page is for an AI agent, of any make, that changes this repository. People start with [CONTRIBUTING](CONTRIBUTING.md) and the [development guide](docs/DEVELOPMENT.md).

Facts that change are not written here. Read them where they live:

| You need | Read |
| --- | --- |
| The version | `package.json`; what changed is at the top of `CHANGELOG.md` |
| Every command, key and setting | `docs/REFERENCE.md` |
| How it works inside | `docs/ARCHITECTURE.md` |
| How it looks and speaks | `DESIGN.md`; the values are in `design/tokens.mjs` |
| Which tools, skills and commands exist | `src/tools/registry.ts`, `src/core/builtin-skills.ts`, `src/tui/commands.ts` |

## Where things are

- `src/core/engine.ts` is the one loop: budgets, proof, refusing a false "done". `src/core/proof.ts` decides what counts as proven.
- `src/tools/` holds the tools. `src/tools/permissions.ts` is the only way to run anything.
- `src/llm/` talks to model providers, `src/server/` is the host behind the browser and the app, `src/tui/` is the terminal.
- `ui/` is the browser interface (React). `android/` is the app (Kotlin, Compose).
- `tests/` has the tests, with no network and no real model.

## Check your work

```bash
npm run typecheck                    # the code and ui/
npx vitest run tests/<name>.test.ts  # the tests near your change
npm run check                        # everything, before you hand over
```

A fix comes with a test that fails without it: see it fail once. The app is built and tested by CI (`cd android && ./gradlew :app:testDebugUnitTest`, which needs the Android SDK).

## Rules that are easy to break

1. Work on a branch from `dev`, never on `main`. Commit, push or publish only when the person you work for asked for it.
2. `src/core/engine.ts`, `src/tools/permissions.ts` and `src/security/vault.ts` carry VARA's promises. Discuss a change there first, and say it plainly in the pull request.
3. Unknown is not zero. A cost or a count nobody measured stays `null` and is shown as "unknown".
4. Never weaken a test to make it pass, and never write a real key into a file, a log or a test.
5. What people read exists in English and Arabic. Change both: `docs/` and `docs/ar/`, `README.md` and `README.ar.md`, `ui/src/i18n.ts`, `android/app/src/main/res/values*/strings.xml`.
6. Write no version, count or limit into a document unless a test compares it with the code (`tests/docs-facts.test.ts`, `tests/docs-size.test.ts`).
7. `src/server/ui-assets.ts` is generated and very large: do not read it or edit it.
8. Say what you did not check.
