#!/usr/bin/env node
// Copies the track's verified beat grid (music.mjs `grid`, in the footage store) to scripts/film4/beatgrid.<slug>.json, the versioned
// copy timeline.mjs loads: the stage can't read the store. Run it after changing the track. Never derive a grid from a tempo estimate
// alone: over a whole track it drifts.
//   node scripts/film4/tools/beatgrid.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MUSIC } from '../music.mjs';
import { FILM_DIR, MEDIA } from '../paths.mjs';
import { parseFlags } from './common.mjs';

parseFlags('node scripts/film4/tools/beatgrid.mjs', 'copies the track\'s beat grid into scripts/film4', {}, undefined, { positional: 0 });
const g = JSON.parse(readFileSync(resolve(MEDIA, MUSIC.grid), 'utf8'));
const beat = g.beat_s;
const out = {
  slug: MUSIC.slug,
  source: MUSIC.grid,
  title: g.title,
  bpm: g.bpm, // quarter notes
  beat, // quarter note, s
  pulse: beat / 2, // the eighth: the film's unit
  bar: 4 * beat,
  beatsPerBar: 4,
  firstDownbeat: g.first_downbeat_s,
  duration: g.duration_s,
  audibleEnd: g.audible_end_s,
  sections: g.sections.map(({ t, label }) => ({ t, label })),
  residualMs: g.residual_ms,
};
const file = resolve(FILM_DIR, `beatgrid.${MUSIC.slug}.json`);
writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
console.log(`${MUSIC.slug}: pulse ${out.pulse.toFixed(5)} s, bar ${out.bar.toFixed(4)} s, first downbeat ${out.firstDownbeat} s → ${file}`);
