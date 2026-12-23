import { fromRuns } from '@/generate/validate';
import { hasEssayNote, referencedSources, withSourceReference } from '@/model/drq';
import type { MarkScheme } from '@/model/markSchemeTypes';
import type { BiText, ContentBlock, DiagramBlock, QuestionPart, QuestionSubPart, SourceBlock, StructuredQuestion, TableBlock } from '@/model/types';
import { draftKeyPoints, drqQuestion, essayGroups, type DrqBuildOptions } from './build';
import { movedLetters, partLetters, type DrqCame } from './edit';
import type { BiDraft, DrqDraft, DrqPartDraft, EssayDraft, SourceDraft } from './types';

/**
 * A DRQ that is already on the paper, changed in words (k-1058, u-7r1o). Two steps, both pure:
 *
 * - `draftOfPaper`: the DRQ as the paper has it now. The writer's draft stays the base (it knows
 *   each fact, need and key point, which no paper holds), with whatever the teacher typed over on
 *   the page read back into it, so a change starts from their words and never from ours.
 * - `putInPaper`: the changed DRQ into that question, piece by piece. A piece the change left alone
 *   is the paper's own block, not a rebuilt one: its words, formatting, answer lines, tags and ids
 *   stay. Only what differs is written, and what the teacher typed there since is named (`lost`).
 *
 * "The same" is judged on what a reader sees (`readSource`, `readPart`), never on ids or styling.
 */

const biOf = (t: BiText | undefined): BiDraft => ({ en: fromRuns(t?.en ?? []).trim(), zh: fromRuns(t?.zh ?? []).trim() });
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const NONE: BiDraft = { en: '', zh: '' };

type SourceRead = Pick<SourceDraft, 'kind' | 'caption' | 'credit' | 'table' | 'paragraphs' | 'chart' | 'views' | 'issue'>;

/** What a Source prints; null when it holds something a draft can't (a merged table, a picture among its words). */
function readSource(block: SourceBlock, was: SourceDraft['kind']): SourceRead | null {
  const label = biOf(block.label);
  const read: SourceRead = {
    kind: was,
    caption: { en: label.en.replace(/^Source [A-Z]\s*:\s*/, ''), zh: label.zh.replace(/^資料\s*[A-Z]\s*[：:]\s*/, '') },
    credit: biOf(block.footnote),
    table: [],
    paragraphs: [],
    chart: { categories: [], series: [], yTitle: NONE, xTitle: NONE },
    views: [],
    issue: NONE,
  };
  // The teacher's own picture: only its caption and credit are words.
  if (was === 'picture') return read;
  const [first] = block.blocks;
  if (block.blocks.length > 0 && block.blocks.every((b) => b.kind === 'paragraph')) return { ...read, kind: 'text', paragraphs: block.blocks.map((b) => (b.kind === 'paragraph' ? biOf(b.text) : NONE)).filter((p) => p.en || p.zh) };
  if (block.blocks.length !== 1) return null;
  if (first.kind === 'table') {
    if (first.rows.some((r) => r.cells.some((c) => c.covered || c.image || (c.colSpan ?? 1) > 1 || (c.rowSpan ?? 1) > 1))) return null;
    const rows = first.rows.map((r) => r.cells.map((c) => biOf(c.text)));
    return was === 'views' && rows.every((r) => r.length === 2) ? { ...read, views: rows.map(([who, says]) => ({ who, says })) } : { ...read, kind: 'table', table: rows };
  }
  if (first.kind !== 'diagram') return null;
  const { chart, forum, stakeholder } = first.diagram;
  if (chart) {
    return {
      ...read,
      kind: chart.kind === 'line' ? 'lineChart' : 'barChart',
      chart: { categories: chart.categories.map(biOf), series: chart.series.map((s) => ({ label: biOf(s.label), values: s.values.map((v) => v ?? NaN) })), yTitle: biOf(chart.yTitle), xTitle: biOf(chart.xTitle) },
    };
  }
  if (forum) return { ...read, kind: 'forum', views: forum.bubbles.map((b) => ({ who: biOf(b.speaker), says: biOf(b.text) })) };
  if (stakeholder) return { ...read, kind: 'stakeholders', issue: biOf(stakeholder.issue), views: stakeholder.stakeholders.map((s) => ({ who: biOf(s.label), says: biOf(s.view) })) };
  return null;
}

