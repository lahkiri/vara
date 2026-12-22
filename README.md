# VARA video kit

Real pictures of [VARA](https://github.com/lahkiri/vara) for a launch film, and the brief for the agent that makes it: [PROMPT.md](PROMPT.md).

The interface, the files, the tests and the proof in these pictures are real. The project (a small shop called Northwind) and the model's words are a script. Taken from v0.8.2-beta.54.

| Folder | What | Size |
| --- | --- | --- |
| `sequence/` | One run in the browser, step by step: 13 stills with the same framing, so they can be animated into each other | 3840×2160 |
| `web/` | Whole browser screens: home, proof, changes, permissions, models, a question, search, light, Arabic, phone width | 3840×2160 |
| `terminal/` | Home, approval, proof, changes, settings | 3876×2672 |
| `app/` | Android: home, approval, proof, changes, a question, cost, welcome, and two in Arabic | 1440×3200 |
| `layers/` | Single parts with transparent corners: approval, proof, before and after, message box, changes, search, sidebar | 3× |
| `brand/` | Logo as SVG, the animated mark, colours | vector |
| `fonts/` | IBM Plex Sans, Mono and Arabic, with their licences (SIL OFL) | woff2 |

The pictures and the logo are part of VARA (MIT). Made with `scripts/capture-video-kit.ts`, `scripts/capture-terminal.ts` and the app's own screenshot tests.
