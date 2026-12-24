import { answerSpaceFor } from '@/generate/recipe';
import { toRuns } from '@/generate/validate';
import { draftParts } from '@/lqDraft/build';
import type { PartDraft } from '@/lqDraft/types';
import { MAX_CHART_CATEGORIES, MAX_CHART_SERIES, MAX_STAKEHOLDERS, type ForumSlot } from '@/model/diagram';
import { createSourceOf, essayDiscussLine, essayNote, strategyTableOf, withSourceReference } from '@/model/drq';
import { createParagraphBlock, createSourceBlock, createStructuredQuestion, newId } from '@/model/factories';
import { createMarkEc, createMarkRoute } from '@/model/markScheme';
import { patternPlan } from '@/model/markSchemePatterns';
import type { MarkGroup, MarkScheme } from '@/model/markSchemeTypes';
import { contentWidth, DEFAULT_PAGE_SETUP } from '@/model/page';
import { plain } from '@/model/text';
import type { BiText, ContentBlock, DiagramBlock, Question, QuestionPart, SourceBlock, StructuredQuestion, TableBlock, TableCell } from '@/model/types';
import { lookupCode } from '@/syllabus';
import type { QuestionBuild } from '@/store/worksheetStore';
import type { BiDraft, DrqDraft, DrqPartDraft, EssayDraft, SourceDraft } from './types';

/**
 * A checked DRQ draft → the editor's own structured question (k-0855), with today's DRQ
 * builders (`model/drq.ts`), so it is the same question a teacher gets from Start a DRQ and
 * fills by hand: Sources A, B, C… as `source` blocks (each kind starting from its builder's
 * body: a data table, a bar or line chart, a news extract, a views table, a forum, a
 * stakeholder diagram), parts opening "Refer to Source X." (`withSourceReference`, the panel's
 * own writer), and the essay with its note, its strategy table (`strategyTableOf`) and a scheme
 * of unmarked indicative points under HKEAA's content max and standard EC rows (D5). Nothing
 * new is stored: a document holding it opens wherever a hand-made DRQ does. `aiMade` until the
 * teacher presses Checked. Nothing here touches a paper: the store inserts what this returns.
 */

export const LETTERS = 'abcdefghijklmnop';
const FORUM_SLOTS: readonly ForumSlot[] = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];

export const biText = (draft: BiDraft): BiText => ({ en: toRuns(draft.en), zh: toRuns(draft.zh) });
export const hasWords = (draft: BiDraft): boolean => draft.en.trim() !== '' || draft.zh.trim() !== '';
const optional = <K extends string>(key: K, draft: BiDraft): Partial<Record<K, BiText>> =>
  (hasWords(draft) ? { [key]: biText(draft) } : {}) as Partial<Record<K, BiText>>;

// ---- sources ----

/** The caption line the papers print: "Source A: …" / "資料A：…" (`createSourceBlock`'s form). */
function caption(letter: string, words: BiDraft): BiText {
  const base = createSourceBlock(letter).label!;
  return { en: [{ text: `${plain(base.en)}${words.en.trim()}` }], zh: [{ text: `${plain(base.zh)}${words.zh.trim()}` }] };
}

/** Cells shaped like the builder's: a template cell's look, the draft's words. */
const cellLike = (like: TableCell | undefined, text: BiDraft): TableCell => ({ ...(like ?? {}), id: newId(), text: biText(text) });

/** A data table, laid out as `sourceBody('table')`: label column left, figures centred. */
function dataTable(template: TableBlock, rows: BiDraft[][]): TableBlock {
  const columns = Math.max(1, ...rows.map((r) => r.length));
  const [labelCell, figureCell] = template.rows[1]?.cells ?? template.rows[0].cells;
  const headLabel = template.rows[0].cells[0];
  const headFigure = template.rows[0].cells[1];
  const first = columns === 1 ? 1 : columns <= 3 ? 0.4 : 0.28;
  return {
    ...template,
    columnWidths: columns === 1 ? undefined : [first, ...Array.from({ length: columns - 1 }, () => (1 - first) / (columns - 1))],
    rows: rows.map((r, i) => ({
      id: newId(),
      cells: Array.from({ length: columns }, (_, c) => cellLike(c === 0 ? (i === 0 ? headLabel : labelCell) : i === 0 ? headFigure : figureCell, r[c] ?? { en: '', zh: '' })),
    })),
  };
}

/** A views table, laid out as the `views` template: who | what they say, its row height kept. */
function viewsTable(template: TableBlock, views: SourceDraft['views']): TableBlock {
  const like = template.rows[0];
  return {
    ...template,
    rows: views.map((v) => ({ ...like, id: newId(), cells: [cellLike(like.cells[0], v.who), cellLike(like.cells[1], v.says)] })),
  };
}

/** Ids inside one diagram, by place: the same draft built twice is word for word the same question (`library/contentKey.ts` can't blank these). */
const pieceId = (i: number): string => `p${i + 1}`;

