import { ESSAY_CRITERIA, type BiDraft, type DrqDraft, type DrqPartDraft, type DrqPlan, type DrqSourceKind, type PlanEssay, type PlanPart, type PlanSource } from '@/drqDraft/types';
import { partLabels } from '@/drqDraft/validate';

/**
 * The teacher's edits to a DRQ plan before it is written, and what a change to a written DRQ
 * touched (k-1029). Pure. Sources are always lettered A, B, C… in order, as the papers print
 * them: taking one out re-letters the rest and every part that refers to them.
 */

/** Which part of a plan: a point-marked one before the essay, the essay, or one after it. */
export type PartRef = { at: 'parts' | 'after'; index: number } | { at: 'essay' };

const NONE: BiDraft = { en: '', zh: '' };
export const letterAt = (i: number): string => String.fromCharCode(65 + i);
/** The papers print four to six Sources. */
export const MAX_SOURCES = 8;
export const MAX_PARTS = 8;

/** Every part's letters passed through `map` (undefined = that source is gone). */
function relettered(plan: DrqPlan, sources: PlanSource[], map: (letter: string) => string | undefined): DrqPlan {
  const part = <P extends PlanPart>(p: P): P => ({ ...p, sources: p.sources.map(map).filter((l): l is string => l !== undefined) });
  return { ...plan, sources, parts: plan.parts.map(part), essay: part(plan.essay), after: plan.after.map(part) };
}

export const setSource = (plan: DrqPlan, index: number, patch: Partial<Omit<PlanSource, 'letter'>>): DrqPlan => ({ ...plan, sources: plan.sources.map((s, i) => (i === index ? { ...s, ...patch } : s)) });

export function addSource(plan: DrqPlan): DrqPlan {
  if (plan.sources.length >= MAX_SOURCES) return plan;
  // Its figures are made up until the teacher says where they come from.
  return { ...plan, sources: [...plan.sources, { letter: letterAt(plan.sources.length), kind: 'table', caption: NONE, shows: '', origin: 'illustrative' }] };
}

export function removeSource(plan: DrqPlan, index: number): DrqPlan {
  if (plan.sources.length <= 1 || !plan.sources[index]) return plan;
  const kept = plan.sources.filter((_, i) => i !== index);
  const now = new Map(kept.map((s, i) => [s.letter, letterAt(i)]));
  return relettered(plan, kept.map((s, i) => ({ ...s, letter: letterAt(i) })), (l) => now.get(l));
}

export const partOf = (plan: DrqPlan, ref: PartRef): PlanPart | undefined => (ref.at === 'essay' ? plan.essay : plan[ref.at][ref.index]);

export function setPart(plan: DrqPlan, ref: PartRef, patch: Partial<PlanPart>): DrqPlan {
  if (ref.at === 'essay') return { ...plan, essay: { ...plan.essay, ...patch } };
  return { ...plan, [ref.at]: plan[ref.at].map((p, i) => (i === ref.index ? { ...p, ...patch } : p)) };
}

export const setEssay = (plan: DrqPlan, patch: Partial<Pick<PlanEssay, 'aim' | 'criteria'>>): DrqPlan => ({ ...plan, essay: { ...plan.essay, ...patch } });

/** A source in or out of a part's "Refer to …", kept in letter order. */
export function toggleSource(plan: DrqPlan, ref: PartRef, letter: string): DrqPlan {
  const part = partOf(plan, ref);
  if (!part) return plan;
  const sources = part.sources.includes(letter) ? part.sources.filter((l) => l !== letter) : [...part.sources, letter].sort();
  return setPart(plan, ref, { sources });
}

/** A new part before the essay, on the key point of the one before it. */
export function addPart(plan: DrqPlan): DrqPlan {
  if (plan.parts.length + plan.after.length >= MAX_PARTS) return plan;
  return { ...plan, parts: [...plan.parts, { keyPoint: plan.parts.at(-1)?.keyPoint ?? plan.essay.keyPoint, sources: [], marks: 2, asks: '', needs: '' }] };
}

export function removePart(plan: DrqPlan, ref: PartRef): DrqPlan {
  // A DRQ keeps its essay, and one part before it (the engine can't write one without).
  if (ref.at === 'essay' || (ref.at === 'parts' && plan.parts.length <= 1)) return plan;
  return { ...plan, [ref.at]: plan[ref.at].filter((_, i) => i !== ref.index) };
}

