# scripts/film3: the Econ Studio 1.0.0 promo (k-0860)

Two cuts of one AI-first story, a 16:9 hero (88 s) and a 9:16 Reels cut (44 s), drawn by a 2D DOM/SVG stage in Chrome from film 2's
engine (a copy: `scripts/film2/` stays untouched and renderable). **Read [`FILM.md`](./FILM.md) first** (spine, look, scenes, copy,
assets, the Reels layout, what waits). Stage 2 state: the engine, both timelines, the copy and the first scenes exist; nothing is rendered
for release and nothing is posted.

```
npm run film3:doctor                          check both cuts (--cut=hero|reels, --skip-stage)
node scripts/film3/render.mjs --help          the render flags (--cut, --preview, --at, --stills, --scene, --from/--to, --workers)
npm run film3:stills                          preview stills every second
node scripts/film3/render.mjs --cut=reels --at=0.3,4.9,7.0     portrait stills
npm run film3 / film3:audio                   the final hero / the sound mix: both need the real track and the full footage store
```

**Where things are.** `timeline.mjs` the storyboards (target seconds snapped to bars), the cues and the copy · `music.mjs` + `beatgrid.<slug>.json`
the track (a PLACEHOLDER today) · `assets.mjs` the footage registry · `stage/` the engine, `lib/` (camera, cardcam, type, layout, clip …) and
`scenes/` (`reveal`, `stub`) · `render.mjs` stills and video · `tools/` doctor, seam, motion-check, contact, serve · `audio/` the synthesised kit, SFX
and mix · `capture/ai-proof.mjs` the AI clip (a stand-in AI on a frame count) and `capture/strip.mjs` (a contact strip of a clip in the store).

**Stores.** The footage and the music live in `demo-media/film-promo/` of the **main checkout** (git-ignored, shared): `assets/clips/<id>{,.json}`,
`audio/music/`, `audio/grid/`. `FILM_MEDIA` moves the whole store, `FILM_STORE` only the footage, `FILM_OUT` every output (builds, stills, videos).

**Guards.** A final video is refused while a registered clip is missing from the store or the music is the placeholder (`--allow-placeholders`
overrides; stills and previews are never refused, a missing clip draws as a labelled panel). The doctor rejects a line that ends in
`, . ， 。 ; ；` and any web address or "link in bio" in the copy. No test files live here.