function chartBlock(block: DiagramBlock, source: SourceDraft): DiagramBlock {
  const chart = block.diagram.chart!;
  const categories = source.chart.categories.slice(0, MAX_CHART_CATEGORIES);
  return {
    ...block,
    diagram: {
      ...block.diagram,
      chart: {
        kind: chart.kind,
        categories: categories.map(biText),
        series: source.chart.series.slice(0, MAX_CHART_SERIES).map((s, at) => ({
          id: pieceId(at),
          label: biText(s.label),
          values: categories.map((_, i) => (Number.isFinite(s.values[i]) ? s.values[i] : null)),
        })),
        ...optional('yTitle', source.chart.yTitle),
        ...optional('xTitle', source.chart.xTitle),
      },
    },
  };
}

function forumBlock(block: DiagramBlock, source: SourceDraft): DiagramBlock {
  return {
    ...block,
    diagram: {
      ...block.diagram,
      forum: {
        bubbles: source.views.slice(0, FORUM_SLOTS.length).map((v, i) => ({ id: pieceId(i), slot: FORUM_SLOTS[i], speaker: biText(v.who), text: biText(v.says) })),
      },
    },
  };
}

function stakeholderBlock(block: DiagramBlock, source: SourceDraft): DiagramBlock {
  return {
    ...block,
    diagram: {
      ...block.diagram,
      stakeholder: {
        issue: biText(source.issue),
        stakeholders: source.views.slice(0, MAX_STAKEHOLDERS).map((v, i) => ({ id: pieceId(i), label: biText(v.who), view: biText(v.says) })),
      },
    },
  };
}

/** The source's body: its kind's builder body, filled. A picture is an empty frame for the teacher's own. */
function bodyOf(source: SourceDraft, start: ContentBlock[]): ContentBlock[] {
  const [first] = start;
  switch (source.kind) {
    case 'table':
      return first?.kind === 'table' ? [dataTable(first, source.table)] : start;
    case 'views':
      return first?.kind === 'table' ? [viewsTable(first, source.views)] : start;
    case 'barChart':
    case 'lineChart':
      return first?.kind === 'diagram' ? [chartBlock(first, source)] : start;
    case 'forum':
      return first?.kind === 'diagram' ? [forumBlock(first, source)] : start;
    case 'stakeholders':
      return first?.kind === 'diagram' ? [stakeholderBlock(first, source)] : start;
    case 'text':
      return source.paragraphs.filter(hasWords).map((p) => createParagraphBlock(biText(p)));
    case 'picture':
      return start;
  }
}

/** One Source as the editor holds it. */
export function sourceBlockOf(source: SourceDraft): SourceBlock {
  const start = source.kind === 'picture' ? createSourceBlock(source.letter) : createSourceOf(source.kind, source.letter);
  return {
    ...start,
    label: caption(source.letter, source.caption),
    blocks: bodyOf(source, start.blocks),
    ...optional('footnote', source.credit),
  };
}

// ---- parts ----

export interface DrqBuildOptions {
  /** Dotted lines under each answer leaf (a Question-Answer Book). */
  answerSpace: boolean;
  /** The page's content width, for the essay table's indent; the default page when absent. */
  contentWidthTwips?: number;
}

/** Point-marked parts through `lqDraft`'s builder (the same leaves, schemes and answer space), then their "Refer to …". */
function pointParts(parts: readonly DrqPartDraft[], opts: DrqBuildOptions): QuestionPart[] {
  if (!parts.length) return [];
  const lq: PartDraft[] = parts.map(({ text, marks, scheme, subParts }) => ({ text, marks, scheme, subParts }));
  const built = draftParts(lq, { answerSpace: opts.answerSpace });
  return built.map((part, i) => ({ ...part, blocks: withSourceReference(part.blocks, parts[i].sources) }));
}

/** Words put around a draft's own text, on the sides it has. */
const around = (text: BiDraft, en: (s: string) => string, zh: (s: string) => string): BiDraft => ({ en: text.en.trim() && en(text.en.trim()), zh: text.zh.trim() && zh(text.zh.trim()) });

const EITHER: BiDraft = { en: 'Conclusion (accept a well-argued case for either strategy)', zh: '總結（論據充分者，選取任何一項策略均可接受）' };

/**
 * The essay key as headings with points (k-0830): under each criterion what each strategy does
 * and the sources that show it, then which does better; last, the case for either.
 */
