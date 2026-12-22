# VARA brand kit

The mark is one rod folded into a V. It ends in a separate point: the proof. The point uses the same colors as the session states in the interface.

A *vara* is an old Spanish unit of length, and the rod used to measure it.

![Guide](guide.png)

## Which file to use

| Place | File |
|---|---|
| README header | `banners/readme-dark.png`, `banners/readme-light.png`, Arabic: `banners/readme-ar-dark.png`, `banners/readme-ar-light.png` |
| README sections | `banners/part-proof.png`, `banners/part-places.png`, `banners/part-yours.png`, Arabic: the same names with `-ar`. Made by `scripts/compose-pictures.ts` from real screens |
| GitHub social preview | `banners/social-preview.png` (1280 x 640) |
| Avatar, any round crop | `icons/avatar-500.png` |
| X, LinkedIn, Discord | `banners/x-header.png`, `banners/linkedin.png`, `banners/discord.png` |
| Android app | `icons/android/` (background, foreground, themed icon), store listing: `icons/play-store-512.png` |
| Windows | `icons/vara.ico` |
| macOS | `icons/vara.icns` |
| Linux | `icons/app-dark.svg`, `icons/png/` |
| Browser tab | `icons/favicon.svg`, `icons/favicon.ico`, one per state in `states/` |
| Home screen, installed web app | `icons/apple-touch-icon.png`, `icons/maskable-512.png` |
| Documents and slides | `logo/horizontal-*`, `logo/stacked-*` |
| Terminal | `terminal/mark-grid.txt` (`V` rod, `D` point, 17 x 16) |
| Loading and intro | `motion/mark-on-dark.svg`, `motion/mark-on-light.svg`, `motion/mark.gif` |
| Wallpapers | `banners/wallpaper-desktop.png`, `banners/wallpaper-phone.png` |

`on-dark` and `on-light` name the background the file is made for.

## Rules

- Keep space around the mark equal to the width of the point.
- Up to 32 px, use the `small` drawing. It is bolder and its gap is wider. Do not go below 16 px.
- The rod is graphite on light and paper on dark. It never takes another color.
- The point is green in the logo. Its other colors are only for the state of a session, always with the state in words nearby.
- On green, use a graphite rod and a paper point.
- Do not mirror, turn, stretch or add shadows, glow or gradients. The mark is not mirrored in Arabic.

![In use](in-use.png)

## Colors

| Name | Hex | Use |
|---|---|---|
| Graphite | `#151617` | Rod on light, tile |
| Paper | `#ECEDEE` | Rod on dark |
| Proven | `#5CC492` | Point on dark |
| Proven, on light | `#1FA366` | Point on light |
| Working | `#A695FF` | State only |
| Needs you | `#E7B450` | State only |
| Stopped | `#F08790` | State only |
| Idle | `#8B8E93` | State only |

The letters of the name are drawn for VARA and do not need a font. The banner text is set in IBM Plex Sans and IBM Plex Sans Arabic.
