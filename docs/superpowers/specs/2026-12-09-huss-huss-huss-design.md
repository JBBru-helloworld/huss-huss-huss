# Huss Huss Huss: phase 1, the webcam toy at huss.jbbru.com

## Context
A fun, public toy based on the viral "Huss Huss Huss" meme (Nov 2026; @larpniverse's Roblox character: "everybody in this town goes out partying except me", going *huss* while he trains). The visitor stands in front of their webcam, and every **downward arm slash plays exactly one "HUSS"**. Other movement stays silent. Boxes drawn around each hand show what the computer is tracking. It goes live at **huss.jbbru.com**, a subdomain of Joshua's portfolio (jbbru.com, hosted on Cloudflare Workers, repo `~/Documents/GitHub_Projects/portfolio`).

**Decisions Joshua made**
- **Either hand** triggers a huss. Alternating left-right goes huss-huss-huss. Both hands together count as **one**.
- The 6 huss sounds **play in order**, then loop.
- **The gesture is a flat karate chop** (decided after the first build): fingers together, the hand edge-on, the **pinky edge leading downward**. A palm-down slap or a wave must not count. Detection: `edgeScore` is the downward share of the index-knuckle (5) → pinky-knuckle (17) direction, using aspect-corrected image landmarks with z. A slash fires only if its average score over the slash is ≥ `minEdge` (0.5). The hand box is dashed until the hand is in chop pose, then solid ("chop ready").
- **Fast chops: motion sensing (decided after testing against a real recording).** At real chop speed the hand is a blur, so the landmark tracker loses it mid-chop (and relabels left/right when it comes back). That caught 1 of ~30 chops on the recording. What we do now:
  - The landmark detector follows hands **by position**, not by label, and treats "vanished up high, reappeared well below" as a chop.
  - **Block-matching optical flow** on a 128×72 grayscale copy of each frame (`motion.js`, ~2 ms/frame) fires on a burst of ≥4 blocks moving down fast, near a hand seen up high in the last 700 ms.
  - A chop either one catches counts, and anything within 200 ms counts once. Replay result: **23/30 at default sensitivity, 28/30 at max.**
  - Trade-off: motion sensing can't check hand shape, so a fast downward palm slap from up high can count.
- Look: **"Night town."** It has its own loud identity, with a small credit linking back to jbbru.com.
- Extras: a **rep counter + best score**, a **short how-to + privacy note**, a **link back to jbbru.com**, and a **share/screenshot button**.
- **Toy first (this plan), leaderboard second.** Phase 2 will add 30-second rounds ranked by most hisses, on Cloudflare D1 (recommended: never pauses, same account; Supabase's free tier pauses idle projects). Phase 1 leaves a seam for it but builds no database.

The project folder is an empty git repo (`main`, no commits). Node 24 and ffmpeg are available.

## Approach (my call)
A **static site with no build step**: HTML, CSS and ES modules. **MediaPipe Hand Landmarker** runs in the visitor's browser on the GPU and gives 21 points per hand. **Web Audio** plays sounds with no lag. It deploys as a **Cloudflare Workers static-assets** project, with a custom domain route `huss.jbbru.com`, on the same account as the portfolio. Ruled out: Python/OpenCV (can't be published as a web page), whole-body pose tracking (heavier, and hand boxes are what's wanted), and adding it to the Next.js portfolio (couples a toy to the portfolio's deploys).

## Sound slicing (already analysed)
`~/Downloads/HUSS HUSS HUSS Sound Effect.mp3`: 1.92 s, holding 6 hisses. Cut points come from loudness valleys:
`0.08–0.27, 0.29–0.45, 0.47–0.66, 1.03–1.23, 1.26–1.42, 1.44–1.62` s.
`ffmpeg -i "$SRC" -ss S -to E -af "afade=t=in:d=0.005,afade=t=out:st=(len-0.02):d=0.02" public/sounds/huss-N.mp3`
Keep the original in `assets/source/`. Listen to each with `afplay` and nudge any cut that still has part of a neighbour in it.

## Visual design: "Night town"

**Idea.** The town's skyline glows with party windows: that's everyone out partying. You're the one lit window that's training. Your camera is the hero, framed like a lit window or spotlight. Each slash **stamps** a huge HUSS across it. The boldness goes in one place, **the HUSS stamp**. Everything else stays quiet.

**Colour tokens**
| name | hex | role |
|---|---|---|
| midnight | `#17153A` | page/sky background (violet-navy, not black) |
| block | `#0D0C22` | skyline silhouettes, panels |
| lamp | `#FFF3D9` | body text, camera frame glow |
| sodium | `#FFA62B` | **you**: hand boxes, HUSS stamp, primary button, rep number |
| party-pink | `#FF5DB1` | party windows only (the town) |
| party-cyan | `#4DE3FF` | party windows only, focus ring |

Rule: party colours belong to the town, and sodium belongs to the player. They never swap.

**Type**
- **Bowlby One** (Google Fonts, self-hosted woff2): a chunky, blocky display face, game-like without borrowing Roblox branding. Used only for the HUSS stamp, the rep number and the page title.
- **Instrument Sans** (the portfolio's face, self-hosted): everything else, sentence case. No ALL-CAPS labels, no monospace data labels.
- Scale (ratio about 1.333): 14 / 16 (body, line-height 1.55) / 21 / 28 / 50 / 89. The stamp is sized with `clamp()` to about 40% of the camera width.

**Layout** (left-aligned copy)
```
desktop ≥ 960px
┌────────────────────────────────────────────────────────────┐
│ ▪▫▪ ▫▪▪  ▪▫ ▪▪▫  ▫▪ ▪▫▪▪  ▪▫  ← skyline SVG, windows flicker │
│▐█▌▐██▌▐█▌▐███▌▐█▌▐██▌▐█▌▐█▌▐███▌▐█▌                          │
│ Huss Huss Huss                                             │
│ ┌──────────────────────────────────────┐   Reps            │
│ │ ┌left hand┐            ┌right hand┐  │   47   (Bowlby)   │
│ │ │         │   HUSS!    │          │  │   Best 112        │
│ │ └─────────┘  (stamp)   └──────────┘  │                   │
│ │        camera, mirrored, 16:9        │   Sensitivity ─●─ │
│ └──────────────────────────────────────┘   [Share a shot]  │
│ Everyone in this town is out partying. Except you.         │
│ Stand back so your arms fit. Slash down. Each slash: huss. │
│ Your camera never leaves this device.     made by jbbru ↗  │
└────────────────────────────────────────────────────────────┘
mobile: title → camera (full width, 4:3) → reps row → controls → copy
```
- **Before Start** the camera window shows a lit, empty room with the line "Everyone in this town is out partying. Except you." and a **Start training** button (sodium). Clicking it asks for the camera and unlocks audio.
- **States, written in the interface's voice:** loading the hand tracker ("Warming up…"); camera blocked ("Camera access is off. Allow it in the address bar, then press Start training."); no camera found; no hands in view (a small hint: "Step back until your hands are in the window").

**Motion**
- The skyline windows flicker slowly at random. This is ambient: one subtle loop.
- **On each huss:** a stamp scale-in from 1.4× to 1× with a slight rotation (−6° to 6°, random), a 120 ms frame shake, the hand's box flashing to a thick sodium stroke, the rep number ticking up, and the stamp fading over 500 ms.
- **New best:** the rep number gets a one-off glow.
- `prefers-reduced-motion`: no shake, no flicker. The stamp just appears and fades.

**Self-review against the brief.** I checked the plan against generic defaults. It isn't the near-black + single acid accent look: the sky is a violet-navy night with a two-colour party palette kept separate from the player's sodium. Rounded-card kit: no. The controls sit on one `block` panel, not cards. Hand labels: lower-case "left hand"/"right hand", not all caps. The `↗` appears only on the external jbbru.com link, where it means "leaves the site".

## Files
```
public/index.html         page markup, OG/meta tags (title, description, share image)
public/style.css          tokens as CSS custom properties; responsive; focus-visible rings in party-cyan
public/src/app.js         boot, Start flow, rAF loop, state/UI wiring
public/src/tracker.js     MediaPipe HandLandmarker wrapper → {hands:[{side, points}]}
public/src/slash.js       pure slash detector (no DOM): unit-tested
public/src/audio.js       Web Audio loader + cycling player
public/src/overlay.js     canvas drawing: boxes, points, trails, stamp
public/src/skyline.js     generates the skyline SVG + window flicker
public/src/share.js       share-a-shot composite
public/src/score.js       session reps + best (localStorage `huss.best`); phase-2 seam: onRep/onSessionEnd hooks
public/sounds/huss-1..6.mp3
public/vendor/mediapipe/  pinned @mediapipe/tasks-vision wasm + hand_landmarker.task (self-hosted, so a CDN outage can't break it)
public/fonts/             BowlbyOne, InstrumentSans woff2
public/og.png             1200×630 share card (rendered once from the page)
scripts/vendor.sh         copies mediapipe files from node_modules → public/vendor
test/slash.test.js        node:test
package.json              devDeps: @mediapipe/tasks-vision, wrangler. Scripts: test, dev (wrangler dev), deploy
wrangler.jsonc            name "huss", assets dir ./public, route { pattern: "huss.jbbru.com", custom_domain: true }
README.md
docs/superpowers/specs/2026-12-09-huss-huss-huss-design.md   (this design, committed)
```

## Behaviour

**Tracking** (`tracker.js`): `HandLandmarker` with `runningMode: "VIDEO"`, `numHands: 2`, `delegate: "GPU"` (falls back to CPU). The camera runs at 1280×720 with `facingMode: "user"`. The video is mirrored with CSS, so the handedness labels are flipped to match what the user sees.

**Slash detection** (`slash.js`, `createSlashDetector(config)` → `update(hands, tMs)` → the sides that fired):
- The tracked point is the average of the wrist (0) and middle knuckle (9), in normalized coordinates (y grows downward). Each hand keeps about 300 ms of history.
- **Fires when:** it drops ≥ `minDrop` (0.15) **and** its peak downward speed (smoothed over 3 frames) is ≥ `minSpeed` (1.2 frame-heights/s) **and** `dy > |dx|` **and** the hand is armed.
- **Disarm/re-arm:** after firing, the hand is disarmed until it rises ≥ `rearmRise` (0.08) or `cooldownMs` (350) passes.
- **Pairing:** if the other hand fired within `pairWindowMs` (120), the two count as one huss.
- **When a hand is lost:** its history is cleared and it's set to armed.
- **Sensitivity slider** (0.5–1.5×) scales `minDrop` and `minSpeed`. It's saved in localStorage. Pressing `D` toggles a debug readout.

**Audio** (`audio.js`): the 6 clips are decoded once after the Start click. `playNext()` plays `i % 6` on a fresh `AudioBufferSourceNode`.

**Overlay** (`overlay.js`):
- Each hand gets a box (the bounding box of its 21 points, padded 10%) in sodium, 2 px, with the label "left hand"/"right hand", plus small point dots and a short motion trail.
- When the hand fires: a 6 px stroke for 200 ms, and the HUSS stamp is drawn centred above that box.

**Share a shot** (`share.js`): composites the current video frame + overlay + "47 hisses" + `huss.jbbru.com` into a PNG. It uses `navigator.share({files})` where available, and otherwise downloads the PNG. Nothing is uploaded.

**Privacy:** no analytics, and no network calls after load. The page says "Your camera never leaves this device".

## Non-goals (phase 1)
No leaderboard, rounds or backend (phase 2). No other gestures. No video recording.
**Anti-goal:** if waving, scratching your head or lowering your hands slowly plays a huss, it has failed even if slashes work.

## Risks to flag
- The huss clip is a meme sound from TikTok, and publishing it is the same as any meme soundboard: low risk, but it isn't our audio.
- Mobile Safari: MediaPipe works but is slower. It needs to be usable, not perfect.

## Steps
1. Write the spec doc. Make the first commit on `main` (README + spec). Branch `feat/huss-toy`.
2. Slice the sounds and check them by ear.
3. `slash.js` test-first (`test/slash.test.js`), then `npm test`.
4. Tracker + audio + overlay wiring, then a working toy on `wrangler dev`.
5. Full visual design (tokens, skyline, stamp, states, responsive, reduced motion).
6. Share-a-shot, best score, OG image.
7. Self-critique with Chrome screenshots at desktop and mobile widths, then refine.
8. **Ask Joshua before deploying.** `npx wrangler deploy` attaches `huss.jbbru.com` (needs `wrangler login` on his Cloudflare account).

## Verification
- `npm test`: the slash detector on synthetic paths:
  - a fast downward slash → 1 fire
  - a slow drop → 0
  - a sideways wave → 0
  - an upward move → 0
  - a held, continued slash → 1
  - alternating left/right → 2
  - both hands at once → 1
  - a hand lost mid-slash → 0
- `afplay` each clip: one clean huss, no clicks.
- `npm run dev`, then use Claude in Chrome: the page renders at 1440 and 390 widths, the idle/loading/blocked states look right, there are no console errors, and the hand tracker loads from `/vendor`. Keyboard: Tab reaches Start, the slider and Share, with visible focus rings.
- **Joshua's live test on the M1:** the boxes follow both hands, each slash plays one huss cycling 1→6, the non-slash moves stay silent, the reps and best update, and the share image looks right. Tune the defaults from his feedback.
- After deploy: https://huss.jbbru.com loads over HTTPS and the camera prompt appears.
