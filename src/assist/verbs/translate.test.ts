import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError, type AiClient } from '@/ai/types';
import { createMcqQuestion, createParagraphBlock, createStructuredQuestion, createTableBlock, createWorksheet } from '@/model/factories';
import { plain } from '@/model/text';
import { loadGlossary } from '@/glossary/load';
import { collectTexts, countUntranslated, mapWorksheetTexts } from '@/model/textWalk';
import type { TextPath } from '@/model/textSlots';
import type { DiagramBlock, McqQuestion, OutputMode, RichText, Worksheet } from '@/model/types';
import { writeSecret } from '@/platform/secrets';
import { useAppDialogs } from '@/store/appDialogs';
import { useWorksheetStore } from '@/store/worksheetStore';
import { buildAcceptanceWorksheet } from '@/test/fixtures';
import { fullDiagram } from '@/test/translateFixture';
import { createRunDeps } from '@/translate/deps';
import { oneSided, referenceClient, reply, payloadOf, scriptedClient } from '@/translate/testKit';
import type { VerbContext, VerbIO } from '../types';
import { translateVerb, type TranslateVerbDeps } from './translate';
import {
  CHANGED_WHILE_TRANSLATING,
  fillCount,
  textsIn,
  fillOptions,
  fillSummary,
  needsLook,
  rowNotes,
} from './translateShared';
import type { JobResult } from '@/translate/types';

/**
 * The fill verbs over the real engine, glossary, Settings and store; only the AiClient is
 * a fake, swapped into the deps `createRunDeps` resolved.
 */

class FakeStorage {
  data = new Map<string, string>();
  getItem = (key: string) => this.data.get(key) ?? null;
  setItem = (key: string, value: string) => void this.data.set(key, value);
  removeItem = (key: string) => void this.data.delete(key);
}

beforeAll(async () => {
  const local = new FakeStorage();
  local.setItem('econgen.settings.ai', JSON.stringify({ v: 1, provider: 'deepseek' }));
  vi.stubGlobal('window', { localStorage: local, sessionStorage: new FakeStorage(), addEventListener: () => {}, removeEventListener: () => {} });
  await writeSecret('ai:deepseek', 'sk-deepseek-12345678', { remember: false });
});
afterAll(() => vi.unstubAllGlobals());

const store = () => useWorksheetStore.getState();
const BILINGUAL: OutputMode = { language: 'bilingual', version: 'student' };

function load(worksheet: Worksheet) {
  useWorksheetStore.setState({ worksheet, past: [], future: [], dirty: false, readOnly: false });
}

function editZh(paths: ReadonlySet<TextPath>, zh: RichText = [{ text: '老師自己寫的。' }]) {
  useWorksheetStore.setState({
    worksheet: mapWorksheetTexts(store().worksheet, (slot) => (paths.has(slot.path) ? { ...slot.text, zh } : slot.text)),
  });
}

function depsWith(client: AiClient, over: Partial<TranslateVerbDeps> = {}): TranslateVerbDeps & { resolved: number } {
  const deps = {
    resolved: 0,
    createRunDeps: async (opts?: { glossary?: boolean }) => {
      deps.resolved += 1;
      const resolved = await createRunDeps(opts);
      return resolved.ok ? { ...resolved, deps: { ...resolved.deps, client } } : resolved;
    },
    loadGlossary: () => loadGlossary(),
    includeTeacherText: () => true,
    desktop: () => false,
    ...over,
  };
  return deps;
}

const ctx = (mode: OutputMode = BILINGUAL, scope: VerbContext['scope'] = { kind: 'paper' }): VerbContext => ({
  worksheet: store().worksheet,
  mode,
  scope,
  scopeLabel: 'Whole paper',
});
const io = (controller = new AbortController()) => ({
  signal: controller.signal,
  progress: vi.fn<VerbIO['progress']>(),
});

/** One question, a paragraph per `[en, zh]` pair. */
function paperOf(pairs: Array<[string, string]>): Worksheet {
  const para = ([en, zh]: [string, string]) => ({ ...createParagraphBlock(), text: { en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] } });
  return { ...createWorksheet(), questions: [{ ...createStructuredQuestion(), blocks: pairs.map(para) }] };
}

beforeEach(() => useAppDialogs.setState({ notice: null }));

