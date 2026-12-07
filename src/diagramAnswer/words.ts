import { groupPoints, routeGroups, schemeRoutes } from '@/model/markScheme';
import type { MarkScheme } from '@/model/markSchemeTypes';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { BiText } from '@/model/types';
import type { AnswerPiece, StepDir } from './types';

/**
 * The answer as the model reads it, and the few things code reads from the words itself:
 * which way a curve moves ("demand increases", "供應減少") and what happens to price and
 * quantity. Code only checks what it can read with confidence; silence is no opinion.
 */

const MAX_PIECES = 40;
const MAX_PIECE_CHARS = 400;

/** The side the answer is read in: the first of the paper's sides that has words. */
export function readingSide(sides: readonly Side[], texts: ReadonlyArray<BiText | undefined>): Side {
  for (const side of sides) if (texts.some((t) => plain(t?.[side]).trim())) return side;
  return sides[0] ?? 'en';
}

/** A text in sentences ("." "?" "!" "。" "；" and line breaks end one). */
export function sentencesOf(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?。！？；;])\s*/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length > 1);
}

/** The answer's sentences ("a1", "a2"…) then the marking points ("m1"…), in `side`. */
export function answerPieces(answer: BiText | undefined, scheme: MarkScheme | undefined, side: Side): AnswerPiece[] {
  const out: AnswerPiece[] = [];
  const cut = (s: string) => (s.length > MAX_PIECE_CHARS ? `${s.slice(0, MAX_PIECE_CHARS - 1)}…` : s);
  sentencesOf(plain(answer?.[side])).forEach((text, i) => out.push({ id: `a${i + 1}`, kind: 'answer', text: cut(text) }));
  let n = 0;
  if (scheme) {
    for (const route of schemeRoutes(scheme)) {
      for (const group of routeGroups(route)) {
        const heading = plain(group.heading?.[side]).trim();
        for (const point of groupPoints(group)) {
          const text = plain(point.text?.[side]).replace(/\s+/g, ' ').trim();
          if (!text) continue;
          n += 1;
          out.push({ id: `m${n}`, kind: 'point', text: cut(heading ? `${heading} ${text}` : text) });
        }
      }
    }
  }
  return out.slice(0, MAX_PIECES);
}

/** Pieces whose ids are in `ids`; every piece when none is named or none matches. */
export function piecesFor(pieces: readonly AnswerPiece[], ids: readonly string[]): AnswerPiece[] {
  const named = pieces.filter((p) => ids.includes(p.id));
  return named.length ? named : [...pieces];
}

// ── Which way a curve moves ──────────────────────────────────────────────────────

export type CurveFamily = 'falling' | 'rising' | 'upright';

const UP_WORDS = /\b(increases?|increased|increasing|rises?|rising|rose|grows?|expands?|expanded|higher|raised?)\b|增加|上升|上漲|擴張|提高/;
const DOWN_WORDS = /\b(decreases?|decreased|decreasing|falls?|falling|fell|drops?|dropped|declines?|declined|contracts?|reduced?|reduces|lower|lowered)\b|減少|下降|下跌|收縮|降低/;
const RIGHT = /\b(right(?:wards?)?|outwards?)\b|右移|向右|外移/;
const LEFT = /\b(left(?:wards?)?|inwards?)\b|左移|向左|內移/;
const UPWARD = /\b(upwards?|up)\b|上移|向上/;
const DOWNWARD = /\b(downwards?|down)\b|下移|向下/;

/** The words that name a curve of this family: demand / supply, in both languages. */
function subjectPattern(family: CurveFamily, own: string): RegExp {
  const ownKey = own.replace(/[^A-Za-z0-9]/g, '');
  const ownPart = ownKey ? `|\\b${ownKey}\\b` : '';
  if (family === 'falling') return new RegExp(`(aggregate demand|demand(?! curve shifts? along)(?!ed)|\\bAD\\b|\\bMSB\\b|\\bMPB\\b${ownPart}|總需求|需求)`, 'gi');
  if (family === 'rising') return new RegExp(`(aggregate supply|supply(?!ed)|\\bSRAS\\b|\\bAS\\b|\\bMSC\\b|\\bMPC\\b|\\bMC\\b${ownPart}|總供應|供應|供給)`, 'gi');
  return new RegExp(`(supply|\\bLRAS\\b${ownPart}|供應)`, 'gi');
}

/** "quantity demanded rises": a movement along a curve, not a shift. */
const ALONG = /quantity (demanded|supplied)|需求量|供應量|沿/;

/**
 * Which ways the words allow a curve of `family` (labelled `own`) to move, or null when
 * they say nothing about it. "Demand increases" allows right or up for a falling curve;
 * "supply decreases" left or up for a rising one; "shifts to the right" only right
 * (and its equal for that slope).
 */
