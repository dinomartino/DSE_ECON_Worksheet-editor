import { clean, emptySides, glossaryPass, STEM_NUMBER, visible, type GlossaryContext } from '@/generate/validate';
import type { Glossary } from '@/glossary/types';
import { schemeOf } from '@/lqDraft/build';
import { schemeMax } from '@/model/markScheme';
import { referencedSources, sourceLetter, SOURCE_KINDS } from '@/model/drq';
import { MAX_CHART_CATEGORIES, MAX_CHART_SERIES, MAX_STAKEHOLDERS } from '@/model/diagram';
import type { Side } from '@/model/textSlots';
import { checkNearCopy, type CorpusIndex } from '@/questionStudio/nearCopy';
import { lookupCode } from '@/syllabus';
import { answerProblems, printsWords, takesUp } from './answers';
import { drqQuestion, essayGroups, hasWords, LETTERS } from './build';
import { copiedRuns, copyIndex, type CopyTarget } from './copy';
import { dataFigures, sourceProblems, wordProblems } from './data';
import { drqText } from './exampleText';
import { figureMismatch, figuresIn, isStated, isYear, showNumber, statedValues } from './numbers';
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
const SIDE_LABEL: Record<Side, string> = { en: 'English', zh: '中文' };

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

function jsonOf(text: string): Record<string, unknown> | null {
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
  if (!r || !Array.isArray(r.sources) || !Array.isArray(r.parts)) return null;
  return {
    intro: bi(r.intro),
    facts: list(r.facts).map((f): FactDraft => ({ id: str(obj(f).id).trim(), text: bi(obj(f).text), origin: origin(obj(f).origin), from: str(obj(f).from).trim() })),
    sources: r.sources.map(sourceFrom),
    parts: r.parts.map(partFrom),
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

const note = (code: DrqNote['code'], detail: string, where?: string, severity: DrqNote['severity'] = 'warn'): DrqNote => ({ code, severity, detail, ...(where ? { where } : {}) });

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
    if (seen.has(l)) notes.push(note('letters', `Two sources are lettered ${l}`, `Source ${l}`));
    else if (l !== String.fromCharCode(65 + i)) notes.push(note('letters', `Source ${l} is source ${i + 1}: the papers letter them A, B, C… in order`, `Source ${l}`));
    seen.add(l);
  });
  const all = [...shape.parts, shape.essay];
  const used = new Set<string>();
  for (const p of all) {
    if (!p.sources.length && p !== shape.essay) notes.push(note('refer', `${p.where} refers to no source`, p.where));
    for (const l of p.sources) {
      used.add(l);
      if (!seen.has(l)) notes.push(note('refer', `${p.where} refers to Source ${l}, which is not there`, p.where));
    }
    if (!lookupCode(p.keyPoint)) notes.push(note('keyPoint', `${p.where}: "${p.keyPoint}" is not an EDB key point`, p.where));
  }
  for (const l of seen) if (!used.has(l)) notes.push(note('unused', `No part refers to Source ${l}`, `Source ${l}`));

  if (all.every((p) => Number.isInteger(p.marks) && p.marks > 0)) {
    const total = all.reduce((sum, p) => sum + p.marks, 0);
    if (asked !== undefined && total !== asked) notes.push(note('total', `Totals ${total} marks (asked for ${asked})`));
    else if (asked === undefined && (total < DRQ_TOTAL.min || total > DRQ_TOTAL.max)) notes.push(note('total', `Totals ${total} marks; HKDSE DRQs carry ${DRQ_TOTAL.min}–${DRQ_TOTAL.max}`));
  }
  if (Number.isInteger(shape.essay.marks) && (shape.essay.marks < ESSAY_MARKS.min || shape.essay.marks > ESSAY_MARKS.max)) {
    notes.push(note('essay', `The essay carries ${shape.essay.marks} marks; HKDSE essays carry ${ESSAY_MARKS.min}–${ESSAY_MARKS.max}`, shape.essay.where));
  }
  return notes;
}

/** The essay is a choice only with a stated aim and 2 to 4 criteria (k-0830). */
function choiceNotes(aim: BiDraft, criteria: readonly BiDraft[], sides: readonly Side[], where: string): DrqNote[] {
  const notes: DrqNote[] = [];
  if (emptySides(aim, sides).length) notes.push(note('choice', `${where} states no aim for the two strategies`, where));
  const named = criteria.filter((c) => !emptySides(c, sides).length).length;
  if (named < ESSAY_CRITERIA.min || named > ESSAY_CRITERIA.max) {
    notes.push(note('choice', `${where} compares the strategies by ${named} ${named === 1 ? 'criterion' : 'criteria'}; it needs ${ESSAY_CRITERIA.min}–${ESSAY_CRITERIA.max}`, where));
  }
  return notes;
}

