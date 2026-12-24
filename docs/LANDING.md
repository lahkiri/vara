# The VARA landing page

**English** · [العربية](ar/LANDING.md)

The landing page in `landing/` is a standalone static site that introduces VARA and links every download and release to the project's GitHub Releases.

## Where things live

- `landing/src/App.tsx` — page sections, navigation, language switch and screenshot lightbox.
- `landing/src/components/` — the interactive proof ledger, capability cards, FAQ and the GitHub releases download centre.
- `landing/src/github.ts` — GitHub Releases API fetching, OS detection, per-system asset selection and install commands.
- `landing/src/data/releases-snapshot.json` — a snapshot of recent releases used only when the live GitHub API request fails or rate-limits.
- `landing/src/i18n.ts` — all English and Arabic strings, with matching structure between the two languages.
- `landing/public/` — brand marks, screenshots, posters and fonts. Logo files come from the brand kit and are not mirrored or recoloured.

## Rules to keep

1. **Honest copy and claims.** Numbers and claims on the page follow [README](../README.md) and the published benchmark reports ([BENCHMARK.md](BENCHMARK.md) and [BENCHMARK-OPENCODE.md](BENCHMARK-OPENCODE.md)). Update them when those sources change.
2. **Brand rules.** Colours and typography follow [DESIGN.md](../DESIGN.md). Green is reserved for proof states, and the VARA mark stays unaltered.
3. **Both languages.** Any user-facing string or guide change lands in English and Arabic together, and document links use `docUrl` in `landing/src/github.ts` so Arabic visitors reach `docs/ar/` pages and root-only files keep their real paths.
4. **Safe downloads.** Buttons link to release asset URLs from the GitHub API (`browser_download_url`) and show `SHA256SUMS.txt` beside them. The install scripts are the repository's own `install.sh` and `install.ps1`.

## Checking a change

From `landing/` run `npm ci` and `npm run build` (which also runs TypeScript checking). From the repository root, `npm run check` includes `tests/landing.test.ts` and does not need `landing/node_modules`.

Installation and deployment details are in [landing/README.md](../landing/README.md), and general installation instructions for users are in [INSTALL.md](INSTALL.md).
