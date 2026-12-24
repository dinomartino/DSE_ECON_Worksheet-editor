import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiLanguageOverride } from '@/i18n/language';
import { choiceQuestion, docWith, partedQuestion } from '@/library/testKit';
import { readNearCopy, nearCopyDetail } from '@/lqDraft/nearNote';
import { createStructuredQuestion, createWorksheet } from '@/model/factories';
import { bi } from '@/model/text';
import type { LanguageMode, McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import { createPastPaperBank } from '@/pastpapers/bank';
import { createMemoryCache } from '@/pastpapers/cache';
import { studioDraft } from '@/questionStudio/fixtures';
import type { SheetDraft } from '@/questionStudio/session';
import { worksheetStore } from '@/storage';
import { stubLocalStorage } from '@/test/memoryStorage';
import { buildLqPack } from '@/test/pastpaperLqFixture';
import { longItemOf } from './longReference';
import { findSimilar, isFound, nameInPaper, pastName, similarOf, type SimilarLookup } from './similar';
import { SIMILAR_MESSAGES as M } from './similar.messages';
import { SimilarFinding, SimilarLink, SimilarPanes, type DraftSide } from './SimilarQuestion';

/** The question a near-copy note names, opened beside the draft (k-1088, u-1gbd), over the made-up Past paper bank. */

const BASE = 'https://bank.test/pastpaper-bank/';
const pack = buildLqPack();

function bankOf(files: Record<string, string> = pack, source: string | undefined = BASE) {
  return createPastPaperBank({
    source: () => source,
    deps: {
      cache: createMemoryCache(),
      sha256: async () => undefined,
      now: () => '2090-01-01T00:00:00Z',
      fetchText: async (url) => {
        const file = url.slice(BASE.length);
        return file in files ? { ok: true, text: files[file] } : { ok: false, reason: 'offline' };
      },
    },
  });
}
const without = (gone: string) => Object.fromEntries(Object.entries(pack).filter(([file]) => file !== gone));

const open = createWorksheet();
const named = (id: string) => similarOf(id)!;
const found = async (job: Promise<SimilarLookup>) => {
  const value = await job;
  if (!isFound(value)) throw new Error(`missing: ${value.missing}`);
  return value;
};

const mc = { ...(choiceQuestion('Which good is scarce?', '哪種物品是稀少的？', ['A']) as McqQuestion), id: 'mc1', answerIndex: 1 };
const long: StructuredQuestion = { ...partedQuestion([{ tags: ['C.intervention'] }, { tags: ['C.ped'] }], undefined, 'A rent ceiling is set.'), id: 'lq1' };
long.parts[0].marks = 4;
long.parts[1].marks = 3;
const paper: Worksheet = { ...docWith([mc, long]), id: 'p1', name: 'Mock 2026', title: bi('Mock', '') };

const draft: DraftSide = {
  name: 'LQ · draft 1',
  item: longItemOf({ id: 'd', from: 'mine', label: '', question: { ...createStructuredQuestion(), id: 'the-draft' }, marks: 5 }),
  doc: open,
  marks: 5,
};
const inUi = (node: React.ReactNode, ui: 'en' | 'zh-HK' = 'en') => renderToStaticMarkup(<UiLanguageOverride.Provider value={ui}>{node}</UiLanguageOverride.Provider>);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the question a near-copy note names', () => {
  it('reads the note back, one an older build saved too; other words name nothing', () => {
    expect(readNearCopy(nearCopyDetail(42, 'DSE2090/P2/Q4'))).toEqual({ percent: 42, id: 'DSE2090/P2/Q4' });
    expect(readNearCopy('52% the same words as p1/lq1')).toEqual({ percent: 52, id: 'p1/lq1' });
    expect(similarOf(readNearCopy(nearCopyDetail(42))!.id)).toBeUndefined();
    expect(readNearCopy('Totals 9 marks (asked for 8)')).toBeUndefined();
  });

  it('knows a past paper from one of the teacher\'s own, and names each', () => {
    const past = named('DSE2090/P2/Q4');
    expect(past).toMatchObject({ from: 'bank', source: { tag: 'DSE2090/P2/Q4', number: 4 } });
    expect(past.from === 'bank' && [pastName(past.source, 'en'), pastName(past.source, 'zh')]).toEqual(['HKDSE 2090 Paper 2 Q4', '香港中學文憑考試 2090 卷二 第 4 題']);
    expect(similarOf('p1/lq1')).toEqual({ from: 'mine', docId: 'p1', questionId: 'lq1' });
    expect(similarOf('mine:p1/lq1')).toEqual({ from: 'mine', docId: 'p1', questionId: 'lq1' });
    expect(similarOf('lq:efficiency#3')).toBeUndefined();
    expect(nameInPaper(paper, 'lq1')).toBe('Mock 2026 · Q2');
    expect(nameInPaper(paper, 'gone')).toBeUndefined();
  });
});

