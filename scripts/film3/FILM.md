# Film 3: the Econ Studio 1.0.0 promo (k-0860)

One story, two cuts, built on film 2's engine (a copy, not a second timeline inside film 2):

| Cut | Size, rate | Length | Where it goes |
|---|---|---|---|
| **Hero** | 1920×1080, 60 fps | 88.4 s (bars 0–47.5 of the track) | the master (YouTube, the site) |
| **Reels** | 1080×1920, 30 fps | 48.4 s (bars 14–40) | Instagram, through /reels, on the user's word only |

The Reels cut is 48.4 s, not the 44 s the plan named: the track's second lift (the title) falls 40.9 s into a window that starts on the
hook's bar, and the title and the end line need about 7.4 s after it. 44 s would mean dropping an act (without R5 it is 42.8 s); the
user decides.

**Status (stage 3, the real runs and the final cut).** The track is **Digital Clouds** (Mixkit, 129 BPM, C minor; the user's pick, u-lc2x), the sound kit is
in its key, and every act of both cuts is built: the cold open, the build, the ask, the breath, R1 to R5, the title and the end card. The five R-takes
are **real ✦ Write runs** of the Editor of `develop` (db66cc21, as a release-flag build) against the dev Mentor: 96.5 dev credits in all, every call in
the ledger `Outbox/k-0860/credits-ledger.jsonl` (§ 6). The user approved the stage-2 stills and asked for the final cut: both finals are rendered
(`npm run film3`; `render.mjs --cut=reels --final`) and checked (`tools/output-check.mjs`, § 8). **Nothing is posted, scheduled or uploaded.**
The plan, the music shortlists and the test captures are in `Outbox/k-0860/` (outside the public repo); this file is the engineer's bible.

## 1. The spine

Film 2's spine, turned toward the AI: the blue equilibrium dot carries every cut. **Pain** (a Sunday night, "Forty questions due
Monday") → **the ask** (the dot becomes ✦; a sentence typed into the chat box; "What if you just asked") → **the lift** (the music
arrives and the first draft lands on the downbeat) → five reveals (R1 describe a question and Accept; R2 long questions with their
marking schemes; R3 wording that reads like the exam; R4 diagrams, the answer drawn on the same axes; R5 a new explanation in
one tap) → **title** ("Econ Studio 1.0") → **end card** (a real Word file, "Less formatting / More teaching", then the line
**AI is now in the editor** and the trial line).

