// What may be on screen, as numbers (FILM.md "Rules on screen"), and the pure functions that test them. doctor.mjs samples the
// stage and asks these; selftest.mjs proves them on made-up cases. No browser, no files here.

/** A phone held upright is 390 points wide. A 16:9 video is that wide on it; a 9:16 one fills it. */
export const PHONE_W = 390;
export const phonePt = (px, frameW) => (px * PHONE_W) / frameW;

/** Statements: the smallest size (points on the phone) of a line. The hero's own number is for its Chinese line, the smaller of the two. */
export const MIN_PT = { hero: 8, reels: 13 };
/** A real picture that has to be read: under this many points on the phone its smallest text is worth a second look (a warning). */
export const SMALL_UI_PT = 7;

/**
 * Where things to be read may stand. `band` is the button column Instagram draws over a Reel. A statement keeps the side margin with
 * its letters. A real picture has its own padding, so for a picture the overlays are what counts (letters and buttons, where the capture
 * measured them) and its edge inside the side margin is only pointed out.
 */
export const SAFE = {
  hero: { x0: 96, x1: 1920 - 96, y0: 72, y1: 1080 - 72 },
  reels: { x0: 72, x1: 1080 - 72, y0: 270, y1: 1920 - 460, band: { x: 907, y0: 1000, y1: 1460 } },
};

/** Why a box { l, t, r, b } is not where it may be read: a list of plain reasons, empty when it is fine. `sides: false` skips the side margins. */
export function outside(box, cut, { sides = true, tol = 1 } = {}) {
  const S = SAFE[cut], out = [];
  const px = (v) => Math.round(v);
  if (sides && box.l < S.x0 - tol) out.push(`starts at x ${px(box.l)} (margin ${S.x0})`);
  if (sides && box.r > S.x1 + tol) out.push(`ends at x ${px(box.r)} (margin ${S.x1})`);
  if (box.t < S.y0 - tol) out.push(`starts at y ${px(box.t)} (clear from ${S.y0})`);
  if (box.b > S.y1 + tol) out.push(`ends at y ${px(box.b)} (clear to ${S.y1})`);
  if (S.band && box.r > S.band.x + tol && box.b > S.band.y0 + tol && box.t < S.band.y1 - tol) out.push(`reaches x ${px(box.r)} between y ${S.band.y0} and ${S.band.y1}, under the app's buttons (clear to x ${S.band.x})`);
  return out;
}

/**
 * How many words a statement is to read: the longer of its English words and its Chinese (four characters read like one word, and a
 * Latin word inside the Chinese is a word). ✦ is a picture, not a word.
 */
export function wordCount({ en = '', zh = '' }) {
  const enWords = (en.match(/[A-Za-z0-9][A-Za-z0-9'’.&+-]*/g) ?? []).length;
  const han = (zh.match(/\p{Script=Han}/gu) ?? []).length, latin = (zh.match(/[A-Za-z0-9][A-Za-z0-9.&+-]*/g) ?? []).length;
  return Math.max(enWords, han / 4 + latin);
}
/** Seconds a statement must stand still and whole. */
export const readingTime = (pair) => Math.max(1.3, 0.6 + 0.28 * wordCount(pair));

/** What a line of COPY may not hold. */
const BANNED = [
  [/[,.，。;；、:：]\s*$/u, 'ends in punctuation'],
  [/^\s|\s$/u, 'has a space at its end'],
  [/https?:|www\.|\.(?:com|net|org|io|hk|app)\b|link in bio|連結在簡介|簡介連結/iu, 'shows a web address'],
  [/gemini|hydrogen|helium|google|openai|chatgpt|\bgpt\b|gpt-?\d|claude|anthropic|deepseek|qwen|llama|copilot/iu, 'names a model or a company'],
  [/HKEAA|考評局/iu, 'names the HKEAA'],
  [/舒緩/u, 'writes 舒緩 (the film uses 紓緩)'],
  [/\bdevelop\b|twin set|變式題/iu, 'names something only preview builds have'],
  [/[试题价学写还样说这个们对应评员级过为图线开关门问间时数码单点报导进远连达运动发现头条东车书长马让请读课谁调认议论设计记许讲证词译话该详误语帐户获费适于终览选项简体]/u, 'has a simplified character (Hong Kong Traditional only)'],
];
export const copyProblems = (line) => BANNED.filter(([re]) => re.test(line)).map(([, why]) => why);

/** The point: px it may move in one frame at 60 fps. A quick arc peaks near 100; past the limit the eye sees a jump, not a move. */
export const POINT = { fast: 110, jump: 170, line: 6 };

/** Runs of consecutive true values: [[from, to], …] (indices, both ends included). */
export function runs(flags) {
  const out = [];
  let a = -1;
  flags.forEach((f, i) => {
    if (f && a < 0) a = i;
    if (!f && a >= 0) { out.push([a, i - 1]); a = -1; }
  });
  if (a >= 0) out.push([a, flags.length - 1]);
  return out;
}

/** px moved between two looks at the point, or null when it isn't drawn in both. */
export const seen = (p) => Boolean(p && (p.k ?? 1) > 0.05);
export const moved = (a, b) => (seen(a) && seen(b) ? Math.hypot(b.x - a.x, b.y - a.y) : null);

/** How the point is handed over at a line between two acts: `before` = its last two frames in the old act, `after` = its first in the new one. */
export function handOver([a0, a1], b) {
  if (!seen(a1) && !seen(b)) return { ok: true, note: 'no point on either side' };
  if (!seen(a1)) return { ok: false, note: `the point appears at (${Math.round(b.x)}, ${Math.round(b.y)}), it is not there one frame earlier` };
  if (!seen(b)) return { ok: false, note: `the point is at (${Math.round(a1.x)}, ${Math.round(a1.y)}) and gone one frame later` };
  const d = moved(a1, b), speed = moved(a0, a1) ?? 0; // a point on the move goes on moving: that much is not a jump
  const size = Math.abs((a1.k ?? 1) - (b.k ?? 1));
  const where = `(${Math.round(a1.x)}, ${Math.round(a1.y)}) → (${Math.round(b.x)}, ${Math.round(b.y)})`;
  if (d > POINT.line + speed) return { ok: false, d, note: `it jumps ${d.toFixed(0)} px, ${where}` };
  if (size > 0.25) return { ok: false, d, note: `its size changes from ${(a1.k ?? 1).toFixed(2)} to ${(b.k ?? 1).toFixed(2)} at ${where}` };
  return { ok: true, d, note: `${d.toFixed(1)} px apart at ${where}` };
}

/** Two boxes share more than `tol` px in both directions. */
export const overlap = (a, b, tol = 4) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > tol && Math.min(a.b, b.b) - Math.max(a.t, b.t) > tol;

/** A scene's source that only puts its words on the frame (no picture, no drawn shape) is a placeholder. */
export const isPlaceholder = (source) => !/\b(piece|stack|inkLayer|dot|stroke|star|mark|plot)\(/.test(source);
