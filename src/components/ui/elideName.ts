/**
 * Shortening a document's name to fit, without losing the part that tells it apart (k-0762).
 *
 * A school's papers all start the same way ("DBS S6 Economics 2024 Mock Paper 1",
 * "… Paper 2"), so the ordinary end-cut ("DBS S6 Econ…") leaves every one of them reading
 * alike — the teacher cannot tell which paper is open. Here the name keeps its first word
 * (which school) and as much of its **end** as fits ("DBS … 2024 Mock Paper 1"), and when
 * the teacher's other documents share a longer start, the cut falls inside that shared
 * part so the words that differ stay on screen.
 *
 * Pure: the caller says what fits (a measured width, a line count), this decides the text.
 */

export const ELLIPSIS = '…';

/** Fewer characters of a name's end than this are not worth keeping its first word for. */
const MIN_TAIL = 6;

/** Han, kana and Hangul: a run of these has no spaces to cut at, so it is cut by count. */
const WIDE = /[぀-ヿ㐀-鿿가-힯豈-﫿]/;

/**
 * The name's first word, kept at the front of a shortened name: the school or class
 * code that starts most real names ("DBS", "S6A", "拔萃"). Long first "words" — a Chinese
 * name without spaces, a URL-ish run — are cut to a few characters instead.
 */
export function leadingWord(name: string): string {
  const word = /^\S+/.exec(name)?.[0] ?? '';
  // A bracket opens a gloss of the first word, not more of it: "DBS(Diocesan…" keeps "DBS".
  const bare = word.split(/[(（[【「]/)[0] || word;
  if (WIDE.test(bare)) return [...bare].slice(0, 4).join('');
  return bare.length <= 12 ? bare : '';
}

/**
 * Where this name stops matching its closest neighbour: the start of the first word that
 * differs from any other name in `others`. `undefined` when no other name shares more than
 * the first word (nothing to protect beyond what the end-keeping cut already shows).
 */
export function sharedStart(name: string, others: readonly string[]): number | undefined {
  let longest = 0;
  for (const raw of others) {
    const other = raw.trim();
    if (!other || other === name) continue;
    let i = 0;
    while (i < name.length && i < other.length && name[i] === other[i]) i++;
    longest = Math.max(longest, i);
  }
  if (longest === 0 || longest >= name.length) return undefined;
  // Back to the start of the word the difference falls in. A run of wide characters has
  // no words, so it protects from the differing character itself.
  let start = longest;
  if (!WIDE.test(name[start] ?? '')) {
    const wordStart = (i: number) => {
      while (i > 0 && !/\s/.test(name[i - 1])) i--;
      return i;
    };
    // A difference that starts a word ("Paper 1" / "Paper 2") keeps the word before it
    // too: "1" alone says little. One inside a word ("2023" / "2024") keeps that word.
    const atWordStart = start === wordStart(start);
    start = wordStart(start);
    if (atWordStart) start = wordStart(name.slice(0, start).trimEnd().length);
  }
  // Past the first word (and its space), which the shortened name keeps anyway. A wide
  // run counts only the characters `leadingWord` keeps of it.
  const lead = leadingWord(name);
  const firstWord = WIDE.test(lead) ? lead.length : (/^\S+\s*/.exec(name)?.[0].length ?? 0);
  return start > firstWord ? start : undefined;
}

/** The smallest `lo..hi` index for which `ok` holds, given `ok` holds from some point on. */
function firstTrue(lo: number, hi: number, ok: (i: number) => boolean): number | undefined {
  if (lo > hi || !ok(hi)) return undefined;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ok(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** The largest `lo..hi` index for which `ok` holds, given `ok` holds up to some point. */
function lastTrue(lo: number, hi: number, ok: (i: number) => boolean): number | undefined {
  if (lo > hi || !ok(lo)) return undefined;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ok(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * `name`, shortened in the middle until `fits` says yes.
 *
 * - The whole name when it fits.
 * - Else first word + "…" + the longest end that fits: "DBS … 2024 Mock Paper 1".
 * - When `keepFrom` (from {@link sharedStart}) marks where this name differs from another
 *   and the end-keeping cut would hide that point, the words from there are shown instead,
 *   cut at their own end: "DBS … 2023 Mock Pap…" beside "DBS … 2024 Mock Pap…".
 * - When even the first word does not fit beside an end, just "…" + the end.
 */
export function elideName(
  name: string,
  fits: (text: string) => boolean,
  options: { keepFrom?: number } = {},
): string {
  const text = name.trim();
  if (!text || fits(text)) return text;

  const head = leadingWord(text);
  const chars = [...text];
  // Index into code points, so a cut never splits a surrogate pair.
  const tailFrom = (i: number) => chars.slice(i).join('').trimStart();
  const headLen = [...head].length;
  const gap = head && /\s/.test(text[head.length] ?? '') ? ' ' : '';
  const front = head ? `${head}${gap}${ELLIPSIS}${gap}` : ELLIPSIS;

  const withHead = (i: number) => `${front}${tailFrom(i)}`;
  let cut = head ? firstTrue(headLen + 1, chars.length - 1, (i) => fits(withHead(i))) : undefined;
  // A first word beside a scrap of the end ("DBS … 1") says less than the end alone
  // ("…Paper 1"): below a few characters of end, the first word gives way.
  if (cut !== undefined && chars.length - cut < MIN_TAIL) cut = undefined;

  if (cut !== undefined) {
    // Tidy the cut to a word start when one is close: "… S6 Economics" over "…ool) S6 Economics".
    const atWordStart = /\s/.test(chars[cut - 1] ?? ' ');
    for (let i = cut; !atWordStart && i < Math.min(cut + 10, chars.length - 1); i++) {
      if (/\s/.test(chars[i])) {
        cut = i + 1;
        break;
      }
    }
    const keepFrom = options.keepFrom;
    if (keepFrom === undefined || cut <= [...text.slice(0, keepFrom)].length) return withHead(cut);

    // The cut hides where this name differs from its neighbour: show from there instead.
    const from = [...text.slice(0, keepFrom)].length;
    const middle = (end: number) => `${front}${chars.slice(from, end).join('').trimEnd()}${ELLIPSIS}`;
    const end = lastTrue(from + 1, chars.length - 1, (e) => fits(middle(e)));
    return end !== undefined ? middle(end) : withHead(cut);
  }

  // No room for the first word: the end alone.
  const bare = (i: number) => `${ELLIPSIS}${tailFrom(i)}`;
  const bareCut = firstTrue(1, chars.length - 1, (i) => fits(bare(i)));
  return bareCut !== undefined ? bare(bareCut) : ELLIPSIS;
}
