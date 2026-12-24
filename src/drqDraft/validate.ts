import { clean, emptySides, glossaryPass, STEM_NUMBER, visible, type GlossaryContext } from '@/generate/validate';
import type { Glossary } from '@/glossary/types';
import { schemeOf } from '@/lqDraft/build';
import { schemeMax } from '@/model/markScheme';
import { referencedSources, sourceLetter, SOURCE_KINDS } from '@/model/drq';
import { MAX_CHART_CATEGORIES, MAX_CHART_SERIES, MAX_STAKEHOLDERS } from '@/model/diagram';
import type { Side } from '@/model/textSlots';
import { checkNearCopy, type CorpusIndex } from '@/questionStudio/nearCopy';
import { lookupCode } from '@/syllabus';
import { answerProblems, namesOnly, printsWords, takesUp } from './answers';
import { drqQuestion, essayGroups, hasWords, LETTERS } from './build';
import { isViews, namesNotes, saysWritten, tidyCredit, VIEWS_CREDIT } from './credit';
import { copiedRuns, copyIndex, type CopyTarget } from './copy';
import { dataFigures, repeats, saysNetExports, statesImports, sourceProblems, wordProblems } from './data';
import { drqText } from './exampleText';
import { DRQ_NOTE_MESSAGES as M } from './messages';
import { figureMismatch, figuresIn, isStated, isYear, showNumber, statedValues } from './numbers';
import { listed, placeWords, say } from './say';
import {
  DRQ_TOTAL,
  ESSAY_CRITERIA,
  ESSAY_MARKS,
  FACT_ORIGINS,
  type BiDraft,
  type ChartDraft,
  type CriterionDraft,
  type CheckedDrq,
  type CheckedPlan,
  type DrqArticle,
  type DrqDraft,
  type DrqExample,
  type DrqNote,
  type DrqPartDraft,
  type DrqPlan,
  type DrqSourceKind,
  type EssayDraft,
  type FactDraft,
  type FactOrigin,
  type NeedDraft,
  type PlanEssay,
  type PlanPart,
  type PlanSource,
  type SchemeDraft,
  type SourceDraft,
  type SubPartDraft,
  type ViewDraft,
} from './types';

/**
 * What the model returned, read and checked (k-0855). As `lqDraft/validate.ts`: hard failures
 * mean nothing can be built (no sources, no parts, empty words, marks that are not whole
 * numbers above 0, a source with nothing in it) and the teacher may try again; everything else
 * is a note beside the draft, never a reason to hide it (k-0531).
 */

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'];
/** A label the paper prints; a model that writes it would print it twice. */
const PART_LABEL = /^\s*[(（](?:[a-h]|[ivx]{1,4})[)）]\s*/i;
/** "Source B:" / "資料B：" at the head of a caption: the paper prints it. */
const CAPTION_LEAD = /^\s*(?:Source\s*[A-Z]\s*[:：.]|資料\s*[A-Z]\s*[:：])\s*/i;
/** "Refer to Source A." at the head of a part: the paper writes it from `sources`. */
const REFER_LEAD = /^\s*(?:Refer to Sources? [A-Z](?:(?:\s*,\s*|\s+and\s+)[A-Z])*\.|參閱資料[A-Z](?:[、及][A-Z])*。)\s*/;
const KINDS: readonly DrqSourceKind[] = [...SOURCE_KINDS, 'picture'];
const SIDE_LABEL: Record<Side, BiDraft> = { en: M.english, zh: M.chinese };

// ---- reading the reply ----

const str = (x: unknown): string => (typeof x === 'string' ? x : '');
const bi = (x: unknown): BiDraft => {
  const r = (x ?? {}) as { en?: unknown; zh?: unknown };
  return { en: str(r.en), zh: str(r.zh) };
};
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const obj = (x: unknown) => (x ?? {}) as Record<string, unknown>;
/** Keeps a non-integer visible to the checks (as NaN) instead of rounding it into range. */
const int = (x: unknown): number => (typeof x === 'number' && Number.isInteger(x) ? x : Number.NaN);
const rule = (x: unknown): number => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : 0);
const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : Number.NaN);
const letters = (x: unknown): string[] => list(x).map((l) => str(l).trim().toUpperCase()).filter((l) => /^[A-Z]$/.test(l));
const kind = (x: unknown): DrqSourceKind => (KINDS.includes(x as DrqSourceKind) ? (x as DrqSourceKind) : ('unknown' as DrqSourceKind));
const origin = (x: unknown): FactOrigin => (FACT_ORIGINS.includes(x as FactOrigin) ? (x as FactOrigin) : 'illustrative');

