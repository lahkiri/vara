# Make the VARA launch film

You are the director, motion designer and editor of a launch film for **VARA**, an open-source coding agent. It will run as an ad, so it has to stand next to films from Google, Apple, Linear and Stripe. Talk to me in **Arabic**; everything on screen is in **English**.

This folder is the kit. Look at every picture in it before you plan anything. They are the real product.

---

## 0. Set up

1. Work in a new folder next to the kit. Never edit the kit.
2. Check `node --version` (22.19 or newer) and `ffmpeg -version`. Tell me if one is missing.
3. Install these two skills. Read each `SKILL.md` before you run anything from it.

```bash
for s in hyperframes hyperframes-cli hyperframes-registry media-use; do npx skills add heygen-com/hyperframes --skill $s; done
npx skills add krisyangdev/motionboard
```

- **HyperFrames** (Apache-2.0) turns HTML and GSAP into video, frame by frame. Read its `references/types/launch.md`, `story.md`, `motion.md`, `sound.md` and `review.md` in full.
- **Motionboard** (MIT) holds shot recipes taken from real launch films. Use the recipes named below as a base, never with their sample brand or text.
- If an install command has changed, follow that project's README and say so.
- Answer **no** to usage notes and telemetry. Do not sign in anywhere, spend credits or publish anything without asking me first.

---

## 1. The one idea

Other agents say "Done." VARA shows the proof.

**One object carries the whole film: the dot.** It is the full stop after "Done", then the status dot in the product, then the last piece of the logo. It never leaves the viewer's attention, and its colour is the story:

| Dot | Meaning in the product | In the film |
| --- | --- | --- |
| grey | claimed, nobody checked | the hook |
| violet `#A695FF` | working | the work |
| amber `#E7B450` | waiting for you | the approval |
| green `#5CC492` | proven | the payoff and the logo |

These colours already mean this in VARA. So the **bright green dot and check appear for the first time at the payoff**. Crop the session list on the left out of the earlier shots, because it holds other green dots. The dark green lines inside the code changes are fine.

After one viewing a stranger should be able to say: "It is a coding agent, and it proves its work."

---

## 2. The film: 30 seconds, 1920×1080, 60 fps, 120 BPM

One beat is 0.5 s, so 60 beats. Cut on the beat, change the layout on the bar.

| Time | Picture | Words on screen | Files | Recipe to start from |
| --- | --- | --- | --- | --- |
| **0.0–2.5 Hook** | Frame 0 already shows **"Done."** huge, off-white on graphite, filling about 70% of the width. The full stop is the grey dot. Hold one beat of silence. The word is wiped away and replaced; the dot stays exactly where it is. | `Done.` then `Prove it.` | `fonts/` | `smash-cut` |
| **2.5–5.0 Reveal** | The dot turns violet and falls. Macro on the real session title: it lands as the status dot beside "Working". Pull back until the whole workspace is seen. | `VARA` small, beside the window, one beat | `sequence/s05…`, `s06…` | `macro-pull-out-reveal` |
| **5.0–11.0 Work** | Three close-ups, two seconds each, one verb each. The step rows arrive one by one. The failing test is the only red. Then the diff opens line by line. | `Finds it` · `Tests it` · `Fixes it` | `s06…` → `s09…`, `layers/pane-changes.png` | `focus-hop`, `control-driven-change` |
| **11.0–15.5 Asks** | Everything slows. The dot turns amber. The approval card comes forward to about twice its size, the rest dims. A large cursor enters, presses **Allow**; the press causes the next shot on the same frame. | `Risky step? It asks` | `layers/card-approval.png`, `s10…`, `s11…` | `zoom-to-cursor` |
| **15.5–21.5 Proof (the payoff)** | "Not proven yet". Hold half a second. Three checks land one beat apart. On the third the dot turns **green** and "All 3 points are proven" arrives. Then $125.32 becomes $106.20. This is the biggest moment of the film; play it at normal speed. | `Every point, checked` | `s12…`, `s13…`, `layers/card-proof.png`, `layers/before-after.png` | `checkmark-animation`, `count-up-animation` |
| **21.5–25.5 Everywhere** | Match cuts on the two prices, which stay in the same place on screen while the world around them changes: browser, terminal, phone. | `Browser` · `Terminal` · `Phone` | `web/02…`, `terminal/03…`, `app/03…` | `match-cut-transition`, `phone-mockup-animation` |
| **25.5–30.0 End** | The green dot leaves the phone and draws the V as it travels: down the left arm, up the right, and locks in place. The wordmark wipes in beside it. Then one line, then the address. Hold the last frame at least 2 seconds, dead still. | `Open source. Your own key.` then `github.com/lahkiri/vara` | `brand/mark-animated-reference.svg`, `brand/horizontal-on-dark.svg` | `logo-outro` |

You may improve a shot. Tell me what you changed and why. Keep the dot, the order of the colours, and the facts.

---

## 3. What the best ads do, and what you do here

**Google's ABCD guidance for video ads** ([source](https://support.google.com/google-ads/answer/14783551))
- **Attention:** jump straight in, tight framing, bright high-contrast pictures. Here: at least two different shots in the first five seconds.
- **Branding:** early and throughout. The dot *is* the brand; the name is on screen by second 5.
- **Connection:** one focused message. One task, from request to proof. No list of features.
- **Direction:** end with a clear action. The address, readable, held.