const marksFail = (where: string, marks: number): string[] => (Number.isInteger(marks) && marks > 0 ? [] : [`${where} marks are not a whole number above 0`]);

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
  const fails: string[] = [];
  if (!plan.sources.length) fails.push('It has no sources');
  if (!plan.parts.length) fails.push('It has no parts before the essay');
  plan.sources.forEach((s, i) => {
    if (!/^[A-Z]$/.test(s.letter)) fails.push(`Source ${i + 1} has no letter`);
    if (!KINDS.includes(s.kind)) fails.push(`Source ${s.letter || i + 1} is of an unknown kind`);
  });
  const labels = partLabels({ before: plan.parts.length, after: plan.after.length });
  plan.parts.forEach((p, i) => fails.push(...marksFail(labels.before[i], p.marks)));
  fails.push(...marksFail(`The essay ${labels.essay}`, plan.essay.marks));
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
    if (!p.needs) notes.push(note('evidence', `${where} does not say which figure or sentence of its sources it needs`, where));
  };
  plan.parts.forEach((p, i) => needs(p, labels.before[i]));
  needs(plan.essay, labels.essay);
  plan.after.forEach((p, i) => needs(p, labels.after[i]));
  notes.push(...choiceNotes(plan.essay.aim, plan.essay.criteria, ctx.sides, labels.essay));
  for (const s of plan.sources) {
    if (s.origin === 'illustrative') notes.push(illustrativeNote(s.letter, ctx.news));
    if (s.kind === 'picture') notes.push(note('picture', `Source ${s.letter} is a picture you add: ${s.shows}`, `Source ${s.letter}`, 'check'));
  }
  return { plan, fails, notes };
}

const illustrativeNote = (letter: string, news: boolean): DrqNote =>
  news
    ? note('illustrative', `Source ${letter}'s figures are made up, but this DRQ is from the news: use real figures`, `Source ${letter}`)
    : note('illustrative', `Source ${letter}'s figures are made up for teaching`, `Source ${letter}`, 'check');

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
    { where: 'Opening line', text: draft.intro, printed: true },
    ...draft.facts.map((f) => ({ where: f.id || 'A fact', text: f.text, printed: false })),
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
function sourceFails(s: SourceDraft, sides: readonly Side[]): string[] {
  const name = `Source ${s.letter || '?'}`;
  if (!/^[A-Z]$/.test(s.letter)) return [`A source has no letter`];
  if (!KINDS.includes(s.kind)) return [`${name} is of an unknown kind`];
  const empty = (t: BiDraft) => emptySides(t, sides).length === sides.length;
  switch (s.kind) {
    case 'table':
      return s.table.length >= 2 && s.table.some((r) => r.some((c) => !empty(c))) ? [] : [`${name} (a table) has no rows of figures`];
    case 'barChart':
    case 'lineChart':
      return s.chart.categories.length && s.chart.series.some((x) => x.values.some(Number.isFinite)) ? [] : [`${name} (a chart) has no figures`];
    case 'text':
      return s.paragraphs.some((p) => !empty(p)) ? [] : [`${name} (an extract) has no words`];
    case 'views':
    case 'forum':
    case 'stakeholders':
      return s.views.some((v) => !empty(v.says)) ? [] : [`${name} has no views`];
    case 'picture':
      return [];
  }
}

/** A chart's data the editor cannot draw whole: too many series or categories, values not one per category. */
function chartNotes(s: SourceDraft): DrqNote[] {
  if (s.kind !== 'barChart' && s.kind !== 'lineChart') return [];
  const where = `Source ${s.letter}`;
  const notes: DrqNote[] = [];
  if (s.chart.series.length > MAX_CHART_SERIES) notes.push(note('chart', `${where} has ${s.chart.series.length} series; a chart draws ${MAX_CHART_SERIES}`, where));
  if (s.chart.categories.length > MAX_CHART_CATEGORIES) notes.push(note('chart', `${where} has ${s.chart.categories.length} categories; a chart draws ${MAX_CHART_CATEGORIES}`, where));
  const cats = s.chart.categories.length;
  if (s.chart.series.some((x) => x.values.length !== cats || x.values.some((v) => !Number.isFinite(v)))) notes.push(note('chart', `${where}: a series has missing or extra values (one per category)`, where));
  return notes;
}