describe('Fill missing 中文 over the real engine and store', () => {
  it('counts texts as Setup did, and sends nothing before the click', () => {
    load(oneSided(buildAcceptanceWorksheet(), 'en'));
    const client = referenceClient(buildAcceptanceWorksheet());
    const deps = depsWith(client);
    const zh = translateVerb('zh', false, deps);
    const availability = zh.available(ctx());
    expect(availability?.count).toBeGreaterThan(0);
    expect(zh.sendsLine?.(ctx(), 'DeepSeek')).toMatch(/^Sends \d+ texts to DeepSeek with your key$/);
    expect(translateVerb('en', false, deps).available(ctx())).toBeNull();
    // Re-translate is never offered for the whole paper, nor where no text has both sides.
    expect(translateVerb('zh', true, deps).available(ctx())).toBeNull();
    const q = store().worksheet.questions[0].id;
    expect(translateVerb('zh', true, deps).available(ctx(BILINGUAL, { kind: 'questions', ids: [q] }))).toBeNull();
    expect(client.requests).toHaveLength(0);
    expect(deps.resolved).toBe(0);
  });

  it("with teacher text on, Fill skips alt text, so its count matches the ✦ AI badge", () => {
    const ws = paperOf([['Explain.', '']]);
    const q = ws.questions[0];
    const image = { kind: 'image' as const, id: 'img', src: 'data:image/png;base64,', widthPx: 100, heightPx: 100, altText: { en: [{ text: 'A demand curve' }], zh: [] } };
    const parts = q.type === 'structured' ? q.parts.map((p) => ({ ...p, answer: { en: [{ text: 'Model answer.' }], zh: [] } })) : [];
    load({ ...ws, questions: [{ ...q, blocks: [...q.blocks, image], parts } as typeof q] });
    const teacher: OutputMode = { language: 'bilingual', version: 'teacher' };
    const fill = translateVerb('zh', false, depsWith(scriptedClient(['{}']), { includeTeacherText: () => true }));
    const count = fill.available(ctx(teacher))?.count;
    expect(count).toBe(countUntranslated(store().worksheet, teacher));
    expect(count).toBe(2);
  });

  it('inserts every answer in one commit; Undo all restores the paper and retires on a later edit', async () => {
    load(oneSided(buildAcceptanceWorksheet(), 'en'));
    const before = store().worksheet;
    const client = referenceClient(buildAcceptanceWorksheet());
    const verb = translateVerb('zh', false, depsWith(client));
    const expected = verb.available(ctx())!.count!;
    const run = io();
    const outcome = await verb.run(ctx(), run);
    if (outcome.kind !== 'inserted') throw new Error(outcome.kind);
    expect(store().past).toHaveLength(1);
    expect(outcome.showSide).toBe('zh');
    const filled = outcome.items.filter((i) => i.tone !== 'failed').length;
    expect(filled).toBe(expected);
    expect(outcome.summary).toMatch(new RegExp(`^Filled ${expected} 中文 texts`));
    expect(outcome.items.filter((i) => i.targetKey !== undefined).length).toBeGreaterThan(expected / 2);
    // Running progress counts what the summary counts: every text written, copies included.
    expect(run.progress).toHaveBeenCalledWith(0, expected, 'Translating into 中文');
    expect(run.progress).toHaveBeenLastCalledWith(expected, expected, 'Translating into 中文');

    expect(outcome.undo?.live()).toBe(true);
    outcome.undo!.run();
    expect(store().worksheet).toBe(before);
    expect(outcome.undo?.live()).toBe(false);
  });

  it('running progress and the summary count the same texts, symbol copies included', async () => {
    load(paperOf([['Explain why the price rises.', ''], ['$200', '']]));
    const zhOnly: OutputMode = { language: 'zh', version: 'student' };
    const client = scriptedClient([(req) => reply(payloadOf(req).groups.flatMap((g) => g.items).map((i) => [i.key, `解釋：${i.text}`]))]);
    const verb = translateVerb('zh', false, depsWith(client));
    const run = io();
    const outcome = await verb.run(ctx(zhOnly), run);
    if (outcome.kind !== 'inserted') throw new Error(outcome.kind);
    expect(run.progress).toHaveBeenCalledWith(0, 2, 'Translating into 中文');
    expect(run.progress).toHaveBeenLastCalledWith(2, 2, 'Translating into 中文');
    expect(outcome.summary).toMatch(/^Filled 2 中文 texts/);
  });

  it('a hard failure is never inserted; it comes back as a failed item with the reason', async () => {
    load(paperOf([['Explain why the price rises.', ''], ['Supply falls.', '供應下降。']]));
    // Echoing the source is "untranslated": a fail, on both passes.
    const echo = scriptedClient([(req) => reply(payloadOf(req).groups.flatMap((g) => g.items).map((i) => [i.key, i.text]))]);
    const outcome = await translateVerb('zh', false, depsWith(echo)).run(ctx(), io());
    if (outcome.kind !== 'inserted') throw new Error(outcome.kind);
    expect(store().past).toHaveLength(0);
    expect(outcome.undo).toBeNull();
    expect(outcome.items).toHaveLength(1);
    expect(outcome.items[0]).toMatchObject({ tone: 'failed', source: 'Explain why the price rises.' });
    expect(outcome.items[0].notes[0]).toMatch(/^Couldn't translate this text safely/);
    expect(outcome.summary).toMatch(/couldn't be translated/);
  });

  it('a text edited while translating is skipped by its stale guard and reported', async () => {
    load(oneSided(buildAcceptanceWorksheet(), 'en'));
    const ref = referenceClient(buildAcceptanceWorksheet());
    const [first] = collectTexts(store().worksheet).filter((s) => s.text.zh.length === 0 && s.text.en.length > 0 && !s.unprinted);
    const client: AiClient = { ...ref, complete: async (req) => { editZh(new Set([first.path])); return ref.complete(req); } };
    const outcome = await translateVerb('zh', false, depsWith(client)).run(ctx(), io());
    if (outcome.kind !== 'inserted') throw new Error(outcome.kind);
    expect(store().past).toHaveLength(1);
    const skipped = outcome.items.find((i) => i.id === first.path);
    expect(skipped).toMatchObject({ tone: 'failed', notes: [CHANGED_WHILE_TRANSLATING] });
    expect(outcome.summary).toMatch(/1 changed while translating/);
  });

  it('Stop keeps the finished chunks and inserts them', async () => {
    const pairs = Array.from({ length: 70 }, (_, i): [string, string] => [`Paragraph ${i + 1} explains supply.`, `段落${i + 1}解釋供應。`]);
    load(oneSided(paperOf(pairs), 'en'));
    const ref = referenceClient(paperOf(pairs));
    const controller = new AbortController();
    let calls = 0;
    const client: AiClient = {
      ...ref,
      complete: async (req) => {
        calls += 1;
        if (calls === 1) return ref.complete(req);
        controller.abort();
        throw new AiError({ kind: 'cancelled', provider: 'deepseek', message: 'Stopped.', fatal: false, actions: [] });
      },
    };
    const outcome = await translateVerb('zh', false, depsWith(client)).run(ctx(), io(controller));
    if (outcome.kind !== 'inserted') throw new Error(outcome.kind);
    expect(outcome.summary).toMatch(/^Stopped · Filled \d+ 中文 texts/);
    const filled = outcome.items.filter((i) => i.tone === 'inserted').length;
    expect(filled).toBeGreaterThan(0);
    expect(filled).toBeLessThan(70);
    expect(store().past).toHaveLength(1);
  });

  it('a warning is inserted as a look item whose action takes it back out in one commit', async () => {
    load(paperOf([['Demand for salt is price inelastic.', '']]));
    const reversed = scriptedClient([(req) => reply(payloadOf(req).groups.flatMap((g) => g.items).map((i) => [i.key, '食鹽的需求富價格彈性。']))]);
    const outcome = await translateVerb('zh', false, depsWith(reversed)).run(ctx(), io());
    if (outcome.kind !== 'inserted') throw new Error(outcome.kind);
    const [look] = outcome.items;
    expect(look.tone).toBe('look');
    expect(look.notes.join(' ')).toMatch(/Meaning reversed\?/);
    expect(store().past).toHaveLength(1);
    look.action!.run();
    expect(store().past).toHaveLength(2);
    const slot = collectTexts(store().worksheet).find((s) => s.path === look.id)!;
    if (look.action!.label === 'Remove') expect(slot.text.zh).toEqual([]);
    else expect(slot.text.zh).not.toEqual([{ text: '食鹽的需求富價格彈性。' }]);
  });

  it('only symbol copies in a 中文 edition: written with no request at all', async () => {
    load(paperOf([['Explain market failure.', '解釋市場失效。'], ['$14 000', '']]));
    const client = scriptedClient(['{}']);
    const deps = depsWith(client);
    const zhOnly: OutputMode = { language: 'zh', version: 'student' };
    const verb = translateVerb('zh', false, deps);
    expect(verb.available(ctx(BILINGUAL))).toBeNull();
    expect(verb.available(ctx(zhOnly))?.count).toBe(1);
    const outcome = await verb.run(ctx(zhOnly), io());
    expect(outcome).toMatchObject({ kind: 'inserted', summary: 'Filled 1 中文 text' });
    expect(client.requests).toHaveLength(0);
    expect(deps.resolved).toBe(0);
  });

  it("an area's DWL is filled with the glossary's 中文, counted by the badge; the curve's D still falls back", async () => {
    const en = (text: string) => ({ en: [{ text }], zh: [] });
    const base = fullDiagram();
    const diagram = { ...base, curves: base.curves.map((c) => ({ ...c, label: en('D') })), areas: base.areas!.map((a) => ({ ...a, label: en('DWL') })) };
    const block = { kind: 'diagram' as const, id: 'fig', diagram, widthPx: 400, heightPx: 335, altText: { en: [], zh: [] } };
    load({ ...createWorksheet(), questions: [{ ...createStructuredQuestion(), blocks: [block] }] });
    const zhOnly: OutputMode = { language: 'zh', version: 'student' };
    expect(countUntranslated(store().worksheet, zhOnly)).toBe(1);
    const client = scriptedClient(['{}']);
    const verb = translateVerb('zh', false, depsWith(client));
    expect(verb.available(ctx(zhOnly))?.count).toBe(1);
    const outcome = await verb.run(ctx(zhOnly), io());
    expect(outcome).toMatchObject({ kind: 'inserted', summary: 'Filled 1 中文 text', items: [{ tone: 'inserted' }] });
    expect(client.requests).toHaveLength(0);
    const labels = collectTexts(store().worksheet).filter((slot) => slot.fallsBack && /\/(area|curve):/.test(slot.path));
    expect(labels.map((slot) => [slot.path.split('/').at(-1), slot.text.zh])).toEqual([['curve:c1', []], ['area:ar1', [{ text: '效率損失' }]]]);
    expect(countUntranslated(store().worksheet, zhOnly)).toBe(0);
  });
});

describe('errors', () => {
  it('a run that cannot start is an error outcome with its Settings action', async () => {
    load(paperOf([['Supply falls.', '']]));
    const deps = depsWith(scriptedClient(['{}']), {
      createRunDeps: async () => ({ ok: false, provider: 'gemini', reason: 'noKey' }),
    });
    const outcome = await translateVerb('zh', false, deps).run(ctx(), io());
    expect(outcome).toMatchObject({ kind: 'error', error: { kind: 'notConfigured', fatal: true, actions: ['openSettings'] } });
    expect(store().past).toHaveLength(0);
  });

  it('a fatal provider error before anything finished writes nothing', async () => {
    load(paperOf([['Supply falls.', '']]));
    const region = new AiError({ kind: 'region', provider: 'gemini', message: 'Not available in your region.', fatal: true, actions: ['switchProvider'] });
    const outcome = await translateVerb('zh', false, depsWith(scriptedClient([region]))).run(ctx(), io());
    expect(outcome).toMatchObject({ kind: 'error', error: { kind: 'region' } });
    expect(store().past).toHaveLength(0);
  });
});

describe('the unit', () => {
  it('a deduped job counts every text it prints', () => {
    load(oneSided(paperOf([['Supply falls.', '供應下降。'], ['Supply falls.', '供應下降。']]), 'en'));
    const verb = translateVerb('zh', false, depsWith(scriptedClient(['{}'])));
    const q = store().worksheet.questions[0].id;
    expect(verb.available(ctx(BILINGUAL, { kind: 'questions', ids: [q] }))?.count).toBe(2);
    const plan = { jobs: new Map([['t1', { slots: [{}, {}] }]]), copies: [{}] } as never;
    expect(textsIn(plan)).toBe(2);
    expect(fillCount(plan)).toBe(3);
  });
});

const result = (over: Partial<JobResult>): JobResult => ({
  key: 't1',
  status: 'ready',
  runs: [{ text: '供應下降。' }],
  issues: [],
  terms: [],
  fixes: [],
  passes: 1,
  defaultAccepted: true,
  ...over,
});

describe('rowNotes', () => {
  it('a plainly ready row has no notes; an auto-fixed one still says what was fixed', () => {
    expect(rowNotes(result({}))).toEqual([]);
    expect(rowNotes(result({ fixes: [{ from: '供給', to: '供應', how: 'autoFix' }] }))).toEqual([
      { tone: 'ok', text: 'Term fixed: 供給 → 供應 (EDB)' },
    ]);
  });

  it('a failure names its reason; warnings come before what was fixed', () => {
    const failed = result({ status: 'failed', runs: undefined, issues: [{ code: 'blanks', severity: 'fail', message: 'lost a blank' }] });
    expect(rowNotes(failed)).toEqual([{ tone: 'fail', text: "Couldn't translate this text safely (lost a blank)." }]);
    const flagged = result({
      status: 'flagged',
      fixes: [{ from: '价', to: '價', how: 'simplified' }],
      issues: [{ code: 'emphasis', severity: 'warn', message: 'Bold not kept' }],
    });
    expect(rowNotes(flagged).map((n) => n.tone)).toEqual(['warn', 'ok']);
  });

  it('a warning or a content risk the old review left unticked needs a look', () => {
    expect(needsLook(result({}))).toBe(false);
    expect(needsLook(result({ status: 'flagged' }))).toBe(true);
    expect(needsLook(result({ defaultAccepted: false }))).toBe(true);
  });
});

describe('Lines with no words to translate are copied, not left blank (u-0xkl)', () => {
  const t = (en: string, zh = ''): { en: RichText; zh: RichText } => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });
  const EN_EDITION: OutputMode = { language: 'en', version: 'student' };

  /** An MC question: stem, options "$5" / "" (empty) / words / "12.5%", and a table whose
   *  number-only cells sit beside a header with words and a cell the teacher already wrote. */
  function mcWithTable(): Worksheet {
    const q = createMcqQuestion();
    const table = createTableBlock(2, 2);
    const cells = [t('Price ($)'), t('Quantity'), t('14 000'), t('$85', '老師的')];
    table.rows.forEach((row, r) => row.cells.forEach((cell, c) => { cell.text = cells[r * 2 + c]; }));
    const options = [t('$5'), t(''), t('The price rises.'), t('12.5%')].map((text, i) => ({ ...q.options[i], text }));
    return { ...createWorksheet(), questions: [{ ...q, blocks: [{ ...createParagraphBlock(), text: t('The price is $5 per unit.') }, table], options }] };
  }
  const zhOf = (path: string) => collectTexts(store().worksheet).find((s) => s.path === path)!.text.zh;
  const pathOf = (en: string) => collectTexts(store().worksheet).find((s) => plain(s.text.en) === en)!.path;
  const sent = (client: ReturnType<typeof scriptedClient>) => client.requests.flatMap((req) => payloadOf(req).groups.flatMap((g) => g.items.map((i) => i.text)));

  for (const scope of ['paper', 'question'] as const) {
    it(`Translate ${scope === 'paper' ? 'paper' : 'this question'} copies "$5", "14 000" and "12.5%" as-is; empty stays empty; the teacher's 中文 is kept`, async () => {
      load(mcWithTable());
      const client = scriptedClient([(req) => reply(payloadOf(req).groups.flatMap((g) => g.items).map((i) => [i.key, `中文${i.text.replace(/[A-Za-z .()]/g, '')}`]))]);
      const q = store().worksheet.questions[0].id;
      const where = scope === 'paper' ? ctx(EN_EDITION) : ctx(EN_EDITION, { kind: 'questions', ids: [q] });
      const outcome = await translateVerb('zh', false, depsWith(client)).run(where, io());
      if (outcome.kind !== 'inserted') throw new Error(outcome.kind);
      // Only lines with words reach the model.
      expect(sent(client).sort()).toEqual(['Price ($)', 'Quantity', 'The price is $5 per unit.', 'The price rises.'].sort());
      expect(zhOf(pathOf('$5'))).toEqual([{ text: '$5' }]);
      expect(zhOf(pathOf('14 000'))).toEqual([{ text: '14 000' }]);
      expect(zhOf(pathOf('12.5%'))).toEqual([{ text: '12.5%' }]);
      expect(zhOf(pathOf('$85'))).toEqual([{ text: '老師的' }]);
      const options = store().worksheet.questions[0].type === 'mcq' ? (store().worksheet.questions[0] as McqQuestion).options : [];
      expect(options[1].text).toEqual({ en: [], zh: [] });
    });
  }

  it('the bilingual edition still copies nothing: it stacks both sides and would print "$5" twice', async () => {
    load(mcWithTable());
    const client = scriptedClient([(req) => reply(payloadOf(req).groups.flatMap((g) => g.items).map((i) => [i.key, `中文${i.text.replace(/[A-Za-z .()]/g, '')}`]))]);
    const outcome = await translateVerb('zh', false, depsWith(client)).run(ctx(BILINGUAL), io());
    if (outcome.kind !== 'inserted') throw new Error(outcome.kind);
    expect(zhOf(pathOf('$5'))).toEqual([]);
    expect(zhOf(pathOf('14 000'))).toEqual([]);
  });

  it('Re-translate never copies a number over 中文 the teacher wrote', async () => {
    load(mcWithTable());
    const client = scriptedClient([(req) => reply(payloadOf(req).groups.flatMap((g) => g.items).map((i) => [i.key, `中文${i.text.replace(/[A-Za-z .()]/g, '')}`]))]);
    const q = store().worksheet.questions[0].id;
    const outcome = await translateVerb('zh', true, depsWith(client)).run(ctx(EN_EDITION, { kind: 'questions', ids: [q] }), io());
    if (outcome.kind !== 'inserted' && outcome.kind !== 'nothing') throw new Error(outcome.kind);
    expect(zhOf(pathOf('$85'))).toEqual([{ text: '老師的' }]);
  });
});