export function allowedDirs(text: string, family: CurveFamily, own: string): Set<StepDir> | null {
  const lower = text.toLowerCase();
  const subject = subjectPattern(family, own);
  const found: Array<Set<StepDir>> = [];
  const ownKey = own.replace(/[^A-Za-z0-9]/g, '');
  for (const m of lower.matchAll(subject)) {
    const at = m.index ?? 0;
    // An abbreviation (AS, AD, MC, SRAS…) only as written in capitals, or as the curve's own
    // label: "As aggregate output is lower…" is not aggregate supply (k-0764 live set).
    const token = text.slice(at, at + m[0].length);
    if (/^[a-z]{1,5}$/i.test(token) && token !== token.toUpperCase() && token !== ownKey) continue;
    // The clause around the subject: a few words before ("an increase in demand"), to the
    // next clause break after.
    const window = lower.slice(Math.max(0, at - 18), at);
    const cut = Math.max(...[...window.matchAll(/[,;，；。]|\bwhile\b|\bbut\b|\band\b|\bwhereas\b|而|但/g)].map((b) => (b.index ?? 0) + b[0].length), 0);
    const before = window.slice(cut);
    const afterRaw = lower.slice(at + m[0].length);
    const stop = afterRaw.search(/[,;，；。]|\bwhile\b|\bbut\b|\band\b|\bwhereas\b|而|但/);
    const after = afterRaw.slice(0, stop === -1 ? 60 : Math.min(stop, 60));
    const clause = `${before} ${m[0]} ${after}`;
    if (ALONG.test(clause)) continue;
    const dirs = dirsOf(clause, family);
    if (dirs) found.push(dirs);
  }
  if (!found.length) return null;
  // Several clauses about one family (rare): any one of them may be the step's.
  const out = new Set<StepDir>();
  for (const set of found) for (const d of set) out.add(d);
  return out;
}

function dirsOf(clause: string, family: CurveFamily): Set<StepDir> | null {
  // Explicit sides first: "shifts to the right", "上移".
  const right = RIGHT.test(clause);
  const left = LEFT.test(clause);
  const up = UPWARD.test(clause) && !/\bgoes up\b|\bup to\b/.test(clause);
  const down = DOWNWARD.test(clause) && !/\bgoes down\b/.test(clause);
  const explicit = [right && 'right', left && 'left', up && 'up', down && 'down'].filter(Boolean) as StepDir[];
  if (explicit.length === 1) return new Set(withEquivalent(explicit[0], family));
  const more = UP_WORDS.test(clause);
  const less = DOWN_WORDS.test(clause);
  if (more === less) return null;
  if (family === 'upright') return new Set(more ? ['right'] : ['left']);
  if (family === 'falling') return new Set(more ? ['right', 'up'] : ['left', 'down']);
  return new Set(more ? ['right', 'down'] : ['left', 'up']);
}

/** A side and the side that means the same shift for this slope (supply up = supply left). */
function withEquivalent(dir: StepDir, family: CurveFamily): StepDir[] {
  if (family === 'upright') return [dir];
  const same: Record<CurveFamily, Partial<Record<StepDir, StepDir>>> = {
    falling: { right: 'up', up: 'right', left: 'down', down: 'left' },
    rising: { right: 'down', down: 'right', left: 'up', up: 'left' },
    upright: {},
  };
  const other = same[family][dir];
  return other ? [dir, other] : [dir];
}

// ── What happens to price and quantity ─────────────────────────────────────────

export type Change = 'up' | 'down';

const PRICE = /\b(equilibrium price|market price|price level|price|wage rate|wage)\b|價格|物價|工資/g;
const QUANTITY = /\b(equilibrium quantity|quantity transacted|quantity traded|quantity|output|employment|real gdp|real output)\b|交易量|成交量|產量|就業|實質本地生產總值|數量/g;

function claimIn(text: string, subject: RegExp): Change | null {
  const lower = text.toLowerCase();
  const seen = new Set<Change>();
  for (const m of lower.matchAll(subject)) {
    const at = (m.index ?? 0) + m[0].length;
    const tail = lower.slice(at);
    if (/^\s*(demanded|supplied)/.test(tail) || /^(需求量|供應量)/.test(lower.slice(m.index ?? 0))) continue;
    const stop = tail.search(/[,;，；。]|\bwhile\b|\bbut\b|\band\b|而|但/);
    const clause = tail.slice(0, stop === -1 ? 40 : Math.min(stop, 40));
    const up = UP_WORDS.test(clause);
    const down = DOWN_WORDS.test(clause);
    if (up !== down) seen.add(up ? 'up' : 'down');
  }
  return seen.size === 1 ? [...seen][0] : null;
}

/** What the words say price and quantity do, each null when they say nothing (or both ways). */
export function claimsIn(texts: readonly string[]): { price: Change | null; quantity: Change | null } {
  const joined = texts.join(' \n ');
  return { price: claimIn(joined, PRICE), quantity: claimIn(joined, QUANTITY) };
}
