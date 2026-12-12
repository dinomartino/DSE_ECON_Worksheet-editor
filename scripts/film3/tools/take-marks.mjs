// k-0860 stage 3: prints what a capture take (<out>/take1.json, or the clip's <id>.json in the store) says about
// itself, in the shape scripts/film3/assets.mjs wants, so a new take's `moments`, `rects` and `points` are copied
// from the take and never typed from a picture:
//
//   node scripts/film3/tools/take-marks.mjs <take.json> [--frames]
//
// moments  every numeric mark in clip seconds as `<frames> / 60` (the registry's own form); a pair is a range
// rects    marks.rects as [x, y, w, h] (CSS px in the 1440×900 viewport), with the clip second each was measured at
// events   the recorder's own events (clicks, keys, scrolls) with their frames, to pick the named moments from
// A read-only helper: it writes nothing.
import fs from 'node:fs';

const file = process.argv[2];
if (!file || file.startsWith('--')) {
  console.error('usage: node scripts/film3/tools/take-marks.mjs <take.json> [--frames]');
  process.exit(2);
}
const take = JSON.parse(fs.readFileSync(file, 'utf8'));
const marks = take.marks ?? {};
const fr = (s) => `${Math.round(s * 60)} / 60`;
const dpr = take.width ? take.width / 1440 : 2; // the events' pointer positions are device px; the viewport is 1440 CSS px wide
console.log(`${file}: ${take.frames} frames, ${take.duration}s${take.about ? `, ${take.about}` : ''}`);

console.log('\nmoments (marks, clip seconds → frames):');
for (const [k, v] of Object.entries(marks)) {
  if (k === 'rects' || k === 'logBox' || k === 'forbidden') continue;
  if (typeof v === 'number' && !/^(releaseAt|replyAt|releaseAt2|replyAt2|heldRequests2?|sendAt|acceptDwellFrames|diffOps|stepCount|scrollBefore|scrollAfter)$/.test(k)) console.log(`  ${k}: ${fr(v)}, // ${v.toFixed(3)} s`);
  else if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number')) console.log(`  ${k}: [${fr(v[0])}, ${fr(v[1])}],`);
}

console.log('\nrects ([x, y, w, h], CSS px; t = the clip second it was measured at):');
for (const [k, b] of Object.entries(marks.rects ?? {})) console.log(`  ${k}: [${b.x}, ${b.y}, ${b.w}, ${b.h}], // t ${b.t.toFixed(2)}`);

console.log('\nlanding (frames): the held answer is released at releaseAt (the registry\'s `reply`), drawn at replyAt:');
for (const k of ['releaseAt', 'replyAt', 'releaseAt2', 'replyAt2']) if (marks[k] !== undefined) console.log(`  ${k}: ${marks[k]}`);

console.log('\nevents (frame: kind label); the key presses are one typing range:');
const keys = (take.events ?? []).filter((e) => (e.kind ?? e.type) === 'key');
let shownKeys = false;
for (const e of take.events ?? []) {
  const kind = e.kind ?? e.type ?? '';
  const f = Math.round(e.t * 60);
  if (kind === 'key') {
    if (!shownKeys) {
      shownKeys = true;
      console.log(`  ${f}..${Math.round(keys.at(-1).t * 60)}: typing (${keys.length} keys)`);
    }
    continue;
  }
  const at = e.x !== undefined ? ` @ ${Math.round(e.x / dpr)},${Math.round(e.y / dpr)} (CSS px)` : '';
  console.log(`  ${f}: ${kind} ${e.label ?? ''}${at}`);
}