export const addCriterion = (plan: DrqPlan): DrqPlan => (plan.essay.criteria.length >= ESSAY_CRITERIA.max ? plan : setEssay(plan, { criteria: [...plan.essay.criteria, NONE] }));
export const setCriterion = (plan: DrqPlan, index: number, words: BiDraft): DrqPlan => setEssay(plan, { criteria: plan.essay.criteria.map((c, i) => (i === index ? words : c)) });
export const removeCriterion = (plan: DrqPlan, index: number): DrqPlan => setEssay(plan, { criteria: plan.essay.criteria.filter((_, i) => i !== index) });

/** The plan's parts in printed order with their labels: "(a)" … the essay … after it. */
export function planRows(plan: DrqPlan): Array<{ ref: PartRef; label: string; part: PlanPart }> {
  const labels = partLabels({ before: plan.parts.length, after: plan.after.length });
  return [
    ...plan.parts.map((part, index) => ({ ref: { at: 'parts' as const, index }, label: labels.before[index], part })),
    { ref: { at: 'essay' as const }, label: labels.essay, part: plan.essay },
    ...plan.after.map((part, index) => ({ ref: { at: 'after' as const, index }, label: labels.after[index], part })),
  ];
}

export const planTotal = (plan: DrqPlan): number => planRows(plan).reduce((n, r) => n + (r.part.marks > 0 ? r.part.marks : 0), 0);

/** The plan's key points, the essay's last, each once. */
export const planKeyPoints = (plan: DrqPlan): string[] => [...new Set(planRows(plan).map((r) => r.part.keyPoint).filter(Boolean))];

const marksOfPart = (p: DrqPartDraft): number => (p.subParts.length ? p.subParts.reduce((n, s) => n + (s.marks > 0 ? s.marks : 0), 0) : p.marks);

/**
 * A plan brought up to the DRQ written from it: after a change in words ("add a forum") the
 * plan the teacher opens again is the DRQ on the card, not the one before the change. What a
 * draft doesn't hold (what a source shows, what a part asks in a line) stays as planned. `before`:
 * the DRQ a change was made to; a part keeps its line only where it is still that part.
 */
export function planOfDraft(draft: DrqDraft, was: DrqPlan, before?: DrqDraft): DrqPlan {
  const same = (a: BiDraft, b: BiDraft) => a.en === b.en && a.zh === b.zh;
  const planned = (p: DrqPartDraft, at: 'parts' | 'after', i: number): PlanPart | undefined => {
    if (!before) return was[at][i];
    const old = before[at].findIndex((b) => same(b.text, p.text));
    return old < 0 ? undefined : was[at][old];
  };
  const words = (t: BiDraft) => t.en || t.zh;
  const part = (p: DrqPartDraft, old: PlanPart | undefined): PlanPart => ({
    keyPoint: p.keyPoint,
    sources: p.sources,
    marks: marksOfPart(p),
    asks: old?.asks || words(p.text),
    needs: old?.needs || p.needs.map((n) => `${n.source}: ${words(n.words)}`).join('; '),
  });
  const origins = new Map(draft.facts.map((f) => [f.id, f.origin]));
  return {
    theme: was.theme,
    sources: draft.sources.map((s) => {
      // The same Source by its title; one with a new title, where it stands while none came or went.
      const letter = before ? (before.sources.find((b) => same(b.caption, s.caption))?.letter ?? (before.sources.length === draft.sources.length ? s.letter : undefined)) : s.letter;
      const old = was.sources.find((o) => o.letter === letter && o.kind === s.kind);
      const from = s.facts.map((id) => origins.get(id)).find((o) => o !== undefined);
      return { letter: s.letter, kind: s.kind, caption: s.caption, shows: old?.shows ?? s.picture, origin: s.illustrative ? 'illustrative' : (from ?? old?.origin ?? 'illustrative') };
    }),
    parts: draft.parts.map((p, i) => part(p, planned(p, 'parts', i))),
    essay: { ...was.essay, keyPoint: draft.essay.keyPoint, sources: draft.essay.sources, marks: draft.essay.marks, aim: draft.essay.aim, criteria: draft.essay.criteria.map((c) => c.name) },
    after: draft.after.map((p, i) => part(p, planned(p, 'after', i))),
  };
}

/** One place of a DRQ a change can touch: a Source, a part, the facts or the opening line. */
export type DrqPlace = { kind: 'source'; letter: string } | { kind: 'part'; label: string } | { kind: 'facts' } | { kind: 'intro' };

const printedLabels = (d: DrqDraft): string[] => {
  const l = partLabels({ before: d.parts.length, after: d.after.length });
  return [...l.before, l.essay, ...l.after];
};

