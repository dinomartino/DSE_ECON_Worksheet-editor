# Film 3: the Econ Studio 1.0.0 promo (k-0860)

One story, two cuts, built on film 2's engine (a copy, not a second timeline inside film 2):

| Cut | Size, rate | Length | Where it goes |
|---|---|---|---|
| **Hero** | 1920×1080, 60 fps | 88 s | the master (YouTube, the site) |
| **Reels** | 1080×1920, 30 fps | 44 s | Instagram, through /reels, on the user's word only |

**Status (stage 2, the track-independent slice).** The engine, both cuts' timelines, the copy, the first real scene
(`reveal`) and the Reels card layout exist and render as stills. **Nothing is rendered for release and nothing is posted.**
Everything that waits is in § 8. The plan, the music shortlists and the test captures are in `Outbox/k-0860/` (outside the
public repo); this file is the engineer's bible.

## 1. The spine

Film 2's spine, turned toward the AI: the blue equilibrium dot carries every cut. **Pain** (a Sunday night, "Forty questions due
Monday") → **the ask** (the dot becomes ✦; a sentence typed into the chat box; "What if you just asked") → **the lift** (the music
arrives and the first draft lands on the downbeat) → five reveals (R1 describe a question and Accept; R2 long questions with their
marking schemes; R3 wording that reads like the exam; R4 diagrams, the answer drawn on the same axes; R5 a new explanation in
one tap) → **title** ("Econ Studio 1.0") → **end card** (a real Word file, "Less formatting / More teaching", then the line
**AI is now in the editor** and the trial line).

