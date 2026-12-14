# scripts/film3: the Econ Studio 1.0.0 promo (k-0860), v2 "the teacher demo"

Two cuts of one story, a 16:9 hero (88.4 s) and a 9:16 Reels cut (57.7 s): a teacher is one question short for Monday's quiz, asks ✦ Write for it in plain
words, points at a real past paper question to write like, accepts the draft, asks for a change, adds a long question with its marking scheme and exports
the quiz to Word. Drawn by a 2D DOM/SVG stage in Chrome from film 2's engine (a copy: `scripts/film2/` stays untouched and renderable), cut to Digital
Clouds (Mixkit, 129 BPM, C minor). **Read [`FILM.md`](./FILM.md) first** (spine, look, scenes, copy, assets, the Reels layout, what waits). State: every
footage act is one of three real takes of the editor against the dev Mentor (60.9 of the 150 dev credits the user capped for v2), both finals are rendered
and checked; nothing is posted. The first cut of the film (v1, five AI "reveals") was rejected; its scenes, jobs and clips stay in the tree, unused.

```
npm run film3:doctor                          check both cuts (--cut=hero|reels, --skip-stage)
node scripts/film3/render.mjs --help          the render flags (--cut, --preview, --at, --stills, --scene, --from/--to, --workers)
npm run film3:stills                          preview stills every second
node scripts/film3/render.mjs --cut=reels --at=0.3,4.9,7.0     portrait stills
npm run film3 [-- --cut=reels] / film3:audio     the final hero or Reels (refused while a take is a stand-in) / the sound mix of both cuts
node scripts/film3/tools/output-check.mjs <video> --cut=hero|reels     check a finished video
```

**Where things are.** `timeline.mjs` the storyboards (acts on the track's bars), the cues and the copy · `music.mjs` + `beatgrid.<slug>.json`
the track · `assets.mjs` the footage registry · `stage/` the engine, `lib/` (camera, cardcam, type, layout, clip, win, hit …) and
`scenes/` (`demo` every footage act, `pages` the Word page, `title`, `end`; v1's `cold`, `build`, `reveal`, `r2`–`r5` and `stub` are unused) · `render.mjs` stills and
video · `tools/` doctor, seam, motion-check, contact, serve, beatgrid · `audio/` the synthesised kit (C minor), SFX, the mixes and their checks · `capture/` one
script per take (`v2-write` Take A, `v2-long` B, `v2-export` C; `v2-common.mjs` their paper and helpers, `common.mjs` the harness, `ai-relay.mjs` where the AI's answers
come from: stand-in, live on the dev Mentor, replay of `capture/fixtures/`; `fetch-bank.mjs` copies the public Past paper bank for the picker; v1's `ai-*.mjs` and
`export-page.mjs` are unused) and `strip.mjs` (a contact strip of a clip in the store).

**Stores.** The footage and the music live in `demo-media/film-promo/` of the **main checkout** (git-ignored, shared): `assets/clips/<id>{,.json}`,
`assets/images/`, `assets/bank/`, `audio/music/`, `audio/grid/`, `audio/kit/` (the synthesised sounds). `FILM_MEDIA` moves the whole store, `FILM_STORE` only
the footage, `FILM_OUT` every output (builds, stills, videos).

**Guards.** A final video is refused while a registered clip is missing from the store, a take is a stand-in (`standIn` in `assets.mjs`: none is now) or the
music is a placeholder (`--allow-placeholders` overrides; stills and previews are never refused, a missing clip draws as a labelled panel). The doctor
rejects a line that ends in `, . ， 。 ; ；` and any web address or "link in bio" in the copy. No test files live here.