describe('fillOptions', () => {
  it('one direction; teacher text from the setting or the Teacher version; copies only for the edition side', () => {
    const student = { language: 'zh', version: 'student' } as const;
    expect(fillOptions(student, false, 'zh', false)).toMatchObject({
      directions: { toZh: true, toEn: false },
      includeTeacher: false,
      includeDiagramLabels: true,
      copySymbols: { toZh: true, toEn: false },
    });
    expect(fillOptions({ ...student, version: 'teacher' }, false, 'zh', false).includeTeacher).toBe(true);
    expect(fillOptions({ language: 'bilingual', version: 'student' }, true, 'en', true)).toMatchObject({
      directions: { toZh: false, toEn: true },
      includeTeacher: true,
      copySymbols: { toZh: false, toEn: false },
      retranslate: 'en',
    });
  });
});

describe('fillSummary', () => {
  it('reads as one line in texts', () => {
    const base = { verb: 'Filled' as const, side: 'zh' as const, look: 0, failed: 0, skipped: 0, stopped: false };
    expect(fillSummary({ ...base, filled: 47 })).toBe('Filled 47 中文 texts');
    expect(fillSummary({ ...base, filled: 47, look: 5, failed: 2 })).toBe("Filled 47 中文 texts, 5 need a look, 2 couldn't be translated");
    expect(fillSummary({ ...base, filled: 1, look: 1, stopped: true })).toBe('Stopped · Filled 1 中文 text, 1 needs a look');
    expect(fillSummary({ ...base, verb: 'Re-translated', side: 'en', filled: 3, notSent: { count: 4, reason: 'Out of quota' } })).toBe(
      'Re-translated 3 English texts, 4 not sent (Out of quota)',
    );
  });
});