Rules that do not bend: text only, no voice; an English headline with a small 中文 line (the user's choice (a)); "AI" stays English
inside the Chinese; **no web address and no "link in bio" anywhere on screen** (the doctor checks); no third-party model names;
the real app only, no fake UI; the AI in the takes is the real ✦ Write on the dev Mentor (`capture/ai-relay.mjs`: dev credits only, the
answers kept in `capture/fixtures/` for a free replay). The app's own model-name label ("Gemini …" in the menu footer) is swapped to
"default model" in every take, so no third-party model name reaches the screen.

## 2. The look: inherited from film 2

Desk `#D2CDC2`, cream `#F1ECE3`, ink `#2A2620`, the blue dot `#1E7FD4`; Newsreader (serif headline), Inter (the app and labels),
PingFang HK for 中文; the camera grammar (`stage/lib/camera.js`: WIDE / MEDIUM / CLOSE, a cut always changes the shot size, one move
per shot); no bloom, no lens flare, no glass; `update(t)` is a pure function of time; assets are loaded by registry id; two UI
states are never crossfaded. Film 2's `FILM.md` explains each rule; it is not repeated here.

**New in film 3:** a cut switch (`?cut=hero|reels`, `render.mjs --cut=`), the portrait layout `lib/layout.js` PORTRAIT, the caption preset
`lib/type.js` CAPTION (with `wrapW` and `balance`), the keyframe card camera `lib/cardcam.js`, `PlaceholderClip` (a clip that
is not in the store yet draws as a labelled panel; `film.missing()`), the scenes `cold`, `build`, `reveal` (ask, breath, r1, the Reels hook),
`r2`–`r5`, `title`, `end` (+ the `stub` scene for a work in progress), `lib/cues.js` (`cueOr`, `cutOf`), `lib/win.js` (`docWindow`: a generic
document window, no word-processor branding), `lib/hit.js` (`shockRing`, `beatMark`), and a final-video guard in `render.mjs`.

## 3. The timeline: bars of the track

`timeline.mjs` writes every act as a **track bar** (`bar:`, counted from the track's first downbeat; 0.5 is the half-bar line) and turns bars
into film seconds. A cut's `offset` (`music.mjs`) is the track second its film second 0 sits on, always a bar line, so both cuts name the same
bar for the same musical event (R1 is bar 16 in the hero and in the Reels cut). `buildCut()` checks the bars: the first act on the window's first
bar, bars strictly increasing on beat 1 or 3, the cut ending after its last act starts.

The track, **Digital Clouds** (Mixkit id 175, 1:41, 129.005 BPM, C minor; its licence asks for no credit): BAR 1.8604 s, BEAT 0.4651 s, the first
downbeat at 0.153 s, so bar k starts at 0.153 + k × 1.8604 s. Its structure sets the beats of the story: the groove to bar 16; **the lift at bar 16**
(29.9 s: the first draft lands); a step down at 24; an extra hit at 28; the breakdown at 32 (59.7 s); **the second lift at bar 36** (67.1 s: the
title); a dip at 40 (the end card); steady to 47; thinner 48–50; the last hit at bar 51. The hero plays from bar 0 and fades out at bar 47.5
(88.4 s); the Reels cut starts at bar 14 (track 26.2 s) and ends at bar 40. The grid comes from signal analysis (about 4 ms) and **nobody has
listened to its bar phase yet**: the user confirms it by ear on the first preview with sound.

**To swap the track** edit `music.mjs` (slug, `audio`, `grid`, each cut's `offset` and `liftBar`), rewrite the acts' bars from the new grid, then:

1. `node scripts/film3/tools/beatgrid.mjs` (the verified grid copy `beatgrid.<slug>.json`),
2. `python3 -I scripts/film3/audio/kit/harmony.py scripts/film3/beatgrid.<slug>.json <track.norm.wav>` (the kit's key and chords: `audio/kit/harmony.json`; numpy only),
3. `npm run film3:audio` (sfx, mix, verify), then `npm run film3:doctor`.

## 4. The scenes

Hero 88.4 s, Reels 48.4 s. `module` = `stage/scenes/<module>.js`; bars are the track's, seconds are film seconds.

| Act | Hero bars (s) | Reels bars (s) | Module | What the viewer sees | Footage |
|---|---|---|---|---|---|
| `cold` / `hook` | 0–5 (0–9.3) | hook 14–15 (0–1.9) | cold / reveal | hero: a flat desk seen from above, one blank page with a caret, a pile that grows by a page on every beat, "Forty questions due Monday"; on beat 18 the desk closes into the blue dot. Reels: the same line over the request being typed, a kit hit on frame 0 | a flat illustration, no UI (hero); the R1 clip (Reels) |
| `build` | 5–12 (9.3–22.3) | | build | the dot rests and ticks on every beat; on each bar line one glimpse of a reveal opens from it as a circular iris (R2, R3, R4 twice, R5); the last bar is the cream and the dot again | one-bar crops of the four new clips |
| `ask` | 12–14 (22.3–26.0) | | reveal | the dot flies into the ✦ chip and its menu opens on "Write with AI…" (CLOSE, then MEDIUM under "What if you just asked") | the R1 clip |
| `breath` | 14–16 (26.0–29.8) | 15–16 (1.9–3.7) | reveal | "What if you just asked": the request typed, Send, "Working…" | the R1 clip |
| `r1` | 16–20 (29.8–37.2) | 16–20 (3.7–11.2) | reveal | **the lift**: the draft lands on bar 16, Accept, the question on the page. Hero: "Describe a question, get a draft", then "Nothing changes until you accept"; Reels: the second only | `ai-write-mc` |
| `r2` | 20–24 (37.2–44.7) | 20–24 (11.2–18.6) | r2 | long questions with their marking schemes: the request, "Working…", the proposal, Accept | `ai-write-lq` |
| `r3` | 24–28 (44.7–52.1) | 24–28 (18.6–26.0) | r3 | wording that reads like the exam: ✦ AI → Improve wording, marks on the page, the card with the words out and in, Accept all | `ai-wording` |
| `r4` | 28–33 (52.1–61.4) | 28–33 (26.0–35.3) | r4 | diagrams drawn for you; then the answer drawn on the same axes | `ai-diagram` |
| `r5` | 33–36 (61.4–67.0) | 33–36 (35.3–40.9) | r5 | a new explanation in one tap, Accept, the credits chip | `ai-explain` |
| `title` | 36–40 (67.0–74.4) | 36–38 (40.9–44.7) | title | "Econ Studio 1.0": the mark, the "1.0" stamped on the second lift | film 2's mark, rebuilt |
| `end` | 40–47.5 (74.4–88.4) | 38–40 (44.7–48.4) | end | hero: a real export in a generic document window, "Less formatting / More teaching", it folds into the mark, **AI is now in the editor**, the trial line, a fade. Reels: the mark, the end line, the trial line | `export-page-1/-2` |

**Handoffs.** The lift is one cue, `r1.lift` (bar 16), and one clip moment, `reply` (`assets.mjs`): `reveal` plays the R1 clip so that its reply lands
exactly on the lift. Each of r2 to r5 does the same on its own cue `<act>.reply` (a bar after the act's cut: the beat) and plays the clip 1:1
from there, so what the viewer sees follows the footage. Every act boundary is a cut on a bar line and the hero's shot size changes across it
(MEDIUM and CLOSE alternate; the doctor's shot budget wants MEDIUM ≤ 35 % and CLOSE ≥ 25 % of the film, today 34 % and 27 %). The blue dot
carries the spine: it lands at the end of `cold` (36 px at the frame's centre), ticks on the beat through `build`, flies to the ✦ chip in `ask`,
and the title's mark is its last form. Each Reels act sets its card camera's keys in clip seconds (`REELS_KEYS` in its scene file).

## 5. The copy deck

`timeline.mjs` `COPY`, English + 中文 for every line, one key per line, keyed by the act that shows it (`hook` and `cold` share the pain line).
Rules (the doctor enforces them): no line ends in `, . ， 。 ; ；`; no web address; "AI" in English; app terms as the app says
them (點數 = credits). Decided by the user (u-yk0v): the end card is option **A**, "AI is now in the editor" / 「AI 現已加入編輯器」;
the trial line stays without its number, "New accounts get free trial credits" / 「新帳戶可獲免費試用點數」 (optional in the Reels if it does not
fit 3 s); the Reels end line = the end card's words. `r1.sub` ("In English and 中文 together") is defined but not shown: R1 is the English-only take the user
approved, while R2 to R5 are bilingual (re-recording R1 bilingual would switch it on; the user's call). An optional line for R5 ("The cost is always on
screen" / 「點數用量一目了然」) is not adopted. The full wording and the options considered: `Outbox/k-0860/PLAN.md` § 5.

## 6. Assets

The store is `demo-media/film-promo/` in the **main checkout** (git-ignored, shared by every worktree): `assets/clips/<id>.json` +
`assets/clips/<id>/NNNNN.jpg`. `FILM_MEDIA` moves the whole store, `FILM_STORE` only the footage, `FILM_OUT` every output.
Scenes load by registry id (`assets.mjs`); a clip carries `moments` (clip seconds) that the scenes and the timeline anchor to.

| Asset | Status |
|---|---|
| `ai-write-mc` (R1) | one real call (`rewrite`, 11.05 credits): a rice MC, a combination of statements, English only; 1021 frames, 17.0 s at 60 fps, 1440×900 CSS at 2×. The frames up to the reply are the stage-1 take the user approved; the proposal dwells 3.7 s before Accept and the new question stays 3.9 s |
| `ai-write-lq` (R2) | one real call (`rewrite`, 13.11 credits) on a one-question paper: a 6-mark rent-ceiling question, parts (a) 1, (b) 3 and (c) 2 marks, with bilingual marking points; 943 frames, 15.7 s. A replay with `--show-balance`: the credits chip reads 572 (where R1 leaves it; the recording itself was made later, at 500) |
| `ai-wording` (R3) | one real call (`polish`, 9.39 credits): 660 frames, 11 s: ✦ AI → Improve wording, the card with three suggestions and their reasons, Accept all |
| `ai-diagram` (R4) | two real calls (`studio.diagram` 36.14 and `diagram.answer` 10.48 credits): 650 frames, 10.8 s: Make diagrams, Accept, "✦ Draw on the diagram", the answer on the same axes |
| `ai-explain` (R5) | one real call (`answers`, 4.12 credits): 376 frames, 6.3 s: New explanation, Accept, the credits chip |
| `export-page-1`, `export-page-2` (images, `end`) | the two pages of the app's own .docx export of a made-up "S4 Elasticity quiz" (the exporter in a real Chrome, then LibreOffice to PDF to PNG, A4 1654×2339): nothing is drawn by hand |
| a flat desk illustration (`cold`) | drawn in `scenes/cold.js`, no UI |
| not built, not needed | `ai-refs`, `ai-answer-draw`, `ai-recreate`, `credits-chip` as separate clips: the answer-drawing step is in `ai-diagram`, the credits chip at the end of `ai-explain` |

A **real take** is the real app (a release-flag build of develop db66cc21; `FILM_APP=` names its worktree) in a real Chrome in virtual time. The page talks only to
`https://dseconmentor.com`, which the harness answers in the browser's route: the ✦ call goes **once** to the dev Mentor on this machine (`capture/ai-relay.mjs`,
`--ai=live`; the dev token stays in Node, never in the page, a fixture, a clip or a log), the model's name is neutralised (`mentor-film`) and the answer is kept in
`capture/fixtures/<job>.json`. `--ai=replay` serves those answers for free (`--ai=stand-in`, the default, is the made-up answer of a dry run). Guards: a local server only,
`--max-calls` 4 and `--max-credits` 60 per take, `--budget` 400 over the ledger, no second live take of a job without `--again`; `relay.leaks` must be 0. **Waiting is
composed**: the held request is released on a frame count, so "Working…" shows for 1.2–1.5 s where the calls took 5.8–11.8 s. The credits chip is the dev account's real
balance (583 → 572 in R1, 572 in R2, 560 in R3, 551 → 515 → 504 in R4, 504 → 500 in R5). `standIn: true` in `assets.mjs` marks a take with made-up answers: none has it now, the doctor warns about it
and `render.mjs` refuses a FINAL video while one exists.
The captures: `capture/ai-write-mc.mjs`, `ai-write-lq.mjs`, `ai-wording.mjs`, `ai-diagram.mjs`, `ai-explain.mjs` (shared harness `capture/common.mjs`, the AI's source
`ai-relay.mjs`), `export-page.mjs`; each prints its usage in its header and `--out` keeps the take in scratch until it is copied into the store.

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
- **Camera:** `lib/cardcam.js` keys in clip coordinates (`REELS_KEYS` in `scenes/reveal.js`, `r2.js` to `r5.js`), smootherstep, the zoom eased in log space,
  clamped so the source always covers the card. A hold is placed so no line of text is cut by the card's left edge; a long line may run on past the right edge.
- **Hook:** movement on frame 0, the pain line readable by frame 6 (here: already up), a kit hit on frame 0 (the cue `hook.hit`).

## 8. What is placeholder, and what waits

- **Nobody has listened.** The bar phase of the track's grid, the mix levels, the dip before each lift and every sound on its cue are measured
  (`npm run film3:audio` prints loudness, true peak and cue offsets; both mixes pass: hero −16 LUFS, Reels −15, true peak ≤ −1 dBTP) but unheard.
  The hero's end is a fade at bar 47.5, mid-track.
- **The takes are real, the waiting is composed** (§ 6): "Working…" lasts 1.2–1.5 s on screen, the calls took 5.8–11.8 s. The credits chip is the dev
  account's balance; R2's take is a replay with `--show-balance=572.891` so the numbers follow on (R1 leaves 572), the recording itself was at 500.
  A real answer is longer than a made-up one, so the framing was retuned to the real cards: R1's Reels keys, R2's result window, page view and build
  glimpse, R5's glimpse.
- **Release switches.** The takes come from a release-flag build (`NEXT_PUBLIC_RELEASE_BUILD=1`) of develop db66cc21, after k-0827 and the k-0859 flip (the four AI
  gates true; a reveal whose switch stays off is cut). Each take's screen text is checked for "develop", "trial kit", "cloud" and third-party model names
  (all empty). `HOSTED_AI` is re-checked on release day; the trial line and the credits chip are cut if it is not on.
- **A FINAL render is refused** while a registered clip is a stand-in (none is now), a clip is missing or the music is a placeholder (`--allow-placeholders`
  overrides; never for a release). `tools/output-check.mjs <video> --cut=hero|reels` checks a finished file: streams, size, frame rate, lengths, A/V start and
  end within 50 ms, a clean decode, no black gap of 0.3 s or more, loudness and true peak.
- **For the user to decide:** the Reels length (48.4 s, see the top) and whether R1 is re-recorded bilingual. Both finals keep R5 and an English-only R1, as approved.
- **Nothing is posted, scheduled or uploaded** at any stage without the user's word.

## 9. Commands

```
npm run film3:doctor              both cuts: timeline, copy, assets, audio, stage (text fit, type rules, shots); --cut=reels, --skip-stage
npm run film3:stills              preview stills every second (hero); add --cut=reels, --at=<s,s,…>, --scene=<id>
node scripts/film3/render.mjs --cut=reels --at=0.3,4.9,7.0     portrait stills (full size)
node scripts/film3/render.mjs --preview [--cut=reels]          a half-size preview video of a cut (--scene=<id> for one act)
npm run film3                     the FINAL hero (refused while a clip is missing, a take is a stand-in or the music is a placeholder); npm run film3 -- --cut=reels for the Reels
node scripts/film3/tools/output-check.mjs <video> --cut=hero|reels    check a finished file (streams, lengths, A/V sync, decode, black frames, loudness)
npm run film3:audio               the kit (sfx.mjs --fetch), the mixes (mix.mjs: hero and Reels), then verify.mjs
FILM_OUT=/tmp/x node scripts/film3/render.mjs …                move every output; FILM_MEDIA / FILM_STORE move the stores
FILM_APP=<a release-flag build's worktree> node scripts/film3/capture/<job>.mjs --out=/tmp/x --ai=replay|live|stand-in    record a take again (live = dev credits, see the ledger); the header says how to copy it into the store
```
