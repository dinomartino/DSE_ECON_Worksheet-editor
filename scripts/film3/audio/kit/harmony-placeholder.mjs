#!/usr/bin/env node
// Writes audio/kit/harmony.json for the PLACEHOLDER grid (beatgrid.placeholder.json): D major (the kit's
// key), one chord a bar (D, A, Bm, G), a made-up accent pattern per pulse. It exists so the SFX pass can
// run before a track is chosen; it is replaced by audio/kit/harmony.py's analysis of the real track
// (that needs a Python venv with librosa, which Zo does not have: the chord a beat can also be derived
// from a chroma analysis of the chosen track).
//   node scripts/film3/audio/kit/harmony-placeholder.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const grid = JSON.parse(readFileSync(resolve(HERE, '../../beatgrid.placeholder.json'), 'utf8'));
const CHORDS = [
  { chord: 'D', tones: ['D', 'F#', 'A'] },
  { chord: 'A', tones: ['A', 'C#', 'E'] },
  { chord: 'Bm', tones: ['B', 'D', 'F#'] },
  { chord: 'G', tones: ['G', 'B', 'D'] },
];
const ACCENT = [100, 30, 60, 30]; // the strength of beats 1..4 of a bar, then the offbeats between
const chords = [];
const accents = [];
const beats = Math.floor(grid.duration / grid.beat);
for (let i = 0; i < beats; i++) {
  const t = Math.round((grid.firstDownbeat + i * grid.beat) * 1e4) / 1e4;
  const c = CHORDS[Math.floor(i / grid.beatsPerBar) % CHORDS.length];
  chords.push({ t, ...c, fit: 1 });
  accents.push({ t, pct: ACCENT[i % grid.beatsPerBar] });
  accents.push({ t: Math.round((t + grid.pulse) * 1e4) / 1e4, pct: 10 });
}
const out = {
  source: 'PLACEHOLDER: beatgrid.placeholder.json (made-up chords, replace with the real track)',
  placeholder: true,
  key: { tonic: 'D', mode: 'major', r: 1 },
  scale: ['D', 'E', 'F#', 'G', 'A', 'B', 'C#'],
  sections: grid.sections.map((s) => ({ ...s, tonic: 'D', mode: 'major', r: 1 })),
  beat: grid.beat,
  pulse: grid.pulse,
  chords,
  accents,
};
writeFileSync(resolve(HERE, 'harmony.json'), `${JSON.stringify(out)}\n`);
console.log(`harmony.json: ${chords.length} chords, ${accents.length} accents (placeholder)`);