describe('finding it again', () => {
  it('a long question filed under two topics: all its parts, in paper order, with its total', async () => {
    const it4 = await found(findSimilar(named('DSE2090/P2/Q4'), open, bankOf()));
    expect(it4.sheets.map(({ item }) => item.source.parts)).toEqual([['a'], ['b', 'c']]);
    expect(it4.marks).toBe(7);
    expect(it4.partial).toBeUndefined();
  });

  it('a data-response question is read whole, and an MC question by its own list', async () => {
    const drq = await found(findSimilar(named('DSE2091/P2/Q12'), open, bankOf()));
    expect(drq.sheets.map(({ item }) => item.topicId)).toEqual(['lqw:DSE2091/P2/Q12']);
    expect(drq.marks).toBe(18);
    const list = JSON.parse(pack['manifest.json']) as { search: { questions: Array<{ source: string }> } };
    const one = await found(findSimilar(named(list.search.questions[0].source), open, bankOf()));
    expect(one.sheets).toHaveLength(1);
    expect(one.sheets[0].item.question.type).toBe('mcq');
  });

  it('says why when it can\'t: bank off, no connection, no longer listed; and when only some parts load', async () => {
    const q4 = named('DSE2090/P2/Q4');
    expect(await findSimilar(q4, open, createPastPaperBank({ source: () => undefined }))).toEqual({ missing: 'bankOff' });
    expect(await findSimilar(q4, open, bankOf({}))).toEqual({ missing: 'bankError' });
    expect(await findSimilar(named('DSE2090/P2/Q99'), open, bankOf())).toEqual({ missing: 'notInBank' });
    expect(await findSimilar(named('DSE2090/P2/Q1'), open, bankOf(without('lq/opportunity-cost.json')))).toEqual({ missing: 'bankError' });
    const half = await found(findSimilar(q4, open, bankOf(without('lq/opportunity-cost.json'))));
    expect(half).toMatchObject({ partial: true, marks: 5 });
  });

  it('the teacher\'s own: from its saved paper, or the open one as it is now; gone is said', async () => {
    stubLocalStorage();
    const own = named('p1/lq1');
    expect(await findSimilar(own, open)).toEqual({ missing: 'docGone' });
    await worksheetStore.save(paper);
    const saved = await found(findSimilar(own, open));
    expect(saved).toMatchObject({ marks: 7, sheets: [{ item: { question: { id: 'lq1' } } }] });
    expect((await found(findSimilar(named('p1/mc1'), open))).sheets[0].item.question.type).toBe('mcq');
    expect(await findSimilar(named('p1/gone'), open)).toEqual({ missing: 'docGone' });
    // The open paper wins over its saved copy, and is only read.
    const now: Worksheet = { ...paper, questions: [mc, { ...long, parts: [long.parts[0]] }] };
    const before = JSON.stringify(now);
    expect((await found(findSimilar(own, now))).marks).toBe(4);
    expect(JSON.stringify(now)).toBe(before);
  });
});

describe('what the teacher sees', () => {
  const panes = (value: SimilarLookup | undefined, ui: 'en' | 'zh-HK' = 'en', language: LanguageMode = 'en') =>
    inUi(<SimilarPanes from="bank" name="HKDSE 2090 Paper 2 Q4" found={value} draft={draft} language={language} />, ui);

  it('the name is a button that says what it opens, in English and 中文', () => {
    const link = (ui: 'en' | 'zh-HK') => inUi(<SimilarLink question={named('DSE2090/P2/Q4')} draft={draft} worksheet={open} language="en" />, ui);
    expect(link('en')).toMatch(/^<button type="button"[^>]*aria-label="Compare with HKDSE 2090 Paper 2 Q4"[^>]*aria-haspopup="dialog"[^>]*>HKDSE 2090 Paper 2 Q4<\/button>$/);
    expect(link('zh-HK')).toContain(`aria-label="${M.compareWith.zh('HKDSE 2090 Paper 2 Q4')}"`);
    const own = (worksheet: Worksheet) => inUi(<SimilarLink question={named('p1/lq1')} draft={draft} worksheet={worksheet} language="en" />);
    expect(own(paper)).toContain('>Mock 2026 · Q2</button>');
    // In another paper the library names it; until it is read, no raw id is shown.
    expect(own(open)).toContain(`>${M.oneOfYours.en}</button>`);
  });

  it('both questions stand in it, each part of the real one named, with both totals', async () => {
    const markup = panes(await found(findSimilar(named('DSE2090/P2/Q4'), open, bankOf())));
    expect(markup.match(/data-similar-pane="(\w+)"/g)).toEqual(['data-similar-pane="original"', 'data-similar-pane="draft"']);
    expect(markup.match(/data-pastpaper-sheet="teacher"/g)).toHaveLength(3);
    expect(markup).toContain('HKDSE 2090 Paper 2 Q4(a)');
    expect(markup).toContain(M.marks.en(7));
    expect(markup).toContain(M.marks.en(5));
    expect(markup).not.toContain('data-similar-partial');
  });

  it('loading, each reason and a half-loaded question are said in words; the draft stays', () => {
    expect(panes(undefined)).toContain(M.loading.en);
    for (const missing of ['bankOff', 'bankError', 'notInBank', 'docGone'] as const) {
      const said = panes({ missing }, 'zh-HK', 'zh');
      expect(said).toContain(M[missing].zh);
      expect(said).toContain('data-similar-pane="draft"');
    }
    expect(panes({ sheets: [], partial: true })).toContain(M.somePartsMissing.en);
  });

  it('a multiple-choice draft\'s near-copy finding offers the same; other findings and older drafts don\'t', () => {
    const entry = { draft: studioDraft('d1'), request: { sides: ['en'], examples: [], keyPoint: 'A.scarcity' } } as unknown as SheetDraft;
    const after = (params: Record<string, string | number>) => inUi(<SimilarFinding finding={{ id: 'copy.close', params }} entry={entry} language="en" name="Draft 1" />);
    expect(after({ percent: 52, with: 'bank', closest: 'DSE2090/P1/Q1' })).toContain('>Compare with HKDSE 2090 Paper 1 Q1</button>');
    expect(after({ percent: 52, with: 'bank' })).toBe('');
  });
});
