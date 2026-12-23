# Releases: stable and beta

**English** · [العربية](ar/RELEASES.md)

VARA has two release channels, so the people who use it are not asked to update every day.

| | Stable (default) | Beta (opt-in) |
|---|---|---|
| Branch | `main` | `dev` |
| Tag | `vX.Y.Z` | `vX.Y.Z-beta.1`, `vX.Y.Z-beta.2`, … (made by itself for every push to `dev`) |
| On GitHub | the "latest" release | a pre-release |
| Who gets it | every install, the installers, `vara update` | installs set to Beta (Settings → About and updates), or one run of `vara update --beta` |
| How often | when a beta has proven itself | every change that lands on `dev` (code, not documentation) |

## The rule (a starting point, not a promise)

- Work happens on `dev`. Every pull request targets `dev`, and every merge that changes code becomes a beta. Related changes go in together, so there are few betas and each is worth trying.
- **A version is official when it has been used, not when it is finished:** its packages install and start on all three systems, its interface can be used from start to end, approvals work, no known fault loses work or opens a door, and people have worked with it for days. Merging `dev` into `main` is the owner's decision alone.
- **A badge can be taken back.** 0.7.0 and 0.4.0 were published as official and are marked as pre-releases today, each with the reason on its page: a welcome screen that could not be read on a real phone, and approval buttons that did nothing.
- An urgent fix (security, data loss, an install that does not start) may go straight to `main` as a stable patch, and is then merged back into `dev`.
- The repository's own front page is not a release: README text and pictures, and documentation that describes what is already on `main`, go to `main` as soon as they are ready (through `dev`, or straight to `main` and then merged back), without waiting for the next stable release.

## How

A beta needs nothing: merge into `dev`. An official release:

```bash
# dev into main through a pull request, then on main
npm version X.Y.Z --no-git-tag-version          # bump, name the CHANGELOG section after it, commit
git tag vX.Y.Z && git push origin vX.Y.Z
```

The `Release` workflow sees the hyphen in a beta tag and publishes it as a pre-release; any other tag becomes the latest stable release. Both are built, smoke-tested and installed with the real install scripts the same way.

A beta install moves to the next stable release as soon as that release is newer than its beta. Switching an install from Beta back to Stable takes effect at the next stable release that is newer than the beta it runs.

## The release page

Its title and text are made from the newest section of `CHANGELOG.md` (`scripts/release-notes.mjs`), so they are written once: the line `**In short:** …` under the heading becomes the title, the bold start of each entry becomes *What is new*, and a list under `### Known problems` is copied. The page keeps one beta, the newest, and only while it is newer than the official version; other beta pages are put away by themselves and their tags stay.

## Automatic betas and the phone app

Every push to `dev` that changes code runs the **Beta** workflow: it tags the commit `v<next patch>-beta.<run>` (for example `v1.2.4-beta.57` while `dev` says 1.2.3) and builds it with the Release workflow, so a beta is the same signed APK, the same packages and the same checks as a stable release. The beta channel therefore follows the project as it is developed; nobody has to remember to tag one.

Each release, stable or beta, carries:

- `vara.mjs`: the whole app in one file. The phone app's Linux environment runs it with its own Node.js, so the agent on the phone is the same VARA as on a computer.
- `update.json`: the version, the Android `versionCode`, and the name, size and SHA-256 of the APK and of `vara.mjs`. The phone app reads it to update itself (the user confirms Android's install screen) and the VARA in its Linux environment (no confirmation needed). It checks each file's SHA-256 before using it; Android also checks the APK's signature.

**versionCode** = major·10⁸ + minor·10⁶ + patch·10⁴ + n, where n is 9999 for a stable release and the beta number for a beta (`scripts/release-meta.mjs`, tested in `tests/release-meta.test.ts`). It grows with every build a phone can be offered, so a beta of the next patch installs over the stable release before it, and the next stable release installs over every beta. Android never installs a lower code: a phone on a beta that switches to Stable stays on its beta until a newer stable release comes out.