/** A scheme's groups as a draft holds them; null for one it can't (levels, a second route, a point's figure). */
function readScheme(scheme: MarkScheme | undefined): { groups: DrqPartDraft['scheme']['groups'] } | null {
  if (!scheme) return { groups: [] };
  if (scheme.routes.length !== 1 || scheme.levels?.length) return null;
  const groups = scheme.routes[0].groups;
  if (groups.some((g) => g.firstOnly || g.points.some((p) => p.blocks?.length))) return null;
  return {
    groups: groups.map((g) => ({
      heading: biOf(g.heading),
      each: g.each ?? 0,
      take: g.take ?? 0,
      max: g.max ?? 0,
      points: g.points.map((p) => ({ text: biOf(p.text), marks: p.marks ?? 0, alternatives: (p.alternatives ?? []).map(biOf) })),
    })),
  };
}

/** A leaf's one paragraph of words; null when it holds more than that. */
const readWords = (blocks: readonly ContentBlock[]): BiDraft | null => (blocks.length === 1 && blocks[0].kind === 'paragraph' ? biOf(blocks[0].text) : null);

interface LeafRead {
  text: BiDraft | null;
  marks: number;
  scheme: ReturnType<typeof readScheme>;
}
interface PartRead extends LeafRead {
  sources: string[];
  subParts: LeafRead[];
}
interface EssayRead {
  /** The lead, the strategy table and the discuss line. */
  question: Pick<EssayDraft, 'lead' | 'options' | 'discuss'> | null;
  marks: number;
  scheme: ReturnType<typeof readScheme>;
}

const readLeaf = (l: QuestionPart | QuestionSubPart): LeafRead => ({ text: readWords(l.blocks), marks: l.marks ?? 0, scheme: readScheme(l.scheme) });

function readPart(part: QuestionPart): PartRead {
  const sources = referencedSources(part.blocks);
  return { ...readLeaf({ ...part, blocks: withSourceReference(part.blocks, []) }), sources, subParts: (part.subParts ?? []).map(readLeaf) };
}

const DISCUSS = { en: /^With reference to the above sources and your own knowledge in Economics, discuss\s*/, zh: /^參考以上資料及就你的經濟學知識，討論/ };

function readEssay(part: QuestionPart): EssayRead {
  const marks = part.marks ?? 0;
  const scheme = readScheme(part.scheme);
  const at = part.blocks.findIndex((b) => b.kind === 'table');
  const table = part.blocks[at] as TableBlock | undefined;
  const words = part.blocks.filter((b) => b.kind === 'paragraph');
  const last = part.blocks.at(-1);
  const plainShape = !part.subParts?.length && last?.kind === 'paragraph' && words.length + (table ? 1 : 0) === part.blocks.length && words.length <= 2 && (!table || (table.rows.every((r) => r.cells.length === 2) && at === part.blocks.length - 2));
  if (!plainShape || last?.kind !== 'paragraph') return { question: null, marks, scheme };
  const said = biOf(last.text);
  // Without its set opening line the words could not be put back as they read.
  if ((said.en && !DISCUSS.en.test(said.en)) || (said.zh && !DISCUSS.zh.test(said.zh))) return { question: null, marks, scheme };
  const lead = words.length === 2 && words[0].kind === 'paragraph' ? biOf(words[0].text) : NONE;
  return {
    question: { lead, options: (table?.rows ?? []).map((r) => ({ who: biOf(r.cells[0].text), says: biOf(r.cells[1].text) })), discuss: { en: said.en.replace(DISCUSS.en, ''), zh: said.zh.replace(DISCUSS.zh, '') } },
    marks,
    scheme,
  };
}

/**
 * The essay's grid with the points as the paper words them, or null when they no longer sit in the
 * grid's own order (a point added, a "Strategy 1:" taken off): then the key can't be read back.
 */
