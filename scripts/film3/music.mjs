// The film's music: the one entry to change to swap the track (and with it the beat grid, the cut
// windows and the lift bar). Paths are relative to demo-media/film-promo/ in the main checkout:
// `audio` is the loudness-normalised master that is muxed (48 kHz, −16 LUFS), `grid` its verified beat
// grid. After a change: node scripts/film3/tools/beatgrid.mjs, then run npm run film3:doctor.
//
// Each cut plays its own window of the track:
//   offset   the track second film 0 starts at; it is a BAR LINE of the track (the doctor checks), so a
//            cut's bars are the track's bars: both cuts name the same bar for the same musical event
//   liftBar  the TRACK bar line where the music's first lift lands (timeline.mjs writes every act as a
//            track bar: the cuts' storyboards and cues hang on it)
//
// The track (k-0860, the user's pick, u-lc2x): "Digital Clouds" (Mixkit, 1:41, 129 BPM, C minor; the
// Mixkit licence asks for no credit). Bars of 4 beats, BAR = 1.8604 s, bar k starts at 0.153 + k·BAR:
// the groove to bar 16, THE LIFT at bar 16 (29.9 s), a step down at 24, an extra hit at 28, the breakdown
// at 32 (59.7 s), the SECOND lift at bar 36 (67.1 s), a dip at 40, steady to 47, thinner 48–50, the last
// hit at bar 51 (95.0 s). The hero plays the track from its first downbeat; the Reels cut starts at bar 9.
// The grid is a candidate from signal analysis (accuracy about 4 ms); nobody has listened to the bar
// phase yet: the user confirms it by ear on the first preview with sound.
export const MUSIC = {
  slug: 'digital-clouds',
  title: 'Digital Clouds (Mixkit)',
  audio: 'audio/music/digital-clouds.norm.wav',
  grid: 'audio/grid/digital-clouds.grid.json',
  offset: 0.153, // hero: track second 0.153 = bar 0 (the first downbeat)
  liftBar: 16, // 0.153 + 16 × 1.8604 = 29.9194 s
  reels: { offset: 16.8966, liftBar: 16 }, // 0.153 + 9 × 1.8604: the window starts on bar 9, so the lift is 7 bars (13.0 s) in
};