describe('English words on a diagram\'s 中文 side are translated, real Chinese kept (k-0941)', () => {
  const ZH_EDITION: OutputMode = { language: 'zh', version: 'student' };
  const both = (en: string, zh: string) => ({ en: [{ text: en }], zh: [{ text: zh }] });

  /** The Topic B quiz's Q1: a flow chart whose AI-made boxes kept their English on the 中文
   *  side, beside one box the teacher wrote in Chinese, and a symbol arrow label. */
  function quizWithFlow(): Worksheet {
    const diagram = {
      x: {}, y: {}, curves: [], points: [], labels: [], arrows: [],
      flow: {
        nodes: [
          { id: 'h', label: both('Households', 'Households'), col: 0, row: 0 },
          { id: 'f', label: both('Firms', 'Firms'), col: 1, row: 0 },
          { id: 'g', label: both('Government', '政府'), col: 2, row: 0 },
        ],
        arrows: [{ id: 'x', from: 'h', to: 'f', label: both('X', 'X') }],
      },
    } as unknown as DiagramBlock['diagram'];
    const block: DiagramBlock = { kind: 'diagram', id: 'fig', diagram, widthPx: 400, heightPx: 300, altText: { en: [], zh: [] } };
    return { ...createWorksheet(), questions: [{ ...createStructuredQuestion(), blocks: [block] }] };
  }
  const boxes = () =>
    collectTexts(store().worksheet)
      .filter((slot) => slot.path.includes('flow/'))
      .map((slot) => [plain(slot.text.en), plain(slot.text.zh)]);
  const translator = () => scriptedClient([(req) => reply(payloadOf(req).groups.flatMap((g) => g.items).map((i) => [i.key, `譯：${i.text}`]))]);
  const sent = (client: ReturnType<typeof scriptedClient>) => client.requests.flatMap((req) => payloadOf(req).groups.flatMap((g) => g.items.map((i) => i.text)));

  it('the badge counts them and Fill missing 中文 on the whole paper fills them', async () => {
    load(quizWithFlow());
    expect(countUntranslated(store().worksheet, ZH_EDITION)).toBe(2);
    const client = translator();
    const verb = translateVerb('zh', false, depsWith(client));
    expect(verb.available(ctx(ZH_EDITION))?.count).toBe(2);
    const outcome = await verb.run(ctx(ZH_EDITION), io());
    expect(outcome).toMatchObject({ kind: 'inserted', summary: expect.stringMatching(/^Filled 2 中文 texts/) });
    expect(sent(client).sort()).toEqual(['Firms', 'Households']);
    expect(boxes()).toEqual([
      ['Households', '譯：Households'],
      ['Firms', '譯：Firms'],
      ['Government', '政府'],
      ['X', 'X'],
    ]);
    expect(countUntranslated(store().worksheet, ZH_EDITION)).toBe(0);
  });

  for (const where of ['question', 'diagram'] as const) {
    it(`重新翻譯中文… on the ${where} replaces them too; Re-translate English leaves both sides alone`, async () => {
      const paper = quizWithFlow();
      load(paper);
      const q = store().worksheet.questions[0].id;
      const scope: VerbContext['scope'] = where === 'question' ? { kind: 'questions', ids: [q] } : { kind: 'block', blockId: 'fig', questionId: q };
      const before = boxes();
      const english = await translateVerb('en', true, depsWith(translator())).run(ctx(ZH_EDITION, scope), io());
      // Only the teacher's 政府 has 中文 to translate from; English on the 中文 side is no source.
      if (english.kind !== 'inserted') throw new Error(english.kind);
      expect(english.items.map((i) => i.source)).toEqual(['政府']);
      expect(boxes().filter(([en]) => en !== 'Government')).toEqual(before.filter(([en]) => en !== 'Government'));

      load(paper);
      const client = translator();
      const verb = translateVerb('zh', true, depsWith(client));
      expect(verb.available(ctx(ZH_EDITION, scope))).not.toBeNull();
      const outcome = await verb.run(ctx(ZH_EDITION, scope), io());
      if (outcome.kind !== 'inserted') throw new Error(outcome.kind);
      expect(sent(client).sort()).toEqual(['Firms', 'Government', 'Households']);
      // Re-translate replaces every worded label from its English, the teacher's 中文 included,
      // as it always has; the symbol X is never sent.
      expect(boxes()).toEqual([
        ['Households', '譯：Households'],
        ['Firms', '譯：Firms'],
        ['Government', '譯：Government'],
        ['X', 'X'],
      ]);
    });
  }
});