function gridOf(essay: EssayDraft, groups: NonNullable<EssayRead['scheme']>['groups']): Pick<EssayDraft, 'criteria' | 'either'> | null {
  // What the builder puts around each point, taken off again: found by building the grid with marks in place of words.
  const mark: BiDraft = { en: '\u0001', zh: '\u0001' };
  const marked: EssayDraft = { ...essay, criteria: essay.criteria.map((c) => ({ ...c, options: c.options.map((o) => ({ ...o, points: o.points.map(() => mark) })), why: mark })), either: essay.either.map(() => mark) };
  const frame = essayGroups(marked);
  if (frame.length !== groups.length || frame.some((g, i) => g.points.length !== groups[i].points.length)) return null;
  let ok = true;
  const inner = (at: BiDraft, said: BiDraft): BiDraft => {
    const side = (f: string, s: string) => {
      if (!s) return '';
      const [head, tail] = f.split('\u0001');
      if (!s.startsWith(head) || !s.endsWith(tail) || s.length < head.length + tail.length) ok = false;
      return s.slice(head.length, s.length - tail.length);
    };
    return { en: side(at.en, said.en), zh: side(at.zh, said.zh) };
  };
  const words = frame.map((g, i) => g.points.map((p, j) => inner(p, groups[i].points[j].text)));
  const criteria = essay.criteria.map((c, i) => {
    let k = 0;
    const options = c.options.map((o, j) => (j < 2 ? { ...o, points: o.points.map(() => words[i]?.[k++] ?? NONE) } : o));
    return { ...c, name: groups[i]?.heading ?? c.name, options, why: words[i]?.[k] ?? c.why };
  });
  const read = { criteria, either: essay.either.map((e, i) => words[essay.criteria.length]?.[i] ?? e) };
  if (!ok) return null;
  const back = essayGroups({ ...essay, ...read });
  return back.every((g, i) => same(g.heading, groups[i].heading) && same(g.points, groups[i].points.map((p) => p.text))) ? read : null;
}

/** The stem cut at its Sources: what comes before them, then each with whatever the teacher put after it. */
function segments(blocks: readonly ContentBlock[]): { before: ContentBlock[]; sources: Array<{ source: SourceBlock; after: ContentBlock[] }> } {
  const before: ContentBlock[] = [];
  const sources: Array<{ source: SourceBlock; after: ContentBlock[] }> = [];
  for (const b of blocks) {
    if (b.kind === 'source') sources.push({ source: b, after: [] });
    else (sources.at(-1)?.after ?? before).push(b);
  }
  return { before, sources };
}

/** Whether the question still has the DRQ's Sources and parts, one for one: what both steps go by. */
export function stillThatDrq(question: StructuredQuestion, base: DrqDraft): boolean {
  return segments(question.blocks).sources.length === base.sources.length && question.parts.length === base.parts.length + 1 + base.after.length;
}

/** Whether a question is this DRQ by what it reads: its pieces, and at least one Source word for word. */
export function looksLikeDrq(question: StructuredQuestion, draft: DrqDraft): boolean {
  if (!stillThatDrq(question, draft)) return false;
  const built = segments(drqQuestion(draft, { answerSpace: false }).blocks).sources;
  return segments(question.blocks).sources.some((s, i) => {
    const read = readSource(s.source, draft.sources[i].kind);
    return read !== null && same(read, readSource(built[i].source, draft.sources[i].kind));
  });
}

/** The DRQ as the paper reads now; null when Sources or parts were added or taken out by hand. */
export function draftOfPaper(question: StructuredQuestion, base: DrqDraft): DrqDraft | null {
  if (!stillThatDrq(question, base)) return null;
  const built = drqQuestion(base, { answerSpace: false });
  const [mine, theirs] = [segments(built.blocks), segments(question.blocks)];
  const introNow = readWords(theirs.before);
  const intro = theirs.before.length === 0 ? NONE : introNow;
  const sources = base.sources.map((s, i) => {
    const now = readSource(theirs.sources[i].source, s.kind);
    return !now || same(now, readSource(mine.sources[i].source, s.kind)) ? s : { ...s, ...now };
  });
  const n = base.parts.length;
  const leaf = <L extends { text: BiDraft; marks: number; scheme: DrqPartDraft['scheme'] }>(d: L, was: LeafRead, now: LeafRead): L => ({
    ...d,
    ...(now.text && !same(now.text, was.text) ? { text: now.text } : {}),
    ...(now.marks !== was.marks ? { marks: now.marks } : {}),
    ...(now.scheme && !same(now.scheme, was.scheme) ? { scheme: now.scheme } : {}),
  });
  const part = (p: DrqPartDraft, i: number): DrqPartDraft => {
    const [was, now] = [readPart(built.parts[i]), readPart(question.parts[i])];
    const next = leaf(p, was, now);
    return {
      ...next,
      ...(same(now.sources, was.sources) ? {} : { sources: now.sources }),
      ...(now.subParts.length === p.subParts.length ? { subParts: p.subParts.map((s, j) => leaf(s, was.subParts[j], now.subParts[j])) } : {}),
    };
  };
  const [was, now] = [readEssay(built.parts[n]), readEssay(question.parts[n])];
  let essay: EssayDraft = { ...base.essay, ...(now.question && !same(now.question, was.question) ? now.question : {}), marks: now.marks };
  if (now.scheme && !same(now.scheme, was.scheme)) essay = { ...essay, ...gridOf(base.essay, now.scheme.groups) };
  return { ...base, intro: intro ?? base.intro, sources, parts: base.parts.map(part), essay, after: base.after.map((p, i) => part(p, n + 1 + i)) };
}

