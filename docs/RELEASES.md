# Releases: stable and beta

**English** · [العربية](ar/RELEASES.md)

VARA has two release channels, so the people who use it are not asked to update every day.

| | Stable (default) | Beta (opt-in) |
|---|---|---|
| Branch | `main` | `dev` |
| Tag | `v0.5.9` | `v0.5.9-beta.1`, `v0.5.9-beta.2`, … (made automatically for every push to `dev`) |
| On GitHub | the "latest" release | a pre-release |
| Who gets it | every install, the installers, `vara update` | installs set to Beta (Settings → Updates → Update channel), or one run of `vara update --beta` |
| How often | about once a week | every change that lands on `dev` (code, not documentation) |

## The rule (a starting point, not a promise)

- Work happens on `dev`. Every pull request targets `dev`, and a beta is tagged from `dev` when there is something worth trying.
- A stable release is cut when **about 15 betas** have gone out **or about a week** has passed since the last stable one, whichever comes first, and only from a beta that has run without new problems.
- An urgent fix (security, data loss, an install that does not start) may go straight to `main` as a stable patch, and is then merged back into `dev`.
- The repository's own front page is not a release: README text and pictures, and documentation that describes what is already on `main`, go to `main` as soon as they are ready (through `dev`, or straight to `main` and then merged back), without waiting for the next stable release.

## How

```bash
# a beta, from dev
git switch dev && git pull
npm version 0.5.9-beta.1 --no-git-tag-version   # bump, commit, push to dev
git tag v0.5.9-beta.1 && git push origin v0.5.9-beta.1

# a stable release: dev into main through a pull request, then on main
npm version 0.5.9 --no-git-tag-version          # bump, add the CHANGELOG section, commit
git tag v0.5.9 && git push origin v0.5.9
```

The `Release` workflow sees the hyphen in a beta tag and publishes it as a pre-release; any other tag becomes the latest stable release. Both are built, smoke-tested and installed with the real install scripts the same way.

A beta install moves to the next stable release as soon as that release is newer than its beta. Switching an install from Beta back to Stable takes effect at the next stable release that is newer than the beta it runs.

## Automatic betas and the phone app

Every push to `dev` that changes code runs the **Beta** workflow: it tags the commit `v<next patch>-beta.<run>` (for example `v0.8.1-beta.57` while `dev` says 0.8.0) and builds it with the Release workflow, so a beta is the same signed APK, the same packages and the same checks as a stable release. The beta channel therefore follows the project as it is developed; nobody has to remember to tag one.

Each release, stable or beta, carries:

- `vara.mjs`: the whole app in one file. The phone app's Linux environment runs it with its own Node.js, so the agent on the phone is the same VARA as on a computer.
- `update.json`: the version, the Android `versionCode`, and the name, size and SHA-256 of the APK and of `vara.mjs`. The phone app reads it to update itself (the user confirms Android's install screen) and the VARA in its Linux environment (no confirmation needed). It checks each file's SHA-256 before using it; Android also checks the APK's signature.

**versionCode** = major·10⁸ + minor·10⁶ + patch·10⁴ + n, where n is 9999 for a stable release and the beta number for a beta (`scripts/release-meta.mjs`, tested in `tests/release-meta.test.ts`). It grows with every build a phone can be offered, so a beta of the next patch installs over the stable release before it, and the next stable release installs over every beta. Android never installs a lower code: a phone on a beta that switches to Stable stays on its beta until a newer stable release comes out.

