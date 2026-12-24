import '@/registry';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsBrief } from '@/news/brief';
import type { WorksheetSummary } from '@/storage';
import type { StructuredQuestion } from '@/model/types';
import { resetNoticesForTest, useNoticeStore } from '@/store/notices';
import { useWorksheetStore } from '@/store/worksheetStore';
import { usePaperChat } from '../panel/paperChat';
import { ferryDraft, ferryPlan } from '@/test/drqFixture';
import type { DrqChatDraft } from '../chat/chatTypes';
import { drqRoot } from '../drq/keepDrq';
import { DRQ_PARTS_MESSAGES } from '@/components/drq/parts.messages';
import { addDrqToPaper, newsPapers, planFromNews } from './start';

// Everything here is made up.
const BRIEF: NewsBrief = { news: [{ text: 'Adults pay 20% more', outlet: 'Made-up Daily', date: '2026-11-03' }], articles: [{ label: 'Made-up Daily, 2026-11-03', text: 'The company put its fares up.' }], keyPoints: ['C.ped'], unnamed: [] };

describe('from What happened to the plan card', () => {
  const planDrq = vi.fn(async () => undefined);
  const worksheet = vi.fn((w) => useWorksheetStore.getState().replaceWorksheet(w));
  const document = vi.fn((_id: string, then: () => void) => then());
  beforeEach(() => {
    vi.clearAllMocks();
    usePaperChat.setState({ planDrq, run: undefined });
  });

  it('a new worksheet opens in the DRQ’s language, and the plan starts there with the facts', () => {
    planFromNews(BRIEF, 'zh', '', { worksheet, document });
    expect(worksheet).toHaveBeenCalledWith(expect.objectContaining({ questions: [] }), 'zh');
    expect(document).not.toHaveBeenCalled();
    expect(planDrq).toHaveBeenCalledWith({ text: expect.stringContaining('Made-up Daily'), news: BRIEF.news, articles: BRIEF.articles, keyPoints: ['C.ped'] });
  });

  it('a chosen paper opens first', () => {
    planFromNews(BRIEF, 'en', 'doc-7', { worksheet, document });
    expect(document).toHaveBeenCalledWith('doc-7', expect.any(Function));
    expect(worksheet).not.toHaveBeenCalled();
    expect(planDrq).toHaveBeenCalledTimes(1);
  });

  it('while the chat is writing no paper opens, and it says so', () => {
    usePaperChat.setState({ run: { chatId: 'c', turnId: 't' } as never });
    planFromNews(BRIEF, 'en', '', { worksheet, document });
    expect(worksheet).not.toHaveBeenCalled();
    expect(planDrq).not.toHaveBeenCalled();
    expect(useNoticeStore.getState().notices.some((n) => n.id === 'news-drq-not-started')).toBe(true);
  });

  it('a DRQ written in the tab goes to the end of a paper, as the one question 題庫 knows', () => {
    const d = { id: 'd9', no: 1, state: 'open', versions: [{ draft: ferryDraft(), notes: [], plan: ferryPlan() }], at: 0, plan: ferryPlan(), sides: ['en', 'zh'], examples: [] } as unknown as DrqChatDraft;
    addDrqToPaper(d, 'zh', '', { worksheet, document });
    expect(worksheet).toHaveBeenCalledWith(expect.objectContaining({ questions: [] }), 'zh');
    const made = () => useWorksheetStore.getState().worksheet.questions;
    expect(made()).toMatchObject([{ aiMade: expect.anything(), lineage: { rootId: drqRoot(d) } }]);
    addDrqToPaper(d, 'zh', 'doc-7', { worksheet, document });
    expect(document).toHaveBeenCalledWith('doc-7', expect.any(Function));
    expect(made()).toHaveLength(2);
    useWorksheetStore.getState().undo();
    expect(made()).toHaveLength(1);
  });

  it('some of its parts go in alone, and never twice (u-055m)', () => {
    const d = { id: 'd10', no: 1, state: 'open', versions: [{ draft: ferryDraft(), notes: [], plan: ferryPlan() }], at: 0, plan: ferryPlan(), sides: ['en', 'zh'], examples: [] } as unknown as DrqChatDraft;
    const key = (l: string) => `${drqRoot(d)}/${l}`;
    const marks = () => useWorksheetStore.getState().worksheet.questions.map((q) => (q as StructuredQuestion).parts.map((p) => p.marks));
    resetNoticesForTest();
    addDrqToPaper(d, 'en', '', { worksheet, document }, [key('c')]);
    expect(marks()).toEqual([[4]]);
    expect(useNoticeStore.getState().notices).toEqual([]);
    addDrqToPaper(d, 'en', 'doc-7', { worksheet, document }, [key('c')]);
    expect(marks()).toEqual([[4]]);
    expect(useNoticeStore.getState().notices.map((n) => n.body)).toEqual([DRQ_PARTS_MESSAGES.already.en('(c)')]);
    addDrqToPaper(d, 'en', 'doc-7', { worksheet, document }, [key('b'), key('c')]);
    expect(marks()).toEqual([[4], [4]]);
    expect(useWorksheetStore.getState().worksheet.questions.map((q) => q.lineage?.rootId)).toEqual([key('c'), key('b')]);
  });

  it('offers papers that can hold a DRQ, newest first', () => {
    const row = (id: string, day: number, patch: Partial<WorksheetSummary> = {}): WorksheetSummary => ({ id, title: id, updatedAt: `2026-11-0${day}T00:00:00.000Z`, ...patch });
    expect(newsPapers([row('old', 1), row('bank', 5, { kind: 'bank' }), row('mc', 4, { paper: 'paper1' }), row('p2', 3, { paper: 'paper2' })]).map((p) => p.id)).toEqual(['p2', 'old']);
  });
});