/** A change's way back into the paper: the DRQ as the paper read when it was asked, and where each piece was. */
export interface DrqOnPaper {
  base: DrqDraft;
  came: DrqCame;
}

const LETTER = (i: number) => String.fromCharCode(65 + i);
const allParts = (d: DrqDraft): string[] => {
  const l = partLetters(d);
  return [...l.before, l.essay, ...l.after];
};

/** A version that wasn't made from the paper: each piece is the one under its letter there. */
export function cameByLetter(base: DrqDraft, draft: DrqDraft): DrqCame {
  const keep = (now: readonly string[], before: readonly string[]) => now.map((l) => (before.includes(l) ? l : ''));
  const [before, after] = [partLetters(base), partLetters(draft)];
  return {
    sources: keep(draft.sources.map((_, i) => LETTER(i)), base.sources.map((_, i) => LETTER(i))),
    // The essay is always the essay, whatever its letter.
    parts: [...keep(after.before, before.before), before.essay, ...after.after.map((_, i) => before.after[i] ?? '')],
  };
}

/** Two changes one after the other as one. */
export function cameThrough(first: DrqCame, then: DrqCame): DrqCame {
  const via = (list: readonly string[], from: readonly string[], index: (l: string) => number) => list.map((l) => (l ? (from[index(l)] ?? '') : ''));
  return { sources: via(then.sources, first.sources, (l) => l.charCodeAt(0) - 65), parts: via(then.parts, first.parts, (l) => l.charCodeAt(0) - 97) };
}

/** `x` with every source it names under its new letter; ids and pictures as they are. */
function lettersMoved<T>(x: T, to: ReadonlyMap<string, string>): T {
  if ([...to].every(([a, b]) => a === b)) return x;
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === 'string') return key === 'id' || key === 'src' ? v : movedLetters(v, to);
    if (Array.isArray(v)) return v.map((each) => walk(each));
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, each]) => [k, walk(each, k)])) : v;
  };
  return walk(x) as T;
}

/** A rebuilt table on the paper's own one: its look, widths and every cell whose words are the same. */
function tableOnto(paper: TableBlock, built: TableBlock): TableBlock {
  const columns = (t: TableBlock) => t.rows[0]?.cells.length ?? 0;
  if (columns(paper) !== columns(built)) return { ...built, id: paper.id };
  return {
    ...paper,
    rows: built.rows.map((r, i) => {
      const old = paper.rows[i];
      if (!old || old.cells.length !== r.cells.length) return r;
      return { ...old, cells: r.cells.map((c, j) => (same(biOf(c.text), biOf(old.cells[j].text)) ? old.cells[j] : { ...old.cells[j], text: c.text })) };
    }),
  };
}

/** A rebuilt figure on the paper's own one: its size, scale and pictures stay. */
function figureOnto(paper: DiagramBlock, built: DiagramBlock): DiagramBlock {
  const [p, b] = [paper.diagram, built.diagram];
  if (p.chart && b.chart) return { ...paper, diagram: { ...p, chart: { ...p.chart, ...b.chart, series: b.chart.series.map((s, i) => ({ ...s, id: p.chart!.series[i]?.id ?? s.id })) } } };
  if (p.forum && b.forum) return { ...paper, diagram: { ...p, forum: { ...p.forum, bubbles: b.forum.bubbles.map((x, i) => ({ ...p.forum!.bubbles[i], ...x, id: p.forum!.bubbles[i]?.id ?? x.id })) } } };
  if (p.stakeholder && b.stakeholder) return { ...paper, diagram: { ...p, stakeholder: { ...p.stakeholder, ...b.stakeholder } } };
  return { ...built, id: paper.id };
}