function viewsNotes(s: SourceDraft): DrqNote[] {
  const where = `Source ${s.letter}`;
  if (s.kind === 'forum' && s.views.length > 4) return [note('chart', `${where} has ${s.views.length} speakers; a forum draws 4`, where)];
  if (s.kind === 'stakeholders' && s.views.length > MAX_STAKEHOLDERS) return [note('chart', `${where} has ${s.views.length} stakeholders; the diagram draws ${MAX_STAKEHOLDERS}`, where)];
  return [];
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
  for (const f of draft.facts) {
    const where = f.id || 'A fact';
    const mine = figuresIn(`${f.text.en} ${f.text.zh}`).filter((x) => !isYear(x));
    if (f.origin === 'brief' || f.origin === 'article') {
      const stated = f.origin === 'brief' ? briefStated : articleStated;
      const missing = mine.filter((x) => !isStated(x, stated));
      if (missing.length) {
        notes.push(note('origin', `${where} says it is from ${f.origin === 'brief' ? 'your brief' : 'the article'}, which does not state ${[...new Set(missing.map((x) => showNumber(x.value)))].join(', ')}`, where));
      }
    }
    if (f.origin === 'official') notes.push(note('official', `${where} is from ${f.from || 'official figures (not named)'}: check it there`, where, 'check'));
    if (f.origin === 'illustrative' && ctx.news) notes.push(note('illustrative', `${where} is made up, but this DRQ is from the news: use real figures`, where));
  }
  for (const s of draft.sources) {
    const where = `Source ${s.letter}`;
    for (const id of s.facts) if (!facts.has(id)) notes.push(note('figure', `${where} names fact ${id}, which is not there`, where));
    if (s.illustrative) {
      notes.push(illustrativeNote(s.letter, ctx.news));
      continue;
    }
    const stated = statedValues(s.facts.flatMap((id) => (facts.has(id) ? [facts.get(id)!.text.en, facts.get(id)!.text.zh] : [])));
    const loose = [...new Set(sourceFigures(s).filter((n) => !isStated(n, stated)).map(showNumber))];
    if (loose.length) notes.push(note('figure', `${where}: ${loose.join(', ')} ${loose.length === 1 ? 'traces' : 'trace'} to no fact it names, and it is not marked illustrative`, where));
  }
  return notes;
}

/**
 * What a source's figures are credited to (k-0830): official statistics and an article print
 * where they come from, and made-up figures are never put in anyone's mouth.
 */
