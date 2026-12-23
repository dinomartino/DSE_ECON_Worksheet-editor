#!/usr/bin/env node
// Do the checks catch what they are for? Small made-up cases: rules and hand-overs on numbers, the motion check on two short videos
// drawn here (one with a freeze, a repeated frame, a one-frame pop, a black flash and an empty stretch; one that is fine), the output
// check on a video that breaks its rules. No browser, a few seconds, files only in the system's temp folder.
//   node scripts/film4/tools/selftest.mjs
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as R from './rules.mjs';
import { analyse, frameStats, problems } from './motion-check.mjs';
import { compare, judge, regions } from './seam.mjs';
import { boxes, check } from './output-check.mjs';
import { stillsNamedIn } from '../render.mjs';

const dir = mkdtempSync(join(tmpdir(), 'film4-selftest-'));
const cases = [];
const test = (name, fn) => cases.push([name, fn]);

// ---- rules --------------------------------------------------------------------------------------------------------------------------
test('words to read: English words, or four Chinese characters a word; ✦ is no word', () => {
  assert.equal(R.wordCount({ en: 'Ask ✦ Write', zh: '交給 ✦ 擬題' }), 2);
  assert.equal(R.wordCount({ en: 'Export', zh: '匯出成一份完整 Word' }), 7 / 4 + 1);
  assert.equal(R.readingTime({ en: 'Econ Studio' }), 1.3); // never under 1.3 s
  assert.ok(Math.abs(R.readingTime({ en: 'Pick a past paper question to follow' }) - 2.56) < 1e-9);
});
test('copy: what a line may not hold', () => {
  for (const bad of ['Done.', '完成。', 'Visit example.com', 'Written by Gemini', '政府舒緩短缺', 'HKEAA style', '选一条题目', ' Done']) assert.ok(R.copyProblems(bad).length, `“${bad}” passed`);
  for (const good of ['Monday’s quiz, done', '紓緩短缺', 'HKDSE 格式，不用你操心', '適用於 Mac 及 Windows', 'Want it harder? Just ask', '想難一點？說一聲']) assert.deepEqual(R.copyProblems(good), [], good);
});
test('safe area: the hero’s margins, the overlays of a Reel', () => {
  assert.deepEqual(R.outside({ l: 120, t: 96, r: 1600, b: 230 }, 'hero'), []);
  assert.equal(R.outside({ l: 80, t: 60, r: 1840, b: 1020 }, 'hero').length, 4);
  assert.deepEqual(R.outside({ l: 72, t: 290, r: 1008, b: 480 }, 'reels'), []);
  assert.equal(R.outside({ l: 100, t: 260, r: 800, b: 400 }, 'reels').length, 1); // under the title bar
  assert.equal(R.outside({ l: 100, t: 1300, r: 800, b: 1500 }, 'reels').length, 1); // under the caption
  assert.equal(R.outside({ l: 100, t: 1100, r: 950, b: 1200 }, 'reels').length, 1); // under the buttons
  assert.deepEqual(R.outside({ l: 40, t: 700, r: 1040, b: 990 }, 'reels', { sides: false }), []);
});
test('type at phone size', () => {
  assert.ok(R.phonePt(44, 1920) > R.MIN_PT.hero && R.phonePt(36, 1920) < R.MIN_PT.hero);
  assert.ok(R.phonePt(42, 1080) > R.MIN_PT.reels && R.phonePt(35, 1080) < R.MIN_PT.reels);
});
test('the point at an act line', () => {
  const at = (x, y, k = 1) => ({ x, y, k });
  assert.ok(R.handOver([at(100, 100), at(100, 100)], at(104, 102)).ok);
  assert.ok(!R.handOver([at(100, 100), at(100, 100)], at(140, 100)).ok); // a jump of 40 px
  assert.ok(R.handOver([at(60, 100), at(100, 100)], at(140, 100)).ok); // the same 40 px, but it was moving at 40 px a frame
  assert.ok(!R.handOver([at(1, 1), at(1, 1)], null).ok && !R.handOver([null, null], at(1, 1)).ok); // it goes, it comes
  assert.ok(R.handOver([null, at(5, 5, 0)], at(900, 5, 0)).ok); // not drawn on either side
  assert.ok(!R.handOver([at(1, 1), at(1, 1, 1)], at(1, 1, 0.5)).ok); // it changes size
});
test('runs', () => assert.deepEqual(R.runs([false, true, true, false, true]), [[1, 2], [4, 4]]));
test('a placeholder scene is known by what it lacks', () => {
  assert.ok(R.isPlaceholder('export default { setup(ctx) { ctx.words("a"); } }'));
  assert.ok(!R.isPlaceholder('const L = inkLayer(ctx, { z: 4 });'));
});

