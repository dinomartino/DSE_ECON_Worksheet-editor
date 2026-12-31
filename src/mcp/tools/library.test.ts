import { beforeEach, describe, expect, it } from 'vitest';
import '@/registry';
import { CURRENT_SCHEMA_VERSION } from '@/model/migrations';
import { documentShape } from '@/model/documentShape';
import { plain } from '@/model/text';
import { topicScopeOf } from '@/model/topicScope';
import type { LanguageMode, Worksheet } from '@/model/types';
import type { FolderState, WorksheetSummary } from '@/storage';
import { useWorksheetStore } from '@/store/worksheetStore';
import { handleMcpMessage, toolList } from '../server';
import { MC, samplePaper } from '../testKit';
import type { LibraryAccess, McpChange, ToolContext, ToolResult } from '../types';
import { MCP_TOOLS } from '.';
import { createWorksheet, listWorksheets, openWorksheet } from './library';

/**
 * The home page for the AI app (k-0759 follow-up, u-i01z). The library is a fake over the
 * real editor store: `open` swaps the stored paper in, as `EditorHost.open` does.
 */

const out = (r: ToolResult) => r.structuredContent as Record<string, unknown>;
const text = (r: ToolResult) => r.content[0]!.text;
const store = () => useWorksheetStore.getState();

function paper(id: string, name: string, extra: Partial<Worksheet> = {}): Worksheet {
  return { ...samplePaper(), id, name, ...extra };
}

function summary(ws: Worksheet, updatedAt: string, extra: Partial<WorksheetSummary> = {}): WorksheetSummary {
  return { id: ws.id, title: ws.name ?? '', updatedAt, questionCount: ws.questions.length, ...extra };
}

interface Home {
  ctx: ToolContext;
  changes: McpChange[];
  saved: Map<string, Worksheet>;
  opened: string[];
  created: Array<{ paper: Worksheet; partner?: Worksheet; folderId?: string; language?: LanguageMode }>;
  isOpen: () => boolean;
}

/** Papers whose stored file will not read, this test. */
const unreadable: { p2?: boolean } = {};

function home(): Home {
  const p1 = paper('p1', 'S5 Uniform Test', { paperSet: { id: 'set1', name: 'Mock 2026' } });
  const p2 = paper('p2', 'S4 Quiz 3');
  const p3 = paper('p3', 'S6 Mock Paper 2', { schemaVersion: CURRENT_SCHEMA_VERSION + 1 });
  const bank = paper('b1', 'My bank', { kind: 'bank' } as Partial<Worksheet>);
  const saved = new Map([p1, p2, p3, bank].map((w) => [w.id, w]));
  let rows: WorksheetSummary[] = [
    summary(p2, '2026-12-07T09:00:00Z'),
    summary(p1, '2026-12-06T09:00:00Z', { set: { id: 'set1', name: 'Mock 2026' }, paper: 'paper1', hasCover: true, totalMarks: 45 }),
    summary(bank, '2026-12-05T09:00:00Z', { kind: 'bank' }),
    summary(p3, '2026-12-04T09:00:00Z'),
  ];
  let folders: FolderState = { folders: [{ id: 'f1', name: 'S5 Economics' }], assignments: { p1: 'f1' } };
  let open = false;
  const opened: string[] = [];
  const created: Home['created'] = [];
  const changes: McpChange[] = [];
  const show = (ws: Worksheet) => {
    open = true;
    store().replaceWorksheet(ws);
  };
  const library: LibraryAccess = {
    list: async () => ({ rows, folders }),
    open: async (id) => {
      if (id === 'p2' && unreadable.p2) return 'unreadable';
      const ws = saved.get(id);
      if (!ws) return 'missing';
      opened.push(id);
      show(ws);
      return 'opened';
    },
    create: async (made, options) => {
      created.push({ paper: made, ...options });
      for (const ws of options.partner ? [options.partner, made] : [made]) {
        saved.set(ws.id, ws);
        rows = [summary(ws, '2026-12-07T10:00:00Z'), ...rows];
      }
      if (options.folderId) folders = { ...folders, assignments: { ...folders.assignments, [made.id]: options.folderId } };
      show(made);
    },
  };
  const ctx: ToolContext = {
    state: () => store(),
    editorOpen: () => open,
    clientName: 'Antigravity',
    library,
    onChange: (change) => changes.push(change),
  };
  return { ctx, changes, saved, opened, created, isOpen: () => open };
}

let h: Home;
beforeEach(() => {
  delete unreadable.p2;
  h = home();
  store().replaceWorksheet(samplePaper());
});

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const line = await handleMcpMessage(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }), h.ctx);
  return JSON.parse(line!).result as ToolResult;
};