function sourceOnto(paper: SourceBlock, built: SourceBlock, kind: SourceDraft['kind']): SourceBlock {
  const [old, next] = [paper.blocks[0], built.blocks[0]];
  const { footnote: _was, ...rest } = paper;
  void _was;
  const blocks =
    kind === 'picture' ? paper.blocks : old?.kind === 'table' && next?.kind === 'table' && paper.blocks.length === 1 ? [tableOnto(old, next)] : old?.kind === 'diagram' && next?.kind === 'diagram' && paper.blocks.length === 1 ? [figureOnto(old, next)] : built.blocks;
  return { ...rest, label: built.label, blocks, ...(built.footnote ? { footnote: built.footnote } : {}) };
}

/**
 * The changed DRQ in the place of the one on the paper. `lost`: the places ("Source B", "(c)") where
 * something the teacher typed since is written over; empty in the usual case. Null when the
 * question no longer has the DRQ's Sources and parts.
 */
export function putInPaper(question: StructuredQuestion, draft: DrqDraft, { base, came }: DrqOnPaper, opts: DrqBuildOptions): { question: StructuredQuestion; lost: string[] } | null {
  if (!stillThatDrq(question, base) || came.sources.length !== draft.sources.length || came.parts.length !== draft.parts.length + 1 + draft.after.length) return null;
  const [was, next] = [drqQuestion(base, opts), drqQuestion(draft, opts)];
  const [wasSeg, nextSeg, now] = [segments(was.blocks), segments(next.blocks), segments(question.blocks)];
  const lost: string[] = [];
  const to = new Map(came.sources.flatMap((l, i): Array<[string, string]> => (l ? [[l, LETTER(i)]] : [])));
  /** Whether the change left a piece as it was, but for the letters it names. */
  const kept = (before: unknown, after: unknown) => same(lettersMoved(before, to), after);
  const touched = (where: string, before: unknown, paper: unknown) => {
    if (!same(before, paper) && !lost.includes(where)) lost.push(where);
  };

  // The opening line.
  let before = now.before;
  if (!same(readWords(wasSeg.before), readWords(nextSeg.before))) {
    if (now.before.length) touched('intro', readWords(wasSeg.before), readWords(now.before));
    const [line] = nextSeg.before;
    const [old, ...more] = now.before;
    before = !line ? more : old?.kind === 'paragraph' && line.kind === 'paragraph' ? [{ ...old, text: line.text }, ...more] : [line, ...now.before];
  }

  // The Sources, each with what the teacher put after it.
  const sources = nextSeg.sources.flatMap(({ source: built }, i) => {
    const at = came.sources[i] ? came.sources[i].charCodeAt(0) - 65 : -1;
    const here = now.sources[at];
    if (!here) return [built];
    const [old, kind] = [base.sources[at], draft.sources[i].kind];
    const [wasRead, nextRead] = [readSource(wasSeg.sources[at].source, old.kind), readSource(built, kind)];
    if (kept(wasRead, nextRead)) return [lettersMoved(here.source, to), ...here.after];
    touched(`Source ${LETTER(at)}`, wasRead, readSource(here.source, old.kind));
    return [sourceOnto(here.source, built, kind), ...here.after];
  });

  // The parts: words, marks and scheme each on their own.
  const oldLetters = allParts(base);
  const newLetters = allParts(draft);
  const essayAt = draft.parts.length;
  const leaf = <L extends QuestionPart | QuestionSubPart>(where: string, paper: L, built: L, read: (l: L) => LeafRead, wasLeaf: L): L => {
    const [w, n, p] = [read(wasLeaf), read(built), read(paper)];
    let out = paper;
    const refs = (l: L) => ('subParts' in l || l.blocks.length ? referencedSources(l.blocks) : []);
    if (!kept(w.text, n.text) || !same(refs(wasLeaf).map((l) => to.get(l) ?? l).sort(), refs(built))) {
      touched(where, [w.text, refs(wasLeaf)], [p.text, refs(paper)]);
      out = { ...out, blocks: paper.blocks.length === 1 && paper.blocks[0].kind === 'paragraph' && built.blocks[0]?.kind === 'paragraph' ? [{ ...paper.blocks[0], text: built.blocks[0].text }] : built.blocks };
    } else out = { ...out, blocks: lettersMoved(paper.blocks, to) };
    if (w.marks !== n.marks) {
      touched(where, w.marks, p.marks);
      const { marks: _m, answerSpace: _a, ...rest } = out;
      void _m;
      void _a;
      out = { ...rest, ...(built.marks !== undefined ? { marks: built.marks } : {}), ...(paper.answerSpace !== undefined && built.answerSpace !== undefined ? { answerSpace: built.answerSpace } : paper.answerSpace !== undefined ? { answerSpace: paper.answerSpace } : {}) } as L;
    }
    if (!kept(w.scheme, n.scheme)) {
      touched(where, w.scheme, p.scheme);
      const { scheme: _s, ...rest } = out;
      void _s;
      out = { ...rest, ...(built.scheme ? { scheme: built.scheme } : {}) } as L;
    } else if (out.scheme) out = { ...out, scheme: lettersMoved(out.scheme, to) };
    return out;
  };
  const parts = next.parts.map((built, i): QuestionPart => {
    const at = came.parts[i] ? oldLetters.indexOf(came.parts[i]) : -1;
    const paper = question.parts[at];
    const wasPart = was.parts[at];
    if (!paper || !wasPart) return built;
    const where = `(${oldLetters[at]})`;
    if (i === essayAt) {
      const [w, n, p] = [readEssay(wasPart), readEssay(built), readEssay(paper)];
      let out: QuestionPart = paper;
      if (!kept(w.question, n.question)) {
        touched(where, w.question, p.question);
        const old = paper.blocks.find((b) => b.kind === 'table');
        out = { ...out, blocks: built.blocks.map((b) => (b.kind === 'table' && old?.kind === 'table' ? tableOnto(old, b) : b)) };
      } else out = { ...out, blocks: lettersMoved(paper.blocks, to) };
      if (w.marks !== n.marks) {
        touched(where, w.marks, p.marks);
        out = { ...out, marks: built.marks, ...(paper.answerSpace !== undefined && built.answerSpace !== undefined ? { answerSpace: built.answerSpace } : {}) };
      }
      if (!kept(w.scheme, n.scheme)) {
        touched(where, w.scheme, p.scheme);
        out = { ...out, scheme: built.scheme };
      } else {
        if (out.scheme) out = { ...out, scheme: lettersMoved(out.scheme, to) };
        // New marks move the essay's content max with them.
        if (w.marks !== n.marks && out.scheme && built.scheme) out = { ...out, scheme: { ...out.scheme, contentMax: built.scheme.contentMax } };
      }
      // Its note names its letter.
      if (oldLetters[at] !== newLetters[i] && hasEssayNote(paper) && built.blocksBefore) out = { ...out, blocksBefore: [...built.blocksBefore, ...(paper.blocksBefore ?? []).slice(1)] };
      return out;
    }
    const strip = (part: QuestionPart): LeafRead => readPart(part);
    const out = leaf<QuestionPart>(where, paper, built, strip, wasPart);
    const [subsWas, subsNext, subsNow] = [wasPart.subParts ?? [], built.subParts ?? [], paper.subParts ?? []];
    if (subsWas.length === subsNext.length && subsNow.length === subsWas.length) return subsNow.length ? { ...out, subParts: subsNow.map((s, j) => leaf<QuestionSubPart>(where, s, subsNext[j], readLeaf, subsWas[j])) } : out;
    if (same(subsWas.map(readLeaf), subsNext.map(readLeaf))) return out;
    touched(where, subsWas.map(readLeaf), subsNow.map(readLeaf));
    const { subParts: _subs, ...rest } = out;
    void _subs;
    return { ...rest, ...(subsNext.length ? { subParts: subsNext } : {}) };
  });

  const [tagsWas, tagsNext] = [draftKeyPoints(base), draftKeyPoints(draft)];
  return {
    question: {
      ...question,
      blocks: [...before, ...sources],
      parts,
      // Topics the teacher set stay; the DRQ's own follow its key points.
      ...(same(question.tags ?? [], tagsWas) && tagsNext.length ? { tags: tagsNext } : {}),
      aiMade: true,
    },
    lost,
  };
}
