# Contributing — VARA

**English** · [العربية](docs/ar/CONTRIBUTING.md)

The rules are short on purpose: read them once, then get to work. Reports count as much as code: what happened on your machine, with your model, on your phone. Be kind to each other; the [code of conduct](CODE_OF_CONDUCT.md) says how.

---

## Before the first step

```bash
npm install
npm run check     # must be green from day one — if it is not, report it, do not bypass it
```

---

## Workflow

1. **One branch per change**, from `dev` (what is on `main` is the last official release):
   ```bash
   git switch dev && git pull
   git checkout -b fix/short-description   # or feat/… test/… docs/…
   ```
2. **Change as little as possible** — no reformatting of files you did not touch, no drive-by "improvements".
3. **Proof is mandatory** — new behaviour or a fix comes with a test that fails before the change and passes after.
4. **The gate before pushing:**
   ```bash
   npm run check    # typecheck + tests + build
   ```
   The exact number of tests changes with every batch — do not rely on a number written anywhere; rely on `npm run check` passing.
5. **Conventional Commits:**
   ```
   fix: prevent stale-closure Enter on the welcome screen

   - App.tsx: submit reads inputRef instead of the render closure
   - tests/tui-app.test.tsx: regression test that fails without the ref fix
   ```
   Types: `feat` `fix` `refactor` `docs` `test` `chore` `perf` `ci`.
6. **Open a pull request into `dev`** and say what changed, why, how you checked it, and what you did not check. Every merge into `dev` is built and published as a beta within minutes.

```bash
git push -u origin fix/short-description
```

---

## Non-negotiable rules

| Rule | Why |
| --- | --- |
| **Never commit secrets** — `.env` is ignored; keys live in the vault or in environment variables | A leaked key means at least replacing it, sometimes more |
| **`npm run check` is green before every push** — a failure is reported as it is | A false promise is worse than an honest failure |
| **unknown ≠ 0** — an unknown value stays `null` | Zero means "measured and nothing was spent", which is a lie if it was not measured |
| **No change to `engine.ts` / `permissions.ts` / `vault.ts` without discussing it first** | They carry the project's promises — breaking them voids their meaning |
| **Never weaken a defence-line test to make it pass** (`keymap` `commands` `engine` `permissions` `redact` `vault` `runtime-refs` `tui-app`) | A weakened test is decoration |
| **Docs follow the code, in both languages** — English is the default; update the Arabic twin (`docs/ar/`, `*.ar.md`) in the same change | A document that disagrees with the code is a bug |

---

## Reviewing

- Review the **diff**, not the message: what actually changed?
- Ask: does the new test fail without the fix? (Ask for a demonstration if in doubt.)
- Label each comment BLOCKER (blocks the merge) or MINOR (do it later) — no arguing over small details.
- Disputes are settled by experiment: a small test that shows who is right.

---

## What is not necessary

- Perfect English or Arabic in a commit message — substance matters more.
- Fixing everything you think is bad — open an issue and carry on with your task.
- New features before what exists is stable. [What comes next](docs/ROADMAP.md) says what is open and why.

How to build, test and find your way around: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