describe('list_worksheets', () => {
  it('lists the papers newest first, without question banks, with their set, folder and marks', async () => {
    const r = await listWorksheets.run({}, h.ctx);
    expect(r.isError).toBeUndefined();
    const papers = out(r).papers as Array<Record<string, unknown>>;
    expect(papers.map((p) => p.id)).toEqual(['p2', 'p1', 'p3']);
    expect(papers[1]).toMatchObject({ name: 'S5 Uniform Test', mock: true, paper: 'Paper 1', marks: 45, set: { name: 'Mock 2026' }, folder: { id: 'f1', name: 'S5 Economics' } });
    expect(out(r).folders).toEqual([{ id: 'f1', name: 'S5 Economics' }]);
    expect(out(r).open).toBeNull();
  });

  it('works from the home page: no paper needs to be open', async () => {
    const r = await call('list_worksheets');
    expect(r.isError).toBeUndefined();
    expect(h.isOpen()).toBe(false);
  });

  it('filters by words in the name and by folder (id or name), and caps the list', async () => {
    expect((out(await listWorksheets.run({ search: 'quiz' }, h.ctx)).papers as unknown[]).length).toBe(1);
    expect((out(await listWorksheets.run({ folder: 's5 economics' }, h.ctx)).papers as Array<{ id: string }>).map((p) => p.id)).toEqual(['p1']);
    expect((out(await listWorksheets.run({ folder: 'f1' }, h.ctx)).papers as unknown[]).length).toBe(1);
    const capped = out(await listWorksheets.run({ limit: 1 }, h.ctx));
    expect([(capped.papers as unknown[]).length, capped.total]).toEqual([1, 3]);
    const none = await listWorksheets.run({ folder: 'Nope' }, h.ctx);
    expect(none.isError).toBe(true);
  });

  it('marks the open paper', async () => {
    await openWorksheet.run({ worksheet_id: 'p2' }, h.ctx);
    const r = out(await listWorksheets.run({}, h.ctx));
    expect(r.open).toEqual({ id: 'p2', name: 'S4 Quiz 3' });
    expect((r.papers as Array<Record<string, unknown>>).find((p) => p.id === 'p2')?.open).toBe(true);
  });
});

describe('open_worksheet', () => {
  it('opens a saved paper the normal way, says so, and returns its outline', async () => {
    const r = await openWorksheet.run({ worksheet_id: 'p1' }, h.ctx);
    expect(r.isError).toBeUndefined();
    expect(h.opened).toEqual(['p1']);
    expect(store().worksheet.id).toBe('p1');
    expect(out(r)).toMatchObject({ id: 'p1', readOnly: false });
    expect((out(r).questions as unknown[]).length).toBe(2);
    expect(h.changes).toEqual([{ kind: 'opened', title: 'S5 Uniform Test' }]);
  });

  it('does nothing when that paper is already open', async () => {
    await openWorksheet.run({ worksheet_id: 'p1' }, h.ctx);
    await openWorksheet.run({ worksheet_id: 'p1' }, h.ctx);
    expect(h.opened).toEqual(['p1']);
    expect(h.changes).toHaveLength(1);
  });

  it('refuses an unknown id and a question bank, opening nothing', async () => {
    const missing = await openWorksheet.run({ worksheet_id: 'zzz' }, h.ctx);
    expect(missing.isError).toBe(true);
    expect(text(missing)).toMatch(/list_worksheets/);
    const bank = await openWorksheet.run({ worksheet_id: 'b1' }, h.ctx);
    expect(bank.isError).toBe(true);
    expect(text(bank)).toMatch(/search_bank/);
    expect(h.opened).toEqual([]);
  });

  it('says so when a saved paper would not read: not "no such paper", and nothing is opened', async () => {
    unreadable.p2 = true;
    const refused = await openWorksheet.run({ worksheet_id: 'p2' }, h.ctx);
    expect(refused.isError).toBe(true);
    expect(text(refused)).toMatch(/could not be read/);
    expect(text(refused)).not.toMatch(/No saved paper/);
    expect(h.opened).toEqual([]);
    expect(h.changes).toEqual([]);
  });

  it('a paper from a newer Econ Studio opens read-only, and writes to it are refused', async () => {
    const r = await openWorksheet.run({ worksheet_id: 'p3' }, h.ctx);
    expect(out(r).readOnly).toBe(true);
    const before = store().worksheet;
    const write = await call('add_questions', { questions: [MC] });
    expect(write.isError).toBe(true);
    expect(text(write)).toMatch(/read-only/);
    expect(store().worksheet).toBe(before);
  });
});