Rules that do not bend: text only, no voice; an English headline with a small 中文 line (the user's choice (a)); "AI" stays English
inside the Chinese; **no web address and no "link in bio" anywhere on screen** (the doctor checks); no third-party model names;
the real app only, no fake UI; the AI in a capture is a stand-in on a frame count (`capture/ai-proof.mjs`), the real runs
come in stage 3.

## 2. The look: inherited from film 2

Desk `#D2CDC2`, cream `#F1ECE3`, ink `#2A2620`, the blue dot `#1E7FD4`; Newsreader (serif headline), Inter (the app and labels),
PingFang HK for 中文; the camera grammar (`stage/lib/camera.js`: WIDE / MEDIUM / CLOSE, a cut always changes the shot size, one move
per shot); no bloom, no lens flare, no glass; `update(t)` is a pure function of time; assets are loaded by registry id; two UI
states are never crossfaded. Film 2's `FILM.md` explains each rule; it is not repeated here.

**New in film 3:** a cut switch (`?cut=hero|reels`, `render.mjs --cut=`), the portrait layout `lib/layout.js` PORTRAIT, the caption preset
`lib/type.js` CAPTION (with `wrapW` and `balance`), the keyframe card camera `lib/cardcam.js`, `PlaceholderClip` (a clip that
is not in the store yet draws as a labelled panel; `film.missing()`), the `stub` scene, the `reveal` scene, a final-video guard in `render.mjs`.

## 3. The timeline: target seconds, snapped to bars

`timeline.mjs` holds each cut's storyboard as **target seconds** (hero 0 / 12 / 28 / 32 / 36 …) and snaps every act start to the
bar line nearest `lift + (target − liftAt)` with `snapToBars()`, the one place seconds become bars. The acts therefore move with the
lift. **To swap the track edit `music.mjs` only** (slug, `audio`, `grid`, each cut's `offset` and `liftBar`), then:

1. `node scripts/film3/tools/beatgrid.mjs` (the verified grid copy `beatgrid.<slug>.json`),
2. `python3 -I scripts/film3/audio/kit/harmony.py scripts/film3/beatgrid.<slug>.json <track.norm.wav>` (the kit's key and chords; needs librosa, not on Zo),
3. `npm run film3:doctor`.

Today `MUSIC.placeholder` is true: 100 BPM, 2.4 s bars, a lift at film 36 s (hero) and 4.8 s (Reels), no audio file. On these bars
every act lands within 0.8 s of its target; a real grid changes the numbers and nothing else.

## 4. The scenes

Hero (88 s target, 87.6 s on the placeholder grid) and Reels (44 s target, 44.4 s). `module` = `stage/scenes/<module>.js`.

| Act | Hero target | Reels target | Module | What the viewer sees | Footage | Built |
|---|---|---|---|---|---|---|
| `cold` / `hook` | 0 | 0 | stub / reveal | hero: a flat page, a blinking caret, the pile of blank pages, "Forty questions due Monday". Reels: the same line over the request being typed, a kit hit on frame 0 | new flat illustration (hero); the AI clip (Reels) | Reels hook; hero stub |
| `build` | 12 | | stub | the dot lands in the page; one 3 s glimpse per bar of each reveal, cut on the beat | 3 s crops of the stage-3 clips | stub |
| `ask` | 28 | | stub | the dot becomes ✦; the composer opens | the AI clip, `pane` → `composer` | stub |
| `breath` | 32 | 2 | reveal | "What if you just asked": the request typed, Send, "Working…" | the AI clip | yes (both) |
| `r1` | 36 | 4.8 | reveal | **the lift**: the draft lands, Accept, the question on the page. Hero: "Describe a question, get a draft", then "Nothing changes until you accept". Reels: "Nothing changes until you accept" | the AI clip | yes (both) |
| `r2` | 44 | 8 | stub | long questions with their marking schemes | `ai-write-lq` | stub |
| `r3` | 52 | 16 | stub | wording that reads like the exam | `ai-wording` | stub |
| `r4` | 60 | 24 | stub | diagrams; the answer drawn on the same axes | `ai-diagram`, `ai-answer-draw` | stub |
| `r5` | 68 | 32 | stub | a new explanation in one tap; the credits chip | `ai-explain`, `credits-chip` | stub |
| `title` | 76 | 36 | stub | "Econ Studio 1.0" on the last full-power hit; the dot lands as the mark | film 2's `mark`, rebuilt | stub |
| `end` | 80 | 40 | stub | hero: a real Word file, "Less formatting / More teaching", **AI is now in the editor**, the trial line. Reels: the end line, the same words | film 2's `everywhere` and `end`, rebuilt | stub (already shows the final words) |

**Handoffs.** The lift is one cue, `r1.lift` (`bar(liftBar)`), and one clip moment, `reply` (`assets.mjs`): `reveal` plays the clip so that the
reply lands exactly on the lift, so the acts before it see the typing and Send, the acts after it Accept. `breath` → `r1` is a
cut on the bar line (the hero shot sizes alternate MEDIUM / CLOSE / MEDIUM across it). `ask` is the dot becoming ✦ and opens
onto the clip's `pane` moment; `title` follows R5 on a hit. A `stub` act shows its real copy on cream with a PLACEHOLDER eyebrow, so a
whole-film render already has the real timing and words.

## 5. The copy deck

`timeline.mjs` `COPY`, English + 中文 for every line, one key per line, keyed by the act that shows it (`hook` and `cold` share the pain line).
Rules (the doctor enforces them): no line ends in `, . ， 。 ; ；`; no web address; "AI" in English; app terms as the app says
them (點數 = credits). Decided by the user (u-yk0v): the end card is option **A**, "AI is now in the editor" / 「AI 現已加入編輯器」;
the trial line stays without its number, "New accounts get free trial credits" / 「新帳戶可獲免費試用點數」 (optional in the Reels if it does not
fit 3 s); the Reels end line = the end card's words. `r1.sub` ("In English and 中文 together") waits for a bilingual take (§ 8).
The full wording and the options considered: `Outbox/k-0860/PLAN.md` § 5.

## 6. Assets

The store is `demo-media/film-promo/` in the **main checkout** (git-ignored, shared by every worktree): `assets/clips/<id>.json` +
`assets/clips/<id>/NNNNN.jpg`. `FILM_MEDIA` moves the whole store, `FILM_STORE` only the footage, `FILM_OUT` every output.
Scenes load by registry id (`assets.mjs`); a clip carries `moments` (clip seconds) that the scenes and the timeline anchor to.

| Asset | Status |
|---|---|
| `ai-write-mc` | **in the store**: the stage-1 proof take (758 frames, 12.63 s at 60 fps, 1440×900 CSS at 2×; made-up content). Only 3.25 s of footage after the reply |
| `ai-write-lq`, `ai-refs`, `ai-wording`, `ai-diagram`, `ai-answer-draw`, `ai-recreate`, `ai-explain` (Harder / Easier), `credits-chip` | stage 3, from the release build |
| 3 re-captures: the export (Word file), teacher answers, the marking scheme | stage 3 |
| a flat page illustration for `cold` | new, no fake UI |
| reuse from film 2 | the stage engine, camera, layout, type presets, tools and sound kit (copied); `mark` becomes `title` (+ "1.0"); `everywhere` the end-card coda; `end`; `draw`'s look carries R4. Dropped: `write`, `papers`, `bank`, `open` (rebuilt as `cold`) |

## 7. The Reels layout (card on the desk)

1080×1920 design px, from the vertical prototype (`Outbox/k-0860/tools/reels_reframe.py`) and measured on the AI clip; the numbers live in `lib/layout.js`
PORTRAIT and `lib/type.js` CAPTION:

- **Desk** `#D2CDC2` fills the frame; **one rounded card** x 40–960, y 285–1190 (920×905, radius 38) shows one crop of the app at a time.
- **Captions** in the band under the card, centred on x 486 (the middle of x 65–907), y 1330: English serif 64 px on at most two
  lines of about 20 characters (balanced breaks), 中文 46 px on one line of at most 18 characters; each held at least 1.8 s; never over the UI.
- **Safe area (a working rule from third-party figures, not Meta's page):** top 270 px and bottom 460 px clear, nothing to read right of x 907
  between y 1000 and 1460 (the like / comment / share column), 65 px at the sides; Send, Accept and tags stay left of x 890.
- **Legibility:** the app's text is 12–14 px, so the zoom is at least ×2.3 for anything the viewer must read in the chat, menu and
  proposal and ×2.0 for the page's text; ×1.45–1.55 is for a picture to look at.
- **Camera:** `lib/cardcam.js` keys in clip coordinates (`scenes/reveal.js` REELS_KEYS), smootherstep, the zoom eased in log space,
  clamped so the source always covers the card.
- **Hook:** movement on frame 0, the pain line readable by frame 6 (here: already up), a kit hit on frame 0 (the cue `hook.hit`).

## 8. What is placeholder, and what waits

- **The track** (the user has not chosen; `Outbox/k-0860/music-v3/`): `music.mjs`, the beat grid, `harmony.json` (a placeholder in D major), each
  cut's `offset` and `liftBar`, the audio mix. Until then renders are silent and `render.mjs` refuses a final video. `audio/sfx.mjs` and
  `audio/mix.mjs` read the hero's timeline only: the Reels sound (its own window of the track, −15 LUFS) is built with the track.
- **k-0827** (✦ Write one chat, in progress): the real AI runs and every final capture. Footage taken before it settles can go stale; a
  capture is a script, so a stale clip is one re-run plus a check of the clip's `moments`.
- **k-0859** (the AI flip, four switches: `OWN_KEY_AI_ENABLED`, `studioDefaultOn`, `RECREATE_AVAILABLE`, `MCP_ENABLED` not shown): a reveal
  whose switch stays off is cut. The final capture uses the release build (`NEXT_PUBLIC_RELEASE_BUILD=1`) and is checked for the words "develop",
  "trial kit" and "cloud" on screen. `HOSTED_AI` is re-checked on render day; the trial line and the credits chip are cut if it is not on.
- **Footage the proof take cannot give** (record these in stage 3): a **proposal dwell of at least 3.5 s** before Accept (today 1.8 s), so the hero's
  "Describe a question, get a draft" and "Nothing changes until you accept" can each sit over the proposal; a **tail of at least 5 s** after the reply
  (today 3.25 s; the hero `r1` holds and drifts the last frame for the rest); a **bilingual request** for `r1.sub`.
- **Stubs:** every act marked "stub" in § 4. **Reels output checks** (decodes, no black gap of 0.3 s or more, H.264 + AAC, A/V start and end within 50 ms)
  are not built: there is no video yet to check.
- **Nothing is posted, scheduled or uploaded** at any stage without the user's word.

## 9. Commands

```
npm run film3:doctor              both cuts: timeline, copy, assets, audio, stage (text fit, type rules, shots); --cut=reels, --skip-stage
npm run film3:stills              preview stills every second (hero); add --cut=reels, --at=<s,s,…>, --scene=<id>
node scripts/film3/render.mjs --cut=reels --at=0.3,4.9,7.0     portrait stills (full size)
node scripts/film3/render.mjs --preview --scene=r1             a half-size video of one act (add --allow-placeholders for a FINAL one)
npm run film3                     the FINAL hero (refused while a clip is missing or the music is the placeholder)
npm run film3:audio               sfx + mix + verify (needs the real track)
FILM_OUT=/tmp/x node scripts/film3/render.mjs …                move every output; FILM_MEDIA / FILM_STORE move the stores
node scripts/film3/capture/ai-proof.mjs --out=/tmp/x           record the AI clip again (a develop build in out/ first); writes take1.json beside take1/
```
