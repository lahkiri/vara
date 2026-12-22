# How VARA looks and speaks

One design on three surfaces: the browser, the terminal and the Android app. This page holds the rules. The values live in one file, [design/tokens.mjs](design/tokens.mjs), and tests fail when a copy drifts: the browser's stylesheet is generated from it (`node scripts/build-tokens.mjs`), the terminal's first three palettes ([src/tui/theme.ts](src/tui/theme.ts)) and the app's theme ([Theme.kt](android/app/src/main/java/io/github/lahkiri/vara/mobile/ui/Theme.kt)) carry the same numbers.

The mark, the banners and the icons are in [docs/brand](docs/brand/README.md).

## The idea

A coding agent is easy to believe and hard to check. So the interface is built around one thing: **every claim sits next to what proves it.** The conversation is a thread that starts at the request and ends at the proof. The mark says the same: a rod, the old measuring tool the name comes from, and a separate point at its end.

![The proof beside the conversation](docs/img/web-proof.png)

## Rules

1. **Colour means something, or it is not there.** Green is proven or working. Amber waits for you. Violet is in progress. Red is removed, refused or broken. Buttons, surfaces, links and the rest are neutral. A colour never stands alone: the word is beside it.
2. **The heading never says more than the record.** "All 3 points are proven" appears only when the engine has a passing run of every check on the final files. Otherwise it says how many, and what is missing. What nobody checked is listed.
3. **What waits comes first.** Every list starts with what needs you. The card that asks says why, what it touches and which network it opens, before the buttons.
4. **Plain words, the same everywhere.** "Changed", not `edit_file`. A page, a state or a permission has one name on every surface and in the documentation. Sentences are short; no exclamation marks, no praise.
5. **Rows and hairlines, not boxes.** Related things are parted by space and a thin line. A border is kept for what must be decided.
6. **Unknown is said.** A cost nobody knows is "unknown", never `$0`. An estimate is called an estimate. An offline copy says when it was saved.
7. **Left and right are both home.** Arabic is laid out right to left, with paths, commands and amounts kept in their own order. The mark is never mirrored.
8. **Readable by everyone.** Text reaches 4.5:1 on every surface it sits on ([tests/design-tokens.test.ts](tests/design-tokens.test.ts)). Everything works from the keyboard. Motion is short and stops when the system asks for less.

## Values

| For | Dark | Light |
| --- | --- | --- |
| Behind everything, code | `#0E0F10` | `#F2F3F3` |
| Surface | `#151617` | `#FFFFFF` |
| Raised | `#1C1D1F` | `#F6F7F7` |
| Chosen | `#27292B` | `#E6E8E8` |
| Text | `#ECEDEE` | `#17191A` |
| Text, a step below | `#ABADB1` | `#4C5053` |
| Quiet text | `#8B8E93` | `#62666A` |
| Proven, working | `#5CC492` | `#137449` |
| Waits for you | `#E7B450` | `#845600` |
| In progress | `#A695FF` | `#5638D2` |
| Removed, broken | `#F08790` | `#B92B3A` |

The browser also has a high-contrast theme and seven community palettes, and the terminal the same ones.

**Type.** IBM Plex Sans, IBM Plex Sans Arabic and IBM Plex Mono, bundled (SIL Open Font License). The browser is set at 13 px by default, with larger sizes in Appearance. The app joins Latin and Arabic in one file a weight ([android/fonts](android/fonts/build.py)), so a mixed line keeps one typeface.

## Settings

The same groups and names on every surface:

| Group | Pages |
| --- | --- |
| Agent | Models, Permissions, How it works, Memory, Skills |
| Connections | Tools, Messaging apps, Devices, Team |
| Usage | Cost and limits, Schedule |
| This computer | Appearance, About and updates |

![Permissions, kind by kind](docs/img/web-permissions.png)

## The surfaces

**Browser.** What needs you on the left, the thread in the middle, the work beside it.

![An approval, with the changes beside it](docs/img/web-approval.png)

![The start page](docs/img/web-home.png)

| Light | Arabic |
| --- | --- |
| ![Light theme](docs/img/web-light.png) | ![Arabic, right to left](docs/img/web-ar.png) |

**Terminal.** The same thread, drawn with one line down the left. Screens take the whole frame and share one foot with their keys.

| | |
| --- | --- |
| ![Start](docs/img/term-home.png) | ![Something waits for a yes](docs/img/term-approval.png) |
| ![The proof](docs/img/term-proof.png) | ![Every change](docs/img/term-diff.png) |

**App.** One list, one thread, one decision at a time, within reach of a thumb.

![The Android app](docs/img/app.png)

Every screen of the app, in both languages and both themes, is rendered by its tests: [android/app/src/test/snapshots/images](android/app/src/test/snapshots/images).

## Changing something

- A colour or a size changes in `design/tokens.mjs`, then in `theme.ts` and `Theme.kt`; the tests name what was missed.
- A new state needs a word before it needs a colour. The words are in `ui/src/status.ts`, `src/tui/steps.ts` and the app's `strings.xml`.
- A new page goes in one of the four groups, under one name, on every surface that has it.
- New pictures: `npx tsx scripts/capture-screens.ts` and `npx tsx scripts/capture-terminal.ts`. They photograph the real interface on a demo project ([scripts/demo-host.ts](scripts/demo-host.ts)); nothing is drawn by hand. The app's screens come out of CI (artifact `vara-mobile-screens`), and `scripts/compose-pictures.ts` sets them side by side ([how](docs/DEVELOPMENT.md#new-pictures)).