// ---- render: which stills an act names ---------------------------------------------------------------------------------------------
test('the stills an act can use are found in its source, ids built from a beginning too', () => {
  const got = stillsNamedIn("const ids = Array.from({ length: 3 }, (_, i) => `say-${i}`); piece(ctx, 'app-start');");
  assert.ok(got.includes('app-start') && got.some((id) => id.startsWith('say-')) && !got.includes('picker'));
});

// ---- hand-overs: two frames either side of a line -------------------------------------------------------------------------------------
const W = 480, H = 270;
/** A white frame with dark squares: [x, y, size]. */
const frame = (...squares) => {
  const data = Buffer.alloc(W * H * 3, 240);
  for (const [x0, y0, s] of squares) for (let y = Math.max(0, y0); y < Math.min(H, y0 + s); y++) data.fill(30, (y * W + Math.max(0, x0)) * 3, (y * W + Math.min(W, x0 + s)) * 3);
  return { w: W, h: H, data };
};
test('a clean hand-over, a square that jumps 12 px, one that was moving all along, the point', () => {
  const still = frame([100, 100, 60]);
  assert.ok(judge([still, still, still, still]).ok);
  const jump = judge([still, still, frame([112, 100, 60]), frame([112, 100, 60])]);
  assert.ok(!jump.ok && jump.parts.length >= 1);
  assert.ok(judge([frame([88, 100, 60]), frame([100, 100, 60]), frame([112, 100, 60]), frame([124, 100, 60])]).ok);
  assert.ok(judge([still, frame([100, 100, 60], [300, 40, 20]), frame([100, 100, 60], [304, 40, 24]), still], { points: [{ x: 310, y: 50 }] }).ok);
  assert.ok(!judge([still, still, still, still], { lift: true }).ok); // a lift must change the picture
  assert.ok(judge([still, still, frame([0, 0, 270]), frame([0, 0, 270])], { lift: true }).ok);
});
test('differing parts are boxed one by one', () => assert.equal(regions(compare(frame(), frame([24, 24, 40], [360, 200, 40]))).length, 2));