describe('Fill never writes over swapped boxes: Chinese under English, English under 中文 (k-1095)', () => {
  const both = (en: string, zh: string) => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });

  /** A swapped paragraph and flow box beside ordinary half-filled ones, each direction. */
  function swappedPaper(): Worksheet {
    const paper = paperOf([['廠商', 'Firms'], ['Households', ''], ['', '政府']]);
    const diagram = {
      x: {}, y: {}, curves: [], points: [], labels: [], arrows: [],
      flow: {
        nodes: [
          { id: 'f', label: both('廠商', 'Firms'), col: 0, row: 0 },
          { id: 'h', label: both('Households', ''), col: 1, row: 0 },
        ],
        arrows: [],
      },
    } as unknown as DiagramBlock['diagram'];
    const block: DiagramBlock = { kind: 'diagram', id: 'fig', diagram, widthPx: 400, heightPx: 300, altText: { en: [], zh: [] } };
    const q = paper.questions[0];
    return { ...paper, questions: [{ ...q, blocks: [...q.blocks, block] } as typeof q] };
  }
  const swapped = () =>
    collectTexts(store().worksheet)
      .filter((slot) => plain(slot.text.en) === '廠商' || plain(slot.text.zh) === 'Firms')
      .map((slot) => [plain(slot.text.en), plain(slot.text.zh)]);
  /** Answers in the other language: '政府' must come back as English to be written. */
  const translator = () => scriptedClient([(req) => reply(payloadOf(req).groups.flatMap((g) => g.items).map((i) => [i.key, i.text === '政府' ? 'Government' : `譯：${i.text}`]))]);
  const sent = (client: ReturnType<typeof scriptedClient>) => client.requests.flatMap((req) => payloadOf(req).groups.flatMap((g) => g.items.map((i) => i.text)));
  const KEPT = [['廠商', 'Firms'], ['廠商', 'Firms']];

  const scopes: Array<[string, () => VerbContext['scope']]> = [
    ['whole paper', () => ({ kind: 'paper' })],
    ['question', () => ({ kind: 'questions', ids: [store().worksheet.questions[0].id] })],
    ['figure labels', () => ({ kind: 'block', blockId: 'fig', questionId: store().worksheet.questions[0].id })],
  ];
  for (const [name, scope] of scopes) {
    for (const language of ['zh', 'en', 'bilingual'] as const) {
      it(`${name}, ${language}: both Fills leave them, and one undo each restores the paper`, async () => {
        for (const side of ['zh', 'en'] as const) {
          load(swappedPaper());
          const before = store().worksheet;
          const mode: OutputMode = { language, version: 'student' };
          const client = translator();
          const verb = translateVerb(side, false, depsWith(client));
          const outcome = await verb.run(ctx(mode, scope()), io());
          expect(swapped()).toEqual(KEPT);
          expect(sent(client)).not.toContain('廠商');
          expect(sent(client)).not.toContain('Firms');
          // Each Fill had one half-filled text or two to write, in one commit.
          expect(outcome.kind).toBe(side === 'en' && name === 'figure labels' ? 'nothing' : 'inserted');
          if (outcome.kind === 'inserted') {
            expect(store().past).toHaveLength(1);
            store().undo();
          }
          expect(store().worksheet).toEqual(before);
        }
      });
    }
  }

  it('the badge counts only what Fill can write, and one swapped text alone offers no Fill', () => {
    load(swappedPaper());
    expect(countUntranslated(store().worksheet, { language: 'zh', version: 'student' })).toBe(2);
    const path = collectTexts(store().worksheet).find((slot) => plain(slot.text.zh) === 'Firms')!.path;
    for (const side of ['zh', 'en'] as const) {
      expect(translateVerb(side, false, depsWith(translator())).available(ctx(BILINGUAL, { kind: 'paths', paths: [path] }))).toBeNull();
    }
    expect(translateVerb('en', true, depsWith(translator())).available(ctx(BILINGUAL, { kind: 'paths', paths: [path] }))).toBeNull();
  });
});

