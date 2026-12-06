import { groupRows } from '@/library/group';
import { searchRows } from '@/library/search';
import type { BankQuery } from '@/library/types';
import { matchesBankTopic } from '@/model/mcqView';
import { topicOf } from '@/model/topics';
import { matchItem, type PastPaperQuery, type SearchRow, type TopicEntry } from '@/pastpapers/pack';
import { data, failure } from '../results';
import type { McpTool } from '../types';

/**
 * Search the teacher's own questions (the question bank's index, `library/search.ts`, the
 * same filter as the bank screen) and the Past paper bank's search list (`matchItem`, the
 * same as its screen), for the AI to find references or avoid repeats (k-0759 phase 3).
 * Read only. A past-paper question always carries its source tag (PLAN § Safety).
 */

export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 30;
/** Characters of a question's words per language: enough to judge it, not a whole paper. */
export const TEXT_CHARS = 1200;

const clip = (text: string, n = TEXT_CHARS) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

type Source = 'mine' | 'past' | 'both';

/** A past-paper question's topic codes: its file's (`TopicEntry.syllabus`). */
function pastTopicMatch(row: SearchRow, topics: ReadonlyMap<string, TopicEntry>, code: string): boolean {
  return matchesBankTopic(topics.get(row.topicId)?.syllabus, code);
}

export const searchBank: McpTool = {
  name: 'search_bank',
  title: 'Search the question bank and past papers',
  description:
    'Searches the teacher\'s own saved questions ("mine": every paper on this computer, one result per question with the ' +
    'papers and classes it was used with) and the HKDSE/CE/AL past-paper bank ("past": each with its source tag such as ' +
    '"DSE2019/P1/Q12"). Filter by words (all must match, English or Chinese), a topic code from list_topics, marks, or ' +
    'exam years. Use it to find reference questions or to avoid repeating what a class has already done.',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: 'string' },
      topic: { type: 'string' },
      source: { type: 'string', enum: ['mine', 'past', 'both'] },
      minMarks: { type: 'number' },
      maxMarks: { type: 'number' },
      fromYear: { type: 'number' },
      toYear: { type: 'number' },
      limit: { type: 'number', minimum: 1, maximum: MAX_LIMIT },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  needsPaper: false,
  run: async (args, ctx) => {
    if (!ctx.bank) return failure('The question bank is not available here.', '這裏無法使用題庫。');
    const text = typeof args.text === 'string' ? args.text.trim() : '';
    const topic = typeof args.topic === 'string' && args.topic.trim() ? args.topic.trim() : undefined;
    if (topic && !topicOf(topic)) return failure(`Not a topic code: ${topic}. Use list_topics.`, `不是課題代號：${topic}。請使用 list_topics。`);
    const source: Source = args.source === 'mine' || args.source === 'past' ? args.source : 'both';
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const limit = Math.max(1, Math.min(MAX_LIMIT, Math.floor(num(args.limit) ?? DEFAULT_LIMIT)));
    const minMarks = num(args.minMarks);
    const maxMarks = num(args.maxMarks);
    const out: Record<string, unknown> = {};

    if (source !== 'past') {
      const rows = await ctx.bank.mine();
      const query: BankQuery = {
        ...(text ? { text } : {}),
        ...(topic ? { topic } : {}),
        ...(minMarks !== undefined || maxMarks !== undefined ? { marks: { min: minMarks, max: maxMarks } } : {}),
      };
      const groups = groupRows(searchRows(rows, query));
      out.mine = {
        found: groups.length,
        questions: groups.slice(0, limit).map((group) => {
          const row = group.rows[0];
          return {
            paper: row.docTitle,
            ...(row.number !== undefined ? { number: row.number } : {}),
            marks: row.marks,
            topics: row.tags,
            text: { en: clip(row.excerpt.en), zh: clip(row.excerpt.zh) },
            ...(row.hasDiagram ? { hasFigure: true } : {}),
            ...(row.adaptedFrom ? { adaptedFrom: row.adaptedFrom } : {}),
            versions: group.versions,
            usedIn: group.usedIn.map((use) => ({ paper: use.docTitle, ...(use.classes?.length ? { classes: use.classes } : {}), on: use.usedOn.slice(0, 10) })),
          };
        }),
      };
    }

    if (source !== 'mine') {
      const past = await ctx.bank.past().catch(() => undefined);
      if (!past) out.past = { unavailable: 'The past-paper bank is not downloaded on this computer (it needs the internet once).' };
      else {
        const topics = new Map(past.topics.map((t) => [t.id, t]));
        const query: PastPaperQuery = {
          ...(text ? { words: text } : {}),
          ...(num(args.fromYear) !== undefined ? { from: num(args.fromYear) } : {}),
          ...(num(args.toYear) !== undefined ? { to: num(args.toYear) } : {}),
        };
        const hits = past.rows.filter(
          (row) =>
            matchItem(row, query) &&
            (!topic || pastTopicMatch(row, topics, topic)) &&
            (minMarks === undefined || (row.marks ?? 0) >= minMarks) &&
            (maxMarks === undefined || row.marks === undefined || row.marks <= maxMarks),
        );
        out.past = {
          found: hits.length,
          questions: hits.slice(0, limit).map((row) => ({
            source: row.source.tag,
            exam: row.source.exam,
            ...(row.source.year !== undefined ? { year: row.source.year } : {}),
            ...(row.marks !== undefined ? { marks: row.marks } : {}),
            topic: topics.get(row.topicId)?.title.en ?? row.topicId,
            text: { en: clip(row.en), zh: clip(row.zh) },
            ...(row.pictures ? { pictures: row.pictures } : {}),
          })),
        };
      }
    }
    return data(out);
  },
};