export function essayGroups(essay: Pick<EssayDraft, 'criteria' | 'either' | 'options'>): Array<{ heading: BiDraft; points: BiDraft[] }> {
  const name = (i: number): BiDraft => ({ en: essay.options[i]?.who.en.trim() || `Strategy ${i + 1}`, zh: essay.options[i]?.who.zh.trim() || `策略${'一二'[i] ?? i + 1}` });
  const groups = essay.criteria.map((c) => {
    const sides = c.options.slice(0, 2).flatMap((o, i) => {
      const from = { en: o.sources.length ? ` (Source${o.sources.length > 1 ? 's' : ''} ${o.sources.join(', ')})` : '', zh: o.sources.length ? `（資料${o.sources.join('、')}）` : '' };
      const points = o.points.filter(hasWords);
      return points.map((p, j) => around(p, (s) => `${name(i).en}: ${s}${j === points.length - 1 ? from.en : ''}`, (s) => `${name(i).zh}：${s}${j === points.length - 1 ? from.zh : ''}`));
    });
    const verdict = c.better === 0 ? { en: 'It depends', zh: '視乎情況' } : { en: `${name(c.better - 1).en} does better`, zh: `${name(c.better - 1).zh}較佳` };
    return { heading: c.name, points: [...sides, around(c.why, (s) => `${verdict.en}: ${s}`, (s) => `${verdict.zh}：${s}`)].filter(hasWords) };
  });
  const cases = essay.either.slice(0, 2).map((p, i) => around(p, (s) => `${name(i).en}: ${s}`, (s) => `${name(i).zh}：${s}`)).filter(hasWords);
  const heading = { en: cases.some((p) => p.en) ? EITHER.en : '', zh: cases.some((p) => p.zh) ? EITHER.zh : '' };
  return [...groups, ...(cases.length ? [{ heading, points: cases }] : [])].filter((g) => g.points.length || hasWords(g.heading));
}

/** The essay's scheme (D5): the comparison grid with no mark on any point, HKEAA's content max and standard EC. */
export function essayScheme(essay: Pick<EssayDraft, 'criteria' | 'either' | 'options' | 'marks'>): MarkScheme {
  const plan = patternPlan('essay', essay.marks);
  const groups: MarkGroup[] = essayGroups(essay).map((g) => ({ id: newId(), ...optional('heading', g.heading), points: g.points.map((p) => ({ id: newId(), text: biText(p) })) }));
  return {
    routes: [{ ...createMarkRoute(), groups: groups.length ? groups : createMarkRoute().groups }],
    contentMax: plan.content,
    ...(plan.ec > 0 ? { ec: createMarkEc() } : {}),
  };
}

/** "…your own knowledge in Economics, discuss" with the model's words run on after it. */
function discussText(discuss: BiDraft): BiText {
  const line = essayDiscussLine();
  const side = (fixed: string, words: string, gap: string) => [{ text: `${fixed}${words.trim() ? gap : ''}` }, ...toRuns(words.trim())];
  return { en: side(plain(line.en), discuss.en, ' '), zh: side(plain(line.zh), discuss.zh, '') };
}

function essayPart(essay: EssayDraft, letter: string, opts: DrqBuildOptions): QuestionPart {
  const width = opts.contentWidthTwips ?? contentWidth(DEFAULT_PAGE_SETUP);
  return {
    id: newId(),
    blocksBefore: [createParagraphBlock(essayNote(`(${letter})`))],
    blocks: [
      ...(hasWords(essay.lead) ? [createParagraphBlock(biText(essay.lead))] : []),
      ...(essay.options.length ? [strategyTableOf(essay.options.map((o) => [biText(o.who), biText(o.says)] as const), width)] : []),
      createParagraphBlock(discussText(essay.discuss)),
    ],
    marks: essay.marks,
    scheme: essayScheme(essay),
    ...(opts.answerSpace ? { answerSpace: answerSpaceFor(essay.marks) } : {}),
  };
}

/** The key points the question tests, main first, real codes only: its topic tags. With `letters`, those of these parts alone. */
export function draftKeyPoints(draft: DrqDraft, letters?: readonly string[]): string[] {
  const parts = [...draft.parts, draft.essay, ...draft.after].filter((_, i) => !letters || letters.includes(LETTERS[i] ?? String(i + 1)));
  const codes = parts.map((p) => lookupCode(p.keyPoint.trim())?.keyPoint.code).filter((c): c is string => Boolean(c));
  return [...new Set(codes)];
}

/** The question filled into `fresh` (the store's own `create()` for `structured`). `essayLetter`: what the essay's note calls it, when not its place here (`parts.ts`). */
export function fillDrq(draft: DrqDraft, opts: DrqBuildOptions, essayLetter?: string): (fresh: Question) => Question {
  return (fresh) => {
    const q = fresh as StructuredQuestion;
    const before = pointParts(draft.parts, opts);
    const essay = essayPart(draft.essay, essayLetter ?? LETTERS[before.length] ?? String(before.length + 1), opts);
    const tags = draftKeyPoints(draft);
    return {
      ...q,
      blocks: [...(hasWords(draft.intro) ? [createParagraphBlock(biText(draft.intro))] : []), ...draft.sources.map(sourceBlockOf)],
      parts: [...before, essay, ...pointParts(draft.after, opts)],
      ...(tags.length ? { tags } : {}),
      aiMade: true,
    } satisfies StructuredQuestion;
  };
}

/** What `insertQuestionBatch` takes: one structured question. */
export function drqBuild(draft: DrqDraft, opts: DrqBuildOptions): QuestionBuild {
  return { typeId: 'structured', fill: fillDrq(draft, opts) };
}

/** The draft as a question in memory, for a preview and the checks (never saved; ids are throwaway). */
export function drqQuestion(draft: DrqDraft, opts: DrqBuildOptions): StructuredQuestion {
  return fillDrq(draft, opts)(createStructuredQuestion()) as StructuredQuestion;
}
