# VARA Landing Page

**English** · [العربية](README.ar.md)

The landing page for VARA, built with React, TypeScript and Vite, following the palette and brand rules in [DESIGN.md](../DESIGN.md). It lives in its own folder with its own `package.json`, so building it never changes the CLI, web app or Android builds.

## What is on the page

- **Brand-first hero:** warm topographic artwork, the official logo (never inverted or recoloured), install commands for Windows and macOS/Linux, and download buttons linked to GitHub Releases.
- **Surfaces and proof:** real VARA screenshots (with Arabic variants when Arabic is selected), an interactive proof ledger that leaves unchecked claims marked as unverified, permission modes, and cost limits.
- **GitHub Releases download centre:** fetches releases live from `https://api.github.com/repos/lahkiri/vara/releases`, picks the right asset for Windows (`.zip`), macOS (`arm64.tar.gz`), Linux (`linux-x64.tar.gz`) and Android (`vara-mobile-*.apk`), offers `SHA256SUMS.txt` and source archives, filters stable and beta channels, and falls back to a bundled snapshot in `src/data/releases-snapshot.json` if the GitHub API is unreachable.
- **Benchmarks and FAQ:** the measured comparison numbers with links to the published benchmark documents, and common questions.
- **English and Arabic:** full RTL layout for Arabic, with links pointing to the Arabic docs where they exist.

## Run locally

Requires Node 20 or newer.

```bash
cd landing
npm ci
npm run dev
```

Open the printed local URL. Append `?lang=ar` for Arabic or `?static=1` to disable entry motion for screenshots.

## Build and deploy

```bash
cd landing
npm ci
npm run build
```

The static output is written to `landing/dist/`. Asset paths are relative (`base: './'` in `vite.config.ts`), so the build works from a custom domain root, a subpath, or GitHub Pages.

To publish on GitHub Pages from a fork or a dedicated site repository, serve `landing/dist/` (for example with a workflow that runs `npm ci` and `npm run build` inside `landing/` and uploads `landing/dist` as a Pages artifact). No GitHub token is needed in the page itself: release metadata and downloads use public GitHub URLs, and visitors can also verify files against `SHA256SUMS.txt`.

## Checks

- `npm run typecheck` and `npm run build` inside `landing/` check and bundle the page.
- From the repository root, `npm run test -- tests/landing.test.ts` checks bilingual copy parity, release asset matching, local image paths and brand rules. `npm run check` at the root stays independent of `landing/node_modules`.

Further notes are in [LANDING.md](../docs/LANDING.md).
