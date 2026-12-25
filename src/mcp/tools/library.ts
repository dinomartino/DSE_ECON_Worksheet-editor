import { FONT_PRESETS } from '@/model/factories';
import { createMockSet } from '@/model/mockSet';
import { createWorksheetFrom, type DocumentType, type NewWorksheetOptions } from '@/model/newWorksheet';
import { MARGIN_PRESETS } from '@/model/page';
import { normalizeTopicScope } from '@/model/topicScope';
import type { LanguageMode, PageMargins } from '@/model/types';
import { folderOf, sortedFolders } from '@/storage/folders';
import { summaryRole, summarySet } from '@/storage/paperSets';
import type { WorksheetSummary } from '@/storage/types';
import { data, failure } from '../results';
import { paperOutline } from './getPaper';
import { unknownTopicCodes } from './write';
import type { LibraryAccess, McpTool, ToolContext, ToolResult } from '../types';

/**
 * The home page for the AI app (k-0759 follow-up, u-i01z: "the teacher never has to open a
 * worksheet first"): list the saved papers, open one, make a new one. Each goes through
 * `ToolContext.library`, the home page's own list, open and create (`src/app/EditorHost.tsx`),
 * so the paper opens in the window as if the teacher had clicked it: the paper left is saved
 * first, and every edit after it is one ⌘Z step with a notice. Nothing edits a file on disk
 * behind the editor's back.
 */

/** Rows a list returns unless the AI asks for more. */
export const LIST_LIMIT = 50;
export const LIST_MAX = 200;

const NO_LIBRARY = failure(
  'Econ Studio cannot reach its saved papers right now. Ask the teacher to check the app, then try again.',
  'Econ Studio 暫時無法讀取已儲存的試卷。請老師查看應用程式後再試。',
);

const ROLE: Record<string, string> = { paper1: 'Paper 1', paper2: 'Paper 2' };

/** A question bank lives on the bank screen, not in the editor: `search_bank` reads it. */
const isBank = (row: WorksheetSummary) => row.kind === 'bank';

async function listRows(library: LibraryAccess) {
  const { rows, folders } = await library.list();
  return { rows: rows.filter((row) => !isBank(row)), folders };
}