function creditNotes(draft: DrqDraft, sides: readonly Side[]): DrqNote[] {
  const facts = new Map(draft.facts.map((f) => [f.id, f]));
  return draft.sources.flatMap((s): DrqNote[] => {
    const where = `Source ${s.letter}`;
    const used = s.facts.flatMap((id) => facts.get(id) ?? []);
    const from = used.find((f) => f.origin === 'official' || f.origin === 'article');
    if (from && emptySides(s.credit, sides).length) {
      return [note('credit', `${where} prints no credit for its ${from.origin === 'official' ? 'official figures' : 'article'}${from.from ? ` (${from.from})` : ''}`, where)];
    }
    if (s.illustrative && !from && hasWords(s.credit)) return [note('credit', `${where}'s figures are made up, but its credit names someone`, where)];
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
    if (!p.needs.length) return [note('evidence', `${where} does not say which figure or sentence of its sources it needs`, where)];
    const key = [...schemeTexts(p.scheme), ...p.subParts.flatMap((s) => schemeTexts(s.scheme))];
    const keyFigures = statedValues(key.flatMap((t) => [t.en, t.zh]));
    const notes: DrqNote[] = [];
    for (const n of p.needs) {
      const source = byLetter.get(n.source);
      if (!source || !p.sources.includes(n.source)) {
        notes.push(note('evidence', `${where} needs something from Source ${n.source || '?'}, which it does not refer to`, where));
        continue;
      }
      if (source.kind === 'picture') continue; // the teacher adds it: nothing to look the words up in
      const figures = dataFigures(n.words);
      const printed = statedValues([...sourceTexts(source).flatMap((t) => [t.en, t.zh]), ...sourceFigures(source).map(String)]);
      const missing = [...new Set(figures.filter((f) => !isStated(f, printed)).map((f) => showNumber(f.value)))];
      if (missing.length) notes.push(note('evidence', `${where} needs ${missing.join(', ')} from Source ${n.source}, which does not print ${missing.length === 1 ? 'it' : 'them'}`, where));
      else if (!figures.length && !printsWords(n.words, sourceTexts(source))) {
        notes.push(note('evidence', `${where} needs words Source ${n.source} does not print: "${n.words.en || n.words.zh}"`, where, 'check'));
      }
      if (key.length && !figures.some((f) => isStated(f, keyFigures)) && !takesUp(n.words, key)) {
        notes.push(note('evidence', `${where}: the key does not seem to use what it needs from Source ${n.source}: "${n.words.en || n.words.zh}"`, where, 'check'));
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
    answerProblems({ question, key: schemeTexts(scheme), points: scheme.groups.reduce((n, g) => n + g.points.length, 0) }, sides).map((d) => note('answer', `${where} ${d.detail}`, where, d.severity));
  const part = (p: DrqPartDraft, where: string): DrqNote[] =>
    p.subParts.length ? p.subParts.flatMap((s, j) => leaf(`${where}(${ROMAN[j] ?? j + 1})`, s.text, s.scheme)) : leaf(where, p.text, p.scheme);
  const e = draft.essay;
  const essay = answerProblems({ question: joined(e.lead, e.discuss), key: essayKey(e) }, sides);
  return [...draft.parts.flatMap((p, i) => part(p, labels.before[i])), ...essay.map((d) => note('answer', `${labels.essay} ${d.detail}`, labels.essay, d.severity)), ...draft.after.flatMap((p, i) => part(p, labels.after[i]))];
}

/** The essay is a real choice: aim and criteria printed, both strategies under each, evidence for each, either side accepted. */
function essayNotes(draft: DrqDraft, sides: readonly Side[], where: string): DrqNote[] {
  const e = draft.essay;
  const notes = choiceNotes(e.aim, e.criteria.map((c) => c.name), sides, where);
  const say = (detail: string, severity: DrqNote['severity'] = 'warn') => notes.push(note('choice', `${where} ${detail}`, where, severity));
  const question = [e.lead, ...e.options.flatMap((o) => [o.who, o.says]), e.discuss];
  const shown = (t: BiDraft) => t.en || t.zh;
  const missing = (t: BiDraft) => sides.some((s) => t[s] && !printsWords({ en: '', zh: '', [s]: t[s] }, question));
  if (hasWords(e.aim) && missing(e.aim)) say(`does not print its aim: "${shown(e.aim)}"`);
  const strategy = (i: number) => e.options[i]?.who.en || e.options[i]?.who.zh || `Strategy ${i + 1}`;
  const held = new Set(draft.sources.map((s) => s.letter));
  e.criteria.forEach((c, i) => {
    const name = shown(c.name) || `criterion ${i + 1}`;
    if (hasWords(c.name) && missing(c.name)) say(`does not print the criterion "${name}"`);
    for (const j of [0, 1]) if (!c.options[j]?.points.length) say(`says nothing of ${strategy(j)} under "${name}"`);
    if (!hasWords(c.why)) say(`does not say which strategy does better under "${name}"`);
    for (const l of new Set(c.options.flatMap((o) => o.sources))) if (!held.has(l)) say(`uses Source ${l} under "${name}", which is not there`);
  });
  if (!e.criteria.length) return notes;
  for (const j of [0, 1]) {
    if (!e.criteria.some((c) => c.options[j]?.sources.some((l) => held.has(l)))) say(`gives ${strategy(j)} no support from any source`);
    if (!e.either[j] || !hasWords(e.either[j])) say(`has no case for ${strategy(j)}: the key should accept either, well argued`);
  }
  const winner = e.criteria[0].better;
  if (e.criteria.length > 1 && winner !== 0 && e.criteria.every((c) => c.better === winner)) say(`is not much of a choice: ${strategy(winner - 1)} does better under every criterion`, 'check');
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
    const parts = [...(onlyEn.length ? [`English has ${onlyEn.map(Number).map(showNumber).join(', ')}`] : []), ...(onlyZh.length ? [`中文 has ${onlyZh.map(Number).map(showNumber).join(', ')}`] : [])];
    notes.push(note('numbers', `${t.where}: ${parts.join('; ')}, not the other side`, t.where));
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
    for (const l of mentioned) if (!held.has(l)) notes.push(note('refer', `${names[i]} names Source ${l}, which is not there`, names[i]));
  });
  return notes;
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
  /** The DRQs shown as models: never copied from. */
  examples?: readonly DrqExample[];
  /** News input present (D7). */
  news: boolean;
}

/** What must never be copied: the articles and the example DRQs, as text. */
export function copyTargets(ctx: Pick<DrqCheckContext, 'articles' | 'examples'>): CopyTarget[] {
  return [
    ...(ctx.articles ?? []).map((a) => ({ label: `the article (${a.label})`, en: a.text, zh: a.text })),
    ...(ctx.examples ?? []).map((e) => ({ label: `the example ${e.id}`, en: drqText(e.question, 'en'), zh: drqText(e.question, 'zh') })),
  ];
}

export function checkDrq(raw: DrqDraft, ctx: DrqCheckContext): CheckedDrq {
  const { sides } = ctx;
  const draft = tidyDrq(raw, sides);
  const fails: string[] = [];
  const notes: DrqNote[] = [];
  const labels = partLabels({ before: draft.parts.length, after: draft.after.length });

  if (!draft.sources.length) fails.push('It has no sources');
  if (!draft.parts.length) fails.push('It has no parts before the essay');
  for (const s of draft.sources) fails.push(...sourceFails(s, sides));

  const leaf = (where: string, text: BiDraft, marks: number, scheme: SchemeDraft) => {
    if (emptySides(text, sides).length) fails.push(`Part ${where} is empty`);
    if (!(Number.isInteger(marks) && marks > 0)) {
      fails.push(`Part ${where} marks are not a whole number above 0`);
      return;
    }
    const built = schemeOf(scheme);
    if (!built) return notes.push(note('noScheme', `${where} has no marking scheme`, where));
    const total = schemeMax(built);
    if (total !== marks) notes.push(note('scheme', `${where}: the scheme awards ${total}, the part carries ${marks}`, where));
  };
  const pointPart = (part: DrqPartDraft, letter: string) => {
    if (!part.subParts.length) return leaf(letter, part.text, part.marks, part.scheme);
    if (emptySides(part.text, sides).length) notes.push(note('empty', `${letter} has no lead-in`, letter));
    part.subParts.forEach((sub, j) => leaf(`${letter}(${ROMAN[j] ?? j + 1})`, sub.text, sub.marks, sub.scheme));
  };
  draft.parts.forEach((p, i) => pointPart(p, labels.before[i]));
  draft.after.forEach((p, i) => pointPart(p, labels.after[i]));

  const e = draft.essay;
  for (const side of emptySides(e.discuss, sides)) fails.push(`The essay ${labels.essay} has no question (${SIDE_LABEL[side]})`);
  fails.push(...marksFail(`The essay ${labels.essay}`, e.marks));
  if (e.options.length !== 2) notes.push(note('essay', `The essay's table has ${e.options.length} rows; the papers set two strategies`, labels.essay));
  if (!essayGroups(e).some((g) => g.points.length)) notes.push(note('noScheme', `${labels.essay} has no indicative points`, labels.essay));

  for (const s of draft.sources) {
    notes.push(...chartNotes(s), ...viewsNotes(s));
    if (s.kind === 'picture') notes.push(note('picture', `Source ${s.letter} is a picture you add: ${s.picture || 'not described'}`, `Source ${s.letter}`, 'check'));
  }

  // Nothing past here can read a draft that cannot be built, and the teacher sees only the failures.
  if (fails.length) return { draft, fails: [...new Set(fails)], notes };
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

  notes.push(...factNotes(draft, ctx), ...creditNotes(draft, sides));
  const texts = placedTexts(draft);
  notes.push(...numberNotes(texts, sides));
  for (const p of [...sourceProblems(draft.sources), ...wordProblems(texts)]) notes.push(note(p.code, p.detail, p.where));

  const printed = texts.filter((t) => t.printed);
  for (const hit of copiedRuns(printed.map((t) => ({ where: t.where, en: t.text.en, zh: t.text.zh })), copyIndex(copyTargets(ctx)))) {
    notes.push(note('copied', `${hit.where} copies words from ${hit.from}: "${hit.words}"`, hit.where));
  }
  if (ctx.corpus) {
    const words = { en: printed.map((t) => t.text.en).join(' '), zh: printed.map((t) => t.text.zh).join(' ') };
    const near = checkNearCopy(words, ctx.corpus);
    if (near.tooClose) notes.push(note('nearCopy', `${near.percent}% the same words as ${near.closest?.id ?? 'a real question'}`));
  }

  const glossaryCtx: GlossaryContext = { sides, source: '', sourceSide: 'en', glossary: ctx.glossary };
  for (const line of glossaryPass(texts.map((t) => t.text), glossaryCtx)) notes.push(note('term', line));
  return { draft, fails: [], notes };
}
