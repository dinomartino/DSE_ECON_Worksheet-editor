# Film 4: "Monday's quiz is two questions short" (k-1060)

Econ Studio's promo, made by code: a 16:9 hero (1920×1080) and a 9:16 Reels cut (1080×1920), both 60 fps. One teacher, one paper, one
✦ chat. A quiz that is short of questions is a *shortage*: the film opens on the gap and ends at equilibrium.

It replaces nothing: films 1 to 3 keep their own folders and branches.

## The parts

| File | What it is |
|---|---|
| `timeline.mjs` | **The plan.** Acts on bars of the track; words, presses and landings in pulses (0.233 s). Scenes and sound read the same numbers |
| `music.mjs`, `beatgrid.*.json` | The track, each cut's window of it, its beat grid |
| `stage/engine.js` | `film.seek(t)`: the picture is a pure function of time. `?cut=hero` or `?cut=reels` |
| `stage/scenes/` | One module an act: `gap ask run draft change long finish done`. `_set.js` holds the places two acts share |
| `stage/lib/` | The drawn shapes (`ink.js`), real pictures (`still.js`), words, the count, the mark |
| `stage/stills.js` | Every still with its measured boxes. Written by `capture/register.mjs` |
| `capture/states.mjs` | Takes the stills from the real app, one per state (and one per key while typing) |
| `audio/` | Cue → sound (`sfxmap.mjs`), the sound track, the mix, its checks |
| `tools/` | The checks (below) |

The stills, the music and the mixes live in `demo-media/film-k1060/` in the main checkout (git-ignored, shared by every worktree).

## Rules on screen

- **Real:** everything with a button, a field or a question in it is a picture of the real app. It may be masked, moved and scaled; it
  is never redrawn, retyped or recoloured.
- **Drawn:** the point (on a fast move it leaves half a frame's streak), straight lines, axes, dotted lines, hops on a number line, ✦. On the cream or over blank paper, with no panel, button or app label, so
  nothing drawn can be taken for a feature. A drawn diagram uses the question's own numbers.
- **Colour:** blue is the point (the teacher) and what it has just touched; violet is ✦; the scheme's hops take the colour the app prints answers in;
  green only at Accept.
- **Words:** one statement at a time, English with Hong Kong Chinese under it, still for at least `0.6 + 0.28 × words` seconds (never
  under 1.3). No end punctuation, web address, model name, third-party logo or HKEAA marking scheme.
- **Between acts the point never cuts.** The two music lifts (`draft`, `done`) are the only real cuts.
- **Reels:** nothing to read in the top 270 px, the bottom 460 px, or right of x 907 between y 1000 and 1460.

## Make it

Everything here that opens Chrome or encodes is heavy: run it through `nice -n 10`, one at a time.

```bash
# 1  the app: a release-flag build of the version the film shows, in out/
# 2  stills: one phase at a time, each starts where the one before it ended. Replay = recorded real answers, no credits
node scripts/film4/capture/states.mjs --phase=open      # then write, change, long, key, check, export
node scripts/film4/capture/register.mjs
# 3  sound
node scripts/film4/audio/sfx.mjs && node scripts/film4/audio/mix.mjs && node scripts/film4/audio/verify.mjs
# 4  look at a few frames, then render
node scripts/film4/render.mjs --cut=reels --at=1.5,4,9.25
node scripts/film4/render.mjs --cut=hero --preview
node scripts/film4/render.mjs --cut=hero
```

The renderer keeps finished pieces per act: after a fix only the acts it touches are drawn again, and a stopped render goes on.

The AI answers are recordings of real ones (`capture/fixtures/`). `--ai=live` asks **Mentor's dev server only**, through
`capture/ai-relay.mjs`, which keeps a ledger and stops at 150 credits.

## Check it

| Command | It checks |
|---|---|
| `tools/doctor.mjs` | the plan, the copy, stills, sound; on the stage: reading times, safe areas, type size, the point, script errors |
| `tools/seam.mjs` | each act line: the frames either side match, except what moves |
| `tools/motion-check.mjs <video>` | freezes, pops, repeated frames, flashes, empty stretches |
| `tools/output-check.mjs <video>` | streams, length, colour, loudness, true peak, black frames |
| `audio/verify.mjs` | the mix: length, loudness, every sound on its cue |
| `tools/selftest.mjs` | the checks themselves, on made-up cases |
| `tools/contact.mjs <video>` | a sheet of frames to look at |

## Change it

- **Words:** `COPY` in `timeline.mjs`, both languages. The doctor says when a line no longer has its reading time.
- **Timing:** the act's `words`, `presses` and `beats` in `timeline.mjs`; then rebuild the sound (step 3).
- **The app changed:** build it, take the phase again, register, look at the act's frames.
- **A new cut:** another entry in `CUTS`; scenes ask `ctx.pick(hero, reels)` for places.