export function jsonOf(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const data: unknown = JSON.parse(text.slice(start, end + 1));
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function schemeFrom(raw: unknown): SchemeDraft {
  return {
    groups: list(obj(raw).groups).map((g) => {
      const group = obj(g);
      return {
        heading: bi(group.heading),
        each: rule(group.each),
        take: rule(group.take),
        max: rule(group.max),
        points: list(group.points).map((p) => {
          const point = obj(p);
          return { text: bi(point.text), marks: int(point.marks), alternatives: list(point.alternatives).map(bi) };
        }),
      };
    }),
  };
}

const needFrom = (n: unknown): NeedDraft => ({ source: str(obj(n).source).trim().toUpperCase(), words: bi(obj(n).words) });

const viewFrom = (v: unknown): ViewDraft => ({ who: bi(obj(v).who), says: bi(obj(v).says) });

function partFrom(raw: unknown): DrqPartDraft {
  const part = obj(raw);
  return {
    sources: letters(part.sources),
    needs: list(part.needs).map(needFrom),
    keyPoint: str(part.keyPoint).trim(),
    text: bi(part.text),
    marks: int(part.marks),
    scheme: schemeFrom(part.scheme),
    subParts: list(part.subParts).map((s): SubPartDraft => ({ text: bi(obj(s).text), marks: int(obj(s).marks), scheme: schemeFrom(obj(s).scheme) })),
  };
}

function chartFrom(raw: unknown): ChartDraft {
  const chart = obj(raw);
  return {
    categories: list(chart.categories).map(bi),
    series: list(chart.series).map((s) => ({ label: bi(obj(s).label), values: list(obj(s).values).map(num) })),
    yTitle: bi(chart.yTitle),
    xTitle: bi(chart.xTitle),
  };
}

function sourceFrom(raw: unknown): SourceDraft {
  const s = obj(raw);
  return {
    letter: str(s.letter).trim().toUpperCase(),
    kind: kind(s.kind),
    caption: bi(s.caption),
    paragraphs: list(s.paragraphs).map(bi),
    table: list(s.table).map((r) => list(r).map(bi)),
    chart: chartFrom(s.chart),
    views: list(s.views).map(viewFrom),
    issue: bi(s.issue),
    picture: str(s.picture),
    credit: bi(s.credit),
    facts: list(s.facts).map((f) => str(f).trim()).filter(Boolean),
    illustrative: s.illustrative === true,
  };
}

function essayFrom(raw: unknown): EssayDraft {
  const e = obj(raw);
  return {
    sources: letters(e.sources),
    keyPoint: str(e.keyPoint).trim(),
    marks: int(e.marks),
    aim: bi(e.aim),
    lead: bi(e.lead),
    options: list(e.options).map(viewFrom),
    discuss: bi(e.discuss),
    criteria: list(e.criteria).map((c): CriterionDraft => {
      const row = obj(c);
      return {
        name: bi(row.name),
        options: list(row.options).map((o) => ({ points: list(obj(o).points).map(bi), sources: letters(obj(o).sources) })),
        better: row.better === 1 || row.better === 2 ? row.better : 0,
        why: bi(row.why),
      };
    }),
    either: list(e.either).map(bi),
  };
}

/** The write step's reply as a draft, or null when it is not the requested JSON. */
export function parseDrqReply(text: string): DrqDraft | null {
  const r = jsonOf(text);
  return r && Array.isArray(r.sources) && Array.isArray(r.parts) ? drqFrom(r) : null;
}

/** A draft out of parsed JSON: whatever is missing reads as empty, for the checks to find. */
export function drqFrom(r: Record<string, unknown>): DrqDraft {
  return {
    intro: bi(r.intro),
    facts: list(r.facts).map((f): FactDraft => ({ id: str(obj(f).id).trim(), text: bi(obj(f).text), origin: origin(obj(f).origin), from: str(obj(f).from).trim() })),
    sources: list(r.sources).map(sourceFrom),
    parts: list(r.parts).map(partFrom),
    essay: essayFrom(r.essay),
    after: list(r.after).map(partFrom),
  };
}

function planPartFrom(raw: unknown): PlanPart {
  const p = obj(raw);
  return { keyPoint: str(p.keyPoint).trim(), sources: letters(p.sources), marks: int(p.marks), asks: str(p.asks).trim(), needs: str(p.needs).trim() };
}

const planEssayFrom = (raw: unknown): PlanEssay => ({ ...planPartFrom(raw), aim: bi(obj(raw).aim), criteria: list(obj(raw).criteria).map(bi) });

/** The plan step's reply, or null when it is not the requested JSON. */
export function parsePlanReply(text: string): DrqPlan | null {
  const r = jsonOf(text);
  if (!r || !Array.isArray(r.sources) || !Array.isArray(r.parts)) return null;
  return {
    theme: bi(r.theme),
    sources: r.sources.map((s): PlanSource => {
      const src = obj(s);
      return { letter: str(src.letter).trim().toUpperCase(), kind: kind(src.kind), caption: bi(src.caption), shows: str(src.shows).trim(), origin: origin(src.origin) };
    }),
    parts: r.parts.map(planPartFrom),
    essay: planEssayFrom(r.essay),
    after: list(r.after).map(planPartFrom),
  };
}

// ---- shared checks ----

const note = (code: DrqNote['code'], words: BiDraft, where?: string, severity: DrqNote['severity'] = 'warn'): DrqNote => ({ code, severity, detail: words.en, zh: words.zh, ...(where ? { where } : {}) });

/** What can't be built, each reason once, in both languages line for line. */
const failsOf = (fails: readonly BiDraft[]): Pick<CheckedDrq, 'fails' | 'failsZh'> => {
  const once = [...new Map(fails.map((f) => [f.en, f])).values()];
  return { fails: once.map((f) => f.en), failsZh: once.map((f) => f.zh) };
};

/** "(a)", "(b)"… for the parts before the essay, the essay, and those after it. */
export function partLabels(counts: { before: number; after: number }): { before: string[]; essay: string; after: string[] } {
  const label = (i: number) => `(${LETTERS[i] ?? i + 1})`;
  return {
    before: Array.from({ length: counts.before }, (_, i) => label(i)),
    essay: label(counts.before),
    after: Array.from({ length: counts.after }, (_, i) => label(counts.before + 1 + i)),
  };
}

interface Shape {
  letters: string[];
  parts: Array<{ where: string; sources: string[]; keyPoint: string; marks: number }>;
  essay: { where: string; sources: string[]; keyPoint: string; marks: number };
}

/** The rules a plan and a draft share: letters, sources used, key points, totals. */
function shapeNotes(shape: Shape, asked: number | undefined): DrqNote[] {
  const notes: DrqNote[] = [];
  const seen = new Set<string>();
  shape.letters.forEach((l, i) => {
    if (seen.has(l)) notes.push(note('letters', say(M.lettersTwice, l), `Source ${l}`));
    else if (l !== String.fromCharCode(65 + i)) notes.push(note('letters', say(M.lettersOrder, l, i + 1), `Source ${l}`));
    seen.add(l);
  });
  const all = [...shape.parts, shape.essay];
  const used = new Set<string>();
  for (const p of all) {
    if (!p.sources.length && p !== shape.essay) notes.push(note('refer', say(M.referNone, p.where), p.where));
    for (const l of p.sources) {
      used.add(l);
      if (!seen.has(l)) notes.push(note('refer', say(M.referGone, p.where, l), p.where));
    }
    if (!lookupCode(p.keyPoint)) notes.push(note('keyPoint', say(M.keyPoint, p.where, p.keyPoint), p.where));
  }
  for (const l of seen) if (!used.has(l)) notes.push(note('unused', say(M.unused, l), `Source ${l}`));

  if (all.every((p) => Number.isInteger(p.marks) && p.marks > 0)) {
    const total = all.reduce((sum, p) => sum + p.marks, 0);
    if (asked !== undefined && total !== asked) notes.push(note('total', say(M.totalAsked, total, asked)));
    else if (asked === undefined && (total < DRQ_TOTAL.min || total > DRQ_TOTAL.max)) notes.push(note('total', say(M.total, total, DRQ_TOTAL.min, DRQ_TOTAL.max)));
  }
  if (Number.isInteger(shape.essay.marks) && (shape.essay.marks < ESSAY_MARKS.min || shape.essay.marks > ESSAY_MARKS.max)) {
    notes.push(note('essay', say(M.essayMarks, shape.essay.marks, ESSAY_MARKS.min, ESSAY_MARKS.max), shape.essay.where));
  }
  return notes;
}

/** The essay is a choice only with a stated aim and 2 to 4 criteria (k-0830). */
function choiceNotes(aim: BiDraft, criteria: readonly BiDraft[], sides: readonly Side[], where: string): DrqNote[] {
  const notes: DrqNote[] = [];
  if (emptySides(aim, sides).length) notes.push(note('choice', say(M.noAim, where), where));
  const named = criteria.filter((c) => !emptySides(c, sides).length).length;
  if (named < ESSAY_CRITERIA.min || named > ESSAY_CRITERIA.max) {
    notes.push(note('choice', say(M.criteriaCount, where, named, ESSAY_CRITERIA.min, ESSAY_CRITERIA.max), where));
  }
  return notes;
}

const marksFail = (where: string | BiDraft, marks: number): BiDraft[] => (Number.isInteger(marks) && marks > 0 ? [] : [say(M.failMarks, where)]);

// ---- the plan ----

export interface PlanCheckContext {
  sides: readonly Side[];
  marks?: number;
  /** News input: no illustrative source then (D7). */
  news: boolean;
}

export function checkPlan(raw: DrqPlan, ctx: PlanCheckContext): CheckedPlan {
  const plan: DrqPlan = {
    ...raw,
    theme: clean(raw.theme, ctx.sides),
    sources: raw.sources.map((s) => ({ ...s, caption: clean(s.caption, ctx.sides, CAPTION_LEAD) })),
    essay: { ...raw.essay, aim: clean(raw.essay.aim, ctx.sides), criteria: raw.essay.criteria.map((c) => clean(c, ctx.sides)) },
  };
  const fails: BiDraft[] = [];
  if (!plan.sources.length) fails.push(M.failNoSources);
  if (!plan.parts.length) fails.push(M.failNoParts);
  plan.sources.forEach((s, i) => {
    if (!/^[A-Z]$/.test(s.letter)) fails.push(say(M.failSourceNumber, i + 1));
    if (!KINDS.includes(s.kind)) fails.push(say(M.failKind, s.letter || String(i + 1)));
  });
  const labels = partLabels({ before: plan.parts.length, after: plan.after.length });
  plan.parts.forEach((p, i) => fails.push(...marksFail(labels.before[i], p.marks)));
  fails.push(...marksFail(say(M.essayAt, labels.essay), plan.essay.marks));
  plan.after.forEach((p, i) => fails.push(...marksFail(labels.after[i], p.marks)));

  const notes = shapeNotes(
    {
      letters: plan.sources.map((s) => s.letter),
      parts: [...plan.parts.map((p, i) => ({ ...p, where: labels.before[i] })), ...plan.after.map((p, i) => ({ ...p, where: labels.after[i] }))],
      essay: { ...plan.essay, where: labels.essay },
    },
    ctx.marks,
  );
  const needs = (p: PlanPart, where: string) => {
    if (!p.needs) notes.push(note('evidence', say(M.noNeeds, where), where));
  };
  plan.parts.forEach((p, i) => needs(p, labels.before[i]));
  needs(plan.essay, labels.essay);
  plan.after.forEach((p, i) => needs(p, labels.after[i]));
  notes.push(...choiceNotes(plan.essay.aim, plan.essay.criteria, ctx.sides, labels.essay));
  for (const s of plan.sources) {
    if (s.origin === 'illustrative') notes.push(illustrativeNote(s.letter, ctx.news));
    if (s.kind === 'picture') notes.push(note('picture', say(M.picture, s.letter, s.shows), `Source ${s.letter}`, 'check'));
  }
  return { plan, ...failsOf(fails), notes };
}

const illustrativeNote = (letter: string, news: boolean): DrqNote =>
  news
    ? note('illustrative', say(M.sourceNews, letter), `Source ${letter}`)
    : note('illustrative', say(M.sourceMadeUp, letter), `Source ${letter}`, 'check');

// ---- the draft ----

function tidyScheme(scheme: SchemeDraft, sides: readonly Side[]): SchemeDraft {
  return {
    groups: scheme.groups.map((g) => ({
      ...g,
      heading: clean(g.heading, sides),
      points: g.points
        .map((p) => ({ text: clean(p.text, sides), marks: p.marks, alternatives: p.alternatives.map((a) => clean(a, sides)).filter((a) => sides.some((s) => a[s])) }))
        .filter((p) => sides.some((s) => p.text[s])),
    })),
  };
}

const tidyPart = (p: DrqPartDraft, sides: readonly Side[]): DrqPartDraft => ({
  ...p,
  needs: p.needs.map((n) => ({ source: n.source, words: clean(n.words, sides) })).filter((n) => hasWords(n.words)),
  text: stripRefer(clean(p.text, sides, PART_LABEL)),
  scheme: tidyScheme(p.scheme, sides),
  subParts: p.subParts.map((s) => ({ text: clean(s.text, sides, PART_LABEL), marks: s.marks, scheme: tidyScheme(s.scheme, sides) })),
});

const stripRefer = (text: BiDraft): BiDraft => ({ en: text.en.replace(REFER_LEAD, ''), zh: text.zh.replace(REFER_LEAD, '') });

/** Every text tidied (Hong Kong forms, full-width 中文 punctuation), printed labels stripped, unprinted sides dropped. */
export function tidyDrq(raw: DrqDraft, sides: readonly Side[]): DrqDraft {
  const c = (t: BiDraft) => clean(t, sides);
  return {
    intro: clean(raw.intro, sides, STEM_NUMBER),
    facts: raw.facts.map((f) => ({ ...f, text: c(f.text) })),
    sources: raw.sources.map((s) => ({
      ...s,
      caption: clean(s.caption, sides, CAPTION_LEAD),
      paragraphs: s.paragraphs.map(c),
      table: s.table.map((r) => r.map(c)),
      chart: { ...s.chart, categories: s.chart.categories.map(c), series: s.chart.series.map((x) => ({ ...x, label: c(x.label) })), yTitle: c(s.chart.yTitle), xTitle: c(s.chart.xTitle) },
      views: s.views.map((v) => ({ who: c(v.who), says: c(v.says) })),
      issue: c(s.issue),
      credit: c(s.credit),
    })),
    parts: raw.parts.map((p) => tidyPart(p, sides)),
    essay: {
      ...raw.essay,
      aim: c(raw.essay.aim),
      lead: c(raw.essay.lead),
      options: raw.essay.options.map((o) => ({ who: c(o.who), says: c(o.says) })),
      discuss: c(raw.essay.discuss),
      criteria: raw.essay.criteria.map((r) => ({ ...r, name: c(r.name), options: r.options.map((o) => ({ ...o, points: o.points.map(c).filter(hasWords) })), why: c(r.why) })),
      either: raw.essay.either.map(c),
    },
    after: raw.after.map((p) => tidyPart(p, sides)),
  };
}

/** A text of the draft with its place, in print order. */
export interface PlacedText {
  where: string;
  text: BiDraft;
  /** Printed on the paper (a near copy is judged on these); a scheme point or a fact is not. */
  printed: boolean;
  /** Inside a Source: its figures must trace to a fact. */
  source?: string;
}

const schemeTexts = (scheme: SchemeDraft): BiDraft[] => scheme.groups.flatMap((g) => [g.heading, ...g.points.flatMap((p) => [p.text, ...p.alternatives])]);

/** Everything the essay's key says, as the model wrote it. */
const essayKey = (e: EssayDraft): BiDraft[] => [...e.criteria.flatMap((c) => [c.name, ...c.options.flatMap((o) => o.points), c.why]), ...e.either];

/** The words a Source prints, its caption included. */
export function sourceTexts(s: SourceDraft): BiDraft[] {
  const byKind: Record<DrqSourceKind, BiDraft[]> = {
    table: s.table.flat(),
    barChart: [...s.chart.categories, ...s.chart.series.map((x) => x.label), s.chart.yTitle, s.chart.xTitle],
    lineChart: [...s.chart.categories, ...s.chart.series.map((x) => x.label), s.chart.yTitle, s.chart.xTitle],
    text: s.paragraphs,
    views: s.views.flatMap((v) => [v.who, v.says]),
    forum: s.views.flatMap((v) => [v.who, v.says]),
    stakeholders: [s.issue, ...s.views.flatMap((v) => [v.who, v.says])],
    picture: [],
  };
  return [s.caption, ...(byKind[s.kind] ?? []), s.credit];
}

/** Every text of the draft with its place. */
export function placedTexts(draft: DrqDraft): PlacedText[] {
  const labels = partLabels({ before: draft.parts.length, after: draft.after.length });
  const part = (p: DrqPartDraft, where: string): PlacedText[] => [
    { where, text: p.text, printed: true },
    ...schemeTexts(p.scheme).map((text) => ({ where, text, printed: false })),
    ...p.subParts.flatMap((sub, j) => {
      const at = `${where}(${ROMAN[j] ?? j + 1})`;
      return [{ where: at, text: sub.text, printed: true }, ...schemeTexts(sub.scheme).map((text) => ({ where: at, text, printed: false }))];
    }),
  ];
  const e = draft.essay;
  return [
    { where: M.openingLine.en, text: draft.intro, printed: true },
    ...draft.facts.map((f) => ({ where: f.id || M.aFact.en, text: f.text, printed: false })),
    ...draft.sources.flatMap((s) => sourceTexts(s).map((text) => ({ where: `Source ${s.letter}`, text, printed: true, source: s.letter }))),
    ...draft.parts.flatMap((p, i) => part(p, labels.before[i])),
    ...[e.lead, ...e.options.flatMap((o) => [o.who, o.says]), e.discuss].map((text) => ({ where: labels.essay, text, printed: true })),
    ...essayKey(e).map((text) => ({ where: labels.essay, text, printed: false })),
    ...draft.after.flatMap((p, i) => part(p, labels.after[i])),
  ];
}

/** The leaves' marks plus the essay's. */
export function drqTotal(draft: DrqDraft): number {
  const leaves = (p: DrqPartDraft) => (p.subParts.length ? p.subParts.reduce((s, sub) => s + (sub.marks > 0 ? sub.marks : 0), 0) : p.marks > 0 ? p.marks : 0);
  return [...draft.parts, ...draft.after].reduce((sum, p) => sum + leaves(p), 0) + (draft.essay.marks > 0 ? draft.essay.marks : 0);
}

const partMarks = (p: DrqPartDraft): number => (p.subParts.length ? p.subParts.reduce((s, sub) => s + sub.marks, 0) : p.marks);

/** A source that cannot be built: nothing in it for its kind. */
function sourceFails(s: SourceDraft, sides: readonly Side[]): BiDraft[] {
  const name = say(M.sourceAt, s.letter || '?');
  if (!/^[A-Z]$/.test(s.letter)) return [M.failLetter];
  if (!KINDS.includes(s.kind)) return [say(M.failKind, s.letter)];
  const empty = (t: BiDraft) => emptySides(t, sides).length === sides.length;
  switch (s.kind) {
    case 'table':
      return s.table.length >= 2 && s.table.some((r) => r.some((c) => !empty(c))) ? [] : [say(M.failTable, name)];
    case 'barChart':
    case 'lineChart':
      return s.chart.categories.length && s.chart.series.some((x) => x.values.some(Number.isFinite)) ? [] : [say(M.failChart, name)];
    case 'text':
      return s.paragraphs.some((p) => !empty(p)) ? [] : [say(M.failText, name)];
    case 'views':
    case 'forum':
    case 'stakeholders':
      return s.views.some((v) => !empty(v.says)) ? [] : [say(M.failViews, name)];
    case 'picture':
      return [];
  }
}

/** A chart's data the editor cannot draw whole: too many series or categories, values not one per category. */
function chartNotes(s: SourceDraft): DrqNote[] {
  if (s.kind !== 'barChart' && s.kind !== 'lineChart') return [];
  const where = `Source ${s.letter}`;
  const at = placeWords(where);
  const notes: DrqNote[] = [];
  if (s.chart.series.length > MAX_CHART_SERIES) notes.push(note('chart', say(M.chartSeries, at, s.chart.series.length, MAX_CHART_SERIES), where));
  if (s.chart.categories.length > MAX_CHART_CATEGORIES) notes.push(note('chart', say(M.chartCategories, at, s.chart.categories.length, MAX_CHART_CATEGORIES), where));
  const cats = s.chart.categories.length;
  if (s.chart.series.some((x) => x.values.length !== cats || x.values.some((v) => !Number.isFinite(v)))) notes.push(note('chart', say(M.chartValues, at), where));
  return notes;
}

function viewsNotes(s: SourceDraft): DrqNote[] {
  const where = `Source ${s.letter}`;
  if (s.kind === 'forum' && s.views.length > 4) return [note('chart', say(M.forum, placeWords(where), s.views.length), where)];
  if (s.kind === 'stakeholders' && s.views.length > MAX_STAKEHOLDERS) return [note('chart', say(M.stakeholders, placeWords(where), s.views.length, MAX_STAKEHOLDERS), where)];
  return [];
}

/** What the credit of a news Source says once its figures are not all the article's (k-1058). */
export const CHANGED_CREDIT: BiDraft = { en: ' (figures changed for this exercise)', zh: '（數字經改動）' };
const MARKED = { en: /\s*\(figures changed for this exercise\)\s*$/i, zh: /\s*（數字經改動）\s*$/ };
export const creditMarked = (credit: BiDraft): boolean => MARKED.en.test(credit.en) || MARKED.zh.test(credit.zh);
const creditPlain = (credit: BiDraft): BiDraft => ({ en: credit.en.replace(MARKED.en, ''), zh: credit.zh.replace(MARKED.zh, '') });

/**
 * A changed news DRQ with each Source's credit telling the truth (k-1058): one still credited to the
 * outlet, but with a figure that is made up, the teacher's own or traced to nothing, says its figures
 * were changed. A mark that is no longer true goes. `before`: the Source it was, for its credit.
 */
export function markChangedFigures(draft: DrqDraft, before: (index: number) => SourceDraft | undefined): DrqDraft {
  const facts = new Map(draft.facts.map((f) => [f.id, f]));
  const real = (id: string) => ['article', 'official'].includes(facts.get(id)?.origin ?? '');
  const sources = draft.sources.map((s, i): SourceDraft => {
    const credit = creditPlain(s.credit);
    const old = before(i);
    const credited = hasWords(credit) && (s.facts.some(real) || (old !== undefined && JSON.stringify(creditPlain(old.credit)) === JSON.stringify(credit)));
    const stated = statedValues(s.facts.flatMap((id) => (real(id) ? [facts.get(id)!.text.en, facts.get(id)!.text.zh] : [])));
    // A figure it already printed is not this change's doing: the checks say what they think of it.
    const had = new Set(old && !creditMarked(old.credit) ? sourceFigures(old) : []);
    const changed = credited && (s.illustrative || s.facts.some((id) => facts.has(id) && !real(id)) || sourceFigures(s).some((n) => !had.has(n) && !isStated(n, stated)));
    if (!changed) return creditMarked(s.credit) ? { ...s, credit } : s;
    return { ...s, credit: { en: credit.en && credit.en + CHANGED_CREDIT.en, zh: credit.zh && credit.zh + CHANGED_CREDIT.zh } };
  });
  return { ...draft, sources };
}

/**
 * Every credit put right on the computer, whatever the model wrote (k-1038): a views Source of a news
 * DRQ says its views were written for the exercise and never names the outlet, nor does one elsewhere
 * that credits them to someone; the rest lose stray notes and get readable dates. `before`: the Source
 * it was. What a change left alone stays, as the teacher may have put real views and their credit there.
 */
export function settleCredits(draft: DrqDraft, news: boolean, before: (index: number) => SourceDraft | undefined = () => undefined): DrqDraft {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const sources = draft.sources.map((s, i): SourceDraft => {
    const old = before(i);
    const plain = creditPlain(s.credit);
    const mark = (credit: BiDraft): BiDraft => (creditMarked(s.credit) ? { en: credit.en && credit.en + CHANGED_CREDIT.en, zh: credit.zh && credit.zh + CHANGED_CREDIT.zh } : credit);
    if (!isViews(s.kind)) return old && same(creditPlain(old.credit), plain) ? s : { ...s, credit: mark(tidyCredit(plain)) };
    if (old && same([old.views, old.issue, creditPlain(old.credit)], [s.views, s.issue, plain])) return s;
    // Elsewhere only a credit it should not have goes; views the teacher gave in the brief keep theirs.
    if (!news && (!hasWords(plain) || s.facts.some((id) => draft.facts.some((f) => f.id === id && f.origin === 'brief')))) return s;
    // Made-up people are not made-up figures: with none in it, nothing here is.
    return { ...s, credit: mark(VIEWS_CREDIT), illustrative: s.illustrative && (!news || sourceFigures(s).length > 0) };
  });
  return { ...draft, sources };
}

/** Figures of a source that are data: chart values, table cells past the heading row and label column, figures in its words. */
function sourceFigures(s: SourceDraft): number[] {
  const words = (t: BiDraft) => figuresIn(`${t.en} ${t.zh}`).filter((f) => !isYear(f));
  switch (s.kind) {
    case 'barChart':
    case 'lineChart':
      return s.chart.series.flatMap((x) => x.values.filter(Number.isFinite));
    case 'table':
      return s.table.slice(1).flatMap((r) => r.slice(1)).flatMap(words).map((f) => f.value);
    case 'text':
      return s.paragraphs.flatMap(words).map((f) => f.value);
    case 'views':
    case 'forum':
    case 'stakeholders':
      return [s.issue, ...s.views.map((v) => v.says)].flatMap(words).map((f) => f.value);
    case 'picture':
      return [];
  }
}

/**
 * Each Source figure traces to one of the facts the source names, or the source is marked
 * illustrative (D7: then amber, or red with news input). A fact that says it is from the brief
 * or an article must state figures the brief or an article does state; an official one is
 * amber, for the teacher to check against what it names.
 */
function factNotes(draft: DrqDraft, ctx: DrqCheckContext): DrqNote[] {
  const notes: DrqNote[] = [];
  const facts = new Map(draft.facts.filter((f) => f.id).map((f) => [f.id, f]));
  const briefStated = statedValues([ctx.text ?? '', ...(ctx.brief ?? [])]);
  const articleStated = statedValues((ctx.articles ?? []).map((a) => a.text));
  // A made-up fact printed only where the credit says so is told there, once.
  const told = (id: string) => draft.sources.some((s) => s.facts.includes(id)) && draft.sources.every((s) => !s.facts.includes(id) || creditMarked(s.credit));
  for (const f of draft.facts) {
    const where = f.id || M.aFact.en;
    const at = placeWords(where);
    const mine = figuresIn(`${f.text.en} ${f.text.zh}`).filter((x) => !isYear(x));
    if (f.origin === 'brief' || f.origin === 'article') {
      // A fact the teacher changed one figure of keeps the article's others (k-1058).
      const stated = f.origin === 'brief' ? new Set([...briefStated, ...articleStated]) : articleStated;
      const missing = mine.filter((x) => !isStated(x, stated));
      if (missing.length) {
        notes.push(note('origin', say(f.origin === 'brief' ? M.briefLacks : ctx.articles?.some((a) => a.confirmed) ? M.factsLack : M.articleLacks, at, listed([...new Set(missing.map((x) => showNumber(x.value)))])), where));
      }
    }
    if (f.origin === 'official') notes.push(note('official', say(M.official, at, f.from || M.officialUnnamed), where, 'check'));
    if (f.origin === 'illustrative' && ctx.news && !told(f.id)) notes.push(note('illustrative', say(M.factNews, at), where));
  }
  for (const s of draft.sources) {
    const where = `Source ${s.letter}`;
    for (const id of s.facts) if (!facts.has(id)) notes.push(note('figure', say(M.factGone, placeWords(where), id), where));
    if (ctx.news && creditMarked(s.credit)) {
      notes.push(note('changed', say(M.sourceChanged, s.letter), where, 'check'));
      continue;
    }
    if (s.illustrative) {
      notes.push(illustrativeNote(s.letter, ctx.news));
      continue;
    }
    const stated = statedValues(s.facts.flatMap((id) => (facts.has(id) ? [facts.get(id)!.text.en, facts.get(id)!.text.zh] : [])));
    const loose = [...new Set(sourceFigures(s).filter((n) => !isStated(n, stated)).map(showNumber))];
    if (loose.length) notes.push(note('figure', say(M.figureLoose, placeWords(where), listed(loose), loose.length), where));
  }
  return notes;
}

/**
 * What a source's figures are credited to (k-0830): official statistics and an article print
 * where they come from, and made-up figures are never put in anyone's mouth. The views of a news
 * DRQ are the writer's, so an outlet's name under them is to be looked at (k-1038).
 */
function creditNotes(draft: DrqDraft, sides: readonly Side[], news: boolean, articles: readonly DrqArticle[] = []): DrqNote[] {
  // An article the teacher gave may be called that.
  const given = namesNotes(...articles.map((a) => a.label));
  const facts = new Map(draft.facts.map((f) => [f.id, f]));
  return draft.sources.flatMap((s): DrqNote[] => {
    const where = `Source ${s.letter}`;
    if (!given && namesNotes(s.credit.en, s.credit.zh, s.caption.en, s.caption.zh, ...s.facts.map((id) => facts.get(id)?.from ?? ''))) {
      return [note('credit', say(M.creditNotes, placeWords(where)), where)];
    }
    if (news && isViews(s.kind)) return saysWritten(s.credit) ? [] : [note('credit', say(M.creditViews, placeWords(where)), where, 'check')];
    const used = s.facts.flatMap((id) => facts.get(id) ?? []);
    const from = used.find((f) => f.origin === 'official' || f.origin === 'article');
    if (from && emptySides(s.credit, sides).length) {
      return [note('credit', say(from.origin === 'official' ? M.noCreditOfficial : M.noCreditArticle, placeWords(where), from.from ? { en: ` (${from.from})`, zh: `（${from.from}）` } : ''), where)];
    }
    if (s.illustrative && !from && hasWords(s.credit) && !creditMarked(s.credit)) return [note('credit', say(M.creditMadeUp, placeWords(where)), where)];
    return [];
  });
}

/**
 * Every part needs its sources (k-0830): it names a figure or sentence of each source it can't
 * do without, that figure is in the source, and the key takes it up. Whether words are "taken
 * up" is a rough reading, so that one is amber; a figure the source does not print is red.
 */
function evidenceNotes(draft: DrqDraft): DrqNote[] {
  const labels = partLabels({ before: draft.parts.length, after: draft.after.length });
  const byLetter = new Map(draft.sources.map((s) => [s.letter, s]));
  const one = (p: DrqPartDraft, where: string): DrqNote[] => {
    if (!p.needs.length) return [note('evidence', say(M.noNeeds, where), where)];
    const key = [...schemeTexts(p.scheme), ...p.subParts.flatMap((s) => schemeTexts(s.scheme))];
    const keyFigures = statedValues(key.flatMap((t) => [t.en, t.zh]));
    const notes: DrqNote[] = [];
    for (const n of p.needs) {
      const source = byLetter.get(n.source);
      if (!source || !p.sources.includes(n.source)) {
        notes.push(note('evidence', say(M.needsUnreferred, where, n.source || '?'), where));
        continue;
      }
      if (source.kind === 'picture') continue; // the teacher adds it: nothing to look the words up in
      const figures = dataFigures(n.words);
      const printed = statedValues([...sourceTexts(source).flatMap((t) => [t.en, t.zh]), ...sourceFigures(source).map(String)]);
      const missing = [...new Set(figures.filter((f) => !isStated(f, printed)).map((f) => showNumber(f.value)))];
      if (missing.length) notes.push(note('evidence', say(M.needsFigures, where, listed(missing), n.source, missing.length), where));
      else if (!figures.length && !printsWords(n.words, sourceTexts(source))) {
        notes.push(note('evidence', say(M.needsWords, where, n.source, n.words), where, 'check'));
      }
      if (key.length && !figures.some((f) => isStated(f, keyFigures)) && !takesUp(n.words, key)) {
        notes.push(note('evidence', say(M.keyIgnores, where, n.source, n.words), where, 'check'));
      }
    }
    return notes;
  };
  return [...draft.parts.flatMap((p, i) => one(p, labels.before[i])), ...draft.after.flatMap((p, i) => one(p, labels.after[i]))];
}

/** The key answers what each part, and the essay, asks (`answers.ts`). */
function answerNotes(draft: DrqDraft, sides: readonly Side[]): DrqNote[] {
  const labels = partLabels({ before: draft.parts.length, after: draft.after.length });
  const joined = (...texts: BiDraft[]): BiDraft => ({ en: texts.map((t) => t.en).join(' '), zh: texts.map((t) => t.zh).join(' ') });
  const leaf = (where: string, question: BiDraft, scheme: SchemeDraft): DrqNote[] =>
    answerProblems({ question, key: schemeTexts(scheme), points: scheme.groups.reduce((n, g) => n + g.points.length, 0) }, sides).map((d) => note('answer', d.at(where), where, d.severity));
  const part = (p: DrqPartDraft, where: string): DrqNote[] =>
    p.subParts.length ? p.subParts.flatMap((s, j) => leaf(`${where}(${ROMAN[j] ?? j + 1})`, s.text, s.scheme)) : leaf(where, p.text, p.scheme);
  const e = draft.essay;
  const essay = answerProblems({ question: joined(e.lead, e.discuss), key: essayKey(e) }, sides);
  return [...draft.parts.flatMap((p, i) => part(p, labels.before[i])), ...essay.map((d) => note('answer', d.at(labels.essay), labels.essay, d.severity)), ...draft.after.flatMap((p, i) => part(p, labels.after[i]))];
}

/** A claim its Sources can't bear out, and a Source that adds nothing to another (k-1038): for the teacher to look at. */
function sourceUseNotes(draft: DrqDraft, texts: readonly PlacedText[]): DrqNote[] {
  const notes = repeats(draft.sources).map(([letter, other]) => note('repeat', say(M.repeats, letter, other), `Source ${letter}`, 'check'));
  if (statesImports(draft.sources)) return notes;
  const facts = new Set(draft.facts.map((f) => f.id || M.aFact.en));
  const claims = texts.filter((t) => !t.source && !facts.has(t.where) && saysNetExports(t.text)).map((t) => t.where);
  return [...notes, ...[...new Set(claims)].map((where) => note('evidence', say(M.netExports, where), where, 'check'))];
}

/** The essay is a real choice: aim and criteria printed, both strategies under each, evidence for each, either side accepted. */
function essayNotes(draft: DrqDraft, sides: readonly Side[], where: string): DrqNote[] {
  const e = draft.essay;
  const notes = choiceNotes(e.aim, e.criteria.map((c) => c.name), sides, where);
  const add = (words: BiDraft, severity: DrqNote['severity'] = 'warn') => notes.push(note('choice', words, where, severity));
  const question = [e.lead, ...e.options.flatMap((o) => [o.who, o.says]), e.discuss];
  const missing = (t: BiDraft) => sides.some((s) => t[s] && !printsWords({ en: '', zh: '', [s]: t[s] }, question));
  if (hasWords(e.aim) && missing(e.aim)) add(say(M.aimNotPrinted, where, e.aim));
  const strategy = (i: number): BiDraft => (e.options[i] && hasWords(e.options[i].who) ? e.options[i].who : say(M.strategy, i + 1));
  const held = new Set(draft.sources.map((s) => s.letter));
  e.criteria.forEach((c, i) => {
    const name = hasWords(c.name) ? c.name : say(M.criterion, i + 1);
    if (hasWords(c.name) && missing(c.name)) add(say(M.criterionNotPrinted, where, name));
    for (const j of [0, 1]) if (!c.options[j]?.points.length) add(say(M.strategySilent, where, strategy(j), name));
    if (!hasWords(c.why)) add(say(M.noBetter, where, name));
    for (const l of new Set(c.options.flatMap((o) => o.sources))) if (!held.has(l)) add(say(M.gridSource, where, l, name));
  });
  if (!e.criteria.length) return notes;
  for (const j of [0, 1]) {
    if (!e.criteria.some((c) => c.options[j]?.sources.some((l) => held.has(l)))) add(say(M.noSupport, where, strategy(j)));
    if (!e.either[j] || !hasWords(e.either[j])) add(say(M.noCase, where, strategy(j)));
  }
  const winner = e.criteria[0].better;
  if (e.criteria.length > 1 && winner !== 0 && e.criteria.every((c) => c.better === winner)) add(say(M.oneSided, where, strategy(winner - 1)), 'check');
  return notes;
}

/** EN and 中 state the same figures in each text (both sides written). */
function numberNotes(texts: readonly PlacedText[], sides: readonly Side[]): DrqNote[] {
  if (!sides.includes('en') || !sides.includes('zh')) return [];
  const notes: DrqNote[] = [];
  for (const t of texts) {
    if (!visible(t.text.en) || !visible(t.text.zh)) continue;
    const { onlyEn, onlyZh } = figureMismatch(t.text.en, t.text.zh);
    if (!onlyEn.length && !onlyZh.length) continue;
    const figures = (list: string[]) => listed(list.map(Number).map(showNumber));
    const parts = [...(onlyEn.length ? [say(M.englishHas, figures(onlyEn))] : []), ...(onlyZh.length ? [say(M.chineseHas, figures(onlyZh))] : [])];
    notes.push(note('numbers', say(M.sidesDiffer, placeWords(t.where), { en: parts.map((p) => p.en).join('; '), zh: parts.map((p) => p.zh).join('；') }), t.where));
  }
  return notes;
}

/** Every "Refer to …" the built question prints names a source it holds, read back with the panel's own readers. */
function printedReferNotes(draft: DrqDraft, sides: readonly Side[]): DrqNote[] {
  const q = drqQuestion(draft, { answerSpace: false });
  const held = new Set(q.blocks.filter((b) => b.kind === 'source').map((b, i) => sourceLetter(b as Extract<typeof b, { kind: 'source' }>, i)));
  const labels = partLabels({ before: draft.parts.length, after: draft.after.length });
  const names = [...labels.before, labels.essay, ...labels.after];
  const notes: DrqNote[] = [];
  q.parts.forEach((part, i) => {
    const words = [part.blocks, ...(part.subParts ?? []).map((s) => s.blocks)].flat();
    const mentioned = new Set(referencedSources(part.blocks));
    for (const b of words) {
      if (b.kind !== 'paragraph') continue;
      const text = `${sides.includes('en') ? b.text.en.map((r) => r.text).join('') : ''} ${sides.includes('zh') ? b.text.zh.map((r) => r.text).join('') : ''}`;
      for (const m of text.matchAll(/Sources?\s+((?:[A-Z](?:\s*,\s*|\s+and\s+)?)+)\b|資料([A-Z](?:[、及和][A-Z])*)/g)) {
        for (const l of (m[1] ?? m[2]).split(/\s*,\s*|\s+and\s+|[、及和]/)) if (/^[A-Z]$/.test(l)) mentioned.add(l);
      }
    }
    for (const l of mentioned) if (!held.has(l)) notes.push(note('refer', say(M.referNamed, names[i], l), names[i]));
  });
  return notes;
}

/** `glossaryPass`'s line ("EDB: 供給 (not 供應)", "Yours: …") in both languages; its terms are 中文 already. */
function termWords(line: string): BiDraft {
  const m = /^(EDB|Yours): (.*?)(?: \(not (.*)\))?$/.exec(line);
  if (!m) return { en: line, zh: line };
  return say(M.term, m[1] === 'Yours' ? M.termYours : m[1], m[2], m[3] ? say(M.termNot, m[3]) : '');
}

export interface DrqCheckContext {
  sides: readonly Side[];
  /** The total asked; undefined = 26–30. */
  marks?: number;
  glossary: Glossary | null;
  /** The bank's questions (`questionStudio/corpus.ts`); null skips the whole-question near copy. */
  corpus: CorpusIndex | null;
  /** What the teacher typed and the facts they gave: what a `brief` fact must come from. */
  text?: string;
  brief?: readonly string[];
  /** News input: what an `article` fact must come from, and never copied from. */
  articles?: readonly DrqArticle[];
  /** The articles themselves while they are open (`DrqRequest.neverCopy`). */
  neverCopy?: readonly DrqArticle[];
  /** The DRQs shown as models: never copied from. */
  examples?: readonly DrqExample[];
  /** News input present (D7). */
  news: boolean;
  /** The question on the teacher's paper this DRQ is (`doc/question`): no copy of itself (k-1058). */
  self?: string;
}

/** What must never be copied: the articles (`news`: the looser rule of `copy.ts`) and the example DRQs, as text, each named in both languages. Confirmed facts are our own words. */
export function copyTargets(ctx: Pick<DrqCheckContext, 'articles' | 'neverCopy' | 'examples'>): Array<CopyTarget & { name: BiDraft }> {
  const target = (name: BiDraft, en: string, zh: string) => ({ label: name.en, name, en, zh });
  return [
    ...[...(ctx.articles ?? []).filter((a) => !a.confirmed), ...(ctx.neverCopy ?? [])].map((a) => ({ ...target(say(M.fromArticle, a.label), a.text, a.text), news: true as const })),
    ...(ctx.examples ?? []).map((e) => target(say(M.fromExample, e.id), drqText(e.question, 'en'), drqText(e.question, 'zh'))),
  ];
}

/** Every place of the DRQ, its Sources too, that has a run of words from one of `targets`. */
function copiedNotes(texts: ReturnType<typeof placedTexts>, targets: ReturnType<typeof copyTargets>, glossary: Glossary | null): DrqNote[] {
  const printed = texts.filter((t) => t.printed);
  return copiedRuns(printed.map((t) => ({ where: t.where, en: t.text.en, zh: t.text.zh })), copyIndex(targets, glossary)).map((hit) => {
    const from = targets.find((t) => t.label === hit.from)?.name ?? hit.from;
    return note('copied', say(M.copied, placeWords(hit.where), from, hit.words), hit.where);
  });
}

/**
 * The notes of a DRQ whose articles are open again (k-1038): "not compared" goes, and what it
 * copies from them comes in. The other notes stay as they were found.
 */
export function comparedNotes(draft: DrqDraft, notes: readonly DrqNote[], neverCopy: readonly DrqArticle[], glossary: Glossary | null = null): DrqNote[] {
  if (!notes.some((n) => n.code === 'notCompared')) return [...notes];
  return [...notes.filter((n) => n.code !== 'notCompared'), ...copiedNotes(placedTexts(draft), copyTargets({ neverCopy }), glossary)];
}

/** The leaves whose scheme does not award what they carry: "(c): the scheme awards 4, the part carries 5". */
export function schemesOff(draft: DrqDraft): Array<{ where: string; detail: string }> {
  const labels = partLabels({ before: draft.parts.length, after: draft.after.length });
  const leaf = (where: string, marks: number, scheme: SchemeDraft) => {
    const built = schemeOf(scheme);
    const total = built ? schemeMax(built) : 0;
    return total === marks ? [] : [{ where, detail: say(M.scheme, where, total, marks).en }];
  };
  const part = (p: DrqPartDraft, letter: string) => (p.subParts.length ? p.subParts.flatMap((s, j) => leaf(`${letter}(${ROMAN[j] ?? j + 1})`, s.marks, s.scheme)) : leaf(letter, p.marks, p.scheme));
  return [...draft.parts.flatMap((p, i) => part(p, labels.before[i])), ...draft.after.flatMap((p, i) => part(p, labels.after[i]))];
}

export function checkDrq(raw: DrqDraft, ctx: DrqCheckContext): CheckedDrq {
  const { sides } = ctx;
  const draft = tidyDrq(raw, sides);
  const fails: BiDraft[] = [];
  const notes: DrqNote[] = [];
  const labels = partLabels({ before: draft.parts.length, after: draft.after.length });

  if (!draft.sources.length) fails.push(M.failNoSources);
  if (!draft.parts.length) fails.push(M.failNoParts);
  for (const s of draft.sources) fails.push(...sourceFails(s, sides));

  const leaf = (where: string, text: BiDraft, marks: number, scheme: SchemeDraft) => {
    if (emptySides(text, sides).length) fails.push(say(M.failEmpty, where));
    if (!(Number.isInteger(marks) && marks > 0)) {
      fails.push(...marksFail(say(M.partAt, where), marks));
      return;
    }
    const built = schemeOf(scheme);
    if (!built) return notes.push(note('noScheme', say(M.noScheme, where), where));
    const total = schemeMax(built);
    if (total !== marks) notes.push(note('scheme', say(M.scheme, where, total, marks), where));
    for (const [words, n] of namesOnly(text, scheme)) notes.push(note('answer', say(M.namesOnly, where, n, words), where, 'check'));
  };
  const pointPart = (part: DrqPartDraft, letter: string) => {
    if (!part.subParts.length) return leaf(letter, part.text, part.marks, part.scheme);
    if (emptySides(part.text, sides).length) notes.push(note('empty', say(M.noLeadIn, letter), letter));
    part.subParts.forEach((sub, j) => leaf(`${letter}(${ROMAN[j] ?? j + 1})`, sub.text, sub.marks, sub.scheme));
  };
  draft.parts.forEach((p, i) => pointPart(p, labels.before[i]));
  draft.after.forEach((p, i) => pointPart(p, labels.after[i]));

  const e = draft.essay;
  for (const side of emptySides(e.discuss, sides)) fails.push(say(M.failEssay, labels.essay, SIDE_LABEL[side]));
  fails.push(...marksFail(say(M.essayAt, labels.essay), e.marks));
  if (e.options.length !== 2) notes.push(note('essay', say(M.essayRows, e.options.length), labels.essay));
  if (!essayGroups(e).some((g) => g.points.length)) notes.push(note('noScheme', say(M.noPoints, labels.essay), labels.essay));

  for (const s of draft.sources) {
    notes.push(...chartNotes(s), ...viewsNotes(s));
    if (s.kind === 'picture') notes.push(note('picture', say(M.picture, s.letter, s.picture || M.notDescribed), `Source ${s.letter}`, 'check'));
  }

  // Nothing past here can read a draft that cannot be built, and the teacher sees only the failures.
  if (fails.length) return { draft, ...failsOf(fails), notes };
  notes.push(
    ...shapeNotes(
      {
        letters: draft.sources.map((s) => s.letter),
        parts: [...draft.parts.map((p, i) => ({ ...p, marks: partMarks(p), where: labels.before[i] })), ...draft.after.map((p, i) => ({ ...p, marks: partMarks(p), where: labels.after[i] }))],
        essay: { ...e, where: labels.essay },
      },
      ctx.marks,
    ),
  );
  notes.push(...printedReferNotes(draft, sides));

  notes.push(...essayNotes(draft, sides, labels.essay), ...evidenceNotes(draft), ...answerNotes(draft, sides));

  notes.push(...factNotes(draft, ctx), ...creditNotes(draft, sides, ctx.news, ctx.articles));
  const texts = placedTexts(draft);
  notes.push(...numberNotes(texts, sides), ...sourceUseNotes(draft, texts));
  for (const p of [...sourceProblems(draft.sources), ...wordProblems(texts)]) notes.push(note(p.code, { en: p.detail, zh: p.zh }, p.where));

  const printed = texts.filter((t) => t.printed);
  notes.push(...copiedNotes(texts, copyTargets(ctx), ctx.glossary));
  if (!ctx.neverCopy && ctx.articles?.some((a) => a.confirmed)) notes.push(note('notCompared', M.notCompared, undefined, 'check'));
  if (ctx.corpus) {
    const words = { en: printed.map((t) => t.text.en).join(' '), zh: printed.map((t) => t.text.zh).join(' ') };
    const near = checkNearCopy(words, ctx.corpus, [], ctx.self ? [{ id: ctx.self, kind: 'mine', en: '', zh: '' }] : []);
    if (near.tooClose) notes.push(note('nearCopy', say(M.nearCopy, near.percent, near.closest?.id ?? M.realQuestion)));
  }

  const glossaryCtx: GlossaryContext = { sides, source: '', sourceSide: 'en', glossary: ctx.glossary };
  for (const line of glossaryPass(texts.map((t) => t.text), glossaryCtx)) notes.push(note('term', termWords(line)));
  return { draft, ...failsOf([]), notes };
}
