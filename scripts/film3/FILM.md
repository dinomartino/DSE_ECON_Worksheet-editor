# Film 3: the Econ Studio 1.0.0 promo (k-0860), v3 "the teacher demo" on chat v2

One story, two cuts, built on film 2's engine (a copy, not a second timeline inside film 2):

| Cut | Size, rate | Length | Where it goes |
|---|---|---|---|
| **Hero** | 1920×1080, 60 fps | 88.4 s (bars 0–47.5 of the track) | the master (YouTube, the site) |
| **Reels** | 1080×1920, 30 fps | 57.7 s (bars 9–40) | Instagram, through /reels, on the user's word only |

**Status (v2).** The first cut of this film (v1: a montage of five AI "reveals", finals at `6c1168eb`) was rejected by the user as pointless:
it showed features, not the job. **v2 is one real job from start to finish in one chat**: a teacher is one question short for Monday's quiz,
says what they need in plain words, points at a real past paper question to write like, gets a draft, accepts it, asks for a change, adds a long
question with its marking scheme and exports the quiz to Word. Every footage act is the real app on three real takes against the dev Mentor
(§ 6): **60.9 dev credits** of the 150 the user capped for all of v2, every call in `Outbox/k-0860/v2/credits-ledger-v2.jsonl`. The user
approved the plan (`Outbox/k-0860/v2/STORYBOARD.md`, "All as recommended" on its 8 decisions, 2026-12-12). Both finals are rendered and checked
(§ 8). **Nothing is posted, scheduled or uploaded.** The plan, its 13 stills and the music shortlists are in `Outbox/k-0860/` (outside the public
repo); this file is the engineer's bible.

