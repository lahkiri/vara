# Releases: stable and beta

**English** · [العربية](ar/RELEASES.md)

VARA has two release channels, so the people who use it are not asked to update every day.

| | Stable (default) | Beta (opt-in) |
|---|---|---|
| Branch | `main` | `dev` |
| Tag | `v0.5.9` | `v0.5.9-beta.1`, `v0.5.9-beta.2`, … |
| On GitHub | the "latest" release | a pre-release |
| Who gets it | every install, the installers, `vara update` | installs set to Beta (Settings → Updates → Update channel), or one run of `vara update --beta` |
| How often | about once a week | whenever there is something to try |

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