describe('Fill leaves other English under 中文, counts it and marks it (k-1095)', () => {
  const both = (en: string, zh: string) => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });
  const ZH: OutputMode = { language: 'zh', version: 'student' };

  /** A paragraph and a flow box holding other English, beside a copy and an empty 中文 box. */
  function paper(): Worksheet {
    const base = paperOf([['Households', 'Consumers'], ['Firms', 'Firms'], ['Government', '']]);
    const diagram = {
      x: {}, y: {}, curves: [], points: [], labels: [], arrows: [],
      flow: { nodes: [{ id: 'h', label: both('Banks', 'Lenders'), col: 0, row: 0 }, { id: 'f', label: both('Trade', ''), col: 1, row: 0 }], arrows: [] },
    } as unknown as DiagramBlock['diagram'];
    const block: DiagramBlock = { kind: 'diagram', id: 'fig', diagram, widthPx: 400, heightPx: 300, altText: { en: [], zh: [] } };
    const q = base.questions[0];
    return { ...base, questions: [{ ...q, blocks: [...q.blocks, block] } as typeof q] };
  }
  const boxes = () => collectTexts(store().worksheet).map((slot) => `${plain(slot.text.en)}|${plain(slot.text.zh)}`);
  const translator = () => scriptedClient([(req) => reply(payloadOf(req).groups.flatMap((g) => g.items).map((i) => [i.key, `譯：${i.text}`]))]);
  const sent = (client: ReturnType<typeof scriptedClient>) => client.requests.flatMap((req) => payloadOf(req).groups.flatMap((g) => g.items.map((i) => i.text)));
  const question = () => store().worksheet.questions[0].id;

  const scopes: Array<[string, () => VerbContext['scope'], string[]]> = [
    ['whole paper', () => ({ kind: 'paper' }), ['Consumers', 'Lenders']],
    ['question', () => ({ kind: 'questions', ids: [question()] }), ['Consumers', 'Lenders']],
    ['figure labels', () => ({ kind: 'block', blockId: 'fig', questionId: question() }), ['Lenders']],
  ];
  for (const [name, scope, left] of scopes) {
    it(`Fill missing 中文, ${name}: the boxes stay, the summary counts them, a card marks each, one undo`, async () => {
      load(paper());
      const before = store().worksheet;
      const client = translator();
      const outcome = await translateVerb('zh', false, depsWith(client)).run(ctx(ZH, scope()), io());
      if (outcome.kind !== 'inserted') throw new Error(outcome.kind);
      expect(boxes()).toEqual(expect.arrayContaining(['Banks|Lenders', 'Households|Consumers', 'Trade|譯：Trade']));
      expect(sent(client)).not.toContain('Households');
      expect(sent(client)).not.toContain('Banks');
      expect(outcome.summary).toContain(`left ${left.length} 中文 ${left.length === 1 ? 'box' : 'boxes'} with different English`);
      const cards = outcome.items.filter((item) => item.kicker === 'Left as it is');
      expect(cards.map((c) => left.find((words) => c.notes[0].includes(`“${words}”`)))).toEqual(left);
      expect(cards.every((c) => c.tone === 'look' && c.questionId === question())).toBe(true);
      // Text typed on the page is marked there; a figure's box label names its question.
      expect(cards.filter((c) => c.targetKey).map((c) => c.source)).toEqual(left.includes('Consumers') ? ['Households'] : []);
      // The summary counts the boxes left once, not again among the translations to look at.
      const flagged = outcome.items.filter((item) => item.tone === 'look').length - cards.length;
      expect(outcome.summary.match(/(\d+) needs? a look/)?.[1] ?? '0').toBe(String(flagged));
      expect(store().past).toHaveLength(1);
      store().undo();
      expect(store().worksheet).toEqual(before);
    });
  }

  it('counts a swapped box among them', async () => {
    load(paperOf([['Households', 'Consumers'], ['廠商', 'Firms'], ['Government', '']]));
    const outcome = await translateVerb('zh', false, depsWith(translator())).run(ctx(ZH), io());
    if (outcome.kind !== 'inserted') throw new Error(outcome.kind);
    expect(outcome.summary).toContain('left 2 中文 boxes with different English');
    expect(outcome.items.filter((item) => item.kicker === 'Left as it is').map((c) => c.source)).toEqual(['Households', '廠商']);
    expect(boxes()).toEqual(expect.arrayContaining(['Households|Consumers', '廠商|Firms']));
  });

  it('the badge leaves them out, Re-translate English is not offered, and alone they offer no Fill', () => {
    load(paper());
    // The copy, 'Government' and 'Trade'.
    expect(countUntranslated(store().worksheet, ZH)).toBe(3);
    const path = collectTexts(store().worksheet).find((slot) => plain(slot.text.zh) === 'Consumers')!.path;
    const alone: VerbContext['scope'] = { kind: 'paths', paths: [path] };
    for (const side of ['zh', 'en'] as const) {
      expect(translateVerb(side, false, depsWith(translator())).available(ctx(BILINGUAL, alone))).toBeNull();
    }
    expect(translateVerb('en', true, depsWith(translator())).available(ctx(BILINGUAL, alone))).toBeNull();
    expect(translateVerb('zh', true, depsWith(translator())).available(ctx(BILINGUAL, alone))).toMatchObject({ count: 1 });
  });
});