**Status (v3, 2026-12-14).** The user asked for the same film on the new ✦ chat (k-0876 chat v2; u-ny8f, u-mvny, u-gahn "go straight
to filming"). **v3 = v2 with the chat shots replaced**: same story, music, bars, lifts, captions' look, title and end card. New: the one chat
opens (`open`), the AI reads the request and shows a **plan card with Go and the cost** (new act `plan`, bars 9.5–12, the picker 2.5 s shorter),
"Used n credits" after the draft, "make Q2 harder" **typed in the same chat** (its plan shows under the box before Send), and the long question
**asked in the same chat** (Auto reads LQ from the words). Takes `v3-write` / `v3-long` / `v3-export` on a release-flag build of develop 8c13046e:
**73.7 dev credits** of 150, ledger `Outbox/k-0860/v3/credits-ledger-v3.jsonl`. Shot list `Outbox/k-0860/v3/STORYBOARD.md`; finals
`Outbox/k-0860/v3/final/`. The v2 rows below say `v2-*` where v3 uses the matching `v3-*` take; § 6 lists both.

## 1. The spine

**Pain** ("Monday's quiz needs one more question": the real editor, one question on the paper) → **open ✦ Write** → **say it** (the request
typed in plain words) → **point at a real HKDSE question** (+ Reference → Market and Price → Price Ceiling → HKDSE 2018 Paper 1 Q18) → **Send**
(the Studio's steps) → **the lift** (the draft lands in HKDSE format, on the music's lift) → **Accept** ("Nothing changes until you accept") →
**ask for a change** (✦ AI → Write with AI… → Harder; only the changes show; Accept) → **a long question** (a new chat, Question type LQ, a real
HKDSE long question to write like, the AI's own marking scheme, Accept) → **Export to Word** → **the second lift** (the Word file the app made:
"Monday's quiz, done") → **title** ("Econ Studio 1.0") → **end card** ("AI is now in the editor", the trial line).

Rules that do not bend: text only, no voice; an English headline with a small 中文 line (the user's choice (a)); "AI" stays English inside the
Chinese; **no web address and no "link in bio" anywhere on screen** (the doctor checks); no third-party model names; the real app only, no fake UI.
**HKEAA's marking scheme is never legible in any frame** (the user's decision 4): a past paper *question* may be read, its blue marking scheme not
(the harness takes it out as the picker draws it, `capture/common.mjs`); the AI's own scheme in its draft card, which says on its face that it is
the AI's and not HKEAA's, may be shown. **Only claims the app keeps**: "HKDSE format is built in" and "Written like real HKDSE long questions" are the
app's own words for what it does (the Studio follows the real questions it was pointed at and picked); nothing says the long-question writing skill
checks the draft, nothing says "instantly", and no caption names a duration or a number of minutes saved.

## 2. The look: inherited from film 2

Desk `#D2CDC2`, cream `#F1ECE3`, ink `#2A2620`, the blue dot `#1E7FD4`; Newsreader (serif headline), Inter (the app and labels), PingFang HK for
中文; the camera grammar (`stage/lib/camera.js`: WIDE / MEDIUM / CLOSE, a cut always changes the shot size, one move per shot); no bloom, no lens
flare, no glass; `update(t)` is a pure function of time; assets are loaded by registry id; two UI states are never crossfaded. Film 2's `FILM.md`
explains each rule; it is not repeated here.

**v2's look (approved in the stills): every footage act is a MEDIUM card of the real app under a serif HEADLINE with a small 中文 line.** The doctor's
hero shot budget (CLOSE ≥ 25 %, MEDIUM ≤ 35 %) is a warning by design here: the film is caption-led and shows the real UI at readable size.

**What v2 adds** (film 3's earlier additions: the cut switch `?cut=hero|reels` / `render.mjs --cut=`, `lib/layout.js` PORTRAIT, the CAPTION preset in
`lib/type.js`, `lib/cardcam.js`, `PlaceholderClip`, `lib/win.js`): the scene **`demo`** (one module for every footage act in both cuts: the hero's camera
shots and headlines, the Reels card camera and captions, a take's marks as the anchors); the scene **`pages`** (the Word page in a generic document window);
`chain: true` shots in `lib/camera.js` (a shot that follows the previous one without a size change); `title.js` / `end.js` take `params.centreY`
(480: the end card's trial line clears the title-safe area and the title-to-end cut does not pop).

## 3. The timeline: bars of the track

`timeline.mjs` writes every act as a **track bar** (`bar:`, counted from the track's first downbeat; 0.5 is the half-bar line) and turns bars into film
seconds. A cut's `offset` (`music.mjs`) is the track second its film second 0 sits on, always a bar line, so both cuts name the same bar for the same
musical event (the draft lands on bar 16 in the hero and in the Reels cut; the hero starts on bar 0, the Reels cut on **bar 9**, offset 16.8966 s).
`buildCut()` checks the bars: the first act on the window's first bar, bars strictly increasing on beat 1 or 3, the cut ending after its last act starts.

The track, **Digital Clouds** (Mixkit id 175, 1:41, 129.005 BPM, C minor; its licence asks for no credit): BAR 1.8604 s, BEAT 0.4651 s, the first
downbeat at 0.153 s, so bar k starts at 0.153 + k × 1.8604 s. Its structure sets the beats of the story: the groove to bar 16; **the lift at bar 16**
(29.8 s: the draft lands); a step down at 24; an extra hit at 28; the breakdown at 32; **the second lift at bar 36** (67.0 s: the finished quiz);
a dip at 40 (the title, the end card); steady to 47; thinner 48–50; the last hit at bar 51. The hero fades out at bar 47.5 (88.4 s); the Reels cut
ends on bar 40 (57.7 s). The grid comes from signal analysis (about 4 ms) and **nobody has listened to its bar phase yet**: the user confirms it by
ear on the first preview with sound.

**To swap the track** edit `music.mjs` (slug, `audio`, `grid`, each cut's `offset` and `liftBar`), rewrite the acts' bars from the new grid, then:

1. `node scripts/film3/tools/beatgrid.mjs` (the verified grid copy `beatgrid.<slug>.json`),
2. `python3 -I scripts/film3/audio/kit/harmony.py scripts/film3/beatgrid.<slug>.json <track.norm.wav>` (the kit's key and chords: `audio/kit/harmony.json`; numpy only),
3. `npm run film3:audio` (sfx, mix, verify), then `npm run film3:doctor`.

## 4. The scenes

Hero 88.4 s, Reels 57.7 s. `module` = `stage/scenes/<module>.js` (all footage acts are `demo`); bars are the track's, seconds are film seconds.

| Act | Hero bars (s) | Reels bars (s) | What the viewer sees | Footage |
|---|---|---|---|---|
| `job` / `hook` | 0–2 (0–3.7) | 9–10.5 (0–2.8) | "Monday's quiz needs one more question": the real editor, one question on the paper; the camera starts wide (hero) | `v2-write` |
| `open` | 2–3.5 (3.7–6.5) | | the camera comes to the panel's tab; ✦ Write opens (v3: the one chat, its title, History, ＋ New chat, ✕) | `v3-write` |
| `say` | 3.5–5.5 (6.5–10.2) (v2: 3.5–6) | 10.5–12 (2.8–5.6) | the composer close up: the request typed in plain words ("A price ceiling question with a table") | `v2-write` |
| `pick` | 5.5–9.5 (10.2–17.7) (v2: 6–11) | 12–14 (5.6–9.3) | + Reference → Market and Price → Price Ceiling → the past paper question (HKDSE 2018 Paper 1 Q18) → Use as reference. Reels: a four-cut montage of the same steps | `v2-write` |
| `plan` (v3) | 9.5–12 (17.7–22.3) | in `send` | Send; the AI reads the request; the plan card "Write 1 new MC · Go · about N" ("It shows the plan and the cost first") | `v3-write` |
| `send` | 12–16 (22.3–29.8) (v2: 11–16) | 14–16 (9.3–13.0) | Go; the camera pushes in on the Studio's steps (it reads the question, picks the key point, writes, checks) | `v3-write` |
| `draft` | 16–18.5 (29.8–34.4) | 16–20 (13.0–20.5) | **the lift**: the draft lands on the page (a table MC in HKDSE format; "A full draft, in HKDSE style", then "HKDSE format is built in"). Reels: the draft, then Accept | `v2-write` |
| `accept` | 18.5–20 (34.4–37.2) | | Accept ("Nothing changes until you accept"); the camera leaves for the question's ✦ AI chip | `v2-write` |
| `change` | 20–25 (37.2–46.5) | 20–25 (20.5–29.8) | v3: the reference chip's ✕, then "make Q2 harder" typed in the same chat ("→ Make Q2 harder · ~12" under the box) → Send → the proposal shows only the changes → Accept (v2: ✦ AI → Write with AI… → Harder) | `v3-write` |
| `long` | 25–34 (46.5–63.3) | 25–34 (29.8–46.5) | v3: the same chat, "write an 8-mark LQ on price ceilings" ("→ Write a new LQ · ~31"), "Same chat: it knows it's a long question" → the LQ card and the AI's own scheme → Accept. v2: a new chat, Question type LQ, + Reference → HKDSE 2012 Paper 2 Q5(a) (the question only) → Send → the draft: parts with marks and the AI's own marking scheme → Accept ("Long questions come with a marking scheme", "Written like real HKDSE long questions") | `v2-long` |
| `export` | 34–36 (63.3–67.0) | 34–36 (46.5–50.2) | Export → Word → the dialog (3 questions · 6 marks) → Export .docx | `v2-export` |
| `done` | 36–40 (67.0–74.4) | 36–38 (50.2–54.0) | **the second lift**: the Word file the app made, page 1, in a generic document window, "Monday's quiz, done" | `v2-export-page-1` |
| `title` | 40–42.5 (74.4–79.1) | | "Econ Studio 1.0": the mark, the name settles, the card pushes in | film 2's mark |
| `end` | 42.5–47.5 (79.1–88.4) | 38–40 (54.0–57.7) | **AI is now in the editor**, the trial line, a fade (the Reels: the same card, portrait) | |

**Handoffs.** The lift is one cue, `draft.lift` (bar 16), and one take moment, `reply` (`assets.mjs`): the take is played 1:1 so that its reply lands exactly
on the lift (the take's own AI answers are released on a frame count, so the waiting is composed: the app shows its own "working" state for 1.5–2.5 s).
The second lift, `done.in` (bar 36), is the cut to the Word file. Every footage act is a cut on a bar line and the hero's shot size changes across it
(a cut inside an act is declared in `timeline.mjs` `cuts` and sits on the pulse grid, `k.snap`; the doctor checks). The hero's cues: `job.in`, `draft.lift`,
`accept.click`, `change.reply`, `change.accept`, `long.reply`, `long.accept`, `done.in`, `title.in`, `end.in`, `end.trial`; the Reels': `hook.hit`, `draft.lift`,
`draft.accept`, `change.reply`, `change.accept`, `long.reply`, `long.accept`, `done.in`, `end.in` (`audio/sfxmap.mjs` maps each to a sound of the kit).

## 5. The copy deck

`timeline.mjs` `COPY`, English + 中文 for every line, one key per line, keyed by the act that shows it (the Reels' `hook` uses the `job` line; `say` and `pick`
have a shorter `rhead` for the Reels). Rules (the doctor enforces them): no line ends in `, . ， 。 ; ；`; no web address; "AI" in English; app terms as the
app says them (Write = 擬題, Export = 匯出, Accept = 接受, Past papers = 歷屆試題, 點數 = credits).

| Act | English | 中文 |
|---|---|---|
| job | Monday's quiz needs one more question | 星期一的小測，還欠一條題目 |
| open | Open ✦ Write | 打開 ✦ 擬題 |
| say | Say what you need, in plain words | 用日常說話講出你的需要 |
| pick | Pick a past paper question to write like | 選一條歷屆試題作參考 |
| send | It follows real HKDSE questions | 參照真實的 HKDSE 題目 |
| draft | A full draft, in HKDSE style / HKDSE format is built in | 一條完整、HKDSE 風格的題目 / 已內置 HKDSE 格式 |
| accept | Nothing changes until you accept | 接受之前不會改動任何內容 |
| change | Not right? Ask for a change / Only the changes show | 不合心意？直接要求修改 / 只顯示改動的地方 |
| long | Long questions come with a marking scheme / Written like real HKDSE long questions | 長題目連評卷參考一併擬好 / 參照真實的 HKDSE 長題目 |
| export | Export to Word | 匯出成 Word |
| done | Monday's quiz, done | 星期一的小測，完成 |
| title | Econ Studio 1.0 | 經濟備課室 1.0 |
| end | AI is now in the editor / New accounts get free trial credits | AI 現已加入編輯器 / 新帳戶可獲免費試用點數 |

Decided by the user: the end card is option **A** (u-yk0v), the trial line has no number, the Reels' end line is the end card's words; the app's own "Uses about
39 credits" line stays on screen where the composer shows it. The title is its own act (the user's decision 3 left folding it into the end card to
the maker's call: neither the draft nor the long-question act feels rushed, so it stays). The earlier wording options: `Outbox/k-0860/PLAN.md` § 5.

## 6. Assets

The store is `demo-media/film-promo/` in the **main checkout** (git-ignored, shared by every worktree): `assets/clips/<id>.json` +
`assets/clips/<id>/NNNNN.jpg`, `assets/images/`, and `assets/bank/` (the public Past paper bank, `capture/fetch-bank.mjs`). `FILM_MEDIA` moves the whole
store, `FILM_STORE` only the footage, `FILM_OUT` every output. Scenes load by registry id (`assets.mjs`); a clip carries `moments` (clip seconds) and `rects`
(measured UI boxes, CSS px) that the timeline anchors to.

| Asset | Status |
|---|---|
| `v3-write` (v3 Take A, 2814 frames, 46.9 s; hero `job` to `change`) | five real calls, 55.8 credits (`studio.pick` read 4.0, pick 7.4, write 20.8, solve 5.0, `rewrite` 18.7): v2's paper and request, the reference chip, Send, the plan card, Go, the draft ("Used 33 credits"), Accept, the chip's ✕, "make Q2 harder", the proposal, Accept; saves the chat (`chats-final.json`) for Take B |
| `v3-long` (v3 Take B, 1014 frames, 16.9 s; `long`) | two real calls, 17.9 credits (pick 3.8, write 14.1): Take A's chat restored, the LQ request, the card (8 marks, written like 3 real LQs), the scheme, Accept. The store copy is a free replay of the live run |
| `v3-export` (v3 Take C, 252 frames; `export`) + `v3-export-page-1` | no AI: `v2-export.mjs` on Take B's paper; the dialog says "2 questions are AI-made and not checked yet. Q2–Q3" |
| `v2-write` (Take A, 2808 frames, 46.8 s at 60 fps; hero acts `job` to `change`, the Reels' hook to change) | four real calls on the dev Mentor, 46.6 credits (`studio.pick` 6.9, `studio.write` 19.9, `studio.solve` 4.5, `rewrite` 15.3): the teacher's paper (one MC about a price floor, invented), the request, the reference (HKDSE 2018 Paper 1 Q18), Send, the draft, Accept, ✦ AI → Harder, the proposal, Accept. The last recording is a free replay of the live run with the tail retimed |
| `v2-long` (Take B, 966 frames, 16.1 s; `long`) | one real call (`studio.write`, 14.3 credits): a new chat, Question type LQ, the reference (HKDSE 2012 Paper 2 Q5(a)), Send, the draft with its marking scheme, Accept. It starts from Take A's paper (a free replay) |
| `v2-export` (Take C, 252 frames, 4.2 s; `export`) | no AI call, no credit: Export → Word → the dialog, from Take B's paper |
| `v2-export-page-1` (image, `done`) | page 1 of the app's own .docx of that three-question paper (the exporter in a real Chrome, then LibreOffice to PDF to PNG, A4 1654×2339): nothing is drawn by hand |
| v1 entries (`ai-write-mc`, `ai-write-lq`, `ai-wording`, `ai-diagram`, `ai-explain`, `export-page-1/-2`) | v1's takes, kept in the registry and the store, **not used by any v2 act** (the scenes `cold`, `build`, `reveal`, `r2`–`r5` and the v1 capture jobs stay in the tree for the same reason; they can go on the user's word) |

A **real take** is the real app (a release-flag build, `FILM_APP=` names its worktree) in a real Chrome in virtual time. The page talks only to
`https://dseconmentor.com`, which the harness answers in the browser's route: the ✦ calls go to the dev Mentor on this machine (`capture/ai-relay.mjs`,
`--ai=live`; the dev token stays in Node, never in the page, a fixture, a clip, the ledger or a log), the model's name is neutralised (`mentor-film`) and the
answers are kept in `capture/fixtures/v2-write.json`, `v2-long.json` (only the product's public credits config in them: no token, no id). `--ai=replay`
serves them for free (`--ai=stand-in`, the default, is a made-up answer for a dry run). Guards: a local server only, `--max-calls`, `--max-credits` per take,
`--budget` over the ledger (v2: 150, its own ledger via `FILM_LEDGER`), no second live take of a job without `--again`; `relay.leaks` must be 0. The Past paper
bank (the editor's picker) is the **public** bank's files from `assets/bank/`, answered on a made-up host in the page's route (`bank.test`); the downloaded files
are only ever parsed as JSON. **Waiting is composed**: each AI call is parked until the recording lets it go (`env.step`), so the app's own working state
shows 1.5–2.5 s where the calls took 6–30 s, and the last answer lands on the music's lift. `standIn: true` in `assets.mjs` marks a take with made-up answers:
none has it, the doctor warns about it and `render.mjs` refuses a FINAL video while one exists.

v3's captures: `capture/v3-write.mjs` (Take A, `--out`, saves the chat), `v3-long.mjs` (`--chats=` seeds Take A's real chat), `v3-common.mjs`; Take C is `v2-export.mjs`.
v2's captures: `capture/v2-write.mjs` (Take A), `v2-long.mjs` (B), `v2-export.mjs` (C), shared `v2-common.mjs` (the paper, the request, the references,
page helpers) and the harness `common.mjs` (also the v1 jobs'); each prints its usage in its header, `--out` keeps the take in scratch until it is copied into
the store, `--dry-frames` rehearses a take without screenshots.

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
- **Camera:** `lib/cardcam.js` keys in clip coordinates (`cam` in each Reels act's `params`, poses in `timeline.mjs` `RP`; smootherstep, the zoom eased in log
  space, clamped so the source always covers the card). A hold is placed so no line of text is cut by the card's left edge; a long line may run on past the right edge.
  The Reels montage plays the same takes as the hero in segments (`segs`: clip second → scene second), each cut on the pulse grid.
- **Hook:** movement on frame 0, the pain line readable by frame 6, a kit hit on frame 0 (the cue `hook.hit`).

## 8. What is placeholder, and what waits

- **Nobody has listened.** The bar phase of the track's grid, the mix levels, the dip before each lift and every sound on its cue are measured
  (`npm run film3:audio` prints loudness, true peak and cue offsets; both mixes pass: hero −16 LUFS, Reels −15, true peak ≤ −1 dBTP) but unheard.
  The hero's end is a fade at bar 47.5, mid-track.
- **The takes are real, the waiting is composed** (§ 6). The credits chip is the dev account's own balance. The app's menu footer reads "DSEcon Mentor · default
  model" in every take (the harness replaces the model's name as it is drawn); each take's screen text and the finals' captions are checked for third-party
  model names, a web address, "develop", "trial kit" and "cloud" (all empty).
- **Release switches.** The takes come from a release-flag build (`NEXT_PUBLIC_RELEASE_BUILD=1`) of develop with the four AI gates true; the trial line and
  the credits chip are cut if `HOSTED_AI` is not on on release day.
- **A FINAL render is refused** while a registered clip is a stand-in (none is now), a clip is missing or the music is a placeholder (`--allow-placeholders`
  overrides; never for a release). `tools/output-check.mjs <video> --cut=hero|reels` checks a finished file: streams, size, frame rate, lengths, A/V start and
  end within 50 ms, a clean decode, no black gap of 0.3 s or more, loudness and true peak.
- **The doctor's three warnings are by design** (0 errors): the two draft headlines are fully up for 1.0 s and 1.2 s (two caption blocks share the 4.65 s the
  draft act has, between the lift and Accept), and the hero shot budget (the caption-led MEDIUM look, § 2).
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
node scripts/film3/capture/fetch-bank.mjs                      copy the public Past paper bank into the store (once; the takes serve it from disk)
FILM_APP=<a release-flag build's worktree> FILM_LEDGER=<ledger.jsonl> node scripts/film3/capture/v2-write.mjs --out=/tmp/x --ai=replay|live|stand-in    record Take A again (v2-long, v2-export likewise; live = dev credits, see the ledger); the header says how to copy it into the store
```
