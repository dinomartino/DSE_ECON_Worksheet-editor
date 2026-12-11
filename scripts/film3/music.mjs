// The film's music: the one entry to change to swap the track (and with it the beat grid, the cut
// windows and the lift bar). Paths are relative to demo-media/film-promo/ in the main checkout:
// `audio` is the loudness-normalised master that is muxed (48 kHz, −16 LUFS), `grid` its verified beat
// grid. After a change: node scripts/film3/tools/beatgrid.mjs, then run npm run film3:doctor.
//
// Each cut plays its own window of the track:
//   offset   the track second film 0 starts at (a bar line of the track, so film bars are track bars)
//   liftBar  the film bar line (counted from film 0) where the music's lift lands; the storyboards
//            (timeline.mjs) are written relative to it and snapped to whole bars around it
//
// PLACEHOLDER: no track is chosen yet (k-0860, the user picks from music-v3). The grid below is a
// stand-in (100 BPM, 2.4 s bars, a lift at film 36 s); there is no audio file, so the doctor warns and
// the renders are silent. Delete `placeholder` and fill the real numbers when the track is picked.
export const MUSIC = {
  slug: 'placeholder',
  title: 'PLACEHOLDER (no track chosen yet)',
  audio: 'audio/music/placeholder.norm.wav',
  grid: 'audio/grid/placeholder.grid.json',
  offset: 0, // hero
  liftBar: 15, // hero: 15 × 2.4 s = 36.0 s
  reels: { offset: 0, liftBar: 2 }, // the Reels cut's own window: the lift at bar 2 (4.8 s on 2.4 s bars)
  placeholder: true,
};