// ---- videos --------------------------------------------------------------------------------------------------------------------------
const FPS = 60, VW = 960, VH = 540, SECONDS = 9;
/** Draws a grey video: draw(i, buffer) paints frame i. */
async function video(name, draw, n = SECONDS * FPS) {
  const file = join(dir, name), p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${VW}x${VH}`, '-r', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = once(p, 'exit');
  for (let i = 0; i < n; i++) {
    const b = Buffer.alloc(VW * VH, 236);
    draw(i, b);
    if (!p.stdin.write(b)) await once(p.stdin, 'drain');
  }
  p.stdin.end();
  const [code] = await done;
  assert.equal(code, 0);
  return file;
}
const square = (b, x, y, s, v = 40) => { for (let r = Math.round(y); r < Math.min(VH, y + s); r++) b.fill(v, r * VW + Math.round(x), r * VW + Math.round(Math.min(VW, x + s))); };
/** A square that goes round without a stop; a page edge that is always there. */
const scene = (i, b) => { const t = i / FPS; square(b, 60, 60, 150, 90); square(b, 420 + 260 * Math.cos(t * 2.2), 230 + 180 * Math.sin(t * 2.2), 90); };
const acts = [{ id: 'one', from: 0, to: 4.5, pulses: 20, ui: [], cuts: [], holds: [] }, { id: 'two', from: 4.5, to: SECONDS, pulses: 20, ui: [], cuts: [], holds: [] }];
test('motion: a film that is fine has nothing to report', async () => {
  const r = analyse(await frameStats(await video('good.mp4', scene)), { fps: FPS, scenes: acts });
  assert.equal(problems(r), 0, JSON.stringify(r));
});
test('motion: a freeze, a repeated frame, a pop, a black flash and an empty stretch are each found once', async () => {
  const at = (s) => Math.round(s * FPS), froze = [at(1), at(3)];
  const file = await video('bad.mp4', (i, b) => {
    const t = i >= froze[0] && i < froze[1] ? froze[0] : i >= froze[1] ? i - (froze[1] - froze[0]) : i; // stands still from 1 to 3 s, then goes on
    if (i >= at(6) && i < at(6) + 4) return void b.fill(0);
    if (i >= at(7) && i < at(8)) return undefined; // nothing on the frame
    scene(i === at(4) ? t - 1 : t, b);
    if (i === at(5)) square(b, 500, 40, 420, 20);
    return undefined;
  });
  const r = analyse(await frameStats(file), { fps: FPS, scenes: acts });
  assert.ok(r.frozen.length === 1 && Math.abs(r.frozen[0].t - 1) < 0.1 && Math.abs(r.frozen[0].seconds - 2) < 0.1, `frozen ${JSON.stringify(r.frozen)}`);
  assert.ok(r.stutter.length === 1 && Math.abs(r.stutter[0].t - 4) < 0.02, `stutter ${JSON.stringify(r.stutter)}`);
  assert.ok(r.spikes.some((x) => Math.abs(x.t - 5) < 0.02), `spikes ${JSON.stringify(r.spikes)}`);
  assert.ok(r.flashes.length === 1 && Math.abs(r.flashes[0].t - 6) < 0.02, `flashes ${JSON.stringify(r.flashes)}`);
  assert.ok(r.empty.length === 1 && Math.abs(r.empty[0].t - 7) < 0.02 && Math.abs(r.empty[0].seconds - 1) < 0.02, `empty ${JSON.stringify(r.empty)}`);
  // the same freeze is fine where the plan asks for it
  const meant = analyse(await frameStats(file), { fps: FPS, scenes: [{ ...acts[0], holds: [[0.95, 3.05]] }, acts[1]] });
  assert.equal(meant.frozen.length, 0);
});
test('output: a video of the wrong size and length, with no sound and black frames, fails those checks and passes the others', async () => {
  const r = await check(join(dir, 'bad.mp4'), 'hero'), of = (n) => r.results.find((x) => x.name === n)?.ok;
  assert.deepEqual(['streams', 'size', 'length', 'frame count', 'colour tags', 'no black frame'].map(of), Array(6).fill(false), JSON.stringify(r.results));
  assert.ok(of('video codec') && of('frame rate') && of('decodes end to end') && of('the first frame shows something'));
  assert.equal(boxes(join(dir, 'bad.mp4'))[0].type, 'ftyp');
});
test('output: faststart is told apart', async () => {
  const fast = join(dir, 'fast.mp4');
  assert.equal(spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', join(dir, 'good.mp4'), '-c', 'copy', '-movflags', '+faststart', fast]).status, 0);
  const order = (f) => boxes(f).map((b) => b.type), before = (f) => order(f).indexOf('moov') < order(f).indexOf('mdat');
  assert.ok(before(fast) && !before(join(dir, 'good.mp4')));
});

let failed = 0;
for (const [name, fn] of cases) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name}\n       ${String(e.message ?? e).split('\n').slice(0, 6).join('\n       ')}`);
  }
}
rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} of ${cases.length} failed` : `all ${cases.length} passed`);
process.exit(failed ? 1 : 0);