export const listWorksheets: McpTool = {
  name: 'list_worksheets',
  title: 'List the saved papers',
  description:
    'The papers saved in Econ Studio, as its home page lists them: newest first, each with its id, name, when it ' +
    'was last changed, how many questions and marks, whether it is a mock exam (has a cover), its paper set ' +
    '(Paper 1 + Paper 2 of one exam) and its folder, and which one is open in the editor now. Also the folders. ' +
    'Filter with `search` (words in the name) or `folder` (a folder id or name). Use an id with open_worksheet, or ' +
    'as `worksheet_id` on any paper tool. No paper needs to be open.',
  inputSchema: {
    type: 'object',
    properties: {
      search: { type: 'string', description: 'Words in the paper\'s name.' },
      folder: { type: 'string', description: 'A folder id or name from this list.' },
      limit: { type: 'integer', minimum: 1, maximum: LIST_MAX, description: `At most this many papers (default ${LIST_LIMIT}).` },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  needsPaper: false,
  run: async (args, ctx) => {
    if (!ctx.library) return NO_LIBRARY;
    const { rows, folders } = await listRows(ctx.library);
    const wantFolder = typeof args.folder === 'string' && args.folder.trim() ? args.folder.trim() : undefined;
    const folder = wantFolder
      ? folders.folders.find((f) => f.id === wantFolder) ??
        folders.folders.find((f) => f.name.toLocaleLowerCase() === wantFolder.toLocaleLowerCase())
      : undefined;
    if (wantFolder && !folder) {
      return failure(`No folder "${wantFolder}". Call list_worksheets without a folder to see them.`, `沒有名為「${wantFolder}」的資料夾。請不指定資料夾再使用 list_worksheets。`);
    }
    const words = typeof args.search === 'string' ? args.search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean) : [];
    const shown = rows.filter(
      (row) =>
        (!folder || folderOf(folders, row.id)?.id === folder.id) &&
        words.every((word) => row.title.toLocaleLowerCase().includes(word)),
    );
    const limit = typeof args.limit === 'number' && args.limit >= 1 ? Math.min(Math.floor(args.limit), LIST_MAX) : LIST_LIMIT;
    const openId = ctx.editorOpen() ? ctx.state().worksheet.id : undefined;
    return data({
      open: openId ? { id: openId, name: ctx.state().worksheet.name ?? '' } : null,
      total: shown.length,
      papers: shown.slice(0, limit).map((row) => {
        const set = summarySet(row);
        const role = summaryRole(row);
        const filed = folderOf(folders, row.id);
        return {
          id: row.id,
          name: row.title,
          updatedAt: row.updatedAt,
          ...(row.questionCount !== undefined ? { questions: row.questionCount } : {}),
          ...(row.totalMarks !== undefined ? { marks: row.totalMarks } : {}),
          mock: Boolean(row.hasCover),
          ...(role ? { paper: ROLE[role] } : {}),
          ...(set ? { set: { id: set.id, name: set.name } } : {}),
          ...(filed ? { folder: { id: filed.id, name: filed.name } } : {}),
          ...(row.id === openId ? { open: true } : {}),
        };
      }),
      folders: sortedFolders(folders).map((f) => ({ id: f.id, name: f.name })),
    });
  },
};

/**
 * Open `id` unless it is already the open paper: shared by open_worksheet and the
 * `worksheet_id` every paper tool takes (`server.ts:runTool`). Null when it is open now.
 */
export async function ensureOpen(id: string, ctx: ToolContext): Promise<ToolResult | null> {
  if (ctx.editorOpen() && ctx.state().worksheet.id === id) return null;
  if (!ctx.library) return NO_LIBRARY;
  const { rows } = await ctx.library.list();
  const row = rows.find((r) => r.id === id);
  if (row && isBank(row)) {
    return failure('That is a question bank, not a paper. Use search_bank to read its questions.', '這是題庫，不是試卷。請用 search_bank 讀取其題目。');
  }
  const opened = row ? await ctx.library.open(id) : 'missing';
  if (opened === 'unreadable') {
    return failure('That paper is saved but could not be read, so it was not opened. Its file was not changed.', '這份試卷已儲存但無法讀取，因此沒有開啟。其檔案沒有更改。');
  }
  if (!row || opened === 'missing') {
    return failure(`No saved paper has the id "${id}". Call list_worksheets for the ids.`, `沒有 id 為「${id}」的已儲存試卷。請使用 list_worksheets 查看 id。`);
  }
  ctx.onChange?.({ kind: 'opened', title: row.title }, ctx.state().worksheet);
  return null;
}

export const openWorksheet: McpTool = {
  name: 'open_worksheet',
  title: 'Open a saved paper',
  description:
    'Opens a saved paper (an id from list_worksheets) in the Econ Studio window, as if the teacher had clicked it ' +
    'on the home page: the paper open before is saved first and stays on the home page. Returns the opened ' +
    'paper\'s outline, as get_paper does. Every paper tool also takes `worksheet_id` and opens it first, so this ' +
    'is only needed to switch papers on purpose.',
  inputSchema: {
    type: 'object',
    properties: { worksheet_id: { type: 'string', description: 'The paper\'s id from list_worksheets.' } },
    required: ['worksheet_id'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  needsPaper: false,
  run: async (args, ctx) => {
    const id = typeof args.worksheet_id === 'string' ? args.worksheet_id.trim() : '';
    if (!id) return failure('Give worksheet_id (from list_worksheets).', '請提供 worksheet_id（見 list_worksheets）。');
    const refused = await ensureOpen(id, ctx);
    if (refused) return refused;
    return outline(ctx);
  },
};

/** The outline get_paper gives, for the paper now open. */
function outline(ctx: ToolContext): ToolResult {
  const state = ctx.state();
  return data(paperOutline(state.worksheet, { language: state.mode.language, readOnly: state.readOnly }));
}

/**
 * No long-question worksheet: what makes one is its questions' dotted answer space (`paperKind`,
 * derived, never stored), so made empty it would be a classroom worksheet, and long questions
 * added to it would get no answer space. The home page makes one with its sample question.
 */
const KINDS: Record<string, DocumentType> = {
  worksheet: 'classroom',
  paper1: 'paper1',
  paper2: 'lqMock',
};
const LANGUAGES: readonly LanguageMode[] = ['en', 'zh', 'bilingual'];

const bilingual = (value: unknown): { en?: string; zh?: string } => {
  if (typeof value === 'string') return { en: value };
  if (!value || typeof value !== 'object') return {};
  const { en, zh } = value as Record<string, unknown>;
  return { ...(typeof en === 'string' ? { en } : {}), ...(typeof zh === 'string' ? { zh } : {}) };
};

export const createWorksheet: McpTool = {
  name: 'create_worksheet',
  title: 'Make a new paper',
  description:
    'Makes a new paper on the Econ Studio home page and opens it in the window, as the home page\'s New worksheet ' +
    'does. kind: "worksheet" (a classroom worksheet), "paper1" (an HKDSE Paper 1 multiple-choice mock with its ' +
    'cover) or "paper2" (an HKDSE Paper 2 question-answer book with its cover, Sections A, B, C and ' +
    'answer space). A long-question practice worksheet without a cover is made on the home page by the teacher. `name` is how the home page lists it; `title` is ' +
    'printed on page 1. `set: true` (paper1 or paper2 only) also makes the other paper of the exam, blank, linked as ' +
    'a set. Optional: topic_scope (codes from list_topics), language (en, zh or bilingual: how the editor shows it), ' +
    'folder (an id or name from list_worksheets), school and exam (cover lines). It starts with no questions: add ' +
    'them with add_questions.',
  inputSchema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: Object.keys(KINDS) },
      name: { type: 'string', description: 'The name the home page lists it under.' },
      title: {
        description: 'Printed on page 1. A string (English) or { en, zh }.',
        anyOf: [{ type: 'string' }, { type: 'object', properties: { en: { type: 'string' }, zh: { type: 'string' } }, additionalProperties: false }],
      },
      set: { type: 'boolean', description: 'paper1 or paper2: also make the other paper of the exam, blank, as a set.' },
      sections: { type: 'boolean', description: 'worksheet or paper1: start with section headings (default true).' },
      topic_scope: { type: 'array', items: { type: 'string' }, description: 'Syllabus topic codes the paper covers, at least one; leave it out for all topics.' },
      language: { type: 'string', enum: LANGUAGES },
      folder: { type: 'string', description: 'A folder id or name from list_worksheets.' },
      school: { type: 'string', description: 'paper1 or paper2: the school line on the cover.' },
      exam: { type: 'string', description: 'paper1 or paper2: the exam line on the cover, e.g. "2026-27 Mock Examination".' },
    },
    required: ['kind', 'name'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  needsPaper: false,
  run: async (args, ctx) => {
    if (!ctx.library) return NO_LIBRARY;
    const documentType = typeof args.kind === 'string' ? KINDS[args.kind] : undefined;
    if (!documentType) return failure(`kind must be one of ${Object.keys(KINDS).join(', ')}.`, `kind 須為 ${Object.keys(KINDS).join('、')} 之一。`);
    const name = typeof args.name === 'string' ? args.name.trim() : '';
    if (!name) return failure('Give the paper a name.', '請為試卷命名。');
    const exam = documentType === 'paper1' || documentType === 'lqMock';
    if (args.set === true && !exam) return failure('Only paper1 or paper2 can be made as a set.', '只有 paper1 或 paper2 可建立為一套試卷。');
    let topicScope: string[] | undefined;
    if (Array.isArray(args.topic_scope)) {
      const given = args.topic_scope.filter((t): t is string => typeof t === 'string');
      // An empty list is no topics, not all of them (k-0766): say so instead of guessing.
      if (!given.length) return failure('topic_scope is empty: give topic codes, or leave it out for all topics.', 'topic_scope 是空的：請提供課題代號，或不填以涵蓋全部課題。');
      const unknown = unknownTopicCodes(given);
      if (unknown.length) return failure(`Not topic codes: ${unknown.join(', ')}. Use list_topics.`, `不是課題代號：${unknown.join('、')}。請使用 list_topics。`);
      topicScope = normalizeTopicScope(given);
    }
    const language = typeof args.language === 'string' && (LANGUAGES as readonly string[]).includes(args.language) ? (args.language as LanguageMode) : undefined;
    let folderId: string | undefined;
    if (typeof args.folder === 'string' && args.folder.trim()) {
      const wanted = args.folder.trim();
      const { folders } = await ctx.library.list();
      const folder = folders.folders.find((f) => f.id === wanted) ?? folders.folders.find((f) => f.name.toLocaleLowerCase() === wanted.toLocaleLowerCase());
      if (!folder) return failure(`No folder "${wanted}". list_worksheets lists them.`, `沒有名為「${wanted}」的資料夾。list_worksheets 會列出資料夾。`);
      folderId = folder.id;
    }
    const title = bilingual(args.title);
    // The New worksheet form's own defaults (A4, the first margin and font presets).
    const options: NewWorksheetOptions = {
      documentType,
      name,
      paper: 'A4',
      margins: MARGIN_PRESETS[0]!.margins as PageMargins,
      fonts: { latin: FONT_PRESETS[0]!.latin, eastAsia: FONT_PRESETS[0]!.eastAsia },
      ...(typeof args.sections === 'boolean' ? { sections: args.sections } : {}),
      ...(title.en ? { title: title.en } : {}),
      ...(title.zh ? { titleZh: title.zh } : {}),
      ...(topicScope ? { topicScope } : {}),
      ...(exam && (typeof args.school === 'string' || typeof args.exam === 'string')
        ? { coverDetails: { ...(typeof args.school === 'string' ? { school: args.school } : {}), ...(typeof args.exam === 'string' ? { examName: args.exam } : {}) } }
        : {}),
      // The form seeds a sample question to show the shape; the AI adds its own instead.
      seedSample: false,
    };
    const made =
      args.set === true && exam
        ? createMockSet({ ...options, documentType, name })
        : { chosen: createWorksheetFrom(options), blank: undefined };
    await ctx.library.create(made.chosen, { ...(made.blank ? { partner: made.blank } : {}), ...(folderId ? { folderId } : {}), ...(language ? { language } : {}) });
    ctx.onChange?.({ kind: 'created', title: made.chosen.name ?? name }, ctx.state().worksheet);
    const opened = outline(ctx);
    const value = { ...(opened.structuredContent ?? {}), ...(made.blank ? { setPartner: { id: made.blank.id, name: made.blank.name ?? '' } } : {}) };
    return data(value);
  },
};