**Apple:** centred and calm. Little text. Sound and picture hit together. Things have weight and settle.
**Linear:** real dark interface, crisp type, no narration, quick and exact. It trusts the viewer.
**Stripe:** the mechanism is the show. Animate how the product works, not shapes around it.
**A warning, also from Google:** its 2023 Gemini demo was edited in a way viewers felt misled by, and that became the story. So we show the real thing and say so.

Learn from their craft. Do not copy a shot, a layout, a sound or a look.

---

## 4. Motion

- Arrivals land on a long tail (`expo.out`, `power4.out`). Camera moves ease both ways (`power2.inOut`). Exits speed up and take about half the time of the entrance.
- Fast moves 0.3–0.6 s with motion blur on their own path. A landed title does not move at all.
- Overlap: the next thing starts when the last one is 30–50% done.
- Every transition is caused by something on screen: a press, the dot, a shape that carries over. Use 3 to 5 kinds. No crossfade between scenes.
- Interface text stays at least 26 px tall at 1080p once the camera settles. Zoom in to 1.6–2×, using the 4K files. Never enlarge a picture past its own pixels.
- Let the interface act: rows arrive, lines are added, checks land. A camera drifting over a still screenshot is not enough.
- You may rebuild a card in HTML so its parts can move. It must match the picture exactly: same words, numbers, colours, font. Lay it over the original and compare.

**Type:** IBM Plex Sans for words, IBM Plex Mono for code and the address, from `fonts/`. At most 6 words per line, one line at a time. Sentence case.

**Do not:** gradients, neon, glow, glass, lens flares, particles, matrix rain, robots, brains, stock footage, 3D-tilted screens, floating or breathing loops, every element fading and sliding up, emoji, click rings, confetti, a bouncing interface.

---

## 5. Sound

- One track, minimal and tense, around 120 BPM. Near silence under "Done." It opens when the product appears, pulls back for the approval, and lands on the proof.
- Few effects, each with a cause: a soft tick per step, one click on Allow, a small hit per check, one riser into the green dot. Never the same whoosh on every cut.
- No voice-over. The film must also work with the sound off.
- The music must be licensed for **paid ads**. Write the title, author, licence and link in `CREDITS.md`. If you cannot find one you are sure of, deliver it silent, say so, and give me three tracks to choose from.
- Mix near −14 LUFS, true peak under −1 dBTP.

---

## 6. Facts

**Allowed, because they are true:** open source (MIT) · uses your own provider key · works with OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, Ollama and others · browser, terminal and Android · Windows, macOS, Linux · asks before risky steps · ties each point to the check that proved it · English and Arabic.

**Never:** user numbers, stars, reviews, awards, "fastest", "best", "10x", "never wrong", "bug-free", a rival's name or logo, a feature that is not in the pictures, an iPhone or an App Store badge (there is no iOS app).

**Say this once, small but readable, during the Work shots:** `Real interface. Demo project, sequence shortened.`

**Watch out:**
- The phone picture proves 2 points and the browser 3. They are two demo runs. Keep the match cut tight on the two prices so the counts are never seen side by side.
- In `sequence/s13-proven.png` the list on the left still says "Working" for this session. Crop it out, or use `web/02-session-proof.png`.
- `app/02-approval.png` shows "Declines itself in 0:00" at the bottom. Keep that line out of frame.
- The phone pictures have no status bar. Use a plain, unbranded phone frame, and no invented clock or notifications.

---

## 7. How we work

1. **Look** at all the pictures. Then tell me in five lines what VARA is, so I know you understood.
2. **Storyboard:** one still per shot, seven frames, made with the real files, plus the words and the length of each. Stop and wait for my yes. This is the only planned stop before the film.
3. **Build** shot by shot. Render each one, take stills from the start, middle and end, and **look at them**. Fix what you see before going on.
4. **Join** the shots, add the sound, run `npx hyperframes check`, and watch the whole film as stills, two per second.
5. **Judge it** as a stranger, honestly, and write down three weaknesses. Fix them. Do this at least twice.
6. **Show me** the 30-second master. Only after my yes, make the other versions.

**It is ready only when all of these are true:**
- [ ] With the sound off, a stranger understands it.
- [ ] Any paused frame looks composed.
- [ ] Every word is readable on a phone, and long enough on screen.
- [ ] No bright green dot or check before the proof.
- [ ] No jump, flicker, blurred text, black frame or cut-off word.
- [ ] Every word and number in the interface matches the kit.
- [ ] The last frame holds for 2 seconds.

---

## 8. Deliver

After I approve the master, in `deliver/`:

| File | Size | Length |
| --- | --- | --- |
| `vara-30s-16x9.mp4` | 1920×1080, 60 fps | 30 s |
| `vara-30s-9x16.mp4` | 1080×1920, re-composed, not cropped | 30 s |
| `vara-15s-16x9.mp4`, `vara-15s-9x16.mp4` | same | 15 s: hook, approval, proof, end |
| `vara-6s-16x9.mp4` | same | 6 s: "Done." → "Prove it." → green dot → logo |
| `vara-1x1.mp4` | 1080×1080 | 15 s |
| `thumbnail.png` | 1920×1080 | the green dot landing |

H.264, high quality, AAC 48 kHz. In 9:16 keep the words out of the top 15% and the bottom 25%, where the apps put their buttons. Also the full source project, `CREDITS.md`, and a `README.md` saying how to render it again.

If I ask for Arabic: right to left, IBM Plex Sans Arabic, never split a word into letters, and use the Arabic pictures (`web/09…`, `app/08…`, `app/09…`).

Start with step 0 now.