/** The places that are not word for word as they were, in printed order: what a change's reply names. */
export function changedPlaces(before: DrqDraft, after: DrqDraft): DrqPlace[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const parts = (d: DrqDraft): Array<[string, unknown]> => {
    const labels = partLabels({ before: d.parts.length, after: d.after.length });
    return [...d.parts.map((p, i): [string, unknown] => [labels.before[i], p]), [labels.essay, d.essay], ...d.after.map((p, i): [string, unknown] => [labels.after[i], p])];
  };
  const places: DrqPlace[] = [];
  if (!same(before.intro, after.intro)) places.push({ kind: 'intro' });
  const old = new Map(before.sources.map((s) => [s.letter, s]));
  const now = new Map(after.sources.map((s) => [s.letter, s]));
  for (const letter of [...new Set([...old.keys(), ...now.keys()])].sort()) if (!same(old.get(letter), now.get(letter))) places.push({ kind: 'source', letter });
  if (!same(before.facts, after.facts)) places.push({ kind: 'facts' });
  const was = new Map(parts(before));
  const is = new Map(parts(after));
  for (const label of [...new Set([...was.keys(), ...is.keys()])].sort()) if (!same(was.get(label), is.get(label))) places.push({ kind: 'part', label });
  return places;
}

const KIND_WORDS: Array<[RegExp, readonly DrqSourceKind[]]> = [
  [/\btables?\b|表格/i, ['table', 'views']],
  [/\b(?:bar |line )?(?:charts?|graphs?)\b|(?:棒形|折線|統計)圖/i, ['barChart', 'lineChart']],
  [/\b(?:extracts?|news|articles?|passages?)\b|節錄|摘錄|新聞|文章/i, ['text']],
  [/\bviews?\b|意見/i, ['views', 'forum', 'stakeholders']],
  [/\bforums?\b|討論區/i, ['forum']],
  [/\bstakeholders?\b|持份者/i, ['stakeholders']],
  [/\b(?:pictures?|cartoons?|photos?)\b|圖片|漫畫/i, ['picture']],
];
const lettersIn = (words: string, list: RegExp): string[] => [...words.matchAll(list)].flatMap((m) => m[1].match(/[A-Za-z](?![A-Za-z])/g) ?? []);

/** Whether the words set marks ("8 marks", 「改為5分」): the total first asked for no longer stands then. */
export const setsMarks = (words: string): boolean => /\bmarks?\b|[\d一二兩三四五六七八九十]\s*分(?![題析])|總分|分數/i.test(words);

/** Whether the teacher's words name a place: "Source B", "(c)", "the essay", "the bar chart". */
export function namesPlace(words: string, drafts: readonly DrqDraft[]): (place: DrqPlace) => boolean {
  const sources = new Set(lettersIn(words, /(?:\b[Ss]ources?|資料)\s*([A-Z](?:(?:\s*,\s*|\s*(?:and|&)\s*|[、及和與])[A-Z](?![A-Za-z]))*)(?![A-Za-z])/g));
  const parts = new Set([...lettersIn(words, /[(（]([a-p])[)）]/gi), ...lettersIn(words, /(?:\bparts?|分題)\s*([a-p])(?![a-z])/gi)].map((l) => `(${l.toLowerCase()})`));
  if (/\bessay\b|\bstrateg(?:y|ies)\b|論述|策略/i.test(words)) for (const d of drafts) parts.add(partLabels({ before: d.parts.length, after: 0 }).essay);
  for (const [said, kinds] of KIND_WORDS) if (said.test(words)) for (const s of drafts.flatMap((d) => d.sources)) if (kinds.includes(s.kind)) sources.add(s.letter);
  const facts = /\bfacts?\b|事實/i.test(words);
  const intro = /\bopening\b|\bintro/i.test(words) || /引言/.test(words);
  return (p) => (p.kind === 'source' ? sources.has(p.letter) : p.kind === 'part' ? parts.has(p.label) : p.kind === 'facts' ? facts : intro);
}

/**
 * What a change touched, set against what the teacher named: `also` is what moved with it unasked.
 * Words that name no place ("make it harder") leave nothing to set it against: all is `places`.
 */
export function changeSaid(words: string, before: DrqDraft, after: DrqDraft): { places: DrqPlace[]; also?: DrqPlace[] } {
  const places = changedPlaces(before, after);
  const named = namesPlace(words, [before, after]);
  const all = (d: DrqDraft): DrqPlace[] => [
    ...d.sources.map((s): DrqPlace => ({ kind: 'source', letter: s.letter })),
    ...printedLabels(d).map((label): DrqPlace => ({ kind: 'part', label })),
    { kind: 'facts' },
    { kind: 'intro' },
  ];
  if (![...all(before), ...all(after)].some(named)) return { places };
  const also = places.filter((p) => !named(p));
  return { places: places.filter(named), ...(also.length ? { also } : {}) };
}