describe('worksheet_id on every paper tool', () => {
  it('each paper tool offers worksheet_id; the home-page tools take no paper', () => {
    for (const tool of toolList()) {
      const own = MCP_TOOLS.find((t) => t.name === tool.name)!;
      const props = (tool.inputSchema as { properties: Record<string, unknown> }).properties;
      if (own.needsPaper) expect(props.worksheet_id, tool.name).toBeDefined();
      else if (tool.name !== 'open_worksheet') expect(props.worksheet_id, tool.name).toBeUndefined();
    }
  });

  it('from the home page, get_paper with worksheet_id opens that paper first', async () => {
    const r = await call('get_paper', { worksheet_id: 'p2' });
    expect(r.isError).toBeUndefined();
    expect(out(r).id).toBe('p2');
    expect(h.opened).toEqual(['p2']);
  });

  it('with another paper open, a write with worksheet_id switches to that paper and edits it, one ⌘Z step', async () => {
    await call('open_worksheet', { worksheet_id: 'p1' });
    const r = await call('add_questions', { worksheet_id: 'p2', questions: [MC] });
    expect(r.isError).toBeUndefined();
    expect(store().worksheet.id).toBe('p2');
    expect(store().worksheet.questions).toHaveLength(3);
    expect(h.changes.map((c) => c.kind)).toEqual(['opened', 'opened', 'added']);
    store().undo();
    expect(store().worksheet.questions).toHaveLength(2);
    expect(store().worksheet.id).toBe('p2');
  });

  it('without worksheet_id and no paper open, the error names the tools to call', async () => {
    const r = await call('get_paper');
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/list_worksheets.*open_worksheet.*worksheet_id.*create_worksheet/);
    expect(text(r)).toMatch(/試卷/);
  });

  it('an unknown worksheet_id is refused and nothing runs', async () => {
    const r = await call('set_topic_scope', { worksheet_id: 'zzz', all: true });
    expect(r.isError).toBe(true);
    expect(h.isOpen()).toBe(false);
  });
});

describe('create_worksheet', () => {
  it('makes and opens a classroom worksheet with no sample question, its title printed', async () => {
    const r = await call('create_worksheet', { kind: 'worksheet', name: 'Elasticity drill', title: { en: 'Elasticity', zh: '彈性' }, language: 'bilingual' });
    expect(r.isError).toBeUndefined();
    const made = h.created[0]!;
    expect(made.paper.name).toBe('Elasticity drill');
    expect([plain(made.paper.title.en), plain(made.paper.title.zh)]).toEqual(['Elasticity', '彈性']);
    expect(made.paper.questions).toEqual([]);
    expect(made.language).toBe('bilingual');
    expect(store().worksheet.id).toBe(made.paper.id);
    expect(out(r).id).toBe(made.paper.id);
    expect(h.changes).toEqual([{ kind: 'created', title: 'Elasticity drill' }]);
  });

  it('each kind makes its own document shape', async () => {
    const shapes: Record<string, string> = { worksheet: 'classroom', paper1: 'paper1', paper2: 'lqMock' };
    for (const [kind, shape] of Object.entries(shapes)) {
      await createWorksheet.run({ kind, name: kind }, h.ctx);
      expect(documentShape(h.created.at(-1)!.paper), kind).toBe(shape);
      expect(h.created.at(-1)!.paper.questions, kind).toEqual([]);
      // The two mocks start with HKEAA's targets (k-1214); a worksheet has none.
      expect(h.created.at(-1)!.paper.target?.marks, kind).toBe({ paper1: 45, paper2: 120 }[kind]);
    }
  });

  it('a set makes the blank other paper too, linked, saved first; filed in a folder named by the AI', async () => {
    const r = await createWorksheet.run({ kind: 'paper1', name: 'S6 Mock P1', set: true, folder: 'S5 economics', topic_scope: ['C', 'D'] }, h.ctx);
    expect(r.isError).toBeUndefined();
    const { paper: p, partner, folderId } = h.created[0]!;
    expect(partner).toBeDefined();
    expect(documentShape(partner!)).toBe('lqMock');
    expect(p.paperSet?.id).toBe(partner!.paperSet?.id);
    expect(folderId).toBe('f1');
    expect(topicScopeOf(p)).toEqual(['C', 'D']);
    expect(out(r).setPartner).toMatchObject({ id: partner!.id });
  });

  it('refuses a bad kind, no name, a set of a worksheet, unknown topics and folders, making nothing', async () => {
    for (const args of [
      { kind: 'essay', name: 'x' },
      // Made empty it would be a classroom worksheet (its kind comes from its questions' answer space).
      { kind: 'long_question_worksheet', name: 'x' },
      { kind: 'worksheet', name: '  ' },
      { kind: 'worksheet', name: 'x', set: true },
      { kind: 'worksheet', name: 'x', topic_scope: ['Z9'] },
      // No topics is not all topics (k-0766): leaving topic_scope out is how to ask for all.
      { kind: 'worksheet', name: 'x', topic_scope: [] },
      { kind: 'worksheet', name: 'x', folder: 'Nope' },
    ]) {
      const r = await createWorksheet.run(args, h.ctx);
      expect(r.isError, JSON.stringify(args)).toBe(true);
    }
    expect(h.created).toEqual([]);
  });

  it('then add_questions fills the new paper', async () => {
    await call('create_worksheet', { kind: 'paper1', name: 'Quick MC' });
    const r = await call('add_questions', { questions: [MC] });
    expect(r.isError).toBeUndefined();
    expect(store().worksheet.questions).toHaveLength(1);
  });
});
